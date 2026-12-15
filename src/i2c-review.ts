import type { CircuitIndex, Component, Net } from './circuit';
import { busPullup, connections, groundName, kind, supplyName } from './explanations';
import { busPin, multiplexedBus } from './i2c-signals';
import { passiveValue, railVoltage, type Calculation, type CalcField } from './calculations';

type Pull=NonNullable<ReturnType<typeof busPullup>>;
interface Branch {part:Component; path:Pull}
const pins=(i:CircuitIndex,n:Net)=>[...new Set(n.endpoints.map(e=>i.components.get(e.componentId)))].filter((c):c is Component=>!!c&&!c.excluded);
export function inspectPullups(i:CircuitIndex,signal:Net) {
  if(groundName.test(signal.name)||supplyName.test(signal.name))return;
  const paths:Branch[]=[];
  let cap=0;
  const capacitors:string[]=[],problems:string[]=[];
  const mux=multiplexedBus(i,signal);
  for(const part of pins(i,signal)){
    if(kind(part)==='capacitor'){
      const cs=connections(i,part);
      if(cs.length===2&&cs.some(p=>groundName.test(p.net.name))){
        const value=passiveValue(part.value||part.model,'C');
        if(value&&value>0)cap+=value*1e12;
        capacitors.push(part.ref);
      }
    }
    if(kind(part)!=='resistor')continue;
    const path=busPullup(i,part);
    if(path&&path.signal.net.id===signal.id)paths.push({path,part});
    else if(i.netsFor(part.id).some(n=>supplyName.test(n.name)||groundName.test(n.name))){
      problems.push(part.ref+' 还把这条线接到电源或地，先核对其用途。');
    }
  }
  if(!paths.length)return;
  const rails=new Map(paths.map(x=>[x.path.rail.id,x.path.rail.name]));
  if(rails.size!==1)problems.push('检测到多个上拉电源网（'+[...rails.values()].join('、')+'），不能按同一电源计算。');
  const signals=new Set(signal.endpoints.map(e=>busPin(e.pinName)?.line).filter(Boolean));
  if(signals.size>1)problems.push('同一条线同时接有 SDA 和 SCL 脚，请先检查接线。');
  // A solder jumper symbol alone does not specify which pads are shorted.
  // Only count the factory links explicitly identified by the symbol.
  for(const {path} of paths){
    const j=path.jumper;
    if(!j)continue;
    const terminals=connections(i,j).map(p=>p.endpoint.pin).sort().join(',');
    const known=terminals==='1,2'&&/(?:^|[_-])2[_-]NC[_-]TRACE(?:$|[_-])/i.test(j.model)||
      terminals==='1,2,3'&&/(?:^|[_-])3[_-]2[_-]NC[_-]TRACE(?:$|[_-])/i.test(j.model)&&path.supply?.endpoint.pin==='2';
    if(!known)problems.push(j.ref+' 的默认连通状态未确认，请先核对焊桥两侧的接线。');
  }
  const refs=new Set<string>();
  for(const {part} of paths){
    const ref=part.ref.trim().toUpperCase();
    if(!ref||refs.has(ref))problems.push('上拉支路位号不唯一，请先核对。');
    refs.add(ref);
  }
  // Measurements are invalidated even when only the far side of a parallel
  // resistor, shunt capacitor or bridge has changed.
  const peers=new Set([...pins(i,signal).filter(p=>['resistor','capacitor'].includes(kind(p))),
    ...paths.flatMap(p=>p.path.jumper?[p.path.jumper]:[])]);
  const witness=[...peers].map(p=>JSON.stringify([p.id,p.ref,p.model,p.value,p.excluded,
    connections(i,p).map(x=>JSON.stringify([x.endpoint.pin,x.endpoint.pinName,x.net.id,x.net.name,x.net.scope])).sort()])).sort();
  return {paths,problems,capacitors,mux,cap:Number(cap.toPrecision(12)),witness};
}

