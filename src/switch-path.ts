import type {Component} from './circuit';
import type {Port} from './functional-map';
import {installed,type Wiring,rail} from './rewire-graph';

// STMicroelectronics, Doc ID 11932 Rev 3, tables 2 and 3. The order matters.
// Keep physical pad mapping separate from the switch states and the net graph.
const st={
 name:'STG3856',document:'STG3856 · 手册第 2 页，表 2、3',
 url:'https://www.st.com/resource/en/datasheet/stg3856.pdf#page=2',
 pads:['1S1','1S2','1S3','D1','GND','D2','2S3','2S2','2S1','2IN','VCC','1IN'],
 controls:['1IN','2IN'],common:['D1','D2'],
 table:[['00'],['01','1S1','2S1'],['10','1S2','2S2'],['11','1S3','2S3']]
};
export type SwitchRow={bits:string;links:[Port,Port][];excluded?:string};
export type SwitchMap={sheet:{name:string;document:string;url:string};owner:string;controls:Port[];commons:Port[];
 rows:SwitchRow[];data:Port[];rails:Port[];ports:Port[];peers:Map<string,Port[]>;warnings:string[]};
const pad=(v:string)=>/^P?([1-9]\d*)$/i.exec(v.trim())?.[1];
export const same=(a:Port,b:Port)=>a.id===b.id&&a.pin===b.pin;
const unique=<T>(a:T[])=>[...new Set(a)];
export function bindSwitch(g:Wiring,c:Component,pins:Port[],byNet:Map<string,Port[]>):{note?:string;sw?:SwitchMap}|undefined{
 const fields=[c.model,c.value,c.partLabel].filter((v):v is string=>!!v?.trim()).map(v=>v.trim().toUpperCase());
 if(!fields.some(f=>f.includes(st.name)))return;
 const stop=(note:string)=>({note});
 if(!installed(c)||c.symbolConflict||fields.some(f=>!/^STG3856(?:QTR)?$/.test(f)&&
    !/^(?:[A-Z0-9]+_)+STG3856(?:QTR)?_?$/.test(f))||
    !/^(?:STG3856|QFN12L)$/i.test(c.footprint?.trim()||''))
    return stop('开关订货型号或封装不一致，暂停查表。');
 const role=new Map<string,Port>();
 for(const p of pins){
  const n=pad(p.pin),label=p.name.trim().toUpperCase(),name=st.pads[Number(n)-1];
  if(!n||!name||role.has(name)||label&&label!==name&&pad(label)!==n)
   return stop('开关的脚号或脚名与手册冲突，暂停通道判断。');
  role.set(name,p);
 }
 if(role.size!==st.pads.length)return stop('开关脚表缺失，无法检验伴随通道。');
 const at=(v:string)=>role.get(v)!;
 const controls=st.controls.map(at),commons=st.common.map(at),rails=['VCC','GND'].map(at);
 const data=[...commons,...st.table.flatMap(([, ...names])=>names.map(at))];
 const ports=[...controls,...data,...rails];
 const [high,low]=rails.map(p=>p.net);
 const supply=(p:Port)=>rail(g.ix.nets.get(p.net)!);
 if(high===low||supply(rails[1])!=='gnd'||supply(rails[0])!=='vcc')return stop('开关供电或参考地无法核实。');
 const text=g.ix.nets.get(high)!.name.trim().replace(/^\+/,'');
 const volt=/^(\d+(?:\.\d+)?)V(\d*)$/i.exec(text);
 if(volt){
  const v=Number(volt[1]+(volt[2]?'.'+volt[2]:''));
  if(!(v>=1.4&&v<=4.3))return stop('供电网标记超出开关推荐范围，先核实实际电压。');
 }
 if(ports.some(p=>g.cautions(p.net).ambiguous)||[...data,...controls].some(p=>
     g.cautions(p.net).uncertain||(byNet.get(p.net)||[]).some(t=>g.ix.components.get(t.id)?.symbolConflict)))
  return stop('开关或关联端点的身份和装配待核对。');
 if(data.some(p=>supply(p)||controls.some(t=>t.net===p.net))||
    controls.some(p=>supply(p)&&p.net!==high&&p.net!==low))
  return stop('传输线接入电源或控制网，或控制端跨电源域，先复核接线。');
 if([...data,...controls].some(p=>(g.edges.get(p.net)??[]).some(e=>e.type==='strap')))
  return stop('开关端口另接零欧跨接，先复核外部旁路。');
 const rows=st.table.map(([bits,...names]):SwitchRow=>{
  let excluded:string|undefined;
  controls.forEach((p,i)=>{
   if(p.net===high&&bits[i]==='0'||p.net===low&&bits[i]==='1')excluded=p.tag+' 直连 '+p.signal;
   if(controls.some((q,j)=>q.net===p.net&&bits[i]!==bits[j]))excluded='控制脚同网，电平不能不同';
  });
  return {bits,excluded,links:names.map((name,k)=>[commons[k],at(name)])};
 });
 const nets=unique(data.map(p=>p.net)),warnings:string[]=[];
 for(const net of nets){
  const tied=data.filter(p=>p.net===net);
  if(tied.length>1)warnings.push(tied.map(p=>p.tag).join('、')+' 已经同网，检查外部旁路和并接。');
 }
 const peers=new Map(unique([...data,...controls].map(p=>p.net)).map(n=>[n,(byNet.get(n)??[]).filter(p=>p.id!==c.id)]));
 const {name,document,url}=st;
 return {sw:{sheet:{name,document,url},owner:c.id,controls,commons,rows,data,rails,ports,peers,warnings}};
}
// Only static equal-net connections and the contacts closed by this row.
// There is no implied edge through a connector, passive or another IC.
export function reached(m:SwitchMap,row:SwitchRow,start:Port):Port[]{
 if(row.excluded||!m.data.some(p=>p.net===start.net))return [];
 const nets=new Set([start.net]);
 for(const n of nets)for(const [a,b] of row.links){
  if(a.net===n)nets.add(b.net);
  if(b.net===n)nets.add(a.net);
 }
 return [...m.data.filter(p=>nets.has(p.net)),...[...nets].flatMap(n=>m.peers.get(n)??[])];
}
export function statesFor(m:SwitchMap,goals:[Port,Port][]){
 return m.rows.filter(r=>!r.excluded&&goals.every(([a,b])=>reached(m,r,a).some(t=>same(t,b)))).map(r=>r.bits);
}
export function switchesAt(m:SwitchMap,p:Port){
 return m.ports.some(t=>same(t,p))||[...m.peers.values()].some(ts=>ts.some(t=>same(t,p)));
}
export const external=(m:SwitchMap,p:Port)=>m.peers.get(p.net)??[];
export function routeLabel(m:SwitchMap,p:Port){
 const tags=external(m,p).map(q=>q.tag);
 return tags.length?tags.slice(0,4).join('、')+(tags.length>4?' 等 '+tags.length+' 脚':''):p.tag+'（无外端）';
}
export function describeSwitch(m:SwitchMap,p:Port){
 const branch=m.data.filter(t=>!m.commons.includes(t)&&t.net===p.net);
 const base='两根控制线一起选择两路双向连接。';
 if(branch.length===1&&!m.warnings.length){
  const t=branch[0],row=m.rows.find(r=>r.links.some(([,b])=>b===t))!;
  const a=row.links.find(([,b])=>b===t)![0];
  return row.excluded?t.tag+' 所需组合 '+row.bits+' 受限。'+row.excluded+'。':
   row.bits+' 时，'+routeLabel(m,a)+' 经 '+a.tag+' ↔ '+t.tag+' 接到 '+routeLabel(m,t)+'。另一组同步切换。';
 }
 const i=m.controls.findIndex(t=>t.net===p.net);
 if(i>=0)return '这是第 '+(i+1)+' 个控制位。'+base+'只知道其中一位通常还无法定路。';
 return base+'两个方向共用同一组选择条件，不能分别选路。';
}
// Delta of externally reachable contacts per common port. Use stable endpoint
// identities even when two nets are relabelled or a peer changes its net.
export function routeDelta(before:SwitchMap,after:SwitchMap){
 const changes:string[]=[];
 for(const [i,p] of before.controls.entries()){
  const q=after.controls[i];
  const show=(m:SwitchMap,t:Port)=>t.signal+' · '+routeLabel(m,t);
  if(p.net!==q.net||show(before,p)!==show(after,q))
   changes.push(p.tag+' 控制接线由 '+show(before,p)+' 变为 '+show(after,q)+'，实际电平待核。');
 }
 for(const row of before.rows){
  const next=after.rows.find(r=>r.bits===row.bits)!;
  if(row.excluded||next.excluded){
   if(row.excluded!==next.excluded)changes.push(row.bits+'　'+(next.excluded?'改后受限 · '+next.excluded:'改后解除接线限制'));
   continue;
  }
  before.commons.forEach((a,i)=>{
   const peers=(m:SwitchMap,r:SwitchRow,t:Port)=>reached(m,r,t).filter(x=>x.id!==m.owner);
   const old=peers(before,row,a),now=peers(after,next,after.commons[i]);
   const diff=(x:Port[],y:Port[])=>x.filter(p=>!y.some(q=>same(q,p))).map(p=>p.tag);
   const lost=diff(old,now),gained=diff(now,old);
   if(lost.length||gained.length)changes.push(row.bits+' · '+a.tag+
    (lost.length?'　不再接到 '+lost.join('、'):'')+(gained.length?'　新增可达 '+gained.join('、'):''));
  });
 }
 return [...changes,...after.warnings];
}
