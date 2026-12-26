import type {Wiring,Terminal,Edge} from './rewire-graph';
import {rail,netLabel,pinTag} from './rewire-graph';
import type {Point} from './pin-reading';
import type {Net} from './circuit';
import {solveLinear,type DcPart} from './dc-solver';

export type Link={a:string;b:string;ref:string;value:number;kind:'R'|'C'|'tie'|'jumper'};
type Switch={drain:Terminal;source:Terminal;gate:Terminal};
export type PathModel={g:Wiring;at:Point;focus:Terminal;nets:Net[];links:Link[];drive:string;returns:string[];sw?:Switch;others:Terminal[]};
export type TrialOptions={input:number;shunt:number;scale:number;ron:number;edit?:string};
export const defaultTrial:TrialOptions={input:1,shunt:100000,scale:2,ron:10};
const isPort=(n:Net)=>rail(n)==='vcc'||/^(VOUT|VBUS|VRAW|VSYS|VCC|VDD)$/i.test(n.name);
const label=(t:Terminal)=>String(t.pin.pinName||t.pin.pin).trim().toUpperCase();
function fet(g:Wiring,t:Terminal):Switch|undefined{
 if(!/^Q\d/i.test(t.part.ref)||label(t)!=='D')return;
 const terms=g.parts.get(t.part.id);
 if(!terms||terms.length!==3||new Set(terms.map(a=>a.net.id)).size!==3)return;
 const source=terms.find(a=>label(a)==='S'),gate=terms.find(a=>label(a)==='G');
 if(source&&gate&&rail(source.net)==='gnd')return {drain:t,source,gate};
}
// Construct a bounded, two-terminal passive graph. Terminal nodes are explicit
// test fixtures, never constant voltages taken from a net's spelling.
export function discover(g:Wiring,at:Point):PathModel|undefined{
 const root=g.ix.nets.get(at.net);
 const focus=g.here(at.net).find(t=>t.part.id===at.id&&t.pin.pin===at.pin);
 if(!focus||!root||rail(root)==='gnd'||focus.part.symbolConflict)return;
 const queue=[root],seen=new Map<string,Edge>(),nets:Net[]=[],stops:Net[]=[],others:Terminal[]=[],switches:Switch[]=[];
 let likely:Net|undefined;
 while(queue.length){
   const n=queue.shift()!;
   if(nets.includes(n))continue;
   if(nets.length>=12)return;
   nets.push(n);
   const es=g.edges.get(n.id)??[],ts=g.here(n.id);
   const external=ts.filter(t=>!es.some(e=>e.from.pin===t.pin));
   const explicitOut=/^(?:FB|VFB|SENSE|VSENSE|ADJ)\d*$/.test(label(focus))&&
     ts.some(t=>t.part===focus.part&&/^(?:V?OUT|VO)\d*$/.test(label(t)));
   const fanout=n!==root&&(explicitOut||ts.length>5&&ts.some(t=>t.part===focus.part)&&es.some(e=>e.type==='C'&&rail(e.to.net)==='gnd'));
   const terminal=n!==root&&(rail(n)==='gnd'||isPort(n)||fanout||
     (es.length===1&&external.length>0));
   if(terminal){
     stops.push(n);
     if(isPort(n)||fanout){if(likely&&likely!==n)return;likely=n;}
     continue;
   }
   const caution=g.cautions(n.id);
   if(caution.uncertain||caution.ambiguous||ts.length>24||!es.length)return;
   for(const t of external){
     others.push(t);
     const s=fet(g,t);if(s)switches.push(s);
   }
   for(const e of es){
     if(seen.has(e.key))continue;
     if(!['R','C','jumper','strap'].includes(e.type)||e.from.part.resistorSections||
       (e.type==='R'||e.type==='C')&&(!(e.value!>0)||!Number.isFinite(e.value)))return;
     if(e.type==='jumper'&&g.parts.get(e.from.part.id)?.length!==2)return;
     seen.set(e.key,e);queue.push(e.to.net);
   }
 }
 const links:Link[]=[...seen.values()].map(e=>({a:e.from.net.id,b:e.to.net.id,ref:e.from.part.ref,
    kind:e.type==='C'?'C':e.type==='R'?'R':e.type==='jumper'?'jumper':'tie',value:e.value||0}));
 const resistors=links.filter(e=>e.kind==='R');
 if(!resistors.length||links.length<2||links.length>16||new Set(links.map(e=>e.ref)).size!==links.length||
   links.filter(e=>e.kind==='jumper').length>1||switches.length>1)return;
 const grounds=stops.filter(n=>rail(n)==='gnd');
 if(grounds.length>1)return;
 if(!likely){
   const options=stops.filter(n=>rail(n)!=='gnd'&&links.some(e=>e.kind==='R'&&[e.a,e.b].includes(n.id)));
   if(options.length===1)likely=options[0];
 }
 if(!likely||!links.some(e=>e.kind!=='C'&&[e.a,e.b].includes(likely!.id)))return;
 const sw=switches[0];
 if(sw){
   if(grounds.some(n=>n!==sw.source.net)||nets.includes(sw.gate.net))return;
   if(!nets.includes(sw.source.net)){nets.push(sw.source.net);stops.push(sw.source.net);}
 }
 const returns=stops.filter(n=>n!==likely).map(n=>n.id);
 if(!returns.length&&!sw&&resistors.length<2)return;
 if(!returns.length&&!links.some(e=>e.kind==='C'))return;
 return {g,at,focus,nets,links,drive:likely.id,returns,sw,others};
}
function solved(parts:DcPart[],root:string){
 const res=solveLinear(parts,[root]);
 if(!res.ok)throw Error(res.message);
 return res;
}
// Time constants of all passive RC modes. For grounded G and capacitor
// incidence B, the nonzero eigenvalues of sqrt(C) B' G^-1 B sqrt(C) are in s.
export function rcModes(parts:DcPart[],caps:Link[],root:string){
 if(!caps.length)return [];
 const small=parts.map(p=>p.type==='V'?{...p,value:0}:p);
 const z=caps.map((a,k)=>{
   const net=solved([...small,{id:'probe'+k,type:'I',a:a.b,b:a.a,value:1}],root).nodes;
   return caps.map(b=>(net.get(b.a)!-net.get(b.b)!)*Math.sqrt(a.value*b.value));
 });
 if(!z.flat().every(Number.isFinite))throw Error('电容端点缺少直流路径。');
 for(let iter=0;iter<60*z.length*z.length;iter++){
   let i=0,j=0,mag=0;
   for(let m=0;m<z.length;m++)for(let n=0;n<m;n++)if(Math.abs(z[m][n])>mag){mag=Math.abs(z[m][n]);i=m;j=n;}
   if(mag<1e-18||mag<1e-12*Math.max(...z.map((a,k)=>Math.abs(a[k]))))break;
   const a=z[i][i],b=z[j][j],v=z[i][j],phi=.5*Math.atan2(2*v,b-a),c=Math.cos(phi),s=Math.sin(phi);
   for(let k=0;k<z.length;k++)if(k!==i&&k!==j){
     const x=z[i][k],y=z[j][k];
     z[i][k]=z[k][i]=c*x-s*y;z[j][k]=z[k][j]=s*x+c*y;
   }
   z[i][i]=c*c*a+s*s*b-2*c*s*v;z[j][j]=s*s*a+c*c*b+2*c*s*v;z[i][j]=z[j][i]=0;
 }
 return z.map((a,i)=>a[i]).filter(t=>t>1e-15).sort((a,b)=>b-a);
}
export function experiment(m:PathModel,opt:TrialOptions=defaultTrial){
 const {at,drive,links,returns,sw}=m,{input,shunt,scale,ron}=opt;
 if(![input,shunt,scale,ron].every(Number.isFinite)||input<.001||input>1000||shunt<.001||shunt>1e12||scale<.001||scale>1000||ron<.001||ron>1e9)
   throw Error('请检查试验电压、阻值和倍率。');
 const sorted=links.filter(e=>e.kind==='R').sort((a,b)=>a.ref.localeCompare(b.ref,'en',{numeric:true}));
 const jumper=links.find(e=>e.kind==='jumper');
 const low=links.some(e=>e.kind!=='C'&&returns.some(id=>e.a===id||e.b===id));
 const edit=opt.edit??(sw?'switch':jumper?'open':low?'R:'+sorted[0].ref:'load');
 if(edit==='switch'&&!sw||edit==='open'&&!jumper||!['open','switch','load',...sorted.map(s=>'R:'+s.ref)].includes(edit))throw Error('该支路条件不适用。');
 const caption=edit==='switch'?sw!.drain.part.ref+' 的 D-S 从断开改为 '+ron+' Ω':
   edit==='open'?'断开 '+jumper!.ref:edit==='load'?'测点新增 '+shunt+' Ω 到参考零电位':edit.slice(2)+' 的阻值乘 '+scale;
 const run=(after:boolean)=>{
   const parts:DcPart[]=[drive,...returns].map((id,k)=>({id:'port'+k,type:'V',a:id,b:null,value:k===0?input:0}));
   for(const e of links){
     if(e.kind==='C'||e.kind==='jumper'&&after&&edit==='open')continue;
     parts.push({type:'R',id:'part:'+e.ref,a:e.a,b:e.b,value:e.value*(after&&edit==='R:'+e.ref?scale:1)});
   }
   if(after&&edit==='load')parts.push({type:'R',id:'testLoad',a:at.net,b:null,value:shunt});
   if(after&&edit==='switch')parts.push({type:'R',id:'switch',a:sw!.drain.net.id,b:sw!.source.net.id,value:ron});
   const dc=solved(parts,at.net);
   const unloaded=parts.map(e=>e.type==='V'?{...e,value:0}:e);
   const test=solved([...unloaded,{id:'test',type:'I',a:null,b:at.net,value:1}],at.net);
   const rth=test.nodes.get(at.net)!;
   const v=dc.nodes.get(at.net)!;
   const modes=rcModes(parts,links.filter(e=>e.kind==='C'),at.net);
   const contributions=sorted.map(e=>({ref:e.ref,current:dc.branches.get('part:'+e.ref)!.amps,
     // Adjoint of G: first derivative of probe voltage with respect to log(R).
     sensitivity:(test.nodes.get(e.a)!-test.nodes.get(e.b)!)*dc.branches.get('part:'+e.ref)!.amps}));
   if(!Number.isFinite(v+rth)||rth<0)throw Error('测点求解不可靠。');
   const source=-dc.branches.get('port0')!.amps;
   const draw=Math.abs(source)<1e-15?0:source;
   return {v,rth,beta:v/input,modes,contributions,nodes:dc.nodes,kcl:dc.maxKcl,draw,
     impedance:test.nodes,branches:dc.branches};
 };
 const a=run(false),b=run(true);
 const changed=sorted.filter((e,i)=>{
   const u=a.contributions[i].current,w=b.contributions[i].current;
   return Math.abs(u-w)>Math.max(1e-13,1e-7*Math.max(Math.abs(u),Math.abs(w)));
 }).map(e=>e.ref);
 // Exact compensation theorem for one changed branch. Apply its missing
 // old-state current to the *new* network. Vsense / Iport follows from
 // reciprocity, using the independent 1 A output-impedance measurement.
 const branch=edit==='open'?jumper:links.find(e=>'R:'+e.ref===edit);
 const left=branch?.a??(edit==='switch'?sw!.drain.net.id:at.net);
 const right=branch?.b??(edit==='switch'?sw!.source.net.id:null);
 const z=(nodes:Map<string,number>)=>nodes.get(left)!-(right===null?0:nodes.get(right)!);
 const old=branch?a.branches.get('part:'+branch.ref)!.amps:0;
 const newG=edit==='open'?0:1/(edit==='switch'?ron:edit==='load'?shunt:branch!.value*scale);
 const compensation=old-newG*z(a.nodes),transfer=z(b.impedance),delta=transfer*compensation;
 const residual=Math.abs(delta-(b.v-a.v));
 if(!Number.isFinite(residual)||residual>1e-9+1e-7*Math.max(Math.abs(a.v),Math.abs(b.v)))
   throw Error('支路等效注入与两次节点求解不一致，暂停推演。');
 const effect={left,right,compensation,transfer,delta,residual};
 return {a,b,edit,caption,changed,options:opt,effect};
}
export function portLabels(m:PathModel){
 const name=(id:string)=>netLabel(m.g.ix,m.g.ix.nets.get(id)!);
 return {name,drive:name(m.drive),low:m.returns.map(name),external:m.others.map(pinTag)};
}
// A divider driving one lumped shunt on the measured node has a single
// low-pass pole. A feed-forward capacitor cannot be reduced to that model.
export function sensePath(m:PathModel,r:ReturnType<typeof experiment>){
 const {g,focus,at,drive,links,returns}=m;
 if(m.sw||!returns.length||returns.some(id=>rail(g.ix.nets.get(id)!)!=='gnd')||
    ![r.a,r.b].every(t=>t.beta>0&&t.beta<1&&t.rth>0))return;
 const onChip=g.parts.get(focus.part.id)??[];
 const output=onChip.find(t=>t.net.id===drive&&/^(?:V?OUT|VO)\d*$/.test(label(t)));
 const feedback=/^(?:FB|VFB|SENSE|VSENSE|ADJ)\d*$/.test(label(focus));
 const caps=links.filter(x=>x.kind==='C');
 const single=caps.length>0&&caps.every(x=>
   x.a===at.net&&returns.includes(x.b)||x.b===at.net&&returns.includes(x.a));
 const condition=(a:typeof r.a)=>({beta:a.beta,filter:single&&a.modes.length===1?1/(2*Math.PI*a.modes[0]):undefined});
 const shunts=(g.edges.get(drive)??[]).filter(e=>e.type==='C'&&returns.includes(e.to.net.id));
 const sum=shunts.reduce((x,e)=>x+Number(e.value),0);
 const outputCaps=output&&feedback&&shunts.length&&Number.isFinite(sum)&&sum>0&&
     !g.cautions(drive).uncertain&&shunts.every(e=>e.value!>0)?
     {value:sum,refs:shunts.map(e=>e.from.part.ref)}:undefined;
 return {before:condition(r.a),after:condition(r.b),rc:single,hasCaps:!!caps.length,
   linked:output&&feedback?pinTag(output):undefined,outputCaps};
}
// Follow a real gate only through a distinct, independently solvable RC network.
export function gateStep(m:PathModel,input:number,threshold:number){
 if(!m.sw||!(threshold>0&&Number.isFinite(threshold)))return;
 const t=m.sw.gate;
 const gate=discover(m.g,{id:t.part.id,net:t.net.id,pin:t.pin.pin});
 if(!gate||gate.sw||gate.links.some(e=>e.kind==='jumper')||
   gate.nets.some(n=>!gate.returns.includes(n.id)&&m.nets.includes(n))||
   gate.returns.some(n=>n!==m.sw!.source.net.id))return;
 if(!gate.links.filter(e=>e.kind==='C').every(e=>[e.a,e.b].includes(t.net.id)&&[e.a,e.b].includes(m.sw!.source.net.id)))return;
 const a=experiment(gate,{...defaultTrial,input,edit:'load'}).a;
 if(a.modes.length!==1)return;
 const tau=a.modes[0];
 return {gate,a,tau,threshold,input,time:a.v>threshold?-tau*Math.log1p(-threshold/a.v):undefined};
}
