import {CircuitIndex,type Net} from './circuit';
import {Wiring,netLabel,installed,pinTag,rail,resistText,type Route,type Edge} from './rewire-graph';
import {analyzeMove} from './rewire';
import {variant,type Change} from './rehearsal';
import {graph,type Point} from './pin-reading';
import {compareContacts} from './lab-contacts';
import {discover,experiment,defaultTrial,type PathModel} from './transfer-network';
import {solveLinear,type DcPart} from './dc-solver';
import {passiveValue} from './calculations';
import {kind} from './explanations';
import {moduleImpact} from './module-impact';
import {starExperiment} from './sense-star';

export type Plan={at:Point;change:Change;resistor?:string;input?:number;load?:number;limit?:number};
export type Audit=ReturnType<typeof compareContacts>;
export type Condition={key:string;label:string;verify:string;omit?:string;open?:string};
type Branch={kind:string;proof:string;value?:number;end:string;endId:string;parts:string[];nets:string[];refs:string[];key:string};
const distinct=<T>(a:T[])=>[...new Set(a)];
const bias=(p:Route)=>p.kind==='up'||p.kind==='down';
const toBranch=(p:Route):Branch=>({kind:p.kind,proof:p.proof,value:p.value,end:p.end,endId:p.endId,
  parts:p.parts,nets:[...p.intermediate,p.endId],refs:p.refs,key:p.key});
