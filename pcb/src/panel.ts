import { Board, Part, parseBoard } from './model';
import { Study, Net, roles, stages, lengthText, Finding } from './study';
import { references, report, voltageDrop } from './coach';
import { partTip, netTip } from './tips';
import { topic, type ToPanel, type FromPanel, type Target } from './protocol';

const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id)! as T;
const sample=el('sample').textContent?.trim();
const native=typeof eda!=='undefined'&&!sample;
const pick=el<HTMLSelectElement>('pick'),file=el<HTMLInputElement>('file');
const send=(m:FromPanel)=>{if(native)eda.sys_MessageBus.publish(topic+'request',m);};
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const button=(id:string,text:string,key='')=>'<button data-do="'+id+'" data-key="'+esc(key)+'">'+esc(text)+'</button>';
const line=(label:string,copy:string,style='')=>copy?'<p class="line '+style+'"><b>'+esc(label)+'</b><span>'+esc(copy)+'</span></p>':'';
const note=(v:string)=>'<p>'+esc(v)+'</p>';
const details=(title:string,html:string,open=false)=>html?'<details'+(open?' open':'')+'><summary>'+esc(title)+'</summary>'+html+'</details>':'';
const buttons=(list:string[])=>list.length?'<div class="buttons">'+list.join('')+'</div>':'';
const partBtn=(p:Part)=>button('part',p.ref,p.id);
const netBtn=(n:Net)=>button('net',n.name,n.name);
const chips=(label:string,list:string[])=>list.length?'<div class="chips"><span>'+label+'</span>'+list.join('')+'</div>':'';
let s:Study|undefined,baseline:Study|undefined,part:Part|undefined,net:Net|undefined;
let lastPart='',lastNet='',token='',expert=false,snapped=false;
function message(text=''){
  el('message').hidden=!text;el('message').textContent=text;
}
function buildPick(board:Study){
  const options=['<option value="" disabled>选择元件或网络</option>'];
  for(const stage of stages){
    const list=board.steps.filter(p=>board.stage(p)===stage);
    if(list.length)options.push('<optgroup label="'+stage+'">'+list.map(p=>
      '<option value="p'+esc(p.id)+'">'+esc(p.ref+' · '+roles[board.role(p)])+'</option>').join('')+'</optgroup>');
  }
  options.push('<optgroup label="网络">'+[...board.nets.values()].map(n=>
    '<option value="n'+esc(n.name)+'">'+esc(n.name+' · '+n.kind)+'</option>').join('')+'</optgroup>');
  pick.innerHTML=options.join('');
}
function initial(b:Study){
  return b.steps.find(p=>b.portIssues.has(p.id))||b.steps.find(p=>!b.on(p)&&!p.locked)||
    b.steps.find(p=>b.role(p)==='mcu')||b.steps[0];
}
const reverse=el<HTMLButtonElement>('reverse');
function returnPad(padId?:string){
  const owner=padId&&s?.board.parts.find(p=>p.pads.some(a=>a.id===padId));
  const pad=owner&&owner.pads.find(a=>a.id===padId);
  reverse.hidden=!native||!owner||!pad;
  if(owner&&pad){
    reverse.textContent='回到原理图 · '+owner.ref+'.'+pad.num+' / '+pad.net;
    reverse.onclick=()=>send({type:'reverse',pad:pad.id,token});
  }
}
function focus(target:Target,scroll=true){
  returnPad(target.pad);
  if(!s)return;
  const p=target.id?s.parts.get(target.id):undefined,n=target.net?s.nets.get(target.net):undefined;
  if(!p&&!n)return;
  part=p;net=n;snapped=!!n&&!!target.snap;
  if(p)lastPart=p.id;
  if(n)lastNet=n.name;
  message();render();
  if(scroll)window.scrollTo(0,0);
}
function switchTo(tab:string){
  if(!s)return;
  if(tab==='net'&&!net){
    const local=part?partTip(s,part).nets:[];
    const next=local.find(n=>n.name===lastNet)||local.find(n=>n.kind!=='地')||local[0]||
      s.nets.get(lastNet)||s.routes[0]||[...s.nets.values()][0];
    if(next)focus({net:next.name});else message('未读到网络，请先同步原理图接线。');
  }else if(tab==='part'&&!part){
    const next=net?.ends.find(e=>e.part.id===lastPart)?.part||net?.ends[0]?.part||s.parts.get(lastPart)||initial(s);
    if(next)focus({id:next.id});
  }
}
function install(board:Board,update=false){
  const next=new Study(board);
  const same=update&&s?.board.key===board.key;
  const prev=part?.id,wire=net?.name;
  if(!same){baseline=next;lastPart=lastNet='';}
  s=next;
  buildPick(s);
  el('project').textContent=board.name;
  el('project').hidden=native;
  el('summary').textContent='已分析 '+s.parts.size+' 件 · '+s.nets.size+' 网';
  el('work').hidden=false;
  const first=initial(s);
  if(same&&prev&&s.parts.has(prev))focus({id:prev},false);
  else if(same&&wire&&s.nets.has(wire))focus({net:wire},false);
  else if(first)focus({id:first.id});
  else if(s.nets.size)focus({net:[...s.nets.keys()][0]});
  else unavailable('没有可点读的元件或走线。');
}
function unavailable(reason:string){
  token='';s=undefined;part=undefined;net=undefined;
  el('work').hidden=true;
  el('summary').textContent='等待板图';
  el('tools').innerHTML=native?button('refresh','重新分析'):'';
  message(reason);
}
function accept(m:ToPanel){
  if(m.type==='sync'){expert=m.expert;token=m.token;install(m.board,!m.first);return;}
  if(m.type==='focus'){
    if(!token||token!==m.token)return;
    if(net&&net.name===m.target.net&&snapped===!!m.target.snap){if(m.target.pad)returnPad(m.target.pad);return;}
    focus(m.target);return;
  }
  if(m.type==='stale'){returnPad();unavailable(m.text);return;}
  if(m.type==='busy'){if(!s)message(m.text);return;}
  message(m.text);
}
function calculator(){
  const fields=['电流 A','线长 mm','铜厚 μm','线宽 mm','压降 mV'];
  return details('单段铜线压降估算','<div class="inputs">'+fields.map((k,i)=>'<label>'+k+
    '<input type="number" min="0" step="any" data-calc="'+i+'" value="'+['','','35','','50'][i]+'"></label>').join('')+
    '</div><p id="result">输入电流、线长和线宽。</p><small>按 20°C 单段铜线估算，未计回流、孔壁、温升和并联铜面。</small>');
}
function issue(f:Finding,i:number){
  const copy='<b>'+esc(f.title)+'</b><small>'+esc(f.detail)+'</small>';
  return f.part||f.net?'<button class="issue" data-do="issue" data-key="'+i+'">'+copy+'</button>':'<div class="issue">'+copy+'</div>';
}
function group(b:Study){
  const sections=stages.map(stage=>{
    const list=b.steps.filter(p=>b.stage(p)===stage);
    return list.length?chips(stage,list.map(partBtn)):'';
  });
  return details('从哪里开始',note('先确认板框、安装孔和接口，再看主控、电源、晶振和去耦。走线先处理关键回路和高速信号，最后检查回流与间距。')+sections.join(''));
}
function render(){
  if(!s||(!part&&!net))return;
  const board=s,tab=part?'part':'net';
  let main='',avoid='',extra='',detail='',name='',label='',related='',calculatorHtml='';
  if(part){
    const a=partTip(board,part);
    name=part.ref;label=a.label;main=a.where;avoid=a.avoid;extra=line('走线',a.wire);
    const quick=a.nets.filter(n=>n.kind!=='地'&&!n.name.startsWith('$')).slice(0,2);
    related=chips('看走线',(quick.length?quick:a.nets.slice(0,2)).map(netBtn));
    detail=note(a.why)+(expert?note([part.model,part.footprint].filter(Boolean).join(' · '))+(a.path.length?note('按网络和位置推测的相关引脚')+a.path.map(note).join(''):''):'')+
      chips('全部网络',a.nets.map(netBtn));
    pick.value='p'+part.id;
  }else if(net){
    const a=netTip(board,net);
    name=net.name;label=net.kind+(snapped?' · 起线参考':'网络');main=a.how;avoid=a.avoid;extra=line('线宽',a.width);
    related=chips('看元件',a.parts.slice(0,5).map(partBtn));
    if(expert)extra+=line('实测',lengthText(net));
    detail=(a.why?note(a.why):'')+note(a.ends.length?'连接 '+a.ends.join('、'):'未读到焊盘端点，先核对网名。')+
      (a.parts.length>5?chips('全部元件',a.parts.map(partBtn)):'')+
      (net.pair&&board.nets.has(net.pair)?chips('配对网络',[netBtn(board.nets.get(net.pair)!)]):'');
    if(expert&&net.kind==='供电')calculatorHtml=calculator();
    pick.value='n'+net.name;
  }
  if(expert){
    detail+=buttons(references(board,part,net).map(([label,url])=>button('doc',label,url)));
    if(native)detail+=buttons([part?button('locate','在 EDA 定位'):button('highlight','切换网络高亮')]);
  }
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.mode==='1')===expert)));
  el('object').innerHTML='<strong>'+esc(name)+'</strong><span>'+esc(label)+'</span>';
  pick.title='切换元件或网络';
  el('info').innerHTML='<h1>'+esc(main)+'</h1>'+line('避让',avoid,'avoid')+extra+related;
  el('more').innerHTML=details(expert?'接线与依据':net?'接线与说明':'为什么这样放',detail,expert)+calculatorHtml;
  const all=board.board.warnings.map(note).join('')+board.findings.map(issue).join('');
  el('tools').innerHTML=(expert?details('整板复核 · '+board.findings.length+' 条',all||note('请继续核对结构、间距和回流。')):group(board))+
    '<span>'+(native?'起线看提示，点元件看摆放':'离线点读 · 点击名称切换')+'</span>'+
    (expert?button('report','导出复核单'):'')+(native?button('refresh','重新分析'):'');
}
function save(){
  if(!s)return;
  if(native){send({type:'save',token});return;}
  const url=URL.createObjectURL(new Blob(['\uFEFF',report(s,baseline)],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='见微-PCB复核.txt';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
document.addEventListener('click',e=>{
  const btn=(e.target as Element).closest<HTMLButtonElement>('button');
  if(!btn)return;
  const {do:action,key='',mode,tab}=btn.dataset;
  if(action==='open'){if(!native)file.click();return;}
  if(action==='refresh'){send({type:'refresh'});return;}
  if(!s)return;
  if(mode!=null){expert=mode==='1';send({type:'mode',expert});render();return;}
  if(tab||action==='part'||action==='net'||action==='issue')send({type:'manual'});
  if(tab){switchTo(tab);return;}
  switch(action){
    case 'part':focus({id:key});break;
    case 'net':focus({net:key});break;
    case 'issue':{
      const f=s.findings[Number(key)];
      if(f)focus(f.part?{id:f.part}:{net:f.net});
      break;
    }
    case 'locate':if(part)send({type:'locate',token,target:{id:part.id}});break;
    case 'highlight':if(net)send({type:'highlight',token,target:{net:net.name}});break;
    case 'report':save();break;
    case 'doc':if(native)send({type:'doc',url:key});else window.open(key,'_blank','noopener,noreferrer');break;
  }
});
document.addEventListener('input',e=>{
  if(!(e.target instanceof HTMLInputElement)||!e.target.hasAttribute('data-calc'))return;
  const v=Array.from(document.querySelectorAll<HTMLInputElement>('[data-calc]'),a=>a.valueAsNumber);
  const result=voltageDrop(v[0],v[1],v[2],v[3],v[4]);
  el('result').textContent=result?'单段压降约 '+result.drop.toFixed(2)+' mV。按压降预算至少需 '+(Math.ceil(result.required*1000)/1000)+' mm，还需核对温升。':'请填写完整的正数。';
});
pick.onchange=()=>{
  send({type:'manual'});
  focus(pick.value.startsWith('p')?{id:pick.value.slice(1)}:{net:pick.value.slice(1)});
};
file.onchange=async()=>{
  const f=file.files?.[0];file.value='';
  if(!f||native)return;
  try{
    if(f.size>48*1024*1024)throw Error('文件超过 48 MB。');
    install(parseBoard(await f.text(),f.name.replace(/\.epcb2$/i,'')));
  }catch(e){message(e instanceof Error?e.message:'无法打开板图。');}
};
if(native){
  document.body.classList.add('native');el('offline').hidden=true;
  const sub=eda.sys_MessageBus.subscribe(topic+'view',m=>accept(m));
  window.addEventListener('pagehide',()=>sub.cancel(),{once:true});
  send({type:'ready'});
}else if(sample)install(JSON.parse(sample));
else unavailable('请打开带有封装的 .epcb2 文件。');
