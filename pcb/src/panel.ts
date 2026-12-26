import { Board, Part, parseBoard } from './model';
import {BoardView} from './board-view';
import {refreshReview} from './review-panel';
import {readPart, readPad, padFace, padLabel, padOrder, side} from './readout';
import { Study, Net, End, roles, stages, lengthText, Finding } from './study';
import { references, report, voltageDrop, partCount } from './coach';
import { partTip, netTip } from './tips';
import { topic, type ToPanel, type FromPanel, type Target } from './protocol';
import {panelRoot} from './panel-root';

const el=<T extends HTMLElement=HTMLElement>(id:string)=>panelRoot.getElementById(id)! as T;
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
// PWM shares fast-edge layout checks with clocks. In the UI, avoid
// labelling a PWM control signal as a clock solely because of that group.
function signalLabel(n?:Net){
  return n?.kind==='时钟'&&/PWM/i.test(n.name)&&!/CL(?:K|OCK)|SCK/i.test(n.name)?'PWM 控制':n?.kind;
}
function buildPick(board:Study){
  const options=['<option value="" disabled>选择元件或网络</option>'];
  for(const stage of stages){
    const list=board.steps.filter(p=>board.stage(p)===stage);
    if(list.length)options.push('<optgroup label="'+stage+'">'+list.map(p=>
      '<option value="p'+esc(p.id)+'">'+esc(p.ref+' · '+roles[board.role(p)])+'</option>').join('')+'</optgroup>');
  }
  options.push('<optgroup label="网络">'+[...board.nets.values()].map(n=>
    '<option value="n'+esc(n.name)+'">'+esc(n.name+' · '+signalLabel(n))+'</option>').join('')+'</optgroup>');
  pick.innerHTML=options.join('');
}
function initial(b:Study){
  return b.steps.find(p=>b.portIssues.has(p.id))||b.steps.find(p=>!b.on(p)&&!p.locked)||
    b.steps.find(p=>b.role(p)==='mcu')||b.steps[0];
}
const reverse=el<HTMLButtonElement>('reverse');
let start:End|undefined,compareId:string|undefined,viewer:BoardView|undefined;
// The combined extension can attach the same local circuit reader as the
// schematic panel. The independent board-only package has no such dependency.
type PinView=(board:Board,target:Target,go:(pad:string)=>void,expert:boolean)=>HTMLElement|undefined;
let pinView:PinView|undefined;
export function setPinView(render:PinView){pinView=render;}
function focus(target:Target,scroll=true,compared?:string){
  if(!s)return;
  const pin=target.pad?s.pads.get(target.pad):undefined;
  if(target.pad&&(!pin||target.net&&pin.pad.net!==target.net))return;
  const p=!pin&&target.id?s.parts.get(target.id):undefined;
  const n=s.nets.get(pin?.pad.net||target.net||'');
  if(!p&&!n&&!pin)return;
  part=p;net=n;start=pin;snapped=!!n&&!!target.snap;
  compareId=compared;
  if(pin)lastPart=pin.part.id;
  else if(p)lastPart=p.id;
  if(n)lastNet=n.name;
  if(scroll)review(false);
  message();render();
  if(scroll){
    el('inspector').scrollTop=0;
    if(native)window.scrollTo(0,0);
  }
}
function manual(t:Target,compare?:string){
  send({type:'manual'});
  focus(t,true,compare);
}
function switchTo(tab:string){
  if(!s)return;
  if(tab==='net'&&part){
    const local=partTip(s,part).nets;
    const next=local.find(n=>n.name===lastNet)||local.find(n=>n.kind!=='地')||local[0];
    const a=part.pads.find(q=>q.net===next?.name)||part.pads[0];
    if(a)focus({pad:a.id});
    else message('该元件未读到焊盘，请核对封装。');
  }else if(tab==='part'&&!part){
    const next=start?.part||net?.ends.find(e=>e.part.id===lastPart)?.part||net?.ends[0]?.part||s.parts.get(lastPart);
    if(next)focus({id:next.id});else message('这个网络没有可追溯的封装焊盘。');
  }
}
function install(board:Board,update=false){
  const next=new Study(board);
  const same=update&&s?.board.key===board.key;
  const prev=part?.id,wire=net?.name,pad=start;
  if(!same){baseline=next;lastPart=lastNet='';}
  s=next;
  buildPick(s);
  viewer?.load(next);
  const loose=board.parts.filter(p=>p.standalone).length;
  const counts=(s.parts.size-loose)+' 件 · '+s.nets.size+' 网';
  el('summary').textContent=loose?counts+' · '+loose+' 独立焊盘':'已分析 '+counts;
  el('work').hidden=false;
  el('planBtn').hidden=false;
  review(same&&!el('plan').hidden);
  const first=initial(s);
  if(same&&pad){
    const found=s.pads.get(pad.pad.id);
    if(found?.part.id===pad.part.id&&found.pad.num===pad.pad.num&&found.part.ref===pad.part.ref){
      const changed=found.pad.net!==pad.pad.net;
      focus({pad:found.pad.id},false,changed?undefined:compareId);
      if(changed)message('焊盘网络已变化，已按新接线更新建议。');
    }else{
      if(!first){unavailable('没有可点读的元件或走线。');return;}
      focus({id:s.parts.get(pad.part.id)?.id||first.id});
      message('原焊盘已变化，请重新点选。');
    }
  }
  else if(same&&prev&&s.parts.has(prev))focus({id:prev},false);
  else if(same&&wire&&s.nets.has(wire))focus({net:wire},false);
  else if(first)focus({id:first.id});
  else if(s.nets.size)focus({net:[...s.nets.keys()][0]});
  else unavailable('没有可点读的元件或走线。');
}
function unavailable(reason:string){
  panelRoot.getElementById('pad-reading')?.remove();
  refreshReview();
  token='';s=undefined;part=undefined;net=undefined;start=undefined;compareId=undefined;
  reverse.hidden=true;
  el('planBtn').hidden=true;
  review(false);
  el('work').hidden=true;
  el('summary').textContent='等待板图';
  el('tools').innerHTML=native?button('refresh','重新分析'):'';
  message(reason);
}
function accept(m:ToPanel){
  if(m.type==='sync'){
    try{expert=m.expert;token=m.token;install(m.board,!m.first);}
    catch(e){unavailable(e instanceof Error?e.message:'板图读取失败');}
    return;
  }
  if(m.type==='focus'){
    if(!token||token!==m.token)return;
    if(net&&net.name===m.target.net&&start?.pad.id===m.target.pad&&snapped===!!m.target.snap)return;
    focus(m.target);return;
  }
  if(m.type==='stale'){unavailable(m.text);return;}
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
function review(open:boolean){
  const list=el('plan'),b=s;
  list.hidden=!open;
  el('planBtn').setAttribute('aria-expanded',String(open));
  el('planBtn').textContent=open?'收起复核':'布局复核';
  if(!b||!open){list.replaceChildren();return;}
  const checks=b.findings.map((f,i)=>({f,i})).filter(({f})=>!!f.part);
  const order=stages.map((stage,i)=>{
    const items=b.steps.filter(p=>b.stage(p)===stage&&(!b.pending.size||!b.on(p)));
    if(!items.length)return '';
    const guidance=[
      '核对孔位、固定件和天线净空。',
      '先按外壳留出插拔和按压空间，再定接口方向。',
      '为供电回路、关键引脚和散热预留空间。',
      '优先缩短振荡回路和电源旁路，地端就近回流。',
      '检查保护器件和采样节点的位置，避开开关噪声。',
      '沿信号方向核对端接、上拉与分支。',
      '确认灯的可见性和装配空间。'
    ];
    return '<div class="stage"><b>'+stage+'</b><p>'+guidance[i]+'</p>'+chips('',items.map(partBtn))+'</div>';
  }).join('');
  list.innerHTML=heading('整板布局',(b.board.outline?.openPath?'预览范围内 ':'板内 ')+partCount(b,b.placed)+' · 待定位 '+partCount(b,b.pending))+
    (!b.board.outline?note('未读到闭合板框，暂不能判断位置。'):b.board.outline.openPath?note('板框未闭合，仅按外接范围预览。请核对开槽与缺口。'):!b.board.outline.exact?note('板框有未识别边界，板内数量和间距仅供参考。'):'')+
    (checks.length?heading('建议先检查',checks.length+' 项')+checks.map(({f,i})=>issue(f,i)).join(''):
      note('按下列顺序核对结构与关键回路。投板前仍需运行 DRC。'))+
    heading(b.pending.size?'待布局元件':'按功能复核','点位号查看布局依据')+order;
}
el('planBtn').onclick=()=>review(el('plan').hidden);
function group(b:Study){
  const sections=stages.map(stage=>{
    const list=b.steps.filter(p=>b.stage(p)===stage);
    return list.length?chips(stage,list.map(partBtn)):'';
  });
  return details('从哪里开始',note('先确认板框、安装孔和接口，再看主控、电源、晶振和去耦。走线先处理关键回路和高速信号，最后检查回流与间距。')+sections.join(''));
}
function pinButton(e:End){
  return button('pad',padLabel(e),e.pad.id);
}
function contacts(b:Study,rows:End[],from?:End,to?:End){
  const box=el('contacts');
  box.hidden=!rows.length;
  if(!rows.length){box.replaceChildren();return;}
  const title=from?'切换对照焊盘':part?'点焊盘看布线':'同网焊盘';
  const filter=rows.length>7?'<input type="search" placeholder="筛选脚号、位号或网络" aria-label="筛选焊盘" id="padFilter">':'';
  box.innerHTML='<div class="cap">'+title+' <span>'+rows.length+'</span>'+filter+'</div><div class="pinlist"></div>';
  const container=box.querySelector<HTMLElement>('.pinlist')!;
  const entries=rows.map(e=>{
    const label=padLabel(e),kind=e.pad.net?signalLabel(b.nets.get(e.pad.net)):'无网络';
    const text=part?e.pad.net||'无网络':roles[b.role(e.part)]+(e.part.assembly?' · 未列 BOM':'');
    const search=[label,text,e.pad.num,e.part.model,e.pad.net].join(' ').toLowerCase();
    const html='<button class="pin" data-do="'+(from?'compare':'pad')+'" data-key="'+esc(e.pad.id)+'" aria-pressed="'+(to?.pad===e.pad)+'" title="'+esc(label+' · '+text+' · '+padFace(e))+'">'+
      '<i class="face'+(e.pad.drill?' hole':e.part.layer===2?' back':'')+'"></i>'+
      '<b>'+esc(label)+'</b><span>'+esc(text)+'</span><small>'+esc(part&&e.pad.net?kind:padFace(e))+'</small></button>';
    return {search,html};
  });
  const draw=(key='')=>{
    let result=key?entries.filter(r=>r.search.includes(key.toLowerCase())):entries;
    const count=result.length;
    result=result.slice(0,100);
    container.innerHTML=result.map(r=>r.html).join('')+(count>100?'<small>显示前 100 项，可输入位号继续筛选。</small>':count?'':'<small>没有匹配的焊盘</small>');
  };
  draw();
  const input=box.querySelector('input');
  if(input)input.oninput=()=>draw(input.value.trim());
}
const heading=(title:string,tag='')=>'<div class="section-head">'+title+(tag?'<small>'+esc(tag)+'</small>':'')+'</div>';
function render(){
  if(!s||(!part&&!net&&!start))return;
  const board=s,tab=part?'part':'net';
  let text='',detail='',name='',label='',meta='',calculatorHtml='',buttonsHere:string[]=[];
  let peer:End|undefined,route:Set<string>|undefined;
  const nearNets:Net[]=[];
  if(part){
    const a=readPart(board,part);
    name=part.ref;label=a.label;
    const model=part.model||part.value||'';
    const value=/^[RCLX]\d/i.test(part.ref)&&part.value&&part.value!==model?part.value:'';
    meta=[value||model,part.footprint,side(part),a.position].filter(Boolean).join(' · ');
    const chipsToShow=a.nets.filter(n=>n.kind!=='地'&&!n.name.startsWith('$')).slice(0,2);
    nearNets.push(...(chipsToShow.length?chipsToShow:a.nets.slice(0,2)));
    text='<div class="jw-local-role">'+heading('电路作用')+note(a.what)+'</div>'+heading('布局建议',board.stage(part))+
      '<h1>'+esc(a.where)+'</h1>'+(a.measure?'<p class="measure">'+esc(a.measure)+'</p>':'')+
      line('避让',a.avoid,'avoid')+line('走线',a.wire);
    detail=note(a.why)+(expert?note([...new Set([part.model,part.value,part.footprint].filter(Boolean))].join(' · '))+
      (a.path.length?note('按网络与位置推测的关联引脚')+a.path.map(note).join(''):''):'')+
      chips('全部网络',a.nets.map(netBtn));
    pick.value='p'+part.id;
    contacts(board,part.pads.map(pad=>board.pads.get(pad.id)!).sort(padOrder));
    if(native)buttonsHere.push(button('locate','定位元件'));
  }else{
    const padTip=start&&readPad(board,start,compareId);
    peer=padTip?.peer;route=padTip?.route?.segments;
    name=padTip?.head||net?.name||'';
    label=(net?signalLabel(net)+(snapped?' · 起线参考':'网络'):'无网络');
    if(start){
      meta=[start.pad.net||'未分配网络',padFace(start),readPart(board,start.part).label].join(' · ');
      if(native)buttonsHere.push(button('locate','定位焊盘'));
      buttonsHere.push(button('part','看 '+start.part.ref,start.part.id));
    }else if(net)meta=net.ends.length+' 个焊盘 · '+net.tracks.length+' 段走线 · '+net.vias.length+' 个过孔';
    if(net){
      const n=net,a=netTip(board,n),how=padTip||a;
      if(native)buttonsHere.push(button('highlight','切换网络高亮'));
      const link=start&&peer?'<div class="compare"><span>同网对照</span><b>'+esc(padLabel(start))+'</b><span>↔</span>'+pinButton(peer)+
        '<small>'+esc(padTip!.metric)+'</small></div>':'';
      text=heading('布线建议',start?net.name:'整网')+link+'<h1>'+esc(how.how)+'</h1>'+
        (padTip?.more?note(padTip.more):'')+line('布局',padTip?.placement||'')+line('避让',how.avoid,'avoid')+line('线宽',how.width);
      if(expert)text+=line('实测',lengthText(net),'measurement');
      if(!start){
        if(n.ends.length>1&&n.ends.length<=6)text+=chips('选焊盘',n.ends.map(pinButton));
        text+=chips('看元件',a.parts.slice(0,5).map(partBtn));
      }
      detail=(a.why?note(a.why):'')+
        (peer?note('直距按焊盘中心计算。可见走线只计可追踪的线段，多层板仅追踪同层路径，均不含孔深和铜面。未显示长度时请在 EDA 核对连通性。'):'')+
        (n.ends.length?note('连接 '+a.ends.slice(0,24).join('、')+(n.ends.length>24?' 等 '+n.ends.length+' 个焊盘':'')):note('未读到封装焊盘端点。'))+
        (a.parts.length>5?chips('相关元件',a.parts.slice(0,24).map(partBtn)):'');
      if(n.pair&&board.nets.has(n.pair))nearNets.push(board.nets.get(n.pair)!);
      if(expert&&n.kind==='供电')calculatorHtml=calculator();
      pick.value='n'+net.name;
      contacts(board,padTip?.others||n.ends,start,peer);
    }else if(start&&padTip){
      text=heading('布线建议')+'<h1>'+esc(padTip.how)+'</h1>';
      pick.value='p'+start.part.id;
      contacts(board,[]);
    }
  }
  if(expert)detail+=buttons(references(board,part,net).map(([label,url])=>button('doc',label,url)));
  panelRoot.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
  panelRoot.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.mode==='1')===expert)));
  el('object').innerHTML='<strong>'+esc(name)+'</strong><span>'+esc(label)+'</span>';
  el('meta').textContent=meta;
  el('meta').hidden=!meta;
  pick.title='切换元件或网络';
  el('info').innerHTML=text;
  if(pinView){
    panelRoot.getElementById('pad-reading')?.remove();
    const node=pinView(board.board,{id:part?.id??start?.part.id,pad:start?.pad.id,net:net?.name},
      pad=>manual({pad}),expert);
    if(node){node.id='pad-reading';el('info').before(node);}
  }
  el('actions').innerHTML=chips(part?'看网络':net?.kind==='晶振'?'另一振荡脚':'配对',nearNets.map(netBtn))+buttons(buttonsHere);
  reverse.hidden=!native||!start?.pad.net||!!start.part.standalone;
  if(start?.pad.net){
    reverse.textContent='回到原理图 · '+padLabel(start)+' / '+start.pad.net;
    const pad=start.pad.id,revision=token;
    reverse.onclick=()=>send({type:'reverse',pad,token:revision});
  }else reverse.onclick=null;
  el('more').innerHTML=details(expert?'接线与依据':part?'为什么这样放':'接线与说明',detail,expert)+calculatorHtml;
  const all=board.board.warnings.map(note).join('')+board.findings.map(issue).join('');
  el('tools').innerHTML=(expert?details('整板复核 · '+board.findings.length+' 条',all||note('请继续核对结构、间距和回流。')):group(board))+
    '<span>'+(native?'点元件看布局，点焊盘看布线':'离线点读 · 仅作布局布线参考')+'</span>'+
    (expert?button('report','导出复核单'):'')+(native?button('refresh','重新分析'):'');
  viewer?.mark({part,net,start,peer,route});
  refreshReview(board,part,net,start,compareId);
}
function save(){
  if(!s)return;
  if(native){send({type:'save',token});return;}
  const url=URL.createObjectURL(new Blob(['\uFEFF',report(s,baseline)],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='见微-PCB复核.txt';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
panelRoot.addEventListener('click',e=>{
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
    case 'pad':manual({pad:key},start?.pad.id);break;
    case 'compare':if(start)manual({pad:start.pad.id},key);break;
    case 'part':focus({id:key});break;
    case 'net':focus({net:key});break;
    case 'issue':{
      const f=s.findings[Number(key)];
      if(f)focus(f.part?{id:f.part}:{net:f.net});
      break;
    }
    case 'locate':
      if(start)send({type:'locate',token,target:{id:start.part.id,pad:start.pad.id,net:start.pad.net}});
      else if(part)send({type:'locate',token,target:{id:part.id}});
      break;
    case 'highlight':if(net)send({type:'highlight',token,target:{net:net.name}});break;
    case 'report':save();break;
    case 'doc':if(native)send({type:'doc',url:key});else window.open(key,'_blank','noopener,noreferrer');break;
  }
});
panelRoot.addEventListener('input',e=>{
  if(!(e.target instanceof HTMLInputElement)||!e.target.hasAttribute('data-calc'))return;
  const v=Array.from(panelRoot.querySelectorAll<HTMLInputElement>('[data-calc]'),a=>a.valueAsNumber);
  const result=voltageDrop(v[0],v[1],v[2],v[3],v[4]);
  el('result').textContent=result?'单段压降约 '+result.drop.toFixed(2)+' mV。按压降预算至少需 '+(Math.ceil(result.required*1000)/1000)+' mm，还需核对温升。':'请填写完整的正数。';
});
pick.onchange=()=>{
  send({type:'manual'});
  focus(pick.value.startsWith('p')?{id:pick.value.slice(1)}:{net:pick.value.slice(1)});
};
let opening=0;
function markExample(id:string){
  for(const b of document.querySelectorAll<HTMLButtonElement>('[data-board]'))b.setAttribute('aria-pressed',String(b.dataset.board===id));
}
file.onchange=async()=>{
  const serial=++opening;
  const f=file.files?.[0];file.value='';
  if(!f||native)return;
  try{
    if(f.size>48*1024*1024)throw Error('文件超过 48 MB。');
    const data=await f.text();
    if(serial!==opening)return;
    install(parseBoard(data,f.name.replace(/\.epcb2$/i,'')));
    markExample('');
  }catch(e){if(serial===opening)message(e instanceof Error?e.message:'无法打开板图。');}
};
if(native){
  const sub=eda.sys_MessageBus.subscribe(topic+'view',m=>accept(m));
  window.addEventListener('pagehide',()=>sub.cancel(),{once:true});
  if(panelRoot===document)send({type:'ready'});
}else if(sample){
  const examples:Record<string,Board>=JSON.parse(sample);
  viewer=new BoardView(manual);
  const show=(id:string)=>{opening++;install(examples[id]);markExample(id);};
  document.querySelectorAll<HTMLButtonElement>('[data-board]').forEach(b=>b.onclick=()=>show(b.dataset.board!));
  show('wired');
}
else unavailable('请打开带有封装的 .epcb2 文件。');
