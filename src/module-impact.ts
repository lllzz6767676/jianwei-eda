import type {CircuitIndex} from './circuit';
import type {Point} from './pin-reading';
import type {Change} from './rehearsal';
import type {Audit} from './change-proof';
import {atlas,stagePorts,keyOf,conflict,distinct,endpoints,type Port,type Stage} from './functional-map';
import {netLabel,rail} from './rewire-graph';
import {routeDelta} from './switch-path';

type Link={stage:string;domain:string;reason:string;ports:Port[];downstream:Port[];level:number;conditional:boolean;source?:Stage['sheet'];check:string};
export type Impact=ReturnType<typeof moduleImpact>;
const uniq=<T>(list:T[])=>[...new Set(list)];
// Follow a changed *binding* and not a generic part/net flood. Electrical paths
// end at a chip. Anything after a named input/output relation is a check,
 // never an assumed continuity test or a definite output state.
export function moduleImpact(ix:CircuitIndex,next:CircuitIndex,edited:{id:string;pin:string},change:Change,audit?:Audit){
 const a=atlas(ix),b=atlas(next);
 const selected=(p:Point)=>p.id===edited.id&&(change.type!=='move'||p.pin===edited.pin);
 const seeds=(d:typeof a)=>(d.byPart.get(edited.id)||[]).filter(selected);
 const original=seeds(a),revised=seeds(b);
 const touched=uniq([...original,...revised].map(p=>p.net));
 const direct=touched.map(id=>{
  const before=a.byNet.get(id)||[],after=b.byNet.get(id)||[];
  const diff=(x:Port[],y:Port[])=>x.filter(p=>!y.some(v=>keyOf(v)===keyOf(p)));
  const others=distinct([...before,...after]).filter(p=>!selected(p));
  return {id,name:netLabel(ix,a.net(id)),lost:diff(before,after),added:diff(after,before),others};
 });
 const warnings:string[]=[],limited:string[]=[],controls:string[]=[],dependencies=new Set(touched);
 const trace=(d:typeof a)=>{
  const rows=new Map<string,Link>();
  const queue=[...seeds(d)];
  const marked=new Set<string>();
  // Only a verified regulator output can initiate a downstream rail review.
  const propagated=new Map<string,number>();
  for(const p of queue)if(!d.power(p))propagated.set(p.net,0);
  const stages=d.stages.filter(s=>s.domain!=='供电'||s.regulator||s.charge);
  const pending=stages.map(s=>({s,binding:stagePorts(d===a?ix:next,s)}));
  for(let depth=0;depth<5;depth++){
   const add=new Set<string>();
   for(const {s,binding} of pending){
    if(rows.has(s.id))continue;
    const output=distinct(binding.outputs);
    const input=distinct([...binding.inputs,...binding.support]);
    const isHit=(p:Port)=>selected(p)||propagated.has(p.net)&&propagated.get(p.net)!<=depth;
    const first=input.filter(isHit),last=output.filter(isHit);
    if(!first.length&&!last.length)continue;
    const all=distinct([...input,...output]);
    all.forEach(p=>dependencies.add(p.net));
    const bad=conflict(audit,all.map(p=>p.net));
    if(bad.length||all.some(p=>d.bad(p.net))){
     warnings.push(s.label+' 暂停 · '+(bad.join('、')||'脚号不唯一'));
     // An unverified return does not erase the independently verified
     // series connection up to a load. Never cross the device in this case.
     if(!s.outputs.length&&!s.selector&&depth===0){
      const verified=s.inputs.flatMap(p=>d.trace(p).paths.filter(t=>t.ports.some(isHit)&&
        !conflict(audit,t.ports.map(x=>x.net)).length&&t.ports.every(x=>!d.bad(x.net))).flatMap(t=>t.ports));
      if(verified.length)rows.set(s.id,{stage:s.label+' · 仅接线',domain:s.domain,ports:distinct(verified),downstream:[],
       reason:'只追到负载引脚，另一侧有冲突，暂停功能判断',level:depth,conditional:false,check:'核对同版板图及回流支路。'});
     }
     continue;
    }
    if(rows.size>=32){limited.push('仅列前 32 个功能项');break;}
    const termini=endpoints(s).filter(p=>isHit(p)||!d.power(p)&&d.trace(p).paths.some(t=>t.ports.some(isHit)));
    const changed=distinct([...first,...last,...termini]);
    const drive=first.length&&s.outputs.length;
    const out=drive?output:[];
    const reason=s.selector?'选择脚共同控制两组双向通道，需分状态复核':s.bus?'接线涉及成组信号，伴线需一起核对，不表示伴线发生电气变化':depth?'上一级输出可能变化，复查此级工作条件':drive?'输入或工作条件涉及改动，继续核对输出':
       last.length?'输出侧接线或负载涉及改动':'涉及所选支路';
    rows.set(s.id,{stage:s.label,domain:s.domain,ports:changed,downstream:out,reason,level:depth,conditional:!!s.selector||!!drive||depth>0,source:s.selector?.sheet??s.sheet,check:s.check});
    // Input bindings already include series paths. Starting again at every
    // intermediate would bridge two distinct branches across a shared load.
    if(drive)for(const o of s.outputs){
     if(rail(d.net(o.net))&&!(s.regulator&&d.power(o)==='vcc'))continue;
     if(!propagated.has(o.net))add.add(o.net);
    }
    for(const p of endpoints(s)){
     marked.add(p.id);
     if(!d.power(p)&&d.trace(p).limited)limited.push('串联追踪到达上限');
    }
   }
   if(!add.size)break;
   for(const id of add)propagated.set(id,depth+1);
   if(depth===4)limited.push('最多检查五级，不排除其他影响');
  }
  return {rows,marked};
 };
 const old=trace(a),now=trace(b);
 const switches=a.stages.flatMap(s=>{
  const m=s.selector;
  if(!m||!old.rows.has(s.id))return [];
  const n=b.stages.find(t=>t.id===s.id)?.selector;
  if(n&&!now.rows.has(s.id))return [];
  const changes=n?routeDelta(m,n):change.type==='omit'&&edited.id===m.owner?
   ['整件不装，所有片内开关路径都消失。外部接线仍需核对。']:['改后脚表或接线条件不完整，暂停通道预测。'];
  return [{label:s.label,order:m.controls.map(t=>t.tag),changes}];
 });
 const charges=a.stages.flatMap(s=>{
  const q=s.charge;
  if(!q||!old.rows.has(s.id)||!q.legs.some(l=>l.id===edited.id))return [];
  const stage=b.stages.find(t=>t.id===s.id);
  if(stage&&!now.rows.has(s.id))return [];
  const after=stage?.charge?.current;
  const title=s.label+' · '+q.prog.tag;
  return [{title,before:q.current,after,output:s.outputs[0].tag,wire:s.outputs[0].signal,
   condition:after===undefined?'改后不再满足已核实的设定电阻模型，不推算实际充电状态。':s.check}];
 });
 const affected=uniq([...old.rows.keys(),...now.rows.keys()]).map(id=>{
  const before=old.rows.get(id),after=now.rows.get(id);
  const r=before||after!;
  return {...r,before,after};
 });
 const compare=(s:Stage,d:typeof a)=>{
  const t=stagePorts(d===a?ix:next,s);
  return distinct([...t.inputs,...t.outputs,...t.support]);
 };
 for(const s of a.stages){
  if(!s.outputs.length||s.domain==='供电'||old.rows.has(s.id)||now.rows.has(s.id)||!s.outputs.some(x=>old.marked.has(x.id)))continue;
  const z=b.stages.find(x=>x.id===s.id);if(!z)continue;
  const before=compare(s,a),after=compare(z,b);
  if(conflict(audit,before.map(p=>p.net)).length||before.some(p=>touched.includes(p.net)))continue;
  if(JSON.stringify(before)===JSON.stringify(after)){controls.push(s.label);before.forEach(p=>dependencies.add(p.net));}
 }
 const risk=uniq([...a.notes,...b.notes].filter(([id])=>id===edited.id||direct.some(n=>n.others.some(p=>p.id===id))).map(([id,m])=>(ix.components.get(id)?.ref||id)+' · '+m));
 for(const t of direct)if(t.added.length){
  const outs=b.stages.filter(s=>s.domain==='执行').flatMap(s=>s.outputs).filter(p=>p.net===t.id);
  if(outs.length>1)risk.push(outs.map(p=>p.tag).join('、')+' 共接同一网络，先核对输出冲突。');
 }
 return {direct,affected,charges,switches,controls:uniq(controls),risk,warnings:uniq(warnings),limits:uniq(limited),dependencies:[...dependencies]};
}
