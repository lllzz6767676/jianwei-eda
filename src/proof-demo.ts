import {CircuitIndex,type Component,type Net} from './circuit';
import {graph,type Point} from './pin-reading';
import {atlas,describePoint,type Port} from './functional-map';
import {guideUI} from './function-view';
import {readHandoff,contactList} from './local-handoff';
import {netLabel,rail} from './rewire-graph';
import {pointFor,proofPanel,button,el,parseQuestion,evidence,type ProofState} from './proof-widget';
import {prove,auditPhysical,pointName,type Plan} from './change-proof';

type Pad={num:string;net:string;x:number;y:number;w:number;h:number;angle:number};
type Board={standalone?:number;parts:{ref:string;pads:Pad[]}[];tracks:{a:{x:number;y:number};b:{x:number;y:number};layer:number;net:string;width:number;arc:number}[]};
type Example={title:string;caption:string;question:string;ref:string;pin:string;target?:string;resistor?:string;value?:string;fault:[string,string];
 code:string;components:Component[];nets:Net[];board:Board;source:{project:string;pcb:string;sch:string};meta:{url:string;repo:string}};
const get=(id:string)=>document.getElementById(id)!;
const data:Example[]=JSON.parse(get('data').textContent!);
let row:Example,ix:CircuitIndex,at:Point,look:Point,board=false,expert=false,fault=false,epoch=0,state:ProofState={};
const select=el('select'),question=el('input');
const stack:Point[]=[];
let missing:[string,string],track='';
const same=(a:Point,b:Point)=>a.id===b.id&&a.pin===b.pin&&a.net===b.net;
function focusPad():[string,string]{return row.question&&same(at,demoPlan().at)?row.fault:[ix.components.get(at.id)!.ref,at.pin];}
select.setAttribute('aria-label','点选引脚或焊盘');
question.setAttribute('aria-label','单脚换网问题');question.placeholder='输入单脚换网问题';
function physical(){
 return contactList(row.board,fault?missing:undefined).contacts;
}
function demoPlan(){
 const start=pointFor(ix,row.ref,row.pin);
 if(row.target)return parseQuestion(ix,row.question);
 return {at:start,change:{type:'value',ohms:row.value!},resistor:row.resistor,input:1} as Plan;
}
function reset(){
 if(!row.question){
  at=look=pointFor(ix,row.ref,row.pin);state={};fault=false;stack.length=0;track='';question.value='';draw();return;
 }
 const plan=demoPlan();at=look=plan.at;state={plan};fault=false;stack.length=0;track='';question.value=row.target?row.question:'';draw();
}
function message(text=''){get('message').textContent=text;}
function choose(p:Point,back=false,fromTrack=''){
 track=fromTrack;
 if(!same(p,at)){
  if(!back){stack.push(at);if(stack.length>50)stack.shift();}
  state={};at=p;question.value='';
 }
 look=p;draw();
}
function open(item:Example){
 row=item;ix=new CircuitIndex(row.components,row.nets);
 board=board&&!!row.source.pcb;
 get('open-error').textContent='';
 get('pcb').hidden=get('fault').hidden=!row.source.pcb;
 get('base').textContent=row.question?'重做本题':'回到起点';
 get('tabs').replaceChildren(...data.map((d,i)=>{
  const b=button('0'+(i+1)+'　'+d.title,()=>open(d));b.setAttribute('aria-pressed',String(row===d));return b;
 }));
 get('project').textContent=row.code+'　'+row.meta.repo.split('/').pop();
 get('origin').textContent=row.meta.url+'　·　原图 SHA-256 '+row.source.sch+(row.source.pcb?'　·　PCB SHA-256 '+row.source.pcb:'　·　未载入 PCB');
 select.replaceChildren();
 for(const p of ix.components.values())for(const n of ix.netsFor(p.id))for(const e of n.endpoints.filter(e=>e.componentId===p.id)){
  const point={id:p.id,net:n.id,pin:e.pin};
  select.add(new Option(pointName(ix,point)+'　'+netLabel(ix,n),JSON.stringify(point)));
 }
 reset();
}
function drawing(){
 const area=get('drawing'),n=ix.nets.get(look.net)!,tag=pointName(ix,look),comp=ix.components.get(look.id)!;
 const audit=row.source.pcb?auditPhysical(ix,physical()):undefined;
 const card=describePoint(ix,look,audit);
 const boundary=!card.blocked&&atlas(ix).stages.find(s=>(s.sheet||s.channel)&&[...s.inputs,...s.outputs].some(p=>p.net===look.net));
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('aria-label',board?'PCB 焊盘与走线投影':'原理图局部接线重排');
 const add=(name:string,attrs:Record<string,number|string>,text='',p?:Point)=>{
  const x=document.createElementNS(svg.namespaceURI,name);
  for(const [a,v] of Object.entries(attrs))x.setAttribute(a,String(v));
  if(text)x.textContent=text;
  if(p){
   x.setAttribute('class','hit');x.setAttribute('tabindex','0');x.setAttribute('role','button');
   x.setAttribute('aria-label',pointName(ix,p));
   x.addEventListener('click',()=>choose(p));
   x.addEventListener('keydown',e=>{if(['Enter',' '].includes((e as KeyboardEvent).key)){e.preventDefault();choose(p);}});
   const tip=document.createElementNS(svg.namespaceURI,'title');tip.textContent=pointName(ix,p);x.append(tip);
  }
  svg.append(x);return x;
 };
 if(board){
  const pads=row.board.parts.flatMap(part=>part.pads.map(p=>({...p,ref:part.ref})));
  const x0=Math.min(...pads.map(p=>p.x)),y0=Math.min(...pads.map(p=>p.y));
  const h=Math.max(...pads.map(p=>p.y))-y0,w=Math.max(...pads.map(p=>p.x))-x0;
  svg.setAttribute('viewBox',[x0-140,-y0-h-140,w+280,h+280].join(' '));
  svg.style.background='#103c38';
  const mapped=new Map<string,Point[]>();
  for(const p of pads)if(p.net){
   try{
    const q=pointFor(ix,p.ref,p.num);
    const hit=audit?.results.get(q.net);if(!hit?.match||hit.grouped||hit.name!==p.net)continue;
    const list=mapped.get(p.net)??[];list.push(q);mapped.set(p.net,list);
   }catch{/* unpaired pad */}
  }
  const verified=audit?.results.get(look.net),highlight=verified?.match&&!verified.grouped?verified.name:undefined;
  for(const t of row.board.tracks)if(!t.arc){
   const l=add('line',{x1:t.a.x,y1:-t.a.y,x2:t.b.x,y2:-t.b.y,stroke:t.net===highlight?'#f1c96d':t.layer===1?'#38756f':'#28605d','stroke-width':Math.max(4,t.width)});
   const candidates=mapped.get(t.net);
   if(candidates&&new Set(candidates.map(q=>q.net)).size===1){
    l.setAttribute('class','trace-hit');l.setAttribute('aria-label',t.net+' 走线');
    const tip=document.createElementNS(svg.namespaceURI,'title');tip.textContent=t.net+' · '+(t.width*.0254).toFixed(3)+' mm';l.append(tip);
    l.addEventListener('click',()=>choose(candidates.find(p=>same(p,at))||candidates[0],false,
     '所点线段 · 层 '+t.layer+' · 宽 '+(t.width*.0254).toFixed(3)+' mm · 以同网脚点读　'));
   }
  }
  for(const p of pads){
   let q:Point|undefined;
   try{if(p.net){
    const t=pointFor(ix,p.ref,p.num),hit=audit?.results.get(t.net);
    if(hit?.match&&!hit.grouped&&hit.name===p.net)q=t;
   }}catch{}
   const focus=!!q&&p.ref===comp.ref&&p.num===look.pin;
   const width=Math.max(12,p.w),height=Math.max(12,p.h);
   add('rect',{x:p.x-width/2,y:-p.y-height/2,width,height,rx:Math.min(width,height)*.2,transform:'rotate('+(-p.angle)+' '+p.x+' '+(-p.y)+')',fill:focus?'#fff':p.net===highlight?'#fbce5f':'#78a8a0'},'',q);
   if(focus)add('circle',{cx:p.x,cy:-p.y,r:Math.max(width,height,w/42),stroke:'#ffb13b','stroke-width':w/160,fill:'none','pointer-events':'none'});
  }
 }else if(boundary){
  svg.setAttribute('viewBox','0 0 440 224');
  svg.setAttribute('aria-label','驱动通道功能图 · 左右分属不同网络');
  const d=atlas(ix);
  add('rect',{x:148,y:32,width:144,height:146,fill:'#e2f2ec',rx:10,stroke:'#377467','stroke-width':1.5});
  const text=(x:number,y:number,s:string,p?:Port,anchor='middle')=>add('text',{x,y,'text-anchor':anchor,
   'font-weight':600,'font-size':12,fill:p&&p.net===n.id?'#a75308':'#173d4a'},s,p);
  text(220,55,boundary.sheet?.name||boundary.inputs[0].ref);text(220,165,boundary.label);
  text(75,23,'控制端');text(365,23,'负载端');
  for(const [inputs,left] of [[boundary.inputs,true],[boundary.outputs,false]] as const){
   for(const [i,x] of inputs.entries()){
    const y=inputs.length===1?101:80+49*i,outer=left?73:367,inner=left?148:292;
    const peer=(d.byNet.get(x.net)??[]).find(v=>same(look,v)&&x.id!==v.id)||
      (d.byNet.get(x.net)??[]).find(v=>x.id!==v.id);
    const color=n.id===x.net?'#c06b09':'#297568';
    add('line',{x1:outer,y1:y,x2:inner,y2:y,stroke:color,'stroke-width':n.id===x.net?3:1.7});
    add('circle',{cx:inner,cy:y,r:5,fill:color},'',x);
    if(peer)add('circle',{cx:outer,cy:y,r:4,fill:color},'',peer);
    text(left?159:281,y+4,x.tag,x,left?'start':'end');
    if(peer)text(outer,y-11,peer.tag,peer);
    text(outer,y+18,x.signal.length>15?x.signal.slice(0,13)+'…':x.signal,x);
   }
  }
  text(220,207,'芯片内部由逻辑控制 · 输入与输出不直接相连');
 }else{
  const paths=graph(ix).trace(n).paths;
  const all=paths.filter(p=>p.kind!=='link'||!paths.some(q=>q.parts.length>p.parts.length&&q.parts[0]===p.parts[0])).slice(0,4);
  const lines=all.length||1;
  svg.setAttribute('viewBox','0 0 440 '+Math.max(210,lines*74+112));
  const line=(x1:number,y1:number,x2:number,y2:number)=>add('line',{x1,y1,x2,y2,stroke:'#287d70','stroke-width':1.8});
  const label=(x:number,y:number,s:string,p?:Point)=>add('text',{x,y,'text-anchor':'middle',fill:'#183f4a','font-size':13,'font-weight':600},s,p);
  const node=(x:number,y:number,p?:Point)=>add('circle',{cx:x,cy:y,r:p?5:3,fill:p?'#c27c1a':'#137965'},'',p);
  label(219,23,n.name);line(34,48,406,48);
  const peers=[{componentId:look.id,pin:look.pin},...n.endpoints.filter(e=>e.componentId!==look.id||e.pin!==look.pin)].slice(0,5);
  peers.forEach((e,i)=>{
   const q={id:e.componentId,pin:e.pin,net:n.id},x=54+i*83;
   node(x,48,q);label(x,72,pointName(ix,q),q);
  });
  all.forEach((route,i)=>{
   const y=116+i*74;line(34,48,34,y);line(34,y,378,y);node(34,y);
   const count=Math.min(3,route.parts.length);
   route.parts.slice(0,3).forEach((part,k)=>{
    const [id,u,v]=JSON.parse(part);
    const p=ix.components.get(id)!;
    const x=80+k*290/count;
    const a=ix.nets.get(k?route.intermediate[k-1]:look.net)!;
    const pin=a.endpoints.some(e=>e.componentId===id&&e.pin===u)?u:v;
    const end=pin===u?v:u;
    add('rect',{x:x-23,y:y-7,width:46,height:14,stroke:'#176858','stroke-width':1.5,fill:'white'});
    const q={id,pin,net:a.id};
    label(x,y-15,p.ref,q);node(x-30,y,q);node(x+30,y,{id,pin:end,net:route.intermediate[k]||route.endId});
    label(x,y+27,p.value||'触点');
   });
   node(378,y);label(378,y-15,route.parts.length>3?'…':route.end);
  });
  if(!all.length)label(218,132,rail(n)?'公共参考网 · 到此停止':'暂无可约简的无源通路');
 }
 area.replaceChildren(svg);
 const candidates=row.board.parts.find(p=>p.ref===comp.ref)?.pads.filter(p=>p.num===look.pin)??[];
 const matching=candidates.length===1&&audit?.results.get(look.net)?.match?candidates[0]:undefined;
 get('caption').textContent=board?'点焊盘或直线段追读 · 金色为同网。顶视投影省略圆弧及覆铜。':boundary?
  '通道功能图 · 金色为当前网络，点击脚号追读。每侧每线只列一个同网脚。':'原图接线重排 · 点击金色端点，最多显示 5 个同网脚和 4 条支路。';
 get('inspect').textContent=[tag,n.name,comp.value,comp.footprint,board&&matching?'焊盘坐标 ('+(matching.x*.0254).toFixed(2)+', '+(matching.y*.0254).toFixed(2)+') mm':''].filter(Boolean).join('　');
 if(board&&candidates.length>1)get('inspect').textContent+='　同号焊盘 '+candidates.length+' 处，不能唯一定位';
 get('role').textContent=(same(at,look)?board?track:'':'证据预览 · 点击图中端点可切换　')+
  (card.blocked?'暂停判断　':expert?'工程核查　':'原图点读　')+(expert?card.detail:card.intro);
}
function heading(){
 const preset=row.question&&state.plan&&JSON.stringify(state.plan)===JSON.stringify(demoPlan());
 get('title').textContent=preset?row.question:pointName(ix,at)+'　·　'+netLabel(ix,ix.nets.get(at.net)!);
 get('intro').textContent=preset?row.caption:state.plan?'副本预演 · 点击路径中的端点，对照原图和焊盘。':'沿整板路径点选脚号，查看接线与工作条件，或在下方预演改动。';
}
function draw(){
 epoch++;message();heading();
 get('prev').hidden=!stack.length;
 get('mode').textContent=expert?'切到入门':'切到工程师';
 get('sch').setAttribute('aria-pressed',String(!board));get('pcb').setAttribute('aria-pressed',String(board));
 select.value=JSON.stringify({id:at.id,net:at.net,pin:at.pin});
 const audit=row.source.pcb?auditPhysical(ix,physical()):undefined;
 if(!fault)missing=focusPad();
 const marker=get('fault');marker.textContent=fault?'补齐 '+missing.join('.')+' 并重算':'模拟缺焊盘 '+missing.join('.');
 marker.className=fault?'repair':'';
 get('count').textContent=!audit?'只有图纸 · 未核对 PCB':fault?'核对副本缺少 '+missing.join('.')+' · 原图未改':audit.unmatched?'部分网络待核对':audit.count+' 个带网焊盘对应';
 if(!row.question&&audit){
  const repeats=contactList(row.board).repeats;
  get('count').textContent=(fault?'核对副本缺少 '+missing.join('.')+' · ':'')+'核对 '+audit.count+' 个器件端点 · '+
    [...audit.results.values()].filter(r=>!r.match||r.grouped).length+' 个图网待核 · '+audit.unmatched+' 个板端点待核'+
    (repeats?' · 另有 '+repeats+' 个同号同网焊盘':'')+(row.board.standalone?' · '+row.board.standalone+' 个独立焊盘未参与':'');
 }
 get('focus').textContent=pointName(ix,at)+' · '+ix.nets.get(at.net)!.name;
 drawing();
 get('guide').replaceChildren(guideUI(ix,at,{expert,visit:choose,audit,compact:!!state.plan,expanded:true}));
 get('result').replaceChildren(proofPanel(ix,at,{expert,state,audit,source:row.source,
    inspect:p=>{look=p;drawing();},update:p=>{state={plan:p};look=at;question.value='';draw();}}));
}
get('prev').onclick=()=>{if(stack.length)choose(stack.pop()!,true);};
get('result').addEventListener('input',e=>{if((e.target as Element).closest('.pf-form')){question.value='';heading();}});
get('base').onclick=reset;get('mode').onclick=()=>{expert=!expert;draw();};
get('fault').onclick=()=>{fault=!fault;draw();};
get('sch').onclick=()=>{board=false;draw();};
get('pcb').onclick=()=>{board=true;draw();};
select.onchange=()=>choose(JSON.parse(select.value));get('picker').append(select);
get('ask').prepend(question);
get('ask').onsubmit=e=>{
 e.preventDefault();
 try{const plan=parseQuestion(ix,question.value);if(!same(at,plan.at))stack.push(at);at=look=plan.at;state={plan};track='';draw();}
 catch(err){state={};draw();message(String(err));}
};
const file=get('load') as HTMLInputElement;
file.onchange=async()=>{
 const f=file.files?.[0];if(!f)return;const token=++epoch;
 try{
  if(f.size>5e6)throw Error('文件过大');
  const rec=JSON.parse(await f.text());if(token!==epoch)return;
  if(rec.source?.project!==row.source.project)throw Error('请先切到记录对应的图板。');
  const plan:Plan=rec.prediction.plan;
  const audit=row.source.pcb?auditPhysical(ix,physical()):undefined,p=prove(ix,plan,audit);
  if(p.status!=='ready'||rec.active&&!p.checks.some(x=>x.key===rec.active&&x.state==='flip')||
      JSON.stringify(rec)!==JSON.stringify(evidence(ix,p,rec.active,row.source,audit,rec.timing?.input,rec.selectedInput)))throw Error('接线、计算或条件已改变，记录未通过重验。');
  at=look=plan.at;question.value='';track='';state={plan,applied:rec.active,rise:rec.timing?.input,riseOpen:!!rec.timing,starInput:rec.selectedInput};draw();message('已按原图重新求解，记录一致。');
 }catch(e){if(token===epoch)message('未导入 · '+String(e));}
 finally{file.value='';}
};
const files=get('files') as HTMLInputElement;
files.onchange=async()=>{
 if(!files.files?.length)return;
 const token=++epoch;
 try{
  const local=await readHandoff(Array.from(files.files));if(token!==epoch)return;
  pointFor(new CircuitIndex(local.components,local.nets),local.ref,local.pin);
  const project:Example={...local,question:'',caption:'',title:'我的工程',meta:{repo:'本机数据',url:'用户在本机打开的工程，示例授权仅适用于内置板'},code:'本地',fault:[local.ref,local.pin]};
  const old=row;
  try{data[3]=project;open(project);}
  catch(e){data.splice(3,1);if(!old.question)data.push(old);open(old);throw e;}
 }catch(e){if(token===epoch)get('open-error').textContent='未打开 · '+(e instanceof Error?e.message:'请检查文件');}
 finally{files.value='';}
};
open(data[0]);

