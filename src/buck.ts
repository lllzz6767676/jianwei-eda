// Piecewise affine power stage. SI units, rectangular fixed-duty PWM.
// State is inductor current and ideal capacitor voltage (behind the ESR).
export type Buck={
  vin:number; duty:number; hz:number; L:number; C:number; load:number; after:number;
  dcr:number; esr:number; high:number; low:number; temp:number; alpha:number;
  diode:boolean; drop:number; cycles:number;
};
export type Loop={gain:number; zero:number; pole:number; beta:number; ramp:number; delay:number};
export type Sample={t:number;i:number;v:number};
export const demoBuck:Buck={vin:12,duty:0.42,hz:400e3,L:10e-6,C:47e-6,load:6,after:3,
  dcr:0.055,esr:0.025,high:0.04,low:0.025,temp:75,alpha:0.00393,diode:false,drop:0.42,cycles:800};
export const demoLoop:Loop={gain:.12,zero:900,pole:45000,beta:.2,ramp:1.5,delay:0};
const inside=(n:number,l:number,r:number)=>Number.isFinite(n)&&l<=n&&n<=r;
function validate(p:Buck){
  const {vin,duty,hz,L,C,load,after,dcr,esr,high,low,temp,alpha,drop,cycles}=p;
  if(!inside(vin,.01,1000)||!inside(duty,.001,.999)||!inside(hz,100,1e8)||
     !inside(L,1e-9,1)||!inside(C,1e-12,.5)||![load,after].every(x=>inside(x,.001,1e7))||
     ![dcr,esr,high,low,drop].every(x=>inside(x,0,100))||!inside(temp,-100,250)||
     !inside(alpha,0,.01)||!inside(cycles,20,5000)||!Number.isInteger(cycles)||typeof p.diode!=='boolean')
    throw Error('请核对输入范围、单位和周期数（20 至 5000）。');
  const copper=dcr*(1+alpha*(temp-25));
  if(copper<0)throw Error('线性温度系数超出适用范围。');
  return copper;
}
type State={i:number;c:number};
const volts=(x:State,p:Buck,R:number)=>(x.c+p.esr*x.i)*R/(R+p.esr);
// exp(A t) for a real 2x2 matrix, factoring out the DC equilibrium.
// Distinct decay rates avoid cosh overflow for an overdamped network.
function phase(p:Buck,R:number,r:number,u:number){
  const {L,C,esr}=p,k=R/(R+esr);
  const a=-(r+k*esr)/L,b=-k/L,c=k/C,d=-1/(C*(R+esr));
  const m=(a+d)/2,h=(a-d)/2,w2=h*h+b*c,w=Math.sqrt(Math.abs(w2));
  const i0=u/(R+r),v0=i0*R;
  const det=(R+r)/(L*C*(R+esr));
  return (dt:number)=>{
    let e:number,f:number;
    if(w*dt<1e-5){
      const z=w2*dt*dt;
      e=Math.exp(m*dt)*(1+z/2);f=Math.exp(m*dt)*dt*(1+z/6);
    }else if(w2>0){
      const lo=Math.exp((m-w)*dt),hi=Math.exp(det/(m-w)*dt);
      e=(hi+lo)/2;f=(hi-lo)/(2*w);
    }else{
      e=Math.exp(m*dt)*Math.cos(w*dt);f=Math.exp(m*dt)*Math.sin(w*dt)/w;
    }
    return (x:State)=>{
      const i=x.i-i0,v=x.c-v0;
      return {i:i0+(e+h*f)*i+b*f*v,c:v0+c*f*i+(e-h*f)*v};
    };
  };
}
export function runBuck(p:Buck,subdiv=12){
  const copper=validate(p);
  if(!Number.isInteger(subdiv)||!inside(subdiv,4,96))throw Error('采样数超出范围。');
  const T=1/p.hz,n=Math.max(subdiv,Math.ceil(10*T/Math.sqrt(p.L*p.C)));
  if(n>160||n*p.cycles>400000)throw Error('谐振频率与开关频率或观察时长不匹配，请缩短时间或核对单位。');
  let x:State={i:0,c:0},t=0,minimum=0,peak=0,overshoot=0,dip=Infinity;
  const trace:Sample[]=[];
  function span(R:number,initial:boolean){
    const segments=[true,false].map(on=>{
      const dt=T*(on?p.duty:1-p.duty)/n;
      const flow=phase(p,R,copper+(on?p.high:p.low),on?p.vin:p.diode?-p.drop:0);
      return {dt,flow,next:flow(dt),on};
    });
    let last=0,prev=0,dcm=false,vmin=Infinity,vmax=-Infinity,imin=Infinity,imax=-Infinity;
    const ripple:Sample[]=[];
    for(let j=0;j<p.cycles;j++){
      const final=j===p.cycles-1;
      let integral=0,zero=false;
      const left={...x};
      const record=()=>{
        const v=volts(x,p,R);
        peak=Math.max(peak,x.i);minimum=Math.min(minimum,x.i);
        if(initial)overshoot=Math.max(overshoot,v);else dip=Math.min(dip,v);
        if(final){
          vmin=Math.min(vmin,v);vmax=Math.max(vmax,v);
          imin=Math.min(imin,x.i);imax=Math.max(imax,x.i);
          ripple.push({t,i:x.i,v});
        }
        return v;
      };
      let v=record();
      if(j%Math.ceil(p.cycles/260)===0||final)trace.push({t,i:x.i,v});
      for(const {dt,flow,next,on} of segments){
        for(let k=0;k<n;k++){
          let y=next(x);
          if(!on&&p.diode&&y.i<=0){
            // Locate the zero-current event inside this step. The output
            // then discharges through R + ESR with the rectifier open.
            let lo=0,hi=dt;
            if(x.i>0)for(let b=0;b<32;b++){
              const q=(lo+hi)/2;
              if(flow(q)(x).i>0)lo=q;else hi=q;
            }
            y={i:0,c:flow(lo)(x).c*Math.exp(-(dt-lo)/((R+p.esr)*p.C))};
            zero=true;
          }
          if(p.diode&&on&&y.i< -1e-8)throw Error('高侧出现反向电流，请核对整流方式和工作点。');
          x=y;t+=dt;
          const end=record();
          integral+=dt*(v+end)/2;v=end;
        }
      }
      prev=last;last=integral/T;dcm=zero;
      if(final){
        const settled=Math.abs(last-prev)<=1e-5*Math.max(.01,Math.abs(last))&&
          Math.abs(x.i-left.i)<=1e-5*Math.max(.01,Math.abs(imax),Math.abs(imin))&&
          Math.abs(x.c-left.c)<=1e-5*Math.max(.01,Math.abs(last));
        if(![last,prev,imin,imax,vmax,vmin].every(Number.isFinite))throw Error('数值溢出。');
        return {mean:last,pp:vmax-vmin,imin,imax,settled,dcm,ripple};
      }
    }
    throw Error('观察时长不足。');
  }
  const before=span(p.load,true);
  // ESR permits an instantaneous output step, while iL and vC stay continuous.
  trace.push({t,i:x.i,v:volts(x,p,p.load)});
  const after=span(p.after,false);
  trace.push({t,i:x.i,v:volts(x,p,p.after)});
  return {copper,before,after,peak,minimum,overshoot,dip,trace};
}

