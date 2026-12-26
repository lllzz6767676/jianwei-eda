import type {CircuitIndex} from './circuit';
import {graph,type Point} from './pin-reading';
import {netLabel,resistText,rail} from './rewire-graph';
import {prove,pointName,type Plan,type Audit,type ProofResult} from './change-proof';
import {discover} from './transfer-network';
import {boardAudit} from './lab-contacts';
import {kind} from './explanations';
import {diagnosticPacket,type CrossPacket} from './transfer-ai';
import {riseBudget,type RiseInput} from './pull-rise';
import {atlas,distinct,type Port} from './functional-map';

export function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',className=''){
 const e=document.createElement(tag);e.textContent=text;e.className=className;return e;
}
export function button(title:string,action:()=>void,cls=''){
 const b=el('button',title,cls);b.type='button';b.onclick=action;return b;
}
export function fold(text:string,open=false){
 const d=el('details');d.open=open;d.append(el('summary',text));return d;
}
export function pointFor(ix:CircuitIndex,ref:string,pin:string){
 const hits=[...ix.components.values()].filter(p=>p.ref===ref);
 if(hits.length!==1)throw Error('位号 '+ref+' 缺失或重名，请重新选脚。');
 const id=hits[0].id;
 const nets=ix.netsFor(id).filter(n=>n.endpoints.some(e=>e.componentId===id&&e.pin===pin));
 if(nets.length!==1)throw Error('脚号 '+ref+'.'+pin+' 缺失或重复。');
 return {id,pin,net:nets[0].id};
}
export function parseQuestion(ix:CircuitIndex,text:string):Plan{
 const match=/^(?:请)?把\s*([-\w$]+)\s*的?第?\s*([-\w$]+)\s*脚\s*从\s*([^\s，,]+?)\s*(?:改到|改接到|移到|接到)\s*([^\s，,？?。]+)\s*(?:[，,]\s*原来的上拉还在吗)?[？?。]?$/.exec(text.trim());
 if(!match)throw Error('仅支持一次明确的换网。请用「把 位号 的第 脚号 脚从 原网 改到 新网」，或用下方表单。');
 const [,ref,pin,from,to]=match,at=pointFor(ix,ref,pin);
 const find=(name:string)=>{
  const ns=[...ix.nets.values()].filter(n=>n.name===name);
  if(ns.length!==1)throw Error(name+' 缺失或有同名网，请在表单按范围选择。');
  return ns[0].id;
 };
 if(at.net!==find(from))throw Error('问题中的原网与当前选脚不符，请核对原始连接。');
 return {at,change:{type:'move',net:find(to)}};
}
export type ProofState={plan?:Plan;applied?:string;open?:boolean;focus?:string;rise?:RiseInput;riseOpen?:boolean;starInput?:string};
export type ProofOptions={expert:boolean;board?:boolean;audit?:Audit;state:ProofState;source?:unknown;
 dc?:(next?:CircuitIndex)=>void;
 inspect?:(p:Point)=>void;update?:(p:Plan|undefined)=>void;review?:(packet:CrossPacket)=>HTMLElement};
