import {solveLinear,type DcPart,type DcResult} from './dc-solver';

type Node=string|null;
type Linear=Extract<DcResult,{ok:true}>;
type Region='low'|'linear'|'high';
export type Amplifier={id:string;out:string;plus:Node;minus:Node;gain:number;low:number;high:number};
export type Fet={id:string;d:Node;s:Node;g:Node;type:'NMOS'|'PMOS';threshold:number;beta:number;lambda:number};
export type ActivePoint={dc:Linear;amps:Region[];fets:{id:string;region:string;amps:number;gm:number;gds:number}[];
  steps:number;currentError:number;voltageError:number};
const at=(r:Linear,n:Node)=>n===null?0:r.nodes.get(n)!;
const validNode=(n:Node)=>n===null||typeof n==='string'&&!!n;
const failure=(message:string)=>({ok:false as const,message});

// Shichman–Hodges with bulk tied to source. Derivatives are for physical
// Id (D -> S) against physical Vgs and Vds, including the PMOS sign change.
// Reverse bias gets a smooth numerical extension only during the iteration.
// A final reverse Vds needs a body diode model and is never accepted.
function law(f:Fet,vgs:number,vds:number){
  const k=f.type==='NMOS'?1:-1;
  const x=k*vgs-f.threshold,y=k*vds;
  if(x<=0)return {region:'截止',amps:0,gm:0,gds:0};
  const v=Math.min(x,y),q=f.beta*(x*v-.5*v*v),m=1+f.lambda*y;
  return {amps:k*q*m,gm:f.beta*v*m,gds:f.beta*(x-v)*m+f.lambda*q,
    region:y<x?'三极区':'饱和区'};
}

// Each clip state gives one affine MNA problem. Enumerating all states
// retains multiple roots in positive feedback instead of picking one rail.
export function activePoints(parts:readonly DcPart[],amps:readonly Amplifier[],fets:readonly Fet[]=[]){
  if(amps.length>4||fets.length>8||parts.length>100)return failure('有源子网过大，请缩小范围。');
  const names=[...parts,...amps,...fets].map(p=>p.id);
  if(names.some(s=>!s)||new Set(names).size!==names.length||
    amps.some(a=>!a.out||![a.out,a.plus,a.minus].every(validNode)||![a.gain,a.low,a.high].every(Number.isFinite)||
      !(a.low<a.high&&a.gain>0&&a.gain<=1e9))||
    fets.some(f=>![f.d,f.s,f.g].every(validNode)||f.d===f.s||!['NMOS','PMOS'].includes(f.type)||
      ![f.threshold,f.beta,f.lambda].every(Number.isFinite)||!(f.threshold>0&&f.beta>0&&f.lambda>=0)))
    return failure('检查器件编号、控制端、极性、增益或模型参数。');
  let prefix='@';
  while(names.some(x=>x.startsWith(prefix)))prefix+='@';
  const required=[...new Set([...amps.flatMap(a=>[a.plus,a.minus]),...fets.flatMap(f=>[f.g,f.s,f.d])].filter((x):x is string=>x!==null))];
  const points:ActivePoint[]=[];
  let why='',unresolved=0;
  for(let mask=0;mask<3**amps.length;mask++){
    const states=amps.map((_,i):Region=>(['linear','low','high'] as const)[Math.floor(mask/(3**i))%3]);
    const fixed=parts.slice();
    amps.forEach((a,i)=>{
      const base={id:a.id,a:a.out,b:null};
      fixed.push(states[i]==='linear'?{...base,type:'E',plus:a.plus,minus:a.minus,value:a.gain}:
        {...base,type:'V',value:states[i]==='low'?a.low:a.high});
    });
    const bias=fets.map(()=>[0,0]);
    let settled=false;
    for(let steps=1;steps<=100;steps++){
      const linear=fixed.slice();
      const tangents=fets.map((f,j)=>{
        const [u,v]=bias[j],m=law(f,u,v);
        const base={a:f.d,b:f.s},id=prefix+j;
        const offset=m.amps-m.gm*u-m.gds*v;
        linear.push({...base,id:id+'m',type:'G',plus:f.g,minus:f.s,value:m.gm},
          {...base,id:id+'d',type:'G',plus:f.d,minus:f.s,value:m.gds},
          {...base,id:id+'i',type:'I',value:offset});
        return m;
      });
      const dc=solveLinear(linear,required);
      if(!dc.ok){why=dc.message;break;}
      let currentError=0,reverse=false;
      const values=fets.map((f,j)=>{
        const u=at(dc,f.g)-at(dc,f.s),v=at(dc,f.d)-at(dc,f.s);
        const [a,b]=bias[j],du=u-a,dv=v-b,t=tangents[j];
        const m=law(f,u,v),err=Math.abs(m.amps-(t.amps+t.gm*du+t.gds*dv));
        currentError=Math.max(currentError,err);
        if((f.type==='NMOS'?v:-v)<-1e-9)reverse=true;
        const step=Math.max(1,Math.abs(du)/.5,Math.abs(dv)/1.5);
        bias[j]=[a+du/step,b+dv/step];
        return {id:f.id,...m};
      });
      if(!(currentError<=1e-12))continue;
      const voltageError=amps.reduce((err,a)=>Math.max(err,Math.abs(at(dc,a.out)-
        Math.max(a.low,Math.min(a.high,a.gain*(at(dc,a.plus)-at(dc,a.minus)))))),0);
      settled=true;
      if(!(voltageError<=1e-7))break;
      if(reverse){why='漏源反偏，需体二极管模型。';unresolved++;break;}
      if(!points.some(p=>[...dc.nodes].every(([n,v])=>Math.abs(at(p.dc,n)-v)<1e-9)))
        points.push({dc,amps:states,fets:values,currentError,voltageError,steps});
      break;
    }
    if(!settled)unresolved++;
  }
  if(!points.length)return failure(why||'没有找到自洽的直流解，检查反馈与边界。');
  return {ok:true as const,points,unresolved};
}

// Solve the passive embedding with an independent output drive. Superposition
// gives d(V+ − V−)/dVout and d(V+ − V−)/dVin for bridges as well as dividers.
// The finite gain, not a virtual-short assumption, sets both clip boundaries.
export function loopStudy(network:readonly DcPart[],a:Amplifier,drive?:string){
  const delta=(out:number,input:number)=>{
    const parts=network.slice();
    parts.push({type:'V',a:a.out,b:null,id:a.id,value:out});
    if(drive)parts.push({type:'V',a:drive,b:null,id:'input:'+a.id,value:input});
    const r=solveLinear(parts);
    return r.ok?at(r,a.plus)-at(r,a.minus):NaN;
  };
  const zero=delta(0,0),feedback=delta(1,0)-zero,input=delta(0,1)-zero;
  if(![zero,feedback,input,a.gain,a.low,a.high].every(Number.isFinite)||a.gain<=0||a.low>=a.high)return;
  const slope=1/a.gain-feedback;
  const edge=(v:number)=>(slope*v-zero)/input;
  return {feedback,input,zero,positive:feedback>1e-10,regenerative:slope<0,
    gain:Math.abs(slope)>1e-12?input/slope:undefined,
    ...(drive&&Math.abs(input)>1e-10?{atLow:edge(a.low),atHigh:edge(a.high)}:{})};
}