export const pointName=(ix:CircuitIndex,at:Point)=>ix.components.get(at.id)!.ref+'.'+at.pin;
export function verifyPath(ix:CircuitIndex,ids:string[],audit?:Audit){
 const faults:string[]=[];
 for(const id of distinct(ids)){
  const n=ix.nets.get(id);
  if(!n){faults.push('缺少网络 '+id);continue;}
  const row=audit?.results.get(id);
  if(audit&&(!row?.match||row.grouped))faults.push(netLabel(ix,n)+' · '+(row?.reason||'合并脚待核对，请同时选同版 .sch 和 .brd 文件'));
 }
 return faults;
}
export {auditPhysical} from './lab-contacts';
function switchOff(g:Wiring,c?:Condition){
 if(c?.open)for(const [id,es] of g.edges)g.edges.set(id,es.filter(e=>e.key!==c.open));
 return g;
}
function condition(e:Edge):Condition|undefined{
 const p=e.from.part;
 if(e.type==='jumper'){
  const pair=pinTag(e.from)+' ↔ '+pinTag(e.to);
  return {key:'open:'+e.key,open:e.key,label:'断开 '+pair,verify:'查看 '+p.ref+' 封装与铜桥，断电后核对 '+pair+' 通断。'};
 }
 if(e.type==='R'&&!p.resistorSections)return {key:'omit:'+p.id,omit:p.id,label:'不装 '+p.ref,
  verify:'查 '+p.ref+' 的装配版本、DNP 标记和实板焊点。焊盘仍保留。'};
}
function conditions(es:Edge[],keys:Set<string>,priority:Set<string>){
 const options=new Map<string,Condition>();
 for(const e of es){
  if(!keys.has(e.key))continue;
  const c=condition(e);
  if(c&&!options.has(c.key))options.set(c.key,c);
 }
 const order=(c:Condition)=>(c.open?0:2)+(priority.has(c.open||'')?0:1);
 return [...options.values()].sort((a,b)=>order(a)-order(b)||a.key.localeCompare(b.key)).slice(0,12);
}
function reduced(paths:Route[],limited:boolean){
 const rows=paths.filter(bias);
 if(limited||!rows.length||paths.some(p=>p.kind==='tie')||new Set(rows.map(p=>p.endId)).size!==1)return;
 const links=rows.flatMap(p=>p.parts),nodes=rows.flatMap(p=>p.intermediate);
 if(new Set(links).size!==links.length||new Set(nodes).size!==nodes.length||
    rows.some(p=>!p.value||p.value<=0||p.value>1e12))return;
 const ohms=1/rows.reduce((sum,p)=>sum+1/p.value!,0);
 if(Number.isFinite(ohms)&&ohms>0)return {rail:rows[0].end,ohms,count:rows.length,kind:rows[0].kind};
}
function pathState(ix:CircuitIndex,next:CircuitIndex,nets:Net[],at:Point,c?:Condition){
 const skip=new Set(c?.omit?[c.omit]:[]);
 const a=switchOff(new Wiring(ix,skip),c),b=switchOff(new Wiring(next,skip),c);
 return nets.map(n=>{
  const before=a.trace(n,at),after=b.trace(next.nets.get(n.id)!,at);
  const limits=distinct([...before.limits,...after.limits]).filter(s=>!s.includes('按不装配'));
  const old=before.paths,now=after.paths;
  if([...old,...now].some(p=>bias(p)&&!p.value))limits.push('支路阻值不明，先核对标值与装配。');
  const relevant=(ps:Route[])=>ps.filter(p=>p.kind!=='link'||!ps.some(q=>q.kind!=='link'&&q.parts[0]===p.parts[0]));
  const same=(r:Route,s:Route)=>r.key===s.key&&r.value===s.value;
  const lost=relevant(old.filter(r=>!now.some(s=>same(r,s))));
  const added=relevant(now.filter(r=>!old.some(s=>same(r,s))));
  const kept=relevant(now.filter(r=>old.some(s=>same(r,s))));
  const beforeEq=rail(n)?undefined:reduced(old,!!limits.length);
  const afterEq=rail(n)?undefined:reduced(now,!!limits.length);
  const risk=distinct(now.filter(bias).map(p=>p.endId)).length>1?'多参考端，不能直接并联':
     now.some(p=>p.kind==='tie')?'存在低阻通路，先排查短接或回灌':'';
  return {id:n.id,name:netLabel(ix,n),limits,risk,beforeEq,afterEq,
   lost:lost.map(toBranch),added:added.map(toBranch),kept:kept.map(toBranch),
   deps:distinct([n.id,...[...old,...now].flatMap(p=>[...p.intermediate,p.endId])])};
 });
}
type Side=ReturnType<typeof pathState>[number];
const dir=(v:number)=>Math.abs(v)<1e-10?'持平':v>0?'上升':'下降';
const fmt=(v:number)=>String(Number(v.toPrecision(6)));
function voltage(m:PathModel,ref:string,value:number,input:number,excluded?:string,load?:number,limit?:number){
 // Retain the same ports in both experiments. Re-discovery after an open
 // could turn a floating probe into an invented voltage source.
 const solve=(after:boolean)=>{
  const parts:DcPart[]=[m.drive,...m.returns].map((a,i)=>({id:'V'+i,type:'V',a,b:null,value:i?0:input}));
  for(const e of m.links)if(e.kind!=='C'&&e.ref!==excluded)
   parts.push({type:'R',id:'R:'+e.ref,a:e.a,b:e.b,value:after&&e.ref===ref?value:e.value});
  if(load!==undefined)parts.push({type:'R',id:'testLoad',a:m.at.net,b:null,value:load});
  const result=solveLinear(parts,[m.at.net]);
  if(!result.ok)throw Error(result.message);
  const v=result.nodes.get(m.at.net)!;
  if(!Number.isFinite(v))throw Error('测点电位不确定');
  const nodes=Array.from(result.nodes,([id,volts])=>({id,volts}));
  const resistors=m.links.filter(e=>e.kind==='R'&&e.ref!==excluded).map(e=>({
   ref:e.ref,from:e.a,to:e.b,...result.branches.get('R:'+e.ref)!
  }));
  return {v,amps:-result.branches.get('V0')!.amps,kcl:result.maxKcl,nodes,resistors,
   loadWatts:result.branches.get('testLoad')?.watts,over:limit===undefined?undefined:v-limit>1e-12*Math.max(Math.abs(v),limit)};
 };
 const a=solve(false),b=solve(true);
 return {a,b,direction:dir(b.v-a.v)};
}
type Volts=ReturnType<typeof voltage>;
function describe(sides:Side[],tag:string,change:Change,v?:Volts){
 if(v)return tag+' 电压'+v.direction+'，'+fmt(v.a.v)+' → '+fmt(v.b.v)+' V';
 const [old,to]=sides;
 const delta=(s:Side,k:'lost'|'added')=>{
  const list=s[k].filter(p=>['up','down'].includes(p.kind));
  if(!!s.limits.length||!list.length)return '';
  return s.name+(k==='lost'?' 少了 ':' 新增 ')+distinct(list.map(p=>p.refs[0]+(p.kind==='up'?' 上拉':' 下拉'))).join('、');
 };
 const msg=[delta(old,'lost'),to&&delta(to,'added')].filter(Boolean);
 if(change.type==='value')return tag+' 改值，'+(old.beforeEq&&old.afterEq?
   '局部等效 '+resistText(old.beforeEq.ohms)+' → '+resistText(old.afterEq.ohms):'未确定单一等效值，请核对支路');
 if(!msg.length)msg.push(change.type==='omit'?tag+' 按不装配处理':tag+' 从 '+old.name+' 移至 '+to.name+'，未确认偏置迁移');
 if(to?.afterEq)msg.push(to.name+' '+(to.afterEq.count>1?'并联':'局部')+'约 '+resistText(to.afterEq.ohms));
 return msg.join('。');
}
export function prove(ix:CircuitIndex,plan:Plan,audit?:Audit,onReady?:(next:CircuitIndex)=>void){
 const {at,change}=plan,src=ix.nets.get(at.net),part=ix.components.get(at.id);
 if(!src||!part||!installed(part)||part.symbolConflict||!src.endpoints.some(e=>e.componentId===at.id&&e.pin===at.pin))
  throw Error('选区已变化或装配、封装存疑，请重新点选。');
 const g=graph(ix),tag=pointName(ix,at);
 if(g.cautions(at.net).ambiguous)throw Error('脚号或位号不唯一，请先核对。');
 if(kind(part)==='resistor'&&!part.resistorSections&&g.parts.get(part.id)?.length!==2)
  throw Error('单颗电阻的两脚未完整对应，请先核对另一端点。');
 const m=change.type==='value'?discover(g,at):undefined;
 const ref=plan.resistor||part.ref;
 const link=m?.links.find(e=>e.kind==='R'&&e.ref===ref);
 const target=link?g.here(link.a).find(t=>t.part.ref===ref):undefined;
 if(plan.resistor&&(!link||!target))throw Error('改值目标不在当前可解支路。');
 const edit=target?{id:target.part.id,pin:target.pin.pin}:at;
 const next=variant(ix,edit,change);
 const dest=change.type==='move'?ix.nets.get(change.net)!:undefined;
 const move=dest?analyzeMove(ix,next,at,src,dest):undefined;
 const nets=[src,...(dest?[dest]:[])];
 const sides=pathState(ix,next,nets,at);
 const paths=sides.flatMap(s=>[...s.lost,...s.added,...s.kept]);
 const deps=distinct([...sides.flatMap(s=>s.deps),...move?.sides.flatMap(s=>[s.id,...[...s.added,...s.lost,...s.retained].flatMap(p=>[...p.intermediate,p.endId])])??[],
    ...(link?m!.nets.map(n=>n.id):[]),...(change.type==='omit'||kind(part)==='resistor'?
      (g.parts.get(edit.id)??[]).map(t=>t.net.id):[])]);
 const faults=verifyPath(ix,deps,audit);
 const alerts=distinct([...(move?.alerts??[]),...sides.flatMap(s=>[...s.limits,s.risk,...move?.sides.find(x=>x.id===s.id)?.findings.filter(f=>f.priority==='risk').map(f=>f.text)??[]])].filter(Boolean));
 if(part.resistorSections)alerts.push('共封装含多个通道，不装配将影响整包，请核对其余通道。');
 const signal=netLabel(ix,src);
 const base={plan,tag,signal,deps,faults,alerts};
 if(faults.length)return {...base,status:'blocked' as const};
 const input=plan.input??1;
 const r=change.type==='value'?passiveValue(change.ohms,'R'):undefined;
 const trial=link&&m&&r?experiment(m,{...defaultTrial,input,scale:r/link.value,edit:'R:'+ref}):undefined;
 for(const x of [plan.limit,plan.load])if(x!==undefined&&(!trial||!Number.isFinite(x)||x<1e-6||x>1e12))
  throw Error('负载或电压上限无效。请核对分压支路、单位与正数范围。');
 const volts=trial?voltage(m!,ref,r!,input,undefined,plan.load,plan.limit):undefined;
 if(trial&&volts){
  const loaded=(p:typeof trial.a)=>plan.load?p.v*plan.load/(plan.load+p.rth):p.v;
  if(Math.abs(loaded(trial.a)-volts.a.v)>1e-8||Math.abs(loaded(trial.b)-volts.b.v)>1e-8)
   throw Error('端口复算不一致，请核实边界。');
 }
 const fixture=trial&&m?{input,ref,from:link!.value,to:r!,drive:netLabel(ix,ix.nets.get(m.drive)!),
   low:m.returns.map(id=>netLabel(ix,ix.nets.get(id)!)),links:m.links,load:plan.load,limit:plan.limit,
   affected:volts!.a.resistors.filter((x,i)=>Math.abs(x.amps-volts!.b.resistors[i].amps)>1e-13).map(x=>x.ref),
   residual:trial.effect.residual}:undefined;
 const headline=describe(sides,tag,change,volts);
 const connections=nets.map(n=>{
  const list=(index:CircuitIndex)=>index.nets.get(n.id)!.endpoints.map(e=>index.components.get(e.componentId)!.ref+'.'+e.pin).sort();
  return {name:n.name,before:list(ix),after:list(next)};
 });
 const keys=new Set(paths.filter(p=>['up','down','tie'].includes(p.kind)).flatMap(p=>p.parts));
 const moved=new Set(sides.flatMap(s=>[...s.lost,...s.added]).flatMap(p=>p.parts));
 const edges=[...g.edges.values()].flat().filter(e=>deps.includes(e.from.net.id));
 if(fixture)for(const e of edges)if(fixture.links.some(l=>l.ref===e.from.part.ref))keys.add(e.key);
 const candidates=conditions(edges,keys,moved);
 const checks=candidates.map(c=>{
  const edge=edges.find(e=>e.key===c.open||e.from.part.id===c.omit)!;
  const rr=edge.from.part.ref;
  const label=c.label;
  const result={...c,label,ref:rr};
  if(c.omit===edit.id&&change.type!=='move')return {...result,state:'unknown' as const,why:'改动对象本身未装，不能执行这次比较。'};
  try{
   const revised=pathState(ix,next,nets,at,c);
   const extra=verifyPath(ix,revised.flatMap(s=>s.deps),audit);
   if(extra.length||revised.some(s=>s.limits.length)||sides.some(s=>s.limits.length))
    return {...result,state:'unknown' as const,why:extra.join('、')||'追踪不完整，不能证明反转。'};
   const v=volts?voltage(m!,ref,r!,input,rr,plan.load,plan.limit):undefined;
   const changed=volts?v!.direction!==volts.direction:revised.some((s,i)=>{
    const prev=sides[i];
    const migrated=(x:Side)=>[...x.lost,...x.added].filter(p=>['up','down','tie'].includes(p.kind)).map(p=>p.key).sort();
    return JSON.stringify(migrated(s))!==JSON.stringify(migrated(prev))||
     (migrated(prev).length>0&&!!prev.afterEq&&prev.afterEq.count>1&&s.afterEq?.count!==prev.afterEq.count);
   });
   const why=v?'固定相同端口后，原先的「'+volts!.direction+'」变为「'+v.direction+'」。':
    sides[0].lost.some(x=>x.parts.includes(edge.key)&&['up','down'].includes(x.kind))?
     '改线前这一路已经断开，改线不再移走有效偏置。':'经过 '+rr+' 的通路不再导通，其他条件不变。';
   let statement=describe(revised,tag,change,v);
   if(!v&&change.type==='move'&&sides[0].lost.some(x=>x.parts.includes(edge.key)&&x.kind==='up')&&
      !revised[0].lost.some(x=>x.kind==='up')){
     const eq=revised[1].afterEq;
     statement=sides[0].name+' 原先就没有这一路上拉。'+(eq&&eq.kind==='up'?
      sides[1].name+' 仅计剩余支路约 '+resistText(eq.ohms):'请复核 '+sides[1].name+' 的其余支路。');
   }
   return {...result,state:changed?'flip' as const:'same' as const,why:changed?why:'未改变所查方向或路径。',
     headline:statement,sides:revised,volts:v};
  }catch(e){return {...result,state:'unknown' as const,why:e instanceof Error?e.message:'无法确定工作点'};}
 });
 const impact=moduleImpact(ix,next,edit,change,audit);
 const trialStar=change.type!=='move'&&kind(ix.components.get(edit.id)!)==='resistor'?starExperiment(ix,next,edit.id,change):undefined;
 const missingStar=trialStar?verifyPath(ix,trialStar.deps,audit):[];
 if(missingStar.length)impact.warnings.push('暂停多路分压复算 · '+missingStar.join('、'));
 const star=missingStar.length?undefined:trialStar;
 if(star)impact.dependencies=distinct([...impact.dependencies,...star.deps]);
 const charge=impact.charges[0];
 const summary=charge?charge.title+' 恒流目标 '+fmt(charge.before)+' mA → '+(charge.after===undefined?'待核对':fmt(charge.after)+' mA'):
  star?tag+' · '+star.columns[0].name+' 单独加 1 V 时，公共点 '+star.probes[0].name+' 从 '+
   fmt(star.columns[0].before.volts[0]*1000)+' 变为 '+fmt(star.columns[0].after.volts[0]*1000)+' mV':headline;
 onReady?.(next);
 return {...base,status:'ready' as const,headline:summary,sides,fixture,volts,checks,connections,impact,star,
  conditions:distinct(paths.flatMap(p=>p.parts).flatMap(key=>{
   const e=edges.find(e=>e.key===key);
   return e?.type==='jumper'?[pinTag(e.from)+' ↔ '+pinTag(e.to)]:[];
  })),related:move?.sides.slice(2).flatMap(s=>s.findings.map(f=>s.label+' · '+f.text))??[]};
}
export type ProofResult=ReturnType<typeof prove>;

