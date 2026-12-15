import type {CircuitIndex,Component} from './circuit';
import {connections,kind,isZeroOhm} from './explanations';
import type {Calculation} from './calculations';

// The package and both inputs must agree with the same two resistor ends.
// Net labels alone never identify a current monitor or prove load direction.
function device(c:Component){
  const hit=/\bINA(219|226)(?!\d)/i.exec([c.model,c.value,c.partNumber].join(' '));
  return hit?.[1] as '219'|'226'|undefined;
}
export function sensePath(index:CircuitIndex,part:Component){
  const resistor=kind(part)==='resistor';
  if(part.excluded||(!resistor&&!device(part)))return;
  const wires=index.netsFor(part.id);
  if(resistor&&wires.length!==2)return;
  // Start on the smaller net. Scanning the entire VCC rail per resistor
  // is unnecessary and can associate an unrelated sensor on that rail.
  const small=resistor&&wires[0].endpoints.length>wires[1].endpoints.length?wires[1]:wires[0];
  const chips=resistor?[...new Set(small.endpoints.map(e=>index.components.get(e.componentId)))]
    .filter((c):c is Component=>!!c&&!c.excluded&&!!device(c)&&wires.every(w=>index.netsFor(c.id).includes(w))):[part];
  if(chips.length!==1)return;
  const chip=chips[0],family=device(chip)!;
  const pins=connections(index,chip);
  const inputs=(sign:string)=>pins.filter(p=>['VIN'+sign,'IN'+sign].includes(
    (p.endpoint.pinName||'').toUpperCase().replace(/\s/g,'').replace(/−/g,'-')));
  const pos=inputs('+'),neg=inputs('-');
  if(pos.length!==1||neg.length!==1||pos[0].net.id===neg[0].net.id)return;
  const [hi,lo]=[pos[0],neg[0]];
  const resistors=[...new Set(hi.net.endpoints.map(e=>index.components.get(e.componentId)))].filter((r):r is Component=>
    !!r&&!r.excluded&&r!==chip&&kind(r)==='resistor'&&connections(index,r).length===2&&index.netsFor(r.id).includes(lo.net));
  if(resistors.length!==1)return;
  const r=resistors[0];
  if((resistor&&part!==r)||isZeroOhm(r)||r.resistorSections)return;
  const pin=(p:typeof hi)=>chip.ref+'.'+p.endpoint.pin+' ('+p.endpoint.pinName+')';
  const proof=[hi,lo].map(p=>pin(p)+' ↔ '+(p.net.name||p.net.id)+' ↔ '+r.ref+'.'+
    p.net.endpoints.find(e=>e.componentId===r.id)!.pin);
  const branch=pin(hi)+' → '+(hi.net.name||hi.net.id)+' → '+r.ref+' → '+(lo.net.name||lo.net.id)+' → '+pin(lo);
  const loss=resistor?'拿掉它会断开这条电流通路。如果没有别的路，后面的设备也会断电。':
    '去掉这颗芯片就不能再从这里读取电流，电流仍可能流过电阻。';
  const basic='电流流过 '+r.ref+' 时，两端会有一点电压差。'+chip.ref+' 测这个差值，就能算出电流有多大。';
  const reading={functional:true as const,feature:resistor?'电流采样电阻':'电流与功率检测',loss,
    verify:'核对实际电流方向、测量量程、电阻功率、共模电压和程序校准值。',
    beginner:basic+loss+(resistor?'换成导线，芯片就测不到原来那点电压差了。':''),
    engineer:'INA'+family+' 的两个差分输入分别接到 '+r.ref+' 两端。'+proof.join('。')+'。以 IN+ 到 IN− 为正方向，压差 ΔV = I × R，电阻耗散 P = I²R。'+loss+
      '图纸不能确定外接负载电流和实际校准值。',evidence:proof};
  return {chip,r,family,reading,branch};
}

