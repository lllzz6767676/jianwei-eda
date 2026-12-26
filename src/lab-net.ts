import type {Point} from './pin-reading';
import {rail,type Wiring} from './rewire-graph';

export function inductance(value:string){
  const s=value.trim().replace(/[μµ]/g,'u');
  const m=/^(?:(\d+(?:\.\d*)?|\.\d+)\s*([pnum])H?|(\d+)([pnum])(\d+)H?|(\d+(?:\.\d+)?)\s*H)$/.exec(s);
  if(!m)return;
  const n=m[6]?+m[6]:Number(m[1]??(m[3]+'.'+m[5]))*
    ({p:1e-12,n:1e-9,u:1e-6,m:1e-3} as Record<string,number>)[m[2]||m[4]];
  return n>0&&Number.isFinite(n)?n:undefined;
}
export function powerStage(g:Wiring,at:Point){
  const target=g.ix.components.get(at.id);
  if(!target||g.cautions(at.net).uncertain)return;
  const coil=(id:string)=>/^L[0-9]/i.test(g.ix.components.get(id)?.ref||'');
  const parts=[...new Set(g.here(at.net).map(t=>t.part).filter(p=>coil(p.id)&&(!coil(at.id)||p.id===at.id)))];
  if(parts.length!==1)return;
  const part=parts[0],ts=g.parts.get(part.id)??[];
  if(ts.length!==2||ts[0].net===ts[1].net||ts.some(t=>g.cautions(t.net.id).uncertain||rail(t.net)==='gnd'))return;
  const L=inductance(part.value||part.partLabel||part.model);
  if(!L)return;
  const choices=ts.map(t=>({n:t.net,caps:(g.edges.get(t.net.id)??[]).filter(e=>e.type==='C'&&rail(e.to.net)==='gnd')}))
    .filter(row=>row.caps.length);
  if(choices.length!==1)return;
  const {n,caps}=choices[0];
  if(caps.some(e=>e.to.net!==caps[0].to.net||!(e.value!>0)))return;
  const sw=ts.find(t=>t.net!==n)!.net;
  const sources=[...new Set(g.here(sw.id).map(t=>t.part).filter(p=>/^(?:U|IC)\d/i.test(p.ref)))];
  const C=caps.reduce((a,e)=>a+e.value!,0);
  return {L,C,part,n,sw,driver:sources.length===1?sources[0]:undefined,refs:caps.map(e=>e.from.part.ref)};
}