// Averaged CCM voltage-mode duty-to-output plant with ESR and series losses.
// Compensator K (1+wz/s)/(1+s/wp). Phase is continuously unwrapped.
export function loopResponse(p:Buck,l:Loop,f:number){
  const copper=validate(p);
  if(![l.gain,l.zero,l.pole,l.beta,l.ramp,f].every(x=>inside(x,1e-10,1e12))||
    l.beta>1||l.zero>=l.pole||!inside(l.delay,0,10/p.hz))throw Error('请核对补偿器零极点、采样系数、延时和斜坡幅值。');
  const R=p.after,r=copper+p.duty*p.high+(1-p.duty)*p.low;
  const vf=p.diode?p.drop:0;
  const I=(p.duty*p.vin-(1-p.duty)*vf)/(R+r);
  const drive=p.vin+vf-I*(p.high-p.low);
  if(I<=0||drive<=0)throw Error('没有正向连续导通工作点。');
  const w=2*Math.PI*f,x=w*p.C*p.esr,y=w*p.C*(1+p.esr/R);
  const re=1+r/R-w*p.L*y,im=x+w*p.L/R+r*y;
  const gain=drive*Math.hypot(1,x)/Math.hypot(re,im)*l.beta*l.gain/l.ramp*
    Math.hypot(1,l.zero/f)/Math.hypot(1,f/l.pole);
  const phase=Math.atan(x)-Math.atan2(im,re)-Math.atan(l.zero/f)-Math.atan(f/l.pole)-w*l.delay;
  return {f,db:20*Math.log10(gain),phase:phase*180/Math.PI};
}
export function margins(p:Buck,l:Loop,s:ReturnType<typeof runBuck>){
  if(!s.after.settled||s.after.dcm||s.after.imin<=0)
    return {reason:'末段未收敛或电流过零，不报告连续导通环路裕量。',crossings:[],curve:[]};
  const curve:ReturnType<typeof loopResponse>[]=[],crossings=[];
  const top=p.hz/10;
  for(let k=0;k<=800;k++){
    const pt=loopResponse(p,l,top*10**((k-800)/100)),prev=curve.at(-1);
    if(prev&&((prev.db>0&&pt.db<=0)||(prev.db<0&&pt.db>=0))){
      let a=prev,b=pt;
      for(let j=0;j<36;j++){
        const q=loopResponse(p,l,Math.sqrt(a.f*b.f));
        if((q.db>0)===(a.db>0))a=q;else b=q;
      }
      crossings.push({f:b.f,margin:180+b.phase,falling:prev.db>pt.db});
    }
    curve.push(pt);
  }
  const reason=crossings.length!==1||!crossings[0].falling||curve.at(-1)!.db>=0?
    '可信频带内无唯一向下穿越，不能据此判稳。':'';
  return {curve,crossings,reason};
}
