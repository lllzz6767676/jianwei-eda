import type {CircuitIndex} from './circuit';
import type {Point} from './pin-reading';
import {boardAudit} from './lab-contacts';
import {saveHandoff} from './local-handoff';
import type {Audit} from './change-proof';
import {button,el,fold} from './proof-widget';
import {switchView} from './switch-view';
import {routeLabel} from './switch-path';
import type {CrossPacket} from './transfer-ai';
import {atlas,describePoint,conflict,keyOf,endpoints,stagePorts,distinct,type Port} from './functional-map';

const unique=<T>(xs:T[])=>[...new Set(xs)];
const refs=(ps:Port[])=>unique(ps.map(p=>p.ref)).slice(0,5).join('、');
const signals=(ps:Port[])=>unique(ps.map(p=>p.signal)).slice(0,6).join('、');
const domainOrder=['供电','控制','接口','执行','采样','指示'];
function board(ix:CircuitIndex,audit?:Audit){
 const d=atlas(ix);
 const rows=d.stages.map(s=>{
  const binding=stagePorts(ix,s),all=distinct([...binding.inputs,...binding.outputs,...binding.support]);
  const own=new Set(endpoints(s).map(p=>p.id));
  const external=(ps:Port[])=>ps.filter(p=>!own.has(p.id));
  return {s,all,binding,incoming:external(binding.inputs),loads:external(binding.outputs),bad:conflict(audit,all.map(p=>p.net))};
 });
 const valid=rows.filter(r=>!r.bad.length);
 // Group pins by device identity. The shared package is not a path through firmware.
 const hubs=Array.from(d.byPart,([id,ps])=>{
  const pins=ps.filter(p=>!d.power(p)&&!d.bad(p.net)&&!conflict(audit,[p.net]).length);
  const routes=valid.filter(x=>x.s.domain!=='供电'&&x.all.some(p=>p.id===id&&!d.power(p)));
  return {id,pins,routes,ref:ps[0].ref};
 }).filter(h=>h.pins.length>=3&&!d.notes.has(h.id)&&!ix.components.get(h.id)?.resistorSections)
   .sort((a,b)=>b.routes.length-a.routes.length||b.pins.length-a.pins.length);
 const lines:string[]=[];
 for(const {s} of valid.filter(x=>x.s.selector).slice(0,3)){
  const m=s.selector!;
  lines.push(m.commons.map(p=>routeLabel(m,p)).join('、')+' 经 '+s.label+' 切换，按 '+m.controls.map(p=>p.tag).join('、')+' 的同时电平判断。');
 }
 for(const {s} of valid.filter(x=>x.s.charge).slice(0,2))
  lines.push(s.inputs[0].signal+' 经 '+s.inputs[0].ref+' 给 '+s.outputs[0].signal+' 侧充电的条件需核实。'+s.about);
 for(const {s} of valid.filter(x=>x.s.bus).slice(0,3))
  lines.push(s.label+' 接至 '+s.bus!.remotes.map(id=>ix.components.get(id)!.ref).join('、')+'，核对 '+s.bus!.lanes.map(l=>l.role).join('、')+'。');
 const regulators=valid.filter(x=>x.s.regulator).sort((a,b)=>
  Number(a.s.inputs.some(p=>p.net===b.s.outputs[0].net))-Number(b.s.inputs.some(p=>p.net===a.s.outputs[0].net)));
 for(const x of regulators.slice(0,2))lines.push(x.s.inputs[0].signal+' 经 '+x.s.inputs[0].ref+' 到 '+signals(x.s.outputs)+(x.loads.length?'，同网接有 '+refs(x.loads):'')+'。');
 if(!regulators.length){
  const rails=valid.filter(x=>x.s.domain==='供电').map(x=>x.all[0].signal);
  if(rails.length)lines.push('先查 '+unique(rails).slice(0,5).join('、')+' 的供电来源与电平。');
 }
 const hub=hubs[0];
 if(hub){
  const ports=hub.routes.filter(x=>['接口','控制'].includes(x.s.domain)).flatMap(x=>x.s.inputs.filter(p=>p.id===hub.id));
  lines.push(hub.ref+(ports.length?' 同时接到 '+signals(ports):' 有 '+hub.pins.length+' 个可追踪的非电源脚')+'。');
 }
 const channels=valid.filter(x=>x.s.channel);
 if(channels.length){
  const downstream=channels.flatMap(x=>x.loads.filter(p=>/^(G|GATE)$/i.test(p.name)));
  lines.push(refs(channels.flatMap(x=>x.incoming))+' 经 '+refs(channels.flatMap(x=>x.s.inputs))+' 的 '+
   unique(channels.map(x=>x.s.channel)).join('、')+' 相驱动支路'+(downstream.length?' 接至 '+refs(downstream)+' 等栅极':'，负载待核')+'。');
 }
 for(const x of valid.filter(x=>x.s.sheet||!channels.length&&x.s.domain==='执行').slice(0,3)){
  lines.push((x.incoming.length?refs(x.incoming)+' 接入 ':'')+x.s.label+(x.loads.length?'，输出侧接到 '+refs(x.loads):'，负载需核实')+'。');
 }
 const dividers=valid.filter(x=>x.s.domain==='采样'&&x.s.outputs.length);
 if(dividers.length)lines.push('分压中点 '+signals(dividers.flatMap(x=>x.s.outputs))+' 要带入实际负载复算。');
 const stars=d.sampling.filter(m=>!conflict(audit,m.deps).length);
 for(const m of stars)lines.push(m.rows.map(r=>r.mid.name).join('、')+' 经电阻共接 '+d.net(m.id).name+'，各路采样会相互影响。');
 return {rows,hubs,lines,stars};
}
export function guideUI(ix:CircuitIndex,at:Point,opts:{expert:boolean;visit:(p:Point)=>void;audit?:Audit;compact?:boolean;expanded?:boolean;handoff?:boolean;focused?:boolean;physical?:import('../pcb/src/model').Board;review?:(p:CrossPacket)=>HTMLElement}){
 const audit=opts.audit??boardAudit(ix),d=atlas(ix),card=describePoint(ix,at,audit);
 const root=el('div','','fm'),p=d.byKey.get(keyOf(at));
 const jump=(x:Port,signal=false)=>{
  const b=button(x.tag+(signal?' · '+x.signal:''),()=>opts.visit({id:x.id,pin:x.pin,net:x.net}));
  b.title=x.tag+' · '+x.name+' / '+x.signal;b.dataset.pin=x.tag;
  if(keyOf(at)===keyOf(x)&&at.net===x.net)b.setAttribute('aria-current','true');
  return b;
 };
 const group=(title:string,ports:Port[],signal=false)=>{
  const row=el('div','','fm-row');
  if(ports.length){
   row.append(el('span',title),...ports.slice(0,8).map(x=>jump(x,signal)));
   if(ports.length>8){
    const more=fold('另 '+(ports.length-8)+' 脚');more.append(...ports.slice(8).map(x=>jump(x,signal)));row.append(more);
   }
  }
  return row;
 };
 if(!opts.compact){
  const top=el('div','',card.blocked?'fm-tip fm-stop':'fm-tip');
  top.append(el('strong',(p?.tag||ix.components.get(at.id)?.ref+'.'+at.pin)+'　'+card.title));
  top.append(el('p',opts.expert?card.detail:card.intro));
  if(!opts.expert||!card.detail.includes(card.next))top.append(el('small','复核　'+card.next));
  if(!card.blocked&&!card.selector&&card.steps.length>1||card.wiringOnly&&card.steps.length)
   top.append(group('接着看',card.steps.filter(x=>keyOf(x)!==keyOf(at)).slice(0,6)));
  if(card.sheet){
   const doc=el('a',card.sheet.document+' ↗');doc.href=card.sheet.url;doc.target='_blank';doc.rel='noopener noreferrer';top.append(doc);
  }
  root.append(top);
  if(card.selector&&!card.blocked)root.append(switchView(card.selector,t=>jump(t),opts.review));
 }
 if(opts.focused)return root;
 const map=fold('整板工作路径',!!opts.expanded&&!opts.compact);
 map.className='fm-map';
 const {rows,hubs,lines,stars}=board(ix,audit);
 const ready=rows.filter(r=>!r.bad.length);
 map.firstElementChild!.textContent+='　'+(ready.length+stars.length)+' 项'+(ready.length<rows.length?' · '+(rows.length-ready.length)+' 项待核':'');
 const story=el('div','','fm-story');
 for(const text of lines.length?lines:['还无法确立功能方向。可以从同网端点逐个核查。'])story.append(el('p',text));
 map.append(story);
 const list=el('div','','fm-list'),tabs=el('div','','fm-tabs');
 const here=(r:typeof rows[number])=>r.all.some(x=>x.net===at.net&&(!d.power(x)||x.id===at.id));
 const item=(r:typeof rows[number])=>{
  const {s,binding}=r;
  const part=el('section','','fm-block');
  part.append(el('b',s.domain+'　'+s.label));
  if(r.bad.length){part.append(el('p','暂停解释 · '+r.bad.join('、'),'fm-stop'));return part;}
  if(s.selector){
   part.append(group('控制位',s.inputs),group('公共端',s.selector.commons,true));
   for(const r of s.selector.rows)part.append(el('small',r.bits+'　'+(r.excluded||r.links.map(([p,t])=>routeLabel(s.selector!,p)+' ↔ '+routeLabel(s.selector!,t)).join('，')||'片内高阻')));
  }else if(s.bus){
   for(const l of s.bus.lanes)part.append(group(l.role+' · '+l.pin.signal,[l.pin,...l.peers]));
  }else if(s.charge){
   part.append(group('供电',s.inputs.slice(0,1),true),group('设定',distinct([s.charge.prog,...s.support])),group('电池端',binding.outputs,true));
  }else if(s.sheet||s.regulator||s.domain==='执行'){
   for(const [title,ps] of [['输入',s.inputs],['输出',s.outputs]] as const){
    for(const x of ps){
     const paths=d.power(x)&&!(s.regulator&&s.outputs.includes(x))?[]:d.trace(x).paths;
     const linked=distinct([x,...paths.flatMap(t=>t.ports.slice(1))]);
     part.append(group(title+' · '+x.signal,linked));
     if(paths.some(t=>t.via.length))part.append(el('small','沿途串联　'+unique(paths.flatMap(t=>t.via)).join('、')+'，需核对通断和阻值。'));
    }
   }
   part.append(group('条件',binding.support,true));
  }else if(s.domain==='供电'){
   part.append(group('接口',s.inputs),group('器件',s.outputs));
  }else if(s.outputs.length){
   part.append(group('参考端',s.inputs,true),group('中点',distinct([...s.support,...binding.outputs])));
  }else part.append(group('沿线',binding.inputs,true));
  part.append(el('small',s.check));
  return part;
 };
 const sections=['当前路径',...domainOrder.filter(k=>rows.some(r=>r.s.domain===k)||k==='采样'&&stars.length),...hubs.length?['按器件']:[]];
 function show(k:string){
  for(const t of tabs.children)t.setAttribute('aria-pressed',String(t.textContent===k));
  list.replaceChildren();
  if(k==='按器件'){
   for(const hub of hubs)list.append(group(hub.ref,hub.pins,true));
  }else{
   const local=k==='当前路径';
   const selected=rows.filter(x=>local?here(x):x.s.domain===k).sort((a,b)=>Number(here(b))-Number(here(a)));
   for(const m of stars)if(k==='采样'||local&&m.deps.includes(at.net)&&at.net!==m.ground){
    list.append(el('b','采样　公共点 '+d.net(m.id).name));
    for(const r of m.rows){
     const ps=(d.byNet.get(r.mid.id)??[]);
     list.append(group(r.signal.to.net.name+' → '+r.mid.name,ps));
    }
    list.append(el('small','点击支路电阻，预演改值或整件不装，比较各测点。'));
   }
   if(!selected.length&&!list.childElementCount){
    if(p&&!card.blocked)list.append(group('同网',d.byNet.get(p.net)??[]));
    list.append(el('small','缺少跨器件功能关系的证据。可切到其他分组继续追读。'));
   }
   for(const r of selected)list.append(item(r));
  }
 }
 for(const k of sections)tabs.append(button(k,()=>show(k)));
 map.append(tabs,list,el('small','每行按原图端点追读。芯片内部关系按脚表或脚名推断，未验证固件、装配和实测电平。'));
 show('当前路径');
 if(opts.handoff){
  const h=fold('带到离线页');
  h.append(el('small','文件含整板网络、位号和参数或 PCB 几何，保存在本机。原理图侧与 PCB 侧分别导出同版文件，在离线页一起打开。仅导入图纸也可点读。'),
   button('保存'+(opts.physical?' PCB ':'原理图')+'点读数据',()=>saveHandoff(ix,at,opts.physical)));
  map.append(h);
 }
 root.append(map);return root;
}

