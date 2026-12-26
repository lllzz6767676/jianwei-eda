import type {Component} from './circuit';
import type {Port} from './functional-map';

// Pin functions are alternatives. Group only across distinct physical pins of
// one package, one peripheral number and one shared peer package.
const tokens=(x:string)=>x.toUpperCase().split(/[^A-Z0-9.]+/).filter(Boolean);
export const testPad=(c:Component)=>c.bareTestPad||[c.model,c.value,c.footprint].some(x=>x&&/^(?:TEST[-_ ]?(?:POINT|PAD)|TP[_-]\d)/i.test(x));
export const header=(c:Component)=>/^(?:\d{1,2}X\d{1,3}(?:[_-].*)?|FE\d+-\d+)$/i.test(c.footprint||'')&&
 !/(?:jumper|resistor|switch|array|isolat)/i.test([c.model,c.value].join(' '));
const specs=[
 {kind:'UART',names:['TX','RX'],rule:/^(TX[DO]?|RX[DI]?)(\d*)$/,tip:'若启用串口，先确认两端收发方向、共地和逻辑电平，再对照波特率。'},
 {kind:'SPI',names:['SCK','MOSI','MISO'],rule:/^(SCK|SCLK|MOSI|MISO|COPI|CIPO)(\d*)$/,tip:'再找片选，核对主从、时钟极性与相位。三根线无法证明通信已经建立。'},
 {kind:'SPI',names:['SCK','SDI','SDO'],rule:/^(SCK|SCLK|SDI|SDO)(\d*)$/,tip:'数据输入和输出以标注芯片为准，核对片选、主从与时序。'},
 {kind:'I²C',names:['SDA','SCL'],rule:/^(SDA|SCL)(\d*)$/,tip:'核对两线的上拉电阻、上拉电源、器件地址和总线电容。'}
];
const aka:Record<string,string>={TXD:'TX',RXD:'RX',TXO:'TX',RXI:'RX',SCLK:'SCK',COPI:'MOSI',CIPO:'MISO'};
const normalize=(s:string)=>aka[s]||s;
export type Bundle={kind:string;label:string;lanes:{role:string;pin:Port;peers:Port[]}[];tip:string;remotes:string[];annotation?:string};
export function bundles(byPart:Map<string,Port[]>,byNet:Map<string,Port[]>,ok:(p:Port)=>boolean,terminal:(p:Port)=>boolean,connector:(p:Port)=>boolean){
 const groups:Bundle[]=[];
 for(const pins of byPart.values()){
  if(pins.length<2||!terminal(pins[0])||connector(pins[0]))continue;
  // Some libraries expose only port coordinates. A label-based bundle must
  // carry each exact coordinate, a common numbered peripheral, complementary
  // functions and a common component across all three physical networks.
  const annotated=new Map<string,Map<string,Port[]>>();
  for(const p of pins){
   const [pin,channel,...words]=tokens(p.signal);
   if(!/^P[A-Z]\d{1,3}$/.test(pin)||pin!==p.name.trim().toUpperCase()||! /^(?:S|SPI|SERCOM)\d+$/.test(channel))continue;
   const roles=words.filter(t=>specs[1].rule.test(t));
   if(roles.length!==1)continue;
   const role=normalize(roles[0]),map=annotated.get(channel)??new Map<string,Port[]>();
   map.set(role,[...map.get(role)??[],p]);annotated.set(channel,map);
  }
  for(const [annotation,map] of annotated){
   if(!specs[1].names.every(k=>map.get(k)?.length===1))continue;
   const lanes=specs[1].names.map(role=>{
    const pin=map.get(role)![0];
    return {role,pin,peers:(byNet.get(pin.net)??[]).filter(x=>x.id!==pin.id&&ok(x))};
   });
   if(lanes.some(l=>!ok(l.pin))||new Set(lanes.map(l=>l.pin.net)).size!==3)continue;
   const remotes=[...new Set(lanes[0].peers.filter(x=>terminal(x)&&lanes.every(l=>{
    const far=l.peers.filter(p=>p.id===x.id);
    return far.length>0&&far.every(p=>!tokens(p.name).some(t=>specs[1].rule.test(t)&&normalize(t)!==l.role));
   })).map(p=>p.id))];
   if(!remotes.length)continue;
   const shared=lanes.some(l=>remotes.some(id=>l.peers.filter(p=>p.id===id).length>1));
   groups.push({kind:'SPI',label:pins[0].ref+' · '+annotation+' 的 SPI 标注组',lanes,remotes,annotation,
    tip:(shared?'同一器件有多脚共线，先排除驱动冲突。':'')+'核对端口复用表、片选和固件。只确认接线与标注，不判定接口已启用。'});
  }
  for(const spec of specs){
   const found=new Map<string,Map<string,Port[]>>();
   for(const pin of pins)for(const word of new Set(tokens(pin.name))){
    const m=spec.rule.exec(word);
    if(!m)continue;
    const set=found.get(m[2])??new Map<string,Port[]>(),role=normalize(m[1]);
    set.set(role,[...set.get(role)??[],pin]);found.set(m[2],set);
   }
   for(const [num,set] of found){
    if(!spec.names.every(k=>set.get(k)?.length===1))continue;
    const lanes=spec.names.map(role=>{
     const pin=set.get(role)![0];
     return {role,pin,peers:(byNet.get(pin.net)??[]).filter(x=>x.id!==pin.id&&ok(x))};
    });
    if(lanes.some(l=>!ok(l.pin))||new Set(lanes.map(l=>l.pin.net)).size!==lanes.length)continue;
    const remotes=lanes[0].peers.filter(x=>terminal(x)&&lanes.every(l=>{
     const same=l.peers.filter(p=>p.id===x.id);
     if(same.length!==1)return false;
     const labels=tokens(same[0].name).map(t=>spec.rule.exec(t)).filter(m=>m!==null);
     if(!labels.length)return true;
     // A pair of TX outputs is not a supported UART pairing.
     const expected=spec.kind==='UART'?(l.role==='TX'?'RX':'TX'):l.role;
     return labels.length===1&&normalize(labels[0]![1])===expected;
    })).map(x=>x.id);
    if(!remotes.length)continue;
    const kind=spec.kind+num;
    groups.push({kind,label:pins[0].ref+' · '+kind+' 引脚组合',lanes,remotes,tip:spec.tip});
   }
  }
 }
 return groups;
}
export function analog(p:Port,connected:Port[],part:(p:Port)=>Component,socket:(c:Component)=>boolean){
 const candidates=connected.filter(x=>!socket(part(x))&&tokens(x.name).some(t=>/^(?:AD\d+\.\d+|ADC\d+(?:\.\d+)?)$/.test(t)));
 if(candidates.length!==1)return;
 const controller=candidates[0];
 const pins=connected.filter(x=>socket(part(x)));
 if(!pins.length||controller!==p&&!pins.includes(p))return;
 const functions=tokens(controller.name);
 const names=functions.filter(t=>/^(?:AD\d+\.\d+|ADC\d+(?:\.\d+)?)$/.test(t));
 if(names.length!==1)return;
 const alt=functions.filter(t=>/^(AOUT|DAC\d*|PWM\d+)$/.test(t));
 return {title:'模拟采样复用 · '+names[0],intro:pins.map(x=>x.tag).join('、')+' 引到 '+controller.tag+'。脚表列出 '+names[0]+
  (alt.length?'，还可复用为 '+alt.join('、'):'')+'，实际模式取决于引脚配置。',
  next:(alt.length?'先排除输出模式下与外部驱动冲突。':'')+'核对引脚复用寄存器、参考电压和信号源阻抗。',steps:[controller,...pins]};
}
