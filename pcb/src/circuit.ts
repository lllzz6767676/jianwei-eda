import {clockConflict,type Part} from './model';
import {endName, type Study, type End, type Net, type Role} from './study';

export const isUsb=(p:Part)=>/USB|TYPE[ _-]?C|SAMESKY_UJ3[12]-/i.test(p.ref+' '+p.model+' '+p.footprint);
const unique=(names:string[],limit=4)=>[...new Set(names)].slice(0,limit).join('、');
const named=(n:Net,re:RegExp)=>re.test(n.name);
const component=(s:Study,n:Net,role:Role)=>n.ends.find(e=>!e.part.assembly&&s.role(e.part)===role);
const external=(s:Study,n:Net)=>n.ends.find(e=>!e.part.assembly&&['port','radio','mcu'].includes(s.role(e.part)));
const pins=(n:Net,p:Part)=>unique(n.ends.filter(e=>e.part===p).map(endName));

// Infer a differential AC-coupling pair only when the second capacitor
// bridges the two partner networks and both sides share real endpoints.
export function coupling(s:Study,n:Net){
  if(n.kind!=='差分'||!n.pair)return;
  const mate=s.nets.get(n.pair);
  if(mate?.pair!==n.name)return;
  const caps=(t:Net)=>t.ends.filter(e=>!e.part.assembly&&/^C\d/i.test(e.part.ref)&&e.part.pads.length===2);
  const links=caps(n).flatMap(e=>{
    const to=s.for(e.part).find(v=>v!==n&&v.kind==='差分'&&v!==mate);
    const far=to?.pair?s.nets.get(to.pair):undefined;
    if(!to||!far||far===n||far===mate||far.pair!==to.name)return [];
    const matches=caps(mate).filter(v=>s.for(v.part).includes(far));
    if(matches.length!==1)return [];
    const common=(a:Net,b:Net)=>a.ends.some(v=>!v.part.assembly&&['port','chip','mcu','radio'].includes(s.role(v.part))&&s.for(v.part).includes(b));
    if(!common(n,mate)||!common(to,far))return [];
    return [{e,other:matches[0],to}];
  });
  if(links.length===1)return links[0];
}

// A series part separates two nets. Describe both sides, but keep comparison,
// selection and length measurement strictly within the clicked net.
// The generic 'buck' role includes boost converters. Only discuss the input
// commutation loop for a known step-down family with corroborating connections.
export function stepDownNode(s:Study,n:Net){
  if(n.kind!=='开关节点'||n.bridgeSwitch||n.gate)return false;
  const parts=n.ends.filter(e=>!e.part.assembly);
  const switches=parts.filter(e=>s.role(e.part)==='buck');
  const coils=parts.filter(e=>s.role(e.part)==='coil');
  if(switches.length!==1||coils.length!==1)return false;
  const ic=switches[0].part;
  if(!/^(?:XC925[78][AB]|TLV62569|TPS548A20|LM2596|MP1584)/i.test(ic.model))return false;
  const out=s.for(coils[0].part).find(t=>t!==n);
  if(out?.kind!=='供电')return false;
  const ports=s.for(ic);
  return ports.some(t=>t.kind==='地')&&ports.some(t=>t!==out&&t.kind==='供电'&&
    t.ends.some(e=>!e.part.assembly&&/^C\d/i.test(e.part.ref)&&e.part.pads.length===2&&
      s.for(e.part).some(z=>z.kind==='地'&&ports.includes(z))));
}
export function series(s:Study,n:Net){
  if(n.kind!=='射频'&&n.kind!=='差分')return;
  const bridges=n.ends.flatMap(e=>{
    const p=e.part;
    if(p.assembly||s.role(p)!=='control'||p.pads.length!==2)return [];
    const to=s.for(p).find(other=>other!==n&&other.kind===n.kind);
    if(!to||n.pair===to.name||to.pair===n.name)return [];
    if(n.kind==='差分'){
      const polarity=(v:string)=>v.match(/D([PMN+-])(?:$|_)/i)?.[1].toUpperCase().replace('+','P').replace('-','M').replace('N','M');
      if(!polarity(n.name)||polarity(n.name)!==polarity(to.name))return [];
    }
    const local=external(s,n),remote=external(s,to);
    if(!local||!remote||local.part===remote.part)return [];
    return [{e,to,local,remote}];
  });
  return bridges.length===1?bridges[0]:undefined;
}