export function senseCalc(path:NonNullable<ReturnType<typeof sensePath>>,parse:(value:string,type:'R')=>number|undefined):Calculation{
  const {family,r,branch}=path;
  const raw=(r.value||r.model).trim();
  // Only strip a clearly labelled percentage and optional manufacturer code.
  const spec=/^([^\s/]+)\s*(?:\/\s*|\s+)±?(\d+(?:\.\d+)?)\s*%(?:\s+\([^()]*\))?$/.exec(raw);
  const ohms=parse(spec?.[1]||raw,'R');
  const tol=spec?Number(spec[2]):undefined;
  const source='网表 '+r.ref+' · '+raw;
  const adjustable=family==='219';
  return {type:'sense',family,title:'电流采样复核 · '+r.ref,branch,
    assumption:'按流过这颗电阻的稳态直流幅值计算。电阻公差取上限，未计温漂、引线及脉冲发热。'+
      (adjustable?'量程由 INA219 的 PGA 设置决定，按实际配置填 40、80、160 或 320 mV。':
      'INA226 按正反向中较小的量程绝对值估算。')+'测量量程不代表允许通过的电流。',
    fields:[
      {key:'R',label:r.ref+' 采样电阻',unit:'Ω',source,value:ohms},
      {key:'amps',label:'通过电阻的直流电流',unit:'A',source:'实测或按负载工况填写'},
      {key:'tol',label:'电阻公差',unit:'%',source:spec?source:'填标称公差，填 0 仅按标称值估算',value:tol},
      {key:'span',label:'差分输入量程绝对值',unit:'mV',
       source:adjustable?'TI INA219 Rev G 第 21 页，需核对寄存器':'TI INA226 Rev C 第 5 页，双向保守值',value:adjustable?undefined:81.9175},
      {key:'power',label:'降额后允许持续耗散',unit:'W',source:'查该电阻在实际环境温度下的降额曲线'}
    ]};
}
export function evaluateSense(plan:Calculation,v:Record<string,number>){
  const {R,amps,tol,span,power}=v;
  const fmt=(n:number)=>String(Number(n.toPrecision(6)));
  if(Object.values(v).some(n=>n>1e12||n>0&&n<1e-12)||tol>=100)return ['数值超出计算范围，请检查单位和公差。'];
  if(span&&plan.family==='219'&&![40,80,160,320].includes(span))return ['INA219 量程需与 PGA 设置相符，可填 40、80、160 或 320 mV。'];
  if(span&&plan.family==='226'&&span>81.9175)return ['双向复核请使用较小的量程绝对值，最多 81.9175 mV。'];
  const out=['ΔV = I × R，P = I² × R。'];
  if(!R||!amps)return out;
  out.push('压降 = '+fmt(amps)+' A × '+fmt(R)+' Ω = '+fmt(1000*amps*R)+' mV。',
    '耗散 = ('+fmt(amps)+' A)² × '+fmt(R)+' Ω = '+fmt(amps*amps*R)+' W。');
  const upper=R*(1+(tol??0)/100);
  out.push(tol===undefined?'未填公差，以下仅按标称阻值估算。':'按 +'+tol+'% 估算，最大阻值 '+fmt(upper)+' Ω，压降 '+fmt(amps*upper*1000)+' mV，耗散 '+fmt(amps*amps*upper)+' W。');
  function margin(value:number,limit:number,warning:string){
    if(Math.abs(value-limit)<=1e-12*limit)return '恰在限制处，未留余量。';
    return value>limit?warning:'在所填限制内。';
  }
  if(span)out.push('量程对应电流 = '+span+' mV / '+fmt(upper)+' Ω = '+fmt(span/1000/upper)+' A。'+margin(amps*upper*1000,span,'超过测量量程，读数可能饱和。'));
  if(power)out.push('功率对应电流 = √('+power+' W / '+fmt(upper)+' Ω) = '+fmt(Math.sqrt(power/upper))+' A。'+margin(amps*amps*upper,power,'超过降额后的允许耗散。'));
  return out;
}