function controls(ix:CircuitIndex,at:Point,initial:Plan|undefined,run:(p:Plan)=>void){
 const form=el('form','','pf-form'),row=el('div','','pf-row');
 const mode=el('select'),dest=el('select'),value=el('input'),input=el('input'),res=el('select');
 const label=(s:string,e:HTMLElement)=>{const l=el('label',s);l.append(e);return l;};
 const m=discover(graph(ix),at),part=ix.components.get(at.id)!;
 const rs=m?.links.filter(e=>e.kind==='R')??[];
 mode.add(new Option('单脚换网','move'));
 if(rs.length||kind(part)==='resistor'&&!part.resistorSections)mode.add(new Option('改阻值','value'));
 mode.add(new Option('整件不装','omit'));
 mode.value=initial?.change.type??'move';
 const current=ix.nets.get(at.net)!;
 const defaults=el('option','请选择目标网络');defaults.value='';dest.append(defaults);
 for(const n of ix.nets.values())if(n.id!==at.net&&n.endpoints.length)dest.add(new Option(netLabel(ix,n),n.id));
 if(initial?.change.type==='move')dest.value=initial.change.net;
 for(const r of rs)res.add(new Option(r.ref+' · '+resistText(r.value),r.ref));
 if(rs.length)res.value=initial?.resistor??rs.find(r=>r.ref===part.ref)?.ref??rs[0].ref;
 value.placeholder='如 22k';value.maxLength=36;
 if(initial?.change.type==='value')value.value=initial.change.ohms;
 input.type='number';input.step='any';input.min='.001';input.max='1000';input.value=String(initial?.input??1);
 const load=el('input'),limit=el('input');
 for(const f of [load,limit]){f.type='number';f.step='any';f.min='0.000001';f.max='1000000000000';}
 load.placeholder='高阻';limit.placeholder='不比较';
 load.value=String(initial?.load??'');limit.value=String(initial?.limit??'');
 const loadRow=label('对地负载 / Ω',load),limitRow=label('测点上限 / V',limit);
 const target=label('目标网络',dest),ohms=label('新阻值',value),volts=label('测试激励 / V',input),pick=label('支路电阻',res);
 const desc=el('small');
 function sync(){
  const v=mode.value==='value';
  target.hidden=mode.value!=='move';ohms.hidden=!v;volts.hidden=pick.hidden=!v||!rs.length;
  loadRow.hidden=limitRow.hidden=load.disabled=limit.disabled=input.disabled=volts.hidden;
  desc.textContent=v&&rs.length?'仅作局部试验。固定 '+ix.nets.get(m!.drive)!.name+' 为设定值，'+(m!.returns.map(id=>ix.nets.get(id)!.name).join('、')||'外部参考')+' 为 0 V，其余外部端口高阻。':
    mode.value==='omit'?'按整个封装不装。原焊盘和铜线保留，不推算采购量。':'原网 '+netLabel(ix,current)+' · 只在副本中应用一项改动。';
 }
 mode.onchange=sync;sync();
 const submit=el('button','预演改动','pf-primary');submit.type='submit';
 row.append(label('改动类型',mode),target,pick,ohms,volts,loadRow,limitRow,submit);
 form.append(row,desc);
 form.onsubmit=e=>{
  e.preventDefault();
  run(mode.value==='value'?{at,change:{type:'value',ohms:value.value},...(rs.length?{input:Number(input.value),resistor:res.value,
   ...load.value?{load:load.valueAsNumber}:{},...limit.value?{limit:limit.valueAsNumber}:{}}:{})}:
    mode.value==='move'?{at,change:{type:'move',net:dest.value}}:{at,change:{type:'omit'}});
 };
 return form;
}
const rounded=(n:number)=>String(Number(n.toPrecision(6)));
function riseTarget(p:ProofResult,active?:string){
 if(p.status!=='ready'||p.plan.change.type!=='move')return;
 const check=active?p.checks.find(c=>c.key===active):undefined;
 const side=(check&&check.state==='flip'?check.sides:p.sides)[1];
 if(side?.afterEq?.kind==='up'&&!side.risk)return {signal:side.name,local:side.afterEq.ohms};
}
function riseForm(target:{signal:string;local:number},state:ProofState){
 const item=fold('测一下 · '+target.signal+' 多大电容会超时？',state.riseOpen);
 item.className='pf-rise';
 item.ontoggle=()=>{if(item.isConnected)state.riseOpen=item.open;};
 item.append(el('small','限单电源、开漏释放和集中电容模型。外接上拉须同源，确认没有才填 0。留空不作时序判断。'));
 const row=el('div','','pf-row'),out=el('p');
 out.setAttribute('role','status');
 const v=state.rise??={pf:'',ns:'',external:''};
 function update(){
  if(!v.pf.trim()||!v.ns.trim()||!v.external.trim()){out.textContent='待确认总电容、30% 至 70% 上升时间上限和外接上拉。';return;}
  try{
   const r=riseBudget(target.local,v);
   out.textContent=target.signal+' · '+resistText(r.r)+'，计算上升时间 '+rounded(r.time)+' ns，'+(r.meets?'未超出':'超出')+
    '设定上限。总电容临界值 '+rounded(r.limit)+' pF。还需复查灌电流与低电平。';
  }catch(e){out.textContent=e instanceof Error?e.message:'请检查单位';}
 }
 for(const [k,title] of [['pf','总电容 / pF'],['ns','上限 / ns'],['external','外接上拉 / Ω']] as const){
  const l=el('label',title),field=el('input');
  field.inputMode='decimal';field.value=v[k];field.maxLength=24;
  field.oninput=()=>{v[k]=field.value;update();};l.append(field);row.append(l);
 }
 update();item.append(row,out,el('small','t = ln(7/3) × R × C。只检查这一条边沿，不判定总线可用性。'));return item;
}
export function evidence(ix:CircuitIndex,p:ProofResult,active:string|undefined,source:unknown,audit?:Audit,rise?:RiseInput,starInput?:string){
 const nets=[...new Set([...p.deps,...p.status==='ready'?p.impact.dependencies:[]])].map(id=>{
  const n=ix.nets.get(id)!;
  const pcb=audit?.results.get(id);
  return {id,name:n.name,pcb,pads:audit?.contacts.filter(t=>t[2]===pcb?.name),endpoints:n.endpoints.map(e=>{
   const c=ix.components.get(e.componentId);
   return {ref:c?.ref,pin:e.pin,pinName:e.pinName,value:c?.value,footprint:c?.footprint,model:c?.model,excluded:c?.excluded};
  })};
 });
 const target=riseTarget(p,active);
 let timing;
 if(target&&rise?.pf&&rise.ns&&rise.external){
  try{timing={input:rise,...target,...riseBudget(target.local,rise)};}catch{/* Incomplete estimates are not evidence. */}
 }
 const selectedInput=p.status==='ready'&&p.star&&!active&&starInput&&p.star.inputs.includes(starInput)?starInput:undefined;
 return {format:'jianwei-change-1',source,nets,active,prediction:p,timing,selectedInput};
}
function save(data:unknown){
 const a=el('a');a.download='jianwei-proof.json';
 a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
export function proofPanel(ix:CircuitIndex,at:Point,opts:ProofOptions){
 const root=el('section','','pf'),state=opts.state;
 const identity=JSON.stringify([at.id,at.pin,at.net]);
 if(state.focus&&state.focus!==identity){state.plan=undefined;state.applied=undefined;state.rise=undefined;state.starInput=undefined;}
 state.focus=identity;
 const audit=opts.audit??boardAudit(ix);
 const label=pointName(ix,at),wire=netLabel(ix,ix.nets.get(at.net)!);
 function run(p?:Plan){
  state.plan=p;state.applied=undefined;state.rise=undefined;state.starInput=undefined;
  if(opts.update)opts.update(p);else draw();
 }
 function draw(){
  const plan=state.plan;
  const form=fold(plan?'调整预演 · '+label:'从 '+label+' 开始预演',!plan);
  form.append(controls(ix,at,plan,run));
  root.replaceChildren(form);
  if(!plan){
   if(opts.dc)root.append(button('直流求解',()=>opts.dc?.(),'jr-secondary'));
   return;
  }
  const back=button('恢复原图',()=>run());
  const title=el('div','','pf-top'),msg=el('div','','pf-body');
  form.addEventListener('input',()=>{
   state.plan=undefined;state.applied=undefined;
   title.replaceChildren(el('b',label+'　'+wire),back);
   msg.replaceChildren(el('p','条件已编辑，重新预演后查看判断。','pf-notice'));
  });
  msg.setAttribute('aria-live','polite');
  const c=plan.change;
  title.append(el('b',c.type==='move'?label+'　'+wire+' → '+(ix.nets.has(c.net)?netLabel(ix,ix.nets.get(c.net)!):'未选目标'):
    c.type==='value'?(plan.resistor||label)+' → '+c.ohms:label+' 所在封装不装'),back);
  root.prepend(title,msg);
  let p:ProofResult,next:CircuitIndex|undefined;
  try{p=prove(ix,plan,audit,n=>{next=n;});}
  catch(e){form.open=true;msg.append(el('p',e instanceof Error?e.message:'条件无效','pf-error'));return;}
  if(p.status==='blocked'){
   msg.append(el('strong','已撤回判断 · 相关网络有冲突','pf-error'),...p.faults.map(f=>el('p',f)),
    el('p','对照位号、脚号和图板版本，补齐原板后重新求解。未冲突的网络仍可点读。'));return;
  }
  const flips=p.checks.filter(x=>x.state!=='unknown').filter(x=>x.state==='flip');
  const active=flips.find(x=>x.key===state.applied),current=active||p;
  const why=el('div','','pf-notice');
  const status=el('small',active?'已验证的单项反例 · 其余条件不变':'预演结果 · '+(c.type==='omit'?'仅移除所选封装':'所列支路按在装处理')+
    (p.conditions.length?'，假设相关触点闭合':''));
  const verdict=el('strong',current.headline,'pf-verdict');
  if(active){
   why.append(el('s','原判断　'+p.headline),el('b',active.label),el('span',active.why));
  }
  const fixture=p.fixture,info=el('small',fixture?
   '测试条件　'+fixture.drive+' = '+fixture.input+' V，'+(fixture.low.join('、')||'外部参考')+' = 0 V，'+
   (fixture.load?'两次均在测点对地接 '+resistText(fixture.load)+'，':'')+'其余端口高阻，电容稳态开路。':
   '只计所列本地支路。核对供电、实装、板外上拉、芯片配置、总线电容和时序后再判整机。');
  msg.append(status,verdict,info);
  if(opts.dc&&next&&!active)msg.append(button('直流求解 · 对比改动前后',()=>opts.dc?.(next),'jr-secondary'));
  if(active)msg.append(why);
  const row=el('div','','pf-row');
  const selected=active||flips[0];
  const apply=(key?:string)=>{state.applied=key;draw();};
  if(selected){
   row.append(button(active?'恢复预演条件':'试一项 · '+selected.label,()=>apply(active?undefined:selected.key),'pf-primary'));
   const check=el('div','','pf-check');
   check.append(row,el('span',selected.verify));
   msg.append(check);
  }else if(p.impact.charges.length)msg.append(el('p','仅比较恒流设定。预充、恒压和热调节会改变实际电流。'));
  else msg.append(el('p','已检查 '+p.checks.length+' 个相关单项，未找到可证明改变该判断的条件。'));
  const detail=el('div','','pf-detail');detail.hidden=true;
  function locate(id:string,pin:string){
   const comp=ix.components.get(id)!;
   const q=pointFor(ix,comp.ref,pin);
   detail.hidden=false;
   const text=comp.ref+'.'+pin+' · '+ix.nets.get(q.net)!.name+' · '+[comp.value,comp.model,comp.footprint,comp.excluded].filter(Boolean).join(' / ');
   detail.replaceChildren(el('b','图纸原值'),el('div',text));
   if(opts.inspect)opts.inspect(q);
  }
  const fact=el('div','','pf-line');
  fact.append(el('b','原连接'),button(label+' · '+wire,()=>locate(at.id,at.pin)),
    el('span',opts.board||audit?'PCB 仍在 '+(audit?.results.get(at.net)?.name||wire)+'，未重新布线。':'仅有图纸，PCB 待核对。'));
  msg.append(fact,detail);
  const lanes=el('div','','pf-lanes');
  const used=new Set<string>();
  for(const [name,key] of [['失去','lost'],['新增','added'],['对照','kept']] as const){
   for(const s of current.sides)for(const path of s[key]){
    const id=key+path.key;
    if(used.has(id)||used.size>=9)continue;
    used.add(id);
    const line=el('div','','pf-line '+key);
    line.append(el('b',c.type==='value'&&key!=='kept'?key==='lost'?'改前':'改后':name),el('span',s.name));
    for(const [i,edge] of path.parts.entries()){
     const [part,a,b]=JSON.parse(edge) as string[];
     const n=ix.nets.get(i?path.nets[i-1]:s.id)!;
     const start=n.endpoints.some(e=>e.componentId===part&&e.pin===a)?a:b;
     const end=start===a?b:a;
     const ref=ix.components.get(part)!.ref;
     line.append(button(ref+'.'+start+'–'+end,()=>locate(part,start)),el('span','→ '+netLabel(ix,ix.nets.get(path.nets[i])!)));
    }
    if(path.value&&['up','down'].includes(path.kind))line.append(el('em',resistText(path.value)));
    lanes.append(line);
   }
  }
  msg.append(lanes);
  const rise=riseTarget(p,active?.key);
  if(rise)msg.append(riseForm(rise,state));
  const ports=(name:string,ps:Port[])=>{
   const line=el('div','','pf-line');
   line.append(el('b',name));
   for(const x of distinct(ps).slice(0,10))line.append(button(x.tag,()=>locate(x.id,x.pin)));
   if(ps.length>10)line.append(el('small','等 '+ps.length+' 脚，详见记录'));
   return line;
  };
  if(!active&&p.star){
   const star=p.star;
   const panel=el('div','','pf-measures pf-sense'),selector=el('select'),readings=el('div');
   selector.setAttribute('aria-label','单独加 1 V 的输入');
   panel.append(el('b','多路采样　单独加 1 V 的输入　'),selector,
    el('small','其余输入和 '+star.ground+' 固定为 0 V。仅计算所列电阻，其他端口按高阻，忽略开关瞬态。'),readings);
   for(const [i,c] of star.columns.entries())selector.add(new Option(c.name,String(i)));
   if(state.starInput)selector.selectedIndex=Math.max(0,star.inputs.indexOf(state.starInput));
   const updateColumn=()=>{
    const {before:a,after:b,name}=star.columns[selector.selectedIndex];
    state.starInput=star.inputs[selector.selectedIndex];
    verdict.textContent=label+' · '+name+' 单独加 1 V 时，公共点 '+star.probes[0].name+' 从 '+
      rounded(a.volts[0]*1000)+' 变为 '+rounded(b.volts[0]*1000)+' mV';
    readings.replaceChildren();
    for(const [i,probe] of star.probes.entries()){
     const t=el('div','','pf-line');
     const pins=(atlas(ix).byNet.get(probe.id)??[]).filter(t=>!star.resistors.some(r=>r.id===t.id));
     const diff=(b.volts[i]-b.volts[0])-(a.volts[i]-a.volts[0]);
     t.append(el('b',probe.name+'　'+rounded(a.volts[i]*1000)+' → '+rounded(b.volts[i]*1000)+' mV'),
      ...pins.slice(0,3).map(x=>button(x.tag,()=>locate(x.id,x.pin))));
     if(i)t.append(el('small','相对公共点变化 '+rounded(1000*diff)+' mV'));
     readings.append(t);
    }
    readings.append(el('p','电阻总耗散　'+rounded(a.watts*1000)+' → '+rounded(b.watts*1000)+' mW'));
   };
   selector.onchange=updateColumn;updateColumn();
   panel.append(el('small','记录包含所有输入的独立试验，不能据此判断实板相位、换相时刻或保护是否动作。'));
   msg.append(panel);
  }
  if(!active){
   const x=p.impact,zone=el('div','','pf-impact');
   zone.append(el('b','改动会传到哪里'));
   for(const sw of x.switches){
    zone.append(el('p',sw.label+'　按 '+sw.order.join('、')+' 顺序，在相同电平下比较。'));
    for(const delta of sw.changes)zone.append(el('p',delta,'pf-switch'));
    if(!sw.changes.length)zone.append(el('small','开关公共端可达的外接脚集合未变。电平与负载仍需复核。'));
   }
   for(const q of x.charges)zone.append(el('p',q.title+' → 电池端 '+q.output+' / '+q.wire+'。'+q.condition));
   for(const t of [...x.direct].sort((a,b)=>Number(!!rail(ix.nets.get(a.id)!))-Number(!!rail(ix.nets.get(b.id)!)))){
    const diff=[...t.lost.map(q=>'移出 '+q.tag),...t.added.map(q=>'接入 '+q.tag)].join('、');
    const row=ports(t.name+' · '+(diff||'接线保留')+(t.others.length?'　同网':'　无其他在装脚'),t.others);
    if(t.others.length>8&&rail(ix.nets.get(t.id)!)){
     const more=fold(t.name+' · '+(diff||'接线保留')+' · 同网另有 '+t.others.length+' 脚');
     more.append(el('small','共用电源或参考地不能证明各支路的信号都会变化。'),row);
     zone.append(more);
    }else zone.append(row);
   }
   for(const text of [...x.warnings,...x.risk,...x.limits])zone.append(el('p',text,'pf-error'));
   for(const h of x.affected){
    const step=el('div','','pf-stage');
    step.append(el('b',h.stage+' · '+(h.before&&h.after?'改前与改后':h.before?'原路径':'新增路径')),
      el('p',h.reason+'。'));
    const drawSide=(side:typeof h.before,name:string)=>{
     if(!side)return;
     step.append(ports(name+(side.level?'第 '+(side.level+1)+' 级':'涉及'),side.ports));
     if(side.downstream.length)step.append(ports('需复核',side.downstream));
    };
    if(JSON.stringify(h.before)===JSON.stringify(h.after))drawSide(h.before,'');
    else{drawSide(h.before,'改前 · ');drawSide(h.after,'改后 · ');}
    step.append(el('small',h.check));zone.append(step);
   }
   if(x.controls.length)zone.append(el('p','对照　'+x.controls.join('、')+' 的所查接线没变。'));
   zone.append(el('small',x.affected.length||p.star?'跨器件部分是复核建议。共用电源、固件状态和负载可能另有影响。':
    '没有可确认的跨模块关系。仍需检查负载、供电与器件状态。'));
   if(selected&&!opts.expert){
    const spread=fold('跨模块复核 · '+x.affected.length+' 项'+(x.warnings.length||x.risk.length?' · 有异常':''));
    spread.open=!!(x.warnings.length||x.risk.length);
    spread.append(zone);msg.append(spread);
   }else msg.append(zone);
  }
  if(fixture&&current.volts){
   const {a,b}=current.volts,d=atlas(ix);
   const metrics=el('div','','pf-measures');
   const range=(x:number,y:number,unit:string,scale=1)=>rounded(x*scale)+' → '+rounded(y*scale)+' '+unit;
   if(fixture.limit!==undefined){
    const verdict=(v:boolean|undefined)=>v?'超出':'未超出';
    metrics.append(el('strong','自定上限 '+fixture.limit+' V　'+verdict(a.over)+' → '+verdict(b.over),b.over?'pf-error':''));
   }
   metrics.append(el('p','测试源电流　'+range(a.amps,b.amps,'μA',1e6)));
   for(const n of a.nodes){
    const to=b.nodes.find(x=>x.id===n.id);if(!to||!ix.nets.has(n.id))continue;
    const probes=(d.byNet.get(n.id)||[]).filter(p=>!fixture.links.some(l=>l.ref===p.ref));
    if(n.id===at.net||Math.abs(n.volts-to.volts)>1e-10)metrics.append(ports(netLabel(ix,d.net(n.id))+'　'+range(n.volts,to.volts,'V'),probes));
   }
   for(const [i,r] of a.resistors.entries()){
    const z=b.resistors[i];
    metrics.append(el('p',r.ref+'　'+range(Math.abs(r.amps),Math.abs(z.amps),'μA',1e6)+'　·　'+range(r.watts,z.watts,'mW',1e3)));
   }
   if(a.loadWatts!==undefined&&b.loadWatts!==undefined)metrics.append(el('p','测试负载　'+range(a.loadWatts,b.loadWatts,'mW',1e3)));
   metrics.append(el('small','支路电流取绝对值。只比较本次设定，器件额定值与实测待核。'));
   msg.append(metrics);
  }
  if(c.type==='omit')msg.append(el('p','只预演整封装不装。另查替代支路、共用通道、库存、采购批量、阶梯价与报价日期。'));
  const more=fold('假设与复算 · 检查了 '+p.checks.length+' 项',opts.expert);
  if(p.conditions.length)more.append(el('p','基线闭合　'+p.conditions.join('、')+'。三脚焊桥以 2 脚为候选公共端，请查封装和铜桥。'));
  if(fixture&&current.volts){
   const {a,b}=current.volts;
   more.append(el('p',fixture.ref+'　'+resistText(fixture.from)+' → '+resistText(fixture.to)+'。测试源电流 '+rounded(a.amps*1e6)+' → '+rounded(b.amps*1e6)+' μA。不可直接推断器件工作点。'));
   if(!active)more.append(el('p','电流改变　'+(fixture.affected.join('、')||'未检出')+'。高阻测点补偿定理残差 '+rounded(fixture.residual)+' V。'));
  }
  for(const s of current.sides)if(s.afterEq){
   const e=s.afterEq;
   more.append(el('p',s.name+' → '+e.rail+' · '+e.count+' 路，1 / Σ(1/R) = '+resistText(e.ohms)+'，仅按独立同源支路与理想导线。'));
  }
  for(const x of p.checks)more.append(x.state==='flip'?button(x.label+' · '+x.headline,()=>apply(x.key)):
    el('p',x.label+' · '+(x.state==='unknown'?'无法判定':'保持')+'。'+x.why));
  more.append(el('small','最多检查 12 项焊桥与独立电阻。板外偏置未知会限制整机判断，不能据此证明本地路径反转。'));
  for(const text of p.related)more.append(el('p',text));
  for(const text of p.alerts){
   if(text==='多参考端，不能直接并联'&&(fixture||active))continue;
   msg.append(el('p',text,'pf-error'));
  }
  msg.append(more);
  if(opts.review&&!active&&flips.length){
   const packet=diagnosticPacket(p);
   if(packet)msg.append(opts.review(packet));
  }
  msg.append(button('导出复核记录 ↓',()=>save(evidence(ix,p,active?.key,opts.source,audit,state.rise,state.starInput)),'pf-export'));
 }
 draw();return root;
}
export function proofWidget(ix:CircuitIndex,at:Point,opts:ProofOptions){
 const box=fold('改线与反例 · 一次改一项',!!opts.state.open);
 box.className='jp-proof-panel';
 box.ontoggle=()=>{if(box.isConnected)opts.state.open=box.open;};
 const content=el('div'),msg=el('small'),file=el('input');
 file.type='file';file.accept='.json';file.setAttribute('aria-label','重验本脚记录');file.style.maxWidth='100%';
 const load=fold('重验本脚记录 · 同一图板与选区');
 load.append(el('small','记录含局部位号、引脚、设备参数和网络。请先核对共享范围。'),file,msg);
 file.onchange=async()=>{
  const f=file.files?.[0];if(!f)return;
  file.disabled=true;
  const previous=content.firstChild;
  try{
   if(f.size>5e6)throw Error('记录过大。');
   const rec=JSON.parse(await f.text()),plan:Plan=rec.prediction.plan;
   if(!box.isConnected||content.firstChild!==previous)return;
   if(plan.at.id!==at.id||plan.at.net!==at.net||plan.at.pin!==at.pin)throw Error('选区与原记录不同。');
   const audit=boardAudit(ix),proof=prove(ix,plan,audit);
   if(proof.status!=='ready'||rec.active&&!proof.checks.some(c=>c.key===rec.active&&c.state==='flip')||
      JSON.stringify(rec)!==JSON.stringify(evidence(ix,proof,rec.active,opts.source,audit,rec.timing?.input,rec.selectedInput)))
    throw Error('图板、装配或推演结果不同。请重选原板和原始图纸。');
   opts.state.plan=plan;opts.state.applied=rec.active;opts.state.starInput=rec.selectedInput;
   opts.state.rise=rec.timing?.input;opts.state.riseOpen=!!rec.timing;
   content.replaceChildren(proofPanel(ix,at,opts));msg.textContent='原始端点与重算结果一致。';
  }catch(e){msg.textContent='未导入 · '+(e instanceof Error?e.message:'请检查文件。');}
  finally{file.disabled=false;file.value='';}
 };
 content.append(proofPanel(ix,at,opts));box.append(content,load);return box;
}