export const pairText=(n:Net)=>n.pair?(n.inferredPair?'按网名推测与 ':'与 ')+n.pair+' 配对':'先确认配对网络';
const canWire=/^CAN[_-]?\d*[_-]?[HL]$/i;
const controller=(s:Study,n:Net)=>component(s,n,'mcu')||n.ends.find(e=>!e.part.assembly&&s.role(e.part)==='radio'&&/^ESP32/i.test(e.part.model));
function bootstrap(n:Net){
  const {ic,cap,sw,series}=n.boot!;
  return endName(cap)+(series?' 经 '+series.part.ref+' 接 ':' 接 ')+endName(ic)+'，电容另一端接 '+sw+'。自举电容贴近这两脚，缩短充放电回路。';
}
function feedback(n:Net){
  const {rail,hi,lo,ic,upper,tap}=n.divider!;
  if(tap)return rail+' 经 '+hi.part.ref+'、'+lo.part.ref+' 分压，中点再经 '+tap.part.ref+' 到 '+endName(ic)+'。分压与取样串阻靠近反馈脚，保留串联关系，避开开关铜面。';
  return rail+' 经 '+(upper?upper.part.ref+'、':'')+hi.part.ref+' 和 '+lo.part.ref+' 分压，'+hi.part.ref+' 与 '+lo.part.ref+' 的中点接 '+endName(ic)+'。从输出取样点单独引线，分压中点远离开关铜面。';
}
export function divider(s:Study,n:Net){
  if(n.kind!=='模拟'||!(n.sample||named(n,/(?:^|_)(?:ADC\d*|(?:VOLTAGE|CURRENT)_SENS)$/i)))return;
  const input=controller(s,n);
  if(!input)return;
  const legs=n.ends.filter(e=>!e.part.assembly&&e.part.pads.length===2&&/^R\d/i.test(e.part.ref));
  if(legs.length!==2)return;
  const low=legs.find(e=>s.for(e.part).some(t=>t.kind==='地')),high=legs.find(e=>e!==low);
  const rail=high&&s.for(high.part).find(t=>t!==n&&(t.kind==='供电'||/_SENSE_SW$/i.test(t.name)));
  if(!low||!high||!rail)return;
  const cap=n.ends.find(e=>!e.part.assembly&&/^C\d/i.test(e.part.ref)&&s.for(e.part).some(t=>t.kind==='地'));
  const sw=component(s,rail,'switch');
  const qod=sw&&/^TPS22919DCK/i.test(sw.part.model)&&sw.pad.num==='6'&&n.ends.find(e=>e.part===sw.part&&e.pad.num==='5');
  const what=rail.name+' 经 '+high.part.ref+'、'+low.part.ref+' 分压，中点 '+n.name+' 接 '+endName(input)+'。'+
    (cap?cap.part.ref+' 从中点接地。':'')+(qod?'核对 '+endName(qod)+' 的 QOD 放电及采样等待时间。':'');
  return {low,high,cap,input,sw,what};
}

