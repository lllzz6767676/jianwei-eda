import type {DcModel} from './dc-network';
import {operatingPoint} from './dc-junction';

export type SweepSample={input:number;volts:number;amps:number;diodes:number[]};
export function sweepDc(m:DcModel,source:string,start:number,stop:number,threshold?:number){
  const fail=(message:string)=>({ok:false as const,message});
  if(m.errors.size)return fail([...m.errors].join(' '));
  if(![start,stop,stop-start,threshold??0].every(Number.isFinite)||start===stop)
    return fail('扫描起止电压必须有效且不同。');
  const list=m.branches.slice(),index=list.findIndex(p=>p.type==='V'&&p.id===source);
  const supply=list[index];
  if(!supply||supply.type!=='V')return fail('所选电源未出现在该网络中，请选两侧共有的边界。');
  if(list.length>96)return fail('扫描限 96 条支路，请缩小范围。');
  const voltageSource=supply;
  const diodes=list.filter(p=>p.type==='D').map(p=>p.id);
  const samples:SweepSample[]=[];
  let problem='';
  function at(input:number){
    list[index]={...voltageSource,value:input};
    const r=operatingPoint(list,[m.probe]);
    if(!r.ok){
      problem='扫描至 '+Number(input.toPrecision(6))+' V 时停止。'+r.message;return;
    }
    return {input,volts:r.nodes.get(m.probe)!,amps:-r.branches.get(source)!.amps,
      diodes:diodes.map(id=>r.branches.get(id)!.amps)};
  }
  let crossing:number|undefined;
  for(let k=0;k<=20;k++){
    const y=at(k===20?stop:start+(stop-start)*(k/20));
    if(!y)return fail(problem);
    const last=samples.at(-1);
    samples.push(y);
    if(threshold===undefined||crossing!==undefined)continue;
    if(y.volts===threshold){crossing=y.input;continue;}
    if(!last||(last.volts<threshold)===(y.volts<threshold))continue;
    let l=last,h=y;
    for(let i=0;i<30;i++){
      const mid=at(l.input+(h.input-l.input)/2);
      if(!mid)return fail(problem);
      if((mid.volts<threshold)===(l.volts<threshold))l=mid;
      else h=mid;
    }
    crossing=l.input+(h.input-l.input)/2;
  }
  return {ok:true as const,samples,crossing,diodes};
}
