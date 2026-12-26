// Cycle-resolved voltage-mode PWM. State is [inductor A, capacitor V,
// filtered sense V, integrator duty]. Inverting output uses positive magnitude
// for feedback and negative polarity only at the external measurement port.
import {demoBuck,type Buck} from './buck';
export type Topology='buck'|'boost'|'inverse';
export type Control=Omit<Buck,'duty'> & {
  topology:Topology; ref:number; beta:number; kp:number; ki:number; filter:number;
  tracking:number; start:number; min:number; max:number; limit:number; line:number;
};
const {duty:unused,...base}=demoBuck;
export const nominal:Control={...base,topology:'buck',line:12,load:5,after:2.5,
  ref:1,beta:.2,kp:.064,ki:3600,filter:60000,tracking:24000,start:.00048,
  min:.01,max:.88,limit:6,cycles:1200};
type X=[number,number,number,number];
export type Cycle={t:number;v:number;i:number;d:number;min:number;max:number;peak:number;low:number;
  cut:boolean;zero:boolean;clamped:boolean;error:number};
type Detail={t:number;v:number;i:number;gate:number};
const ok=(x:number,lo:number,hi:number)=>Number.isFinite(x)&&x>=lo&&x<=hi;
const clip=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v));
const combine=(x:X,d:X,h:number):X=>[x[0]+h*d[0],x[1]+h*d[1],x[2]+h*d[2],x[3]+h*d[3]];
function plant(p:Control,steps:number){
 const {topology,ref,beta,kp,ki,hz,L,C,esr,min,max,cycles}=p;
 if(!['buck','boost','inverse'].includes(topology)||typeof p.diode!=='boolean'||
   ![p.vin,p.line,ref].every(x=>ok(x,.001,500))||!ok(beta,.0001,1)||!ok(kp,0,100)||!ok(ki,.01,1e8)||
   !ok(p.tracking,0,1e8)||!ok(p.filter,1e-6,5e7)||!ok(hz,500,1e7)||!ok(L,1e-9,1)||!ok(C,1e-10,1)||
   !ok(p.start,0,cycles/hz*.9)||!ok(min,0,.95)||!ok(max,min+.001,.995)||
   ![p.load,p.after].every(x=>ok(x,.001,1e6))||![p.dcr,esr,p.high,p.low,p.drop].every(x=>ok(x,0,100))||
   !ok(p.temp,-100,250)||!ok(p.alpha,0,.01)||!ok(p.limit,.001,1e5)||
   !Number.isInteger(cycles)||!ok(cycles,40,6000)||!Number.isInteger(steps)||!ok(steps,8,160))
    throw Error('核对单位、限幅和时长。每段 40 至 6000 周期，软启动不超过首段的 90%。');
 const r=p.dcr*(1+p.alpha*(p.temp-25)),T=1/hz,omega=2*Math.PI*p.filter;
 if(r<0)throw Error('温度修正后电阻无效。');
 // Bound RK4 steps in terms of the fastest electrical/compensator mode.
 const scale=Math.max(omega,p.tracking,1/Math.sqrt(L*C),
   (r+esr+Math.max(p.high,p.low))/L,1/((Math.min(p.load,p.after)+esr)*C));
 const n=Math.max(steps,Math.ceil(scale*T*6));
 if(n>250||n*cycles>350000)throw Error('时间尺度跨度过大，请检查 L、C、补偿器和观察周期。');
 const sign=topology==='inverse'?-1:1;
 const reference=(time:number)=>ref*(p.start?Math.min(1,time/p.start):1);
 const raw=(x:X,t:number)=>x[3]+kp*(reference(t)-x[2]);
 function step(initial:X,j:number,detail?:Detail[]){
   const R=j<cycles?p.load:p.after,vIn=j<cycles?p.vin:p.line,t0=j*T;
   const gain=R/(R+esr);
   let x=initial,u=0,area=0,charge=0,cut=false,zero=false,clamped=false;
   let low=Infinity,peak=-Infinity,lo=Infinity,hi=-Infinity;
   const sample=(s:X,k:number)=>(s[1]+esr*k*s[0])*gain;
   // k routes the inductor to the output. m routes the input to the inductor.
   function advance(on:boolean,end:number){
     const k=on&&topology!=='buck'?0:1;
     const m=on||topology==='boost'?1:0;
     const emf=m*vIn-(!on&&p.diode?p.drop:0);
     const series=r+(on?p.high:p.low);
     const deriv=(s:X,v:number,blocked:boolean):X=>{
       const voltage=sample(s,blocked?0:k),error=reference(t0+v*T)-s[2],cmd=s[3]+kp*error;
       return [blocked?0:(emf-k*voltage-series*s[0])/L,
         ((blocked?0:k*s[0])-voltage/R)/C,
         omega*(beta*voltage-s[2]),ki*error+p.tracking*((cut?duty:clip(cmd,min,max))-cmd)];
     };
     const integrate=(h:number,blocked:boolean):X=>{
       const dt=T*h,d1=deriv(x,u,blocked),d2=deriv(combine(x,d1,dt/2),u+h/2,blocked),
         d3=deriv(combine(x,d2,dt/2),u+h/2,blocked),d4=deriv(combine(x,d3,dt),u+h,blocked);
       return x.map((v,q)=>v+dt*(d1[q]+2*d2[q]+2*d3[q]+d4[q])/6) as X;
     };
     const record=()=>{
       const a=sample(x,k);
       peak=Math.max(peak,x[0]);low=Math.min(low,x[0]);lo=Math.min(lo,a);hi=Math.max(hi,a);
       if(detail)detail.push({t:t0+u*T,i:x[0],v:a*sign,gate:on?1:0});
     };
     record();
     const tripped=(s:X,v:number)=>v>=clip(raw(s,t0+v*T),min,max)||s[0]>=p.limit;
     let iter=0;
     while(u<end-1e-13){
       if(++iter>n*4+40)throw Error('开关边界未收敛。');
       if(on&&tripped(x,u)){cut=x[0]>=p.limit;break;}
       let h=Math.min(1/n,end-u);
       const blocked=!on&&p.diode&&x[0]<=0&&emf<=sample(x,0);
       if(blocked)zero=true;
       let next=integrate(h,blocked);
       const trip=on&&tripped(next,u+h);
       const stop=!on&&p.diode&&!blocked&&next[0]<0;
       const resume=blocked&&emf>sample(next,0);
       if(stop||trip||resume){
         let a=0,b=h;
         for(let it=0;it<29;it++){
           const c=(a+b)/2,y=integrate(c,blocked);
           if(trip?tripped(y,u+c):stop?y[0]<=0:emf>sample(y,0))b=c;else a=c;
         }
         h=b;next=integrate(h,blocked);
         if(stop){next[0]=0;zero=true;}
       }
       area+=h*(sample(x,k)+sample(next,k))/2;
       charge+=h*(x[0]+next[0])/2;
       u+=h;x=next;record();
       if(trip){cut=x[0]>=p.limit-1e-9;break;}
     }
   }
   let duty=0;
   advance(true,max);duty=u;clamped=duty<=min+1e-8||duty>=max-1e-8;
   advance(false,1);
   if(!x.every(v=>ok(v,-1e7,1e7))||!Number.isFinite(area))throw Error('状态发散，停止试算。');
   const row:Cycle={t:t0,v:area*sign,i:charge,d:duty,min:lo,max:hi,low,peak,cut,clamped,zero,error:area-ref/beta};
   return {x,row};
 }
 return {step,sign,r,n};
}
// Estimate the dominant cycle multiplier via the limit ||J^(2^k)||^(1/2^k).
// The cycle map includes PWM edge motion. Compare two perturbation sizes;
// withhold the estimate on non-smooth, limited or non-periodic orbits.
function multiplier(x:X,cycle:(x:X)=>X,epsilon:number){
 const cols=x.map((v,i)=>{
   const h=epsilon*Math.max(.1,Math.abs(v)),plus=[...x] as X,minus=[...x] as X;
   plus[i]+=h;minus[i]-=h;
   const a=cycle(plus),b=cycle(minus);
   return a.map((q,j)=>(q-b[j])/(2*h));
 });
 let mat=cols,log=0;
 for(let j=0;j<16;j++){
   const norm=Math.max(...mat.map(a=>a.reduce((acc,v)=>acc+Math.abs(v),0)));
   if(norm===0)return 0;
   log+=Math.log(norm)/2**j;
   const scaled=mat.map(a=>a.map(v=>v/norm));
   mat=scaled.map(a=>a.map((_,k)=>a.reduce((sum,v,i)=>sum+v*scaled[i][k],0)));
 }
 return Math.exp(log);
}
export function simulateControl(p:Control,steps=24){
 const {step,sign,r,n}=plant(p,steps),n0=p.cycles;
 const rows:Cycle[]=[],ripple:Detail[]=[];
 let x:X=[0,0,0,0],residual=Infinity;
 const target=p.ref/p.beta;
 for(let j=0;j<n0*2;j++){
   const t=step(x,j,j===2*n0-1?ripple:undefined);
   residual=Math.max(...x.map((v,k)=>Math.abs(v-t.x[k])/Math.max(.1,Math.abs(v))));
   rows.push(t.row);x=t.x;
 }
 const block=(a:Cycle[])=>{
   const end=a.at(-1)!,peak=Math.max(...a.map(s=>s.peak)),low=Math.min(...a.map(s=>s.low));
   const min=Math.min(...a.map(s=>s.min)),max=Math.max(...a.map(s=>s.max));
   let k=a.length-1;while(k>=0&&Math.abs(a[k].error)<=.02*target)k--;
   const recovery=a.length-1-k>=20?(k+1)/p.hz:undefined;
   return {end,peak,low,min,max,recovery,cuts:a.filter(t=>t.cut).length,
     clipped:a.filter(t=>t.clamped).length,off:a.filter(t=>t.zero).length};
 };
 const before=block(rows.slice(0,n0)),after=block(rows.slice(n0));
 const last=rows.slice(-20);
 const stable=residual<2e-5&&last.every(s=>Math.abs(s.v-after.end.v)<target*.0005);
 const warnings:string[]=[];
 if(!stable)warnings.push('末段未达到周期稳态，延长观察时间或复核参数。');
 if(p.topology==='boost'&&Math.max(p.vin,p.line)>target)warnings.push('升压级不能主动降压，输入可能超过目标。');
 if(before.cuts+after.cuts)warnings.push('触发逐周期关断。限流只截断主开关脉冲，不能限制输入直通或续流。');
 if(2*Math.PI*p.filter*n0/p.hz<3)warnings.push('单段观察时间不足取样时间常数的三倍，不宜据此判断稳定性。');
 if(after.recovery===undefined)warnings.push('阶跃后未连续 20 周期留在目标 ±2% 内。');
 if(Math.min(before.low,after.low)<-1e-5)warnings.push('存在反向电流，须核对整流方式及电源吸收能力。');
 let rho:number|undefined;
 if(stable&&2*Math.PI*p.filter*n0/p.hz>=3&&last.every(a=>!a.cut&&!a.zero&&!a.clamped&&a.low>1e-5)){
   const cycle=(a:X)=>step(a,2*n0).x;
   const a=multiplier(x,cycle,.0001),b=multiplier(x,cycle,.00005);
   if(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.002)rho=b;
 }
 return {target:target*sign,rows,ripple,before,after,rho,residual,stable,warnings,copper:r,steps:n};
}