export function netContext(s:Study,n:Net){
  if(n.gate){
    const {driver,resistor,fet,side,floating}=n.gate;
    const back=floating?'沿 '+floating.pad.net+' 核对高侧源极到 '+endName(floating)+' 的浮动返回路径，勿按电源地处理。':'核对栅极与源极的返回路径，缩小回路。';
    return side+'栅极驱动。'+endName(driver)+' 经 '+resistor.part.ref+' 到 '+endName(fet)+'。串阻靠近栅极，'+back;
  }
  if(n.bridgeSwitch)return '同相上下管的切换节点。控制高变化率铜面范围，缩短自举返回路径，避开采样线。';
  if(n.boot)return bootstrap(n);
  const ac=coupling(s,n);
  if(ac)return pairText(n)+'。按接线推测 '+ac.e.part.ref+' 和 '+ac.other.part.ref+' 为交流耦合电容。另一段为 '+ac.to.name+'。分段核对阻抗与配对，计长只含本段。';
  if(n.kind==='时钟'&&/^SD(?:MMC|IO)\d*_(?:CK|CLK)$/i.test(n.name))return '存储卡时钟靠近连续参考面走线，缩短分支。结合数据线和命令线核对时序。';
  if(n.divider)return (n.inferredKind?'按接线推测为反馈分压，需核对手册。':'')+feedback(n);
  if(n.kind==='反馈'&&/^COMP\d*$/i.test(n.name))return '先查补偿网络的接法和地参考。阻容贴近补偿脚，远离电感和开关节点。';
  if(n.kind==='差分'&&canWire.test(n.name))return pairText(n)+'。核对 CAN 总线两端的终端配置，缩短分支，检查收发器到连接器的回流路径。';
  if(n.kind==='晶振'&&n.pair){
    const x=component(s,n,'crystal');
    if(x)return '工程将两网配对，但 '+endName(x)+' 接晶振。优先缩短振荡回路，核对负载和起振条件，避免为等长绕线。'+(clockConflict(x.part)||'');
  }
  if(n.kind==='复位'&&n.inferredKind)return '按接线推测为 ESP32-S3 使能与上拉支路。核对上电复位时序、上拉电阻和滤波，避开开关电源。';
  const bridge=series(s,n);
  const esd=component(s,n,'esd');
  const across=bridge?'本段接 '+endName(bridge.e)+'，经 '+bridge.e.part.ref+' 另一端的 '+bridge.to.name+' 可追到 '+endName(bridge.remote)+'。':'';
  if(n.kind==='射频'){
    const local=external(s,n);
    return (local?endName(local)+' 为本段端点。':'')+across+'馈线少拐弯、少过孔，匹配位沿主线排布。';
  }
  if(n.kind==='差分'&&bridge){
    return pairText(n)+'。'+across+(esd?'同网保护焊盘 '+endName(esd)+' 就近接入。':'')+'两线同层，保持间距与参考面连续。';
  }
  if(n.kind==='开关节点'){
    const coil=component(s,n,'coil'),ic=component(s,n,'buck')||component(s,n,'charger');
    if(ic&&coil&&stepDownNode(s,n))return '按型号和接线推断为降压级。'+endName(ic)+' 到 '+endName(coil)+' 是电压快速切换的支路。另查输入旁路电容、开关器件和功率地之间的高频换流回路。';
    if(ic&&coil&&/^MT3608/i.test(ic.part.model)){
      const diode=n.ends.find(e=>!e.part.assembly&&/^D\d/i.test(e.part.ref)&&e.part.pads.length===2);
      if(diode)return endName(ic)+'、'+endName(coil)+' 和 '+endName(diode)+' 同属升压开关节点。收小开关铜面，核对整流二极管与输出电容的脉冲回路。';
    }
    if(ic&&coil)return (n.inferredKind?'按接线推测为开关节点，先核对手册。':'')+endName(ic)+' 与 '+endName(coil)+' 之间短而紧凑，控制开关铜面面积，核对输入旁路和回流路径。';
  }
  if(n.kind==='晶振'){
    const inductor=component(s,n,'coil');
    if(inductor){
      const other=s.for(inductor.part).find(t=>t!==n&&t.kind==='晶振');
      const target=other&&(component(s,other,'mcu')||component(s,other,'crystal'));
      if(target)return '本段接 '+endName(inductor)+'，经 '+inductor.part.ref+' 另一端的 '+other!.name+' 可追到 '+endName(target)+'。保留串联器件，减少支路与换层。';
    }
  }
  if(n.kind==='供电'){
    const battery=n.ends.find(e=>!e.part.assembly&&/^TP4056/i.test(e.part.model)&&e.pad.num==='5');
    if(battery)return endName(battery)+' 接充电芯片的电池端。核对电池侧旁路、负载分支、压降和散热，区分充电输入与电池路径。';
    const radio=component(s,n,'radio'),bead=component(s,n,'bead');
    if(radio&&bead)return '从 '+endName(bead)+' 到 '+pins(n,radio.part)+' 核对供电主干。储能和旁路电容靠近模组电源脚，检查峰值压降及地回路。';
    const sw=component(s,n,'switch'),port=component(s,n,'port');
    if(sw&&port&&s.for(sw.part).some(t=>t.kind==='供电'&&t!==n)&&named(n,/(?:_(?:\d+V\d+|VOUT)|^VBUS_DS\d+)$/i)){
      return '核对 '+endName(sw)+' 与 '+endName(port)+' 之间的受控供电。保留开关隔离，核对限流、压降和上电次序。';
    }
  }
  if(n.kind==='复位'){
    const mon=component(s,n,'monitor'),mcu=component(s,n,'mcu');
    if(mon&&mcu)return '核对 '+endName(mon)+' 到 '+endName(mcu)+' 的复位与使能时序，检查上拉和电压监控器的延时设置。';
    const drv=component(s,n,'translator'),r=component(s,n,'control');
    if(drv&&r&&named(n,/_DRV$/i))return '从 '+endName(drv)+' 到 '+endName(r)+' 缩短驱动侧走线。核对电平转换器供电和使能。';
    const port=component(s,n,'port');
    if(port){
      for(const e of n.ends.filter(e=>!e.part.assembly&&s.role(e.part)==='control')){
        const prev=s.for(e.part).find(t=>t.name===n.name+'_DRV');
        const source=prev&&component(s,prev,'translator');
        if(source)return '本段从 '+endName(e)+' 接到 '+endName(port)+'。串阻另一侧连到 '+endName(source)+'，核对复位极性、电平和使能时序。';
      }
      if(!component(s,n,'reset'))return '核对接口 '+endName(port)+' 的复位方向、上拉电源及上电时序，缩短分支并避开快速时钟。';
    }
  }
  if(n.kind==='反馈'&&named(n,/(?:^|_)LED_K$/i)){
    const driver=component(s,n,'buck'),r=component(s,n,'feedback');
    if(driver&&r)return '核对背光回路。'+endName(driver)+' 从 '+endName(r)+' 取样，取样线直接引出，避开开关节点和大电流回流。';
  }
  const div=divider(s,n);
  if(div)return (n.sample?'网名像电源，请按分压采样复核。':'')+div.what+
    (component(s,n,'port')?'另有外接支路，核对负载对采样的影响。':'')+'缩短采样支路，避开开关节点。'+(div.cap?'滤波电容靠近采样输入，核对建立时间和地回路。':'分压电阻靠近采样输入，复核参考地。');
  if(n.kind==='模拟'&&named(n,/_(?:ISET|ILIM)$/i)){
    const r=n.ends.find(e=>/^R\d/i.test(e.part.ref)&&!e.part.assembly);
    if(r)return '电流设定电阻 '+r.part.ref+' 靠近设定脚，回地避开功率回路。按实际芯片型号和阻值核对设定值。';
  }
  if(named(n,/(?:^|_)(?:USB_)?CC[12]$/i)&&n.ends.some(e=>s.role(e.part)==='port'&&isUsb(e.part))){
    return '核对 Type-C 的 CC 引脚、上下拉和保护器件。CC1 与 CC2 分开检查，避免误并。';
  }
}

