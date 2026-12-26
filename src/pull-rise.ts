// A released, open-drain line settling towards a single ideal supply.
// This bounds only the 30–70% edge time, not logic levels or sink current.
export type RiseInput={pf:string;ns:string;external:string};
export function riseBudget(local:number,input:RiseInput){
 const number=(text:string)=>{
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text.trim()))throw Error('请输入正数。');
  return Number(text);
 };
 const pf=number(input.pf),ns=number(input.ns),ext=number(input.external);
 if(![local,pf,ns,ext].every(Number.isFinite)||local<=0||pf<=0||ns<=0||ext<0||Math.max(local,pf,ns,ext)>1e12)
  throw Error('电容、上限和局部电阻必须为正，外接项填 0 表示已确认没有。');
 const r=ext?1/(1/local+1/ext):local;
 const k=Math.log(7/3);
 const time=k*r*pf/1000;
 const limit=1000*ns/(k*r);
 if(!(time>0&&limit>0&&Number.isFinite(time+limit)))throw Error('计算超出范围。');
 return {r,time,limit,meets:time<=ns};
}