export function busCalculation(index:CircuitIndex,net:Net,selected?:Component):Calculation|undefined{
  const scan=inspectPullups(index,net);
  if(!scan||selected&&!scan.paths.some(p=>p.part.id===selected.id))return;
  const {paths,problems,capacitors,cap}=scan;
  const rail=paths[0].path.rail;
  const jumps=[...new Set(paths.flatMap(p=>p.path.jumper?[p.path.jumper.ref]:[]))];
  const branch=paths.map(({path,part})=>[path.rail.name,path.jumper?.ref,part.ref,net.name].filter(Boolean).join(' → ')).join('　');
  const title='I²C 上拉复核 · '+net.name;
  if(problems.length)return {type:'i2c',title,branch,fields:[],assumption:problems.join(''),bus:{blocked:true,ref:'',keys:[],cap:0}};
  const fields:CalcField[]=paths.map(({part},k)=>{
    const raw=part.value||part.model;
    return {key:'rp'+k,label:part.ref+' 阻值',unit:'Ω',source:'网表 '+part.ref+' · '+raw,value:passiveValue(raw,'R')};
  });
  const select=selected?paths.findIndex(p=>p.part.id===selected.id):paths.length===1?0:-1;
  const nominal=railVoltage(rail.name);
  const bus={ref:select>=0?paths[select].part.ref:'',omit:select>=0?'rp'+select:undefined,keys:fields.map(f=>f.key),cap};
  const basis='按 TI SLVA689 第 2 节式 (1)、(5)、(6) 的单电源 RC 模型，比较 30% 至 70% 的上升时间。';
  const assumption=(scan.mux?'芯片引脚有多种用途，仅按固件启用开漏 I²C 估算。':'')+(jumps.length?'假设 '+jumps.join('、')+' 对应焊盘连通，请先核实实物。':'')+
    (capacitors.length?'同线上有对地电容 '+capacitors.join('、')+'，总电容需包含这些元件、引脚、连接线和探头。':'')+
    basis+'不计有源加速、漏电和容差。结果不直接改变装配选择。';
  const note='按最弱器件的手册和工作条件填写';
  fields.push(
    {key:'other',label:'外部等效上拉（选填）',unit:'Ω',source:'仅限同一电压，留空表示不计外部上拉'},
    {key:'cb',label:'总线总电容 Cb',unit:'pF',source:'按实测或负载总和填写'+(cap>0?'，图上已识别对地电容合计 '+cap+' pF':'')},
    {key:'tr',label:'允许最长上升时间',unit:'ns',source:'根据实际速率和所连器件手册填写'},
    {key:'vs',label:rail.name+' 上拉电压',unit:'V',source:nominal?'网名标称值，请用实测确认':'查电源或测量',value:nominal},
    {key:'vol',label:'保证低电平 VOL(max)',unit:'V',source:note},
    {key:'iol',label:'对应的灌电流 IOL',unit:'mA',source:note});
  return {type:'i2c',title,branch,assumption,fields,bus};
}

export function evaluateBus(plan:Calculation,v:Record<string,number>) {
  const b=plan.bus;
  const invalid=['输入超出可计算范围，请检查单位和数值。'];
  if(!b||b.blocked)return ['此接线不适用单电源并联上拉公式，暂停计算。'];
  const fmt=(x:number)=>Number(x.toPrecision(6)).toString();
  if(Object.values(v).some(x=>x>1e15||x>0&&x<1e-12))return invalid;
  if(v.cb&&v.cb<b.cap)return ['总线总电容小于图上已识别的 '+fmt(b.cap)+' pF，请核对单位或接线。'];
  if(v.vs&&v.vol!==undefined&&v.vs<=v.vol)return ['VOL(max) 应小于上拉电压，请核对手册条件。'];
  const lines=['1/Rp = Σ(1/Ri)，tr = 0.8473 × Rp × Cb。'];
  const min=v.vs&&v.vol!==undefined&&v.iol?(v.vs-v.vol)*1000/v.iol:undefined;
  const max=v.cb&&v.tr?v.tr*1000/(0.8473*v.cb):undefined;
  if(min!==undefined)lines.push('下限 = ('+v.vs+' − '+v.vol+') V / '+v.iol+' mA = '+fmt(min)+' Ω。');
  if(max!==undefined)lines.push('上限 = '+v.tr+' ns / (0.8473 × '+v.cb+' pF) = '+fmt(max)+' Ω。');
  if(min!==undefined&&max!==undefined&&min>max)lines.push('无可行阻值，两项限制无法同时满足。核对负载、电压和速率。');
  const compare=(label:string,omit?:string)=>{
    const keys=b.keys.filter(k=>k!==omit);
    if(v.other)keys.push('other');
    if(!keys.length){lines.push(label+' · 图内无已识别的上拉通路。未计外部上拉，无法估算回升时间。');return;}
    if(keys.some(k=>!v[k])){lines.push(label+' · 缺少阻值。');return;}
    const r=1/keys.reduce((s,k)=>s+1/v[k],0);
    const t=v.cb?0.8473*r*v.cb/1000:undefined;
    const checks:string[]=[];
    if(min!==undefined&&r<min)checks.push('灌电流要求超出所填条件');
    if(max!==undefined&&r>max)checks.push('上升太慢');
    if(!checks.length&&max!==undefined&&min!==undefined)checks.push('在所填上下限内，仍需测波形');
    lines.push(label+' · '+(keys.length>1?keys.map(k=>v[k]+' Ω').join(' ∥ ')+' = ':'')+fmt(r)+' Ω'+
      (t===undefined?'':'，tr = 0.8473 × '+fmt(r)+' Ω × '+v.cb+' pF = '+fmt(t)+' ns')+
      (checks.length?'，'+checks.join('、'):'')+'。');
  };
  compare('原接线');
  if(b.omit)compare('少装 '+b.ref,b.omit);
  return lines;
}
