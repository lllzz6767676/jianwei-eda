import type { CircuitIndex, Component } from './circuit';
import { connections, groundName, supplyName } from './explanations';

const same=(a?:string,b?:string)=>(a??'').trim().toUpperCase()===(b??'').trim().toUpperCase();
const named=(s:string,signal:string)=>new RegExp('(?:^|[/_])'+signal+'(?:$|[/_])','i').test(s);
const isPort=(c:Component)=>/QWIIC[_ -]?(?:CONNECTOR|RA|1MM)|QWIIC[-_ ]RIGHT[-_ ]ANGLE/i.test(c.model+' '+c.value);
function fourPins(index:CircuitIndex,c:Component){
  if(!isPort(c)||c.excluded||c.bareTestPad)return;
  const pins=connections(index,c).sort((a,b)=>a.endpoint.pin.localeCompare(b.endpoint.pin));
  if(pins.length!==4||pins.some((p,i)=>p.endpoint.pin!==String(i+1))||new Set(pins.map(p=>p.net.id)).size!==4)return;
  const [ground,power,data,clock]=pins;
  if(!groundName.test(ground.net.name)||!supplyName.test(power.net.name)||
     !named(data.net.name,'SDA')||!named(clock.net.name,'SCL'))return;
  const alias=[/^(?:GND|VSS)$/, /^(?:VCC|VDD|3V3|3\.3V|V\+)$/, /^SDA$/, /^SCL$/];
  if(pins.some((p,i)=>p.endpoint.pinName&&p.endpoint.pinName!==p.endpoint.pin&&!alias[i].test(p.endpoint.pinName.toUpperCase())))return;
  return pins;
}

// Reserve the first connector in natural designator order. This makes it
// impossible to independently mark both ends of the same chain as optional.
export function parallelPort(index:CircuitIndex,part:Component){
  const pins=fourPins(index,part);
  if(!pins)return;
  const peers=[...index.components.values()].filter(c=>isPort(c)&&!c.excluded&&same(c.model,part.model)&&
    same(c.value,part.value)&&same(c.partNumber,part.partNumber)&&fourPins(index,c)?.every((p,i)=>p.net.id===pins[i].net.id));
  if(peers.length!==2)return;
  for(const p of peers){
    if(!/^(?:J|CN|P)\d+$/i.test(p.ref)||[...index.components.values()].filter(c=>same(c.ref,p.ref)).length!==1)return;
  }
  const [keep,optional]=peers.sort((a,b)=>a.ref.localeCompare(b.ref,'en',{numeric:true}));
  if(keep.ref.localeCompare(optional.ref,'en',{numeric:true})===0)return;
  const [gnd,vcc,sda,scl]=pins.map(p=>p.net);
  const chip=sda.endpoints.find(e=>{
    const c=index.components.get(e.componentId);
    if(!c||c.excluded||!/^(?:U|IC)\d/i.test(c.ref)||!/^SDA$/i.test(e.pinName||''))return false;
    return scl.endpoints.some(p=>p.componentId===c.id&&/^SCL$/i.test(p.pinName||'')&&p.pin!==e.pin)&&
      gnd.endpoints.some(p=>p.componentId===c.id&&/^(?:GND|VSS)$/i.test(p.pinName||''))&&
      vcc.endpoints.some(p=>p.componentId===c.id&&/^(?:V\+|VCC|VDD[A_]*)$/i.test(p.pinName||''));
  });
  if(!chip)return;
  const device=index.components.get(chip.componentId)!;
  const proof=pins.map((p,i)=>keep.ref+'.'+(i+1)+' ↔ '+p.net.name+' ↔ '+optional.ref+'.'+(i+1));
  const input=scl.endpoints.find(p=>p.componentId===device.id&&/^SCL$/i.test(p.pinName||''))!;
  proof.push(device.ref+'.'+chip.pin+' 接 '+sda.name+'，'+device.ref+'.'+input.pin+' 接 '+scl.name+'。');
  const feature=optional===part?'第二个 Qwiic 扩展口':'Qwiic 主接入口';
  const loss='不装 '+optional.ref+'，就不能再从这个口接下一块板或送入电源。'+keep.ref+' 仍接到 '+device.ref+' 的数据线和时钟线。';
  const verify='保留 '+keep.ref+' 和总线上拉。确认供电、线束、调试和验收都不经过 '+optional.ref+'，再实测供电和通信。';
  const reading={feature,loss:optional===part?loss:'本方案预留 '+keep.ref+' 作为供电和通信入口。',verify,evidence:proof,functional:true as const,
    beginner:keep.ref+' 和 '+optional.ref+' 的四根线分别接在一起。'+(optional===part?loss:'这个方案保留 '+keep.ref+' 接主机。只接一根线时，可再看 '+optional.ref+' 能否省装。'),
    engineer:proof.join('　')+' 两口并联。只裁掉 '+optional.ref+' 会失去该物理接口，不移除 '+device.ref+'、供电或总线上拉。'};
  const witness=JSON.stringify([keep,optional,device].map(c=>[c.id,c.ref,c.model,c.value,c.partNumber,c.excluded,
    connections(index,c).map(p=>[p.endpoint.pin,p.endpoint.pinName,p.net.id,p.net.name,p.net.scope]).sort()]));
  return {keep,optional,reading,witness};
}
