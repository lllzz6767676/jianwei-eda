import {solveLinear, type DcPart, type DcReading, type DcResult} from './dc-solver';

// Is in A, n dimensionless and rs in ohms, with no temperature extrapolation.
// Match ngspice 38's physical constants at its nominal temperature of 27 °C.
const vt=0.025864917007157463; // kT/q = 300.15 × 1.38064852e-23 / 1.6021766208e-19
export type DiodeModel={is:number;n:number;rs:number};
export type Junction=DiodeModel&{type:'D';id:string;a:string|null;b:string|null};
export type Element=DcPart|Junction;
const valid=({is,n,rs}:DiodeModel)=>is>=1e-40&&is<=1e-3&&n>=.5&&n<=8&&rs>=0&&rs<=1e6;
const error=(message:string)=>({ok:false as const,code:'invalid' as const,message});
type LinearPoint=Extract<DcResult,{ok:true}>;
export type Point=Exclude<DcResult,LinearPoint>|(LinearPoint&{
  iterations:number; slopes:Map<string,number>; mismatch:number;
});

// The two forward points identify Is and n only when Rs is supplied.
// Solve the ratio of log1p terms in log(Is), without dropping the "-1".
export function fitDiode(v1:number,i1:number,v2:number,i2:number,rs:number):DiodeModel|undefined{
  const a=v1-i1*rs,b=v2-i2*rs;
  if(![a,b,i1,i2,rs].every(Number.isFinite)||!(a>0&&b>a&&i1>0&&i2>i1))return;
  let lo=-40,hi=-3;
  for(let i=0;i<64;i++){
    const mid=(lo+hi)/2,is=10**mid;
    if(Math.log1p(i2/is)/Math.log1p(i1/is)<b/a)lo=mid;
    else hi=mid;
  }
  const is=10**((lo+hi)/2),n=a/(vt*Math.log1p(i1/is)),p={is,n,rs};
  if(valid(p)&&Math.abs(n*vt*Math.log1p(i2/is)-b)<1e-10*b)return p;
}

// Tangent at normalized junction voltage z = Vj / (n Vt).
// Eliminate the internal series node algebraically. The Norton pair spans
// the physical terminals, so reported power includes I²Rs.
function tangent(p:Junction,z:number){
  const w=p.n*vt,y=p.is*Math.exp(z),den=w+p.rs*y;
  return {g:y/den,offset:w*(p.is*Math.expm1(z)-z*y)/den};
}
export function operatingPoint(parts:readonly Element[],requested:readonly string[]=[]):Point{
  const ds=parts.filter((p):p is Junction=>p.type==='D');
  const slopes=new Map<string,number>();
  if(!ds.length){
    const r=solveLinear(parts as DcPart[],requested);
    return r.ok?{...r,iterations:0,mismatch:0,slopes}:r;
  }
  if(ds.length>32)return error('非线性网络超过 32 个结，请缩小范围。');
  if(ds.some(p=>!valid(p)||!p.id))return error('请核对二极管 IS、N 和 RS。');
  const ids=new Set(parts.map(p=>p.id));
  if(ids.size!==parts.length)return error('支路标识重复。');
  const fixed=parts.filter((p):p is DcPart=>p.type!=='D');
  let prefix=':d:';
  while(parts.some(p=>p.id.startsWith(prefix)))prefix+=':';
  const z=ds.map(()=>0);
  for(let iterations=1;iterations<=80;iterations++){
    const linear=fixed.slice();
    const tangents=ds.map((p,i)=>{
      const t=tangent(p,z[i]),{a,b,id}=p;
      if(Number.isFinite(1/t.g))linear.push({type:'R',a,b,id:prefix+i,value:1/t.g});
      linear.push({type:'I',a,b,id,value:t.offset});
      return t;
    });
    const r=solveLinear(linear,requested);
    if(!r.ok)return r;
    const get=(k:string|null)=>k===null?0:r.nodes.get(k)!;
    let done=true,mismatch=0;
    const branches=new Map<string,DcReading>();
    for(const p of fixed)branches.set(p.id,r.branches.get(p.id)!);
    for(const [i,p] of ds.entries()){
      const t=tangents[i],v=get(p.a)-get(p.b),pred=t.g*v+t.offset;
      const next=(v-p.rs*pred)/(p.n*vt),step=next-z[i];
      if(!Number.isFinite(next))return error('二极管工作点超出数值范围。');
      // Limit forward jumps before evaluating exp. Never report a clipped
      // result. A converged step must satisfy the original device equation.
      if(Math.abs(step)>1e-8){
        done=false;
        z[i]=step>2&&next>0?Math.max(z[i],0)+Math.log1p(next-Math.max(z[i],0)):next;
        if(z[i]>150||z[i]<-1e12)return error('结电压超限，请检查极性、限流和电流源。');
        continue;
      }
      z[i]=next;
      const amps=p.is*Math.expm1(next);
      const err=Math.abs(amps-pred);
      if(err>1e-14+1e-10*Math.abs(amps))done=false;
      mismatch=Math.max(mismatch,err);
      slopes.set(p.id,tangent(p,next).g);
      branches.set(p.id,{volts:v,amps,watts:v*amps});
    }
    if(!done)continue;
    // Re-check conservation on physical currents, excluding all tangent stamps.
    const balance=new Map<string|null,number>();
    let power=0,total=0,maxKcl=0;
    for(const p of parts){
      const {amps,watts}=branches.get(p.id)!;
      for(const [net,sign] of [[p.a,1],[p.b,-1]] as const)
        balance.set(net,(balance.get(net)??0)+sign*amps);
      power+=watts;total+=Math.abs(watts);
    }
    for(const b of balance.values())maxKcl=Math.max(maxKcl,Math.abs(b));
    if(!(maxKcl<=1e-10&&Math.abs(power)<=1e-10+1e-9*total))break;
    return {...r,branches,iterations,slopes,mismatch,maxKcl,powerError:Math.abs(power)};
  }
  return error('非线性求解未收敛或守恒残差超限，未采用最后一次迭代。');
}

export function portResistance(parts:readonly Element[],probe:string,slopes:Map<string,number>){
  const small:DcPart[]=[];
  for(const p of parts){
    if(p.type==='D'){
      const value=1/slopes.get(p.id)!;
      if(Number.isFinite(value))small.push({type:'R',id:p.id,a:p.a,b:p.b,value});
    }else small.push(p.type==='V'||p.type==='I'?{...p,value:0}:p);
  }
  let id='test';
  while(small.some(p=>p.id===id))id+='_';
  const r=solveLinear([...small,{type:'I',a:null,b:probe,id,value:.001}]);
  if(r.ok)return r.nodes.get(probe)!/.001;
}
