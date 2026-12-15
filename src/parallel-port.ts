import type { CircuitIndex, Component } from './circuit';
import { connections, groundName, supplyName } from './explanations';

import { anonymousBus, busLabel, busPin, paired, matchedPin } from './i2c-signals';
const same=(a?:string,b?:string)=>(a??'').trim().toUpperCase()===(b??'').trim().toUpperCase();
const isPort=(c:Component)=>/QWIIC[_ -]?(?:CONNECTOR|RA|1MM)|QWIIC[-_ ]RIGHT[-_ ]ANGLE/i.test(c.model+' '+c.value);
function fourPins(index:CircuitIndex,c:Component){
  if(!isPort(c)||c.excluded||c.bareTestPad)return;
  const pins=connections(index,c).sort((a,b)=>a.endpoint.pin.localeCompare(b.endpoint.pin));
  if(pins.length!==4||pins.some((p,i)=>p.endpoint.pin!==String(i+1))||new Set(pins.map(p=>p.net.id)).size!==4)return;
  const [ground,power,data,clock]=pins;
  if(!groundName.test(ground.net.name)||!supplyName.test(power.net.name)||
     !(paired(data.net.name,clock.net.name)||(anonymousBus(data.net.name)&&anonymousBus(clock.net.name))))return;
  const alias=[/^(?:GND|VSS)$/, /^(?:VCC|VDD|3V3|3\.3V|V\+)$/];
  const names=pins.map(p=>p.endpoint.pinName===p.endpoint.pin?'':p.endpoint.pinName?.trim().toUpperCase()||'');
  if(alias.some((a,i)=>names[i]&&!a.test(names[i])))return;
  if(names[2]&&busLabel(names[2])?.line!=='SDA'||names[3]&&busLabel(names[3])?.line!=='SCL')return;
  if(names[2]&&names[3]&&!paired(names[2],names[3]))return;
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
  // A crossed/net-tied bus must not qualify through a different, correctly
  // labelled chip on that same net.
  if(sda.endpoints.some(e=>busPin(e.pinName)?.line==='SCL')||
     scl.endpoints.some(e=>busPin(e.pinName)?.line==='SDA'))return;
  let pair:{chip:typeof sda.endpoints[number];input:typeof scl.endpoints[number]}|undefined;
  for(const chip of sda.endpoints){
    const c=index.components.get(chip.componentId),data=matchedPin(chip.pinName,sda.name);
    if(!c||c.excluded||!/^(?:U|IC)\d/i.test(c.ref)||data?.line!=='SDA')continue;
    const input=scl.endpoints.find(p=>{
      const clock=matchedPin(p.pinName,scl.name);
      return p.componentId===c.id&&p.pin!==chip.pin&&clock?.line==='SCL'&&clock.bus===data.bus;
    });
    if(input&&gnd.endpoints.some(p=>p.componentId===c.id&&/^(?:GND|VSS)$/i.test(p.pinName||''))&&
       vcc.endpoints.some(p=>p.componentId===c.id&&/^(?:V\+|VCC|VDD[A_]*)$/i.test(p.pinName||''))){
      pair={chip,input};break;
    }
  }
  if(!pair)return;
  const {chip,input}=pair,device=index.components.get(chip.componentId)!;
  const proof=pins.map((p,i)=>keep.ref+'.'+(i+1)+' ↔ '+p.net.name+' ↔ '+optional.ref+'.'+(i+1));
  proof.push(device.ref+'.'+chip.pin+'（'+chip.pinName+'）接 '+sda.name+'，'+device.ref+'.'+input.pin+'（'+input.pinName+'）接 '+scl.name+'。');
  if(busPin(chip.pinName)?.mux||busPin(input.pinName)?.mux)proof.push('芯片脚有多种用途。两口并联可从图上确认，通信方式和烧录用途请核对固件与工装。');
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
