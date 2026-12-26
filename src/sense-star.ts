import type {CircuitIndex} from './circuit';
import {graph} from './pin-reading';
import {rail,netLabel,nominalOhms,type Edge} from './rewire-graph';
import {solveLinear,type DcPart} from './dc-solver';
import type {Change} from './rehearsal';

// Identified by connectivity only. A passive common reference with one divider per
// source. No channel symmetry, equal values, names, or actual drive levels assumed.
export function stars(ix:CircuitIndex){
 const g=graph(ix),valid=(e:Edge)=>e.type==='R'&&e.value!>0&&Number.isFinite(e.value)&&!e.from.part.resistorSections&&!e.from.part.symbolConflict;
 const unambiguous=(id:string)=>!g.cautions(id).ambiguous&&!g.cautions(id).uncertain;
 const arms=(id:string)=>{
  const edges=g.edges.get(id)??[];
  if(rail(ix.nets.get(id)!)||!unambiguous(id)||edges.length<2||edges.length>8||!edges.every(valid))return;
  const rows=[];
  for(const shared of edges){
   const mid=shared.to.net,side=g.edges.get(mid.id)??[];
   if(!unambiguous(mid.id)||rail(mid)||side.length!==3||!side.every(valid))return;
   const rest=side.filter(e=>e.key!==shared.key);
   const bias=rest.find(e=>rail(e.to.net)==='gnd');
   const signal=rest.find(e=>!rail(e.to.net));
   if(!bias||!signal||!unambiguous(signal.to.net.id)||signal.to.net.id===id)return;
   rows.push({mid,shared,bias,signal});
  }
  const nodes=rows.flatMap(r=>[r.mid.id,r.signal.to.net.id]);
  if(new Set(nodes).size!==2*rows.length||new Set(rows.map(r=>r.bias.to.net.id)).size!==1)return;
  const all=rows.flatMap(r=>[r.signal,r.bias,r.shared]);
  if(new Set(all.map(e=>e.from.part.id)).size!==all.length)return;
  return {id,rows,all,ground:rows[0].bias.to.net.id,deps:[id,...nodes,rows[0].bias.to.net.id]};
 };
 return [...ix.nets.keys()].flatMap(id=>{const x=arms(id);return x?[x]:[];});
}
export function starExperiment(ix:CircuitIndex,next:CircuitIndex,edit:string,change:Change){
 if(change.type==='move')return;
 const found=stars(ix).filter(m=>m.all.some(e=>e.from.part.id===edit));
 if(found.length!==1)return;
 const {id,rows,all,ground,deps}=found[0];
 const name=(id:string)=>netLabel(ix,ix.nets.get(id)!);
 const load=rows.find(r=>[r.signal,r.shared,r.bias].some(e=>e.from.part.id===edit))!;
 const inputs=[load,...rows.filter(r=>r!==load)].map(r=>r.signal.to.net.id);
 const probes=[id,...rows.map(r=>r.mid.id)];
 const resistors=all.map(e=>{
  const c=e.from.part;
  const after=next.components.get(c.id);
  return {id:c.id,ref:c.ref,a:e.from.net.id,b:e.to.net.id,before:e.value!,
   after:!after?null:c.id===edit?nominalOhms(after.value):e.value};
 });
 const solve=(drive:string,field:'before'|'after')=>{
  const parts:DcPart[]=inputs.map((a,i)=>({type:'V',id:'input'+i,a,b:null,value:drive===a?1:0}));
  for(const r of resistors){
   if(r[field]===null)continue;
   if(!(r[field]!>0))throw Error('分压参数不完整。');
   parts.push({type:'R',id:'r'+r.id,a:r.a,b:r.b===ground?null:r.b,value:r[field]!});
  }
  const dc=solveLinear(parts,probes);
  if(!dc.ok)throw Error(dc.message);
  const volts=probes.map(p=>dc.nodes.get(p)!);
  if(volts.some(v=>!Number.isFinite(v)||v< -1e-9||v>1+1e-9))throw Error('采样网络超出无源边界。');
  const draw=-dc.branches.get('input'+inputs.indexOf(drive))!.amps;
  const dissipated=resistors.reduce((sum,r)=>sum+(dc.branches.get('r'+r.id)?.watts??0),0);
  if(Math.abs(draw-dissipated)>1e-12+1e-8*Math.abs(draw))throw Error('采样网络功率复核失败。');
  return {volts,draw,watts:dissipated,kcl:dc.maxKcl};
 };
 const columns=inputs.map(source=>({source,name:name(source),before:solve(source,'before'),after:solve(source,'after')}));
 return {deps,resistors,inputs,columns,ground:name(ground),probes:probes.map(id=>({id,name:name(id)}))};
}