type PartHint={what:string;label?:string;where?:string;avoid?:string;wire?:string;why?:string};
export function partContext(s:Study,p:Part):PartHint|undefined{
  const ns=s.for(p),role=s.role(p),used=ns.filter(n=>n.kind!=='地');
  const names=(nets:Net[])=>unique(nets.map(n=>n.name));
  const power=used.filter(n=>n.kind==='供电'),rails=names(power);
  const find=(re:RegExp)=>ns.find(n=>named(n,re));
  const rf=used.find(n=>n.kind==='射频'),sw=used.find(n=>n.kind==='开关节点');
  const diff=used.filter(n=>n.kind==='差分'),osc=used.filter(n=>n.kind==='晶振');
  const pinsOf=(n:Net)=>pins(n,p);
  if(!ns.length)return;
  if(/^TUSB80(?:4|2)/i.test(p.model)&&diff.length>=2)return {label:'USB 集线器',what:p.model+' 连接上游和下游数据对。按具体端口核对通道、供电与保护。',where:'沿上下游端口分区，旁路贴近芯片，保护器件靠近外部入口。',wire:'成对检查换层、参考面与耦合电容，避免跨端口配对。'};
  if(/^FD6288/i.test(p.model)&&used.some(n=>n.gate||n.boot))return {label:'三相栅极驱动',what:'驱动各相上下桥臂。按同一相核对自举供电、返回端和栅极输出。',where:'靠近对应桥臂，自举电容紧贴驱动脚，栅极串阻靠管脚。',wire:'逐相核对浮动回路和驱动回流，避开采样支路。'};
  const gate=used.find(n=>n.gate?.resistor.part===p);
  if(gate)return {label:'栅极串阻',what:netContext(s,gate)!,where:'靠近对应场效应管的栅极，核对源极返回路径。'};
  if(/^C\d/i.test(p.ref)&&diff.length===2){
    const ac=coupling(s,diff[0]);
    if(ac?.e.part===p)return {label:'差分交流耦合电容',what:netContext(s,diff[0])!,where:'与 '+ac.other.part.ref+' 对应布置，核对发送端要求和焊盘出线对称性。',wire:'按各段的配对规则检查阻抗和参考层，保留串联关系。'};
  }
  const boot=used.find(n=>n.boot?.cap.part===p||n.boot?.series?.part===p);
  if(boot)return {label:boot.boot!.cap.part===p?'自举电容':'自举串联电阻',what:bootstrap(boot),where:'贴近 '+endName(boot.boot!.ic)+' 与 '+boot.boot!.sw+' 引脚，缩小充放电回路。',
    avoid:'远离反馈分压和采样输入。',wire:'保留串联器件，两端分别短直引出，避免大范围铺开开关节点。'};
  const fb=used.find(n=>n.divider&&(n.divider.hi.part===p||n.divider.lo.part===p||n.divider.upper?.part===p||n.divider.tap?.part===p));
  if(fb)return {label:fb.divider!.tap?.part===p?'反馈取样串阻':fb.divider!.lo.part===p?'反馈分压下臂':'反馈分压上臂',what:netContext(s,fb)!,
    where:'靠近 '+endName(fb.divider!.ic)+'，分压中点短直。',wire:'核对取样点和参考地，避开电感、开关铜面与功率回流。'};
  if(role==='crystal'&&clockConflict(p))return {label:'晶振 · 核对频率',what:clockConflict(p)!,
    where:'先核对时钟源及装配料号，再把晶振靠近对应振荡脚。',wire:'按振荡回路复核负载与接地，避免按差分等长要求绕线。'};
  if(role==='charger'&&!sw&&/^TP405[467]/i.test(p.model))return {label:'线性充电管理',what:p.model+' 接入 '+names(used)+'。核对充电输入、电池端及设定电阻。',
    where:'输入和电池端电容靠近芯片，检查散热铜面。',wire:'核对充电电流设定支路，分开大电流路径与状态信号。'};
  if(role==='port'&&/^(?:FPC|FFC)/i.test(p.ref)&&!(find(/^LCD_/i)&&find(/^TP_/i)))return {label:'排线接口',what:'通过排线引出 '+names(used)+'。确认触点朝向和脚序。',
    where:'对齐排线出线方向，留足弯折及锁扣空间。',wire:'检查连接器两侧地参考，区分供电、背光和控制线。'};
  if(role==='port'&&find(/^SD(?:(?:MMC|IO)\d*)?_/i)&&(/^(CARD|TF)\d/i.test(p.ref)||/TF|MICROSD|卡座/i.test(p.model+p.footprint)))return {label:'存储卡座',what:'卡座连接 '+names(used)+'，核对卡检测、供电和引脚顺序。',
    where:'预留插拔行程，卡口对齐外壳，给主控至卡座的时钟、命令和数据线留出连续通道。',wire:'时钟和数据线保持参考地连续，检查供电旁路和保护器件。'};
  const bus=diff.filter(n=>canWire.test(n.name));
  if(role==='port'&&isUsb(p)&&diff.length>=4&&diff.filter(n=>n.pair&&diff.some(m=>m.name===n.pair)).length>=4)return {
    label:'USB 多通道接口',what:'连接 '+names(diff)+'。有多组数据对，分别核对正反插脚位和实际信号去向。',
    where:'按外壳开口和插拔方向摆放，预留保护器件空间。',wire:'每组只对照原配对网络。先核对切换方案及接口定义，勿跨通道并线。'};
  if(role==='port'&&!bus.length&&(/^(?:XT30|XT60|XT90)/i.test(p.model)||/^CONN-TH_XT(?:30|60|90)/i.test(p.footprint)))return {
    label:'电源连接器',what:'引出 '+names(ns)+'。结合原理图核对供电方向、正负极与实际负载。',
    where:'对齐插拔方向，给线束留出弯折和固定空间。',wire:'检查连接器焊盘到电源主干的收窄、过孔与回流。'};
  if(bus.length&&role==='port')return {label:'CAN 接口',what:'引出 '+names(bus)+'，按实际线束核对脚序和地连接。',wire:netContext(s,bus[0])};
  if(bus.length===2&&role==='chip'&&find(/^CAN\d*[-_]TXD?$/i)&&find(/^CAN\d*[-_]RXD?$/i))
    return {label:'CAN 收发器',what:p.model+' 连接控制器 TX、RX 和总线 '+names(bus)+'。区分逻辑侧与总线侧。',
      where:'面向总线接口放置，核对供电旁路、保护器件和终端位置。',wire:netContext(s,bus[0])};
  if(role==='chip'&&/^CH34[01]/i.test(p.model)&&diff.length>=2)return {label:'USB 转串口',what:p.model+' 的 USB 端接 '+names(diff)+'，另一侧按串口方向核对 TX、RX。',
    where:'朝向 USB 接口摆放，区分串口侧与 USB 侧。',wire:'USB 数据对保持回流连续，核对串口电平和收发方向。'};
  const adc=used.find(n=>n.sample||named(n,/(?:^|_)(?:ADC\d*|(?:VOLTAGE|CURRENT)_SENS)$/i)),div=adc&&divider(s,adc);
  if(div&&[div.high.part,div.low.part,div.cap?.part,div.sw?.part].includes(p)){
    const isSwitch=p===div.sw?.part;
    return {label:isSwitch?'采样电源开关':p===div.cap?.part?'采样滤波电容':p===div.high.part?'分压上臂':'分压下臂',
      what:div.what,where:isSwitch?'核对输入旁路与受控输出，分清开关输出和采样中点。':
        '分压与滤波元件紧凑布置，缩短至 '+endName(div.input)+' 的高阻采样支路。',
      avoid:'避开开关节点和快速时钟，核对采样地回流。',wire:'复核采样源阻抗和建立时间，确认上电后采样时序。'};
  }
  if(role==='feedback'&&/^R\d/i.test(p.ref)&&find(/(?:^|_)LED_K$/i)&&ns.some(n=>n.kind==='地')){
    const n=find(/(?:^|_)LED_K$/i)!,ic=component(s,n,'buck');
    if(ic)return {label:'背光取样电阻',what:n.name+' 经 '+p.ref+' 回地，'+endName(ic)+' 接同一取样点。按驱动芯片手册核对电流设定。',
      where:'靠近反馈脚 '+endName(ic)+'，分开取样线与背光回流路径。',wire:netContext(s,n)};
  }
  if(role==='control'&&used.length===1&&ns.some(n=>n.kind==='地')){
    const cc=find(/(?:^|_)USB_CC[12]$/i),port=cc&&component(s,cc,'port');
    if(cc&&port)return {label:'CC 下拉候选',what:endName(port)+' 的 '+cc.name+' 经 '+p.ref+' 接地。请核对接口角色和阻值。',
      where:'靠近接口 '+endName(port)+'，独立核对两路 CC。',wire:netContext(s,cc)};
    if(power.length===1)return {label:'电源对地电阻',what:'跨接 '+rails+' 与地，按阻值和装配方案核对泄放或最小负载用途。',
      where:'核对受控电源的负载位置和电阻功耗。',wire:'检查上电电流、掉电放电路径和额定功率。'};
  }
  if(role==='control'&&power.length===1&&used.length===2){
    const bus=find(/(?:^|_)S(?:DA|CL)$/i);
    if(bus)return {label:'总线上拉候选',what:bus.name+' 经 '+p.ref+' 接到 '+rails+'。核对上拉电压和总线电容。',
      where:'沿对应总线段布置，核对外设是否已有上拉。',wire:'检查上升时间、支路长度和外设断电后的反向供电路径。'};
  }
  if(role==='radio'&&rf){
    const vb=power.find(n=>/VBAT/i.test(n.name));
    return {label:/LTE|ML307/i.test(p.model+' '+p.value)?'蜂窝模组':'无线模块',
      what:p.model+' 的 '+pinsOf(rf)+' 接 '+rf.name+'。'+(vb?pinsOf(vb)+' 接 '+vb.name+'，核对发射时的供电压降。':'核对天线引出和电源回路。'),
      where:'先为射频口、匹配器件和天线座留出连续通道。储能与高频旁路电容靠近模组供电脚。',
      avoid:'避开开关节点和电感，检查馈线下方的参考地。',
      wire:netContext(s,rf)};
  }
  if(role==='port'&&rf)return {what:pinsOf(rf)+' 接 '+rf.name+'，核对天线接口和屏蔽地。',label:'射频接口',
    where:'对齐天线线缆出线方向，预留垂直扣合和拆卸空间。',wire:netContext(s,rf)};
  if(role==='test')return {what:'在 '+names(ns)+' 上提供探测位置。核对夹具接触面和测量参考地。',wire:'测试支路尽量短，核对探头负载和邻近短路风险。'};
  if(role==='bead')return {what:'串接 '+names(used)+'。分别核对两侧滤波和负载瞬态，检查磁珠在工作电流下的特性。',wire:'沿电源路径布置，检查焊盘出口和换层处的压降。'};
  if(role==='mic')return {what:'麦克风连接 '+names(used)+'。按实际封装核对声孔方向及拾音通道。',wire:'检查时钟、数据回流和供电旁路，避开开关节点。'};
  if(role==='rtc')return {what:'提供实时时钟。'+(osc.length?'振荡引脚连接 '+names(osc)+'。':'')+(rails?'供电网络为 '+rails+'。':''),
    wire:'振荡线短直，先确认芯片内部负载电容设置，再决定外接电容。'};
  if(role==='crystal'&&osc.length){
    const rtc=component(s,osc[0],'rtc');
    const optional=unique(osc.flatMap(n=>n.ends.filter(e=>e.part.assembly&&s.role(e.part)==='load').map(e=>e.part.ref)));
    if(rtc&&optional)return {label:'RTC 晶振',what:'为 '+rtc.part.ref+' 提供 '+p.value+' 振荡时钟。'+optional+' 未列入 BOM，核对内部负载配置。',where:'靠近 '+rtc.part.ref+' 的振荡引脚，预留电容位按实际装配方案复核。'};
  }
  if(role==='monitor')return {what:'监测电压并控制输出时序。核对 '+names(used.filter(n=>n.kind!=='供电'))+' 的取样、延时和输出连接。',wire:'取样和定时线远离功率回路，核对实际门限和延时。'};
  if(role==='translator'){
    const drv=find(/_DRV$/i);
    return {what:'在不同逻辑电压域间传递信号。'+(rails?'供电涉及 '+rails+'。':'')+(drv?pinsOf(drv)+' 接 '+drv.name+'。':'核对方向和使能逻辑。'),
      wire:'逐通道核对转换前后的网名和逻辑电平，避免绕过转换器短接。'};
  }
  if(role==='switch'){
    const en=find(/_EN$/i),ilim=find(/_ILIM$/i);
    return {what:'电源开关连接 '+(rails||names(used))+'。'+(en?'使能网为 '+en.name+'。':'')+(ilim?'通过 '+ilim.name+' 核对限流设置。':''),
      where:'开关靠近受控负载支路，输入和输出电容分别贴近对应引脚。',wire:'分清输入、受控输出和使能脚。按负载核对主干和过孔载流能力。'};
  }
  if((role==='charger'||role==='buck')&&sw){
    const l=component(s,sw,'coil');
    const channels=used.filter(n=>n.kind==='开关节点');
    if(channels.length>1&&find(/^(?:USB_)?CC[12]$/i))return {label:'快充电源控制器',
      what:p.model+' 接入 '+names(channels)+' 及 Type-C 配置通道。分开核对各开关回路与协议引脚。',
      where:'按功率级排列开关管、电感和旁路电容，采样支路避开开关节点。',
      wire:'逐路检查驱动和自举回路。CC1、CC2 分开，核对电流取样引线。'};
    const ic=role==='charger'?'充电管理':/PAM2804/i.test(p.model)?'背光驱动':/^(?:TPS61170|MT3608)/i.test(p.model)||/升压型/.test(p.value)?'升压转换':'开关电源转换';
    return {label:ic,what:p.model+' 用于'+ic+'。'+pinsOf(sw)+' 接 '+sw.name+(l?'，同网电感端为 '+endName(l):'')+'。'+(rails?'电源网包括 '+rails+'。':''),
      where:ic==='升压转换'?'电感靠近开关端，核对整流路径与输出电容的脉冲回路。':(l?'把 '+l.part.ref+' 靠近 '+pinsOf(sw)+'，':'')+'输入旁路紧贴供电和地脚，缩小高频电流回路。',avoid:'开关节点远离取样、反馈和晶振。',wire:netContext(s,sw)};
  }
  if(role==='mcu'&&/ESP32-S3/i.test(p.model)){
    const pu=find(/^CHIP_PU$/i);
    return {what:p.model+' 主控。'+(pu?pinsOf(pu)+' 接 '+pu.name+'。':'')+(diff.length?'USB 数据脚为 '+diff.map(pinsOf).join('、')+'。':'')+(rails?'分别核对 '+rails+' 的供电路径。':''),
      where:'先对齐晶振与 USB 出线方向，分别核对各组电源脚的旁路和裸露地焊盘回流。',wire:'沿实际串联元件检查数据线和振荡支路，保留不同电源网之间的滤波器件。'};
  }
  if(role==='port'&&find(/^LCD_/i)&&find(/^TP_/i))return {
    label:'屏幕与触摸接口',what:'引出显示和触摸信号。'+(rails?'分开核对 '+rails+'。':'')+'确认背光、逻辑及触摸端的脚位。',
    where:'先按屏幕结构对齐 1 脚、排线方向和扣合位置，留出排线弯折空间。',
    avoid:'避免高元件挡住排线或压到屏幕。',wire:'时钟线保持回流连续，背光电流路径避开触摸信号。'};
  if(role==='port'&&/立贴|立式|VERTICAL/i.test(p.value+' '+p.footprint)&&find(/_SDA$/i)&&find(/_SCL$/i)){
    const rail=power.find(n=>component(s,n,'switch'));
    return {label:'扩展接口',what:'引出 '+names(used.filter(n=>n.kind!=='供电'))+'。'+(rail?pinsOf(rail)+' 接受控电源 '+rail.name+'，同网电源开关为 '+endName(component(s,rail,'switch')!)+'。':'核对供电和地脚。'),
      where:'为直插方向预留高度，核对 1 脚、相邻接插件和背面器件。',
      wire:'核对 SDA、SCL 的上拉电源域和外接线长度。',avoid:'检查外设掉电时能否经信号线反向供电。'};
  }
  if(role==='coil'&&osc.length===2)return {label:'晶振串联电感',what:'串接 '+names(osc)+'，属于振荡支路。',where:'沿芯片到晶振的短路径布置，保留串联位置。',wire:'核对晶振手册及实测起振裕量，保持回路紧凑。',avoid:'避开电源开关节点和高速时钟。'};
  if(role==='coil'&&power.length===2&&!sw)return {label:'供电滤波电感',what:'串接 '+rails+'，核对两侧旁路和供电滤波。',where:'靠近供电分区和负载旁路，检查两侧回地路径。',wire:'保留两侧电源网的隔离，复核电感压降。'};
  if(role==='control'&&used.length===2){
    const n=diff[0]||rf,bridge=n&&series(s,n);
    if(bridge&&bridge.e.part===p)return {label:rf?'射频串联匹配':'差分串阻',what:p.ref+' 串接 '+names(used)+'，两侧分别连到 '+endName(bridge.local)+' 和 '+endName(bridge.remote)+'。',
      where:rf?'沿馈线主通道放置，缩小焊盘处的阻抗突变。':'成对核对串阻位置，检查两线焊盘出线的对称性。',
      avoid:'保留两个网段的边界，不要绕过串联元件。',wire:rf?'按实际叠层复核单端阻抗和回流。':'串阻两侧分别核对配对网，保持参考面连续。'};
    const drv=find(/_DRV$/i),other=used.find(n=>n!==drv);
    const driver=drv&&component(s,drv,'translator'),receiver=other&&component(s,other,'port');
    if(drv&&other&&driver&&receiver&&drv.name.replace(/_DRV$/i,'')===other.name)return {
      label:'驱动端串阻',what:'从电平转换器 '+endName(driver)+' 经 '+p.ref+' 到接口 '+endName(receiver)+'。串阻两侧分别为 '+drv.name+' 和 '+other.name+'。',
      where:'优先核对串阻到驱动端 '+endName(driver)+' 的距离，保留接收侧出线空间。',wire:'两段分别核对，检查边沿和回流，避免旁路串阻。'};
  }
  if(role==='filter'&&find(/_(?:ISET|ILIM)$/i)&&/^R\d/i.test(p.ref)){
    const n=find(/_(?:ISET|ILIM)$/i)!;
    return {label:'电流设定电阻',what:'通过 '+n.name+' 参与电流设定，请按芯片型号和阻值核对。',where:'靠近设定脚，地端避开功率回流。',wire:netContext(s,n)};
  }
  if(rf&&/^C\d/i.test(p.ref)&&ns.some(n=>n.kind==='地'))return {label:'射频匹配位',what:'跨接 '+rf.name+' 和地，可能用于射频匹配。',where:'贴近主线，检查接地过孔和支路长度。',wire:'根据实测匹配结果核对装配和容值。',avoid:'保留主线连续性，避免长支路。'};
  if(/^F\d/i.test(p.ref)&&/保险丝|FUSE/i.test(p.value+p.footprint))return {label:'保险丝',what:'串接 '+names(used)+'，提供支路过流保护。',where:'核对保护边界和分支位置，检查额定电流与温升。',wire:'沿受保护供电路径复核载流和压降。'};
  if(role==='chip'&&find(/^SIM_CLK$/i)&&find(/^SIM_IO$/i))return {label:'SIM 电路',what:'连接 '+names(used)+'，按 SIM 接口核对供电、复位、数据和时钟。',where:'与模组及保护器件一起检查出线方向。',wire:'核对串阻和保护支路，缩短时钟与数据布线。'};
}

export function assemblyNote(p:Part){
  return p.assembly==='dnp'?'工程标记为不贴装。':p.assembly==='excluded'?'未列入 BOM，先核对装配版本。':'';
}
