import {Trace,type Pin,distinct,high,ground,label,net,signal,id,resistance} from './branch-context';

// Repeated package pads (e.g. PGND, SW and VIN1/VIN2) are one terminal only
// when they agree electrically. A library name never supplies a missing wire.
function terminal(t:Trace, name:RegExp) {
  const matches=t.pins.filter(p=>name.test(label(p)));
  if(matches.length && matches.every(p=>p.net===matches[0].net) && t.near(matches[0]).length) return matches[0];
}
function group(t:Trace, ...names:RegExp[]) {
  const pins=names.map(name=>terminal(t,name));
  if(pins.every((p):p is Pin=>!!p && signal(p)) && distinct(...pins)) return pins;
}
const charge=/MCP738(?:71|33|34)(?!\d)/i;
const boost=/TPS610(?:23|3[012]|9[0-9])(?!\d)/i;
const switchPin=/^(?:SW|LX)(?:@\d+)?$/;
const ret=/^(?:[APD]?GND|VSS)(?:[@_]?\d+)?$/;
const io=/PCA(?:9536|9554|9555)|TCA(?:9534|9535|9536|9554|9555)/i;
const analog=/MCP47(?:25|28)(?!\d)/i;

function busDevice(t:Trace, model:string, power:Pin) {
  const pair=group(t,/^(SDA|SDI|SDI\/SDA|SDA\/SDI|SDA\/SDO)$/,/^(SCL|SCK|SCK\/SCL|SCL\/SCK)$/);
  if(!pair)return;
  const [data,clock]=pair;
  const peers=pair.map(p=>t.near(p)[0]);
  const wiring=pair.map(p=>t.endpoint(p)+' 接 '+net(p)).join('，')+'。';
  const humidity=/BME(?:280|68[08])|SHT(?:3[0-5X]|4[0-5X])/i.test(model);
  const pressure=/B(?:ME|MP)(?:280|388|390|68[08])/i.test(model);
  if(humidity||pressure) {
    const supplyIO=t.pins.filter(p=>/^VDDIO$/.test(label(p)));
    if(supplyIO.some(p=>!high(p)||!t.near(p).length))return;
    const role=humidity&&pressure?'气压和湿度':pressure?'气压':'湿度';
    const select=terminal(t,/^(?:!?CSB?!?|NCS)$/);
    return t.make(role+'检测',[...peers,select],
      '这颗传感器测量周围的'+role+'，板上的程序可以通过数据线读取测量结果。',
      t.part.ref+' 是'+role+'传感器，供电接 '+net(power)+'。'+wiring+
      (select?'片选脚接 '+net(select)+'。':'')+'通信方式和引脚复用需核对接口配置。',
      '不装将失去这一路环境测量。','检查接口模式、上拉电压和传感器开孔。');
  }
  if(!/^SDA$/.test(label(data))||!/^SCL$/.test(label(clock)))return;
  if(analog.test(model)){
    const outputs=t.pins.filter(p=>/^V?OUT(?:[_-]?[A-D0-3])?$/.test(label(p)));
    if(!outputs.length||!distinct(...outputs,power,data,clock)||outputs.some(p=>ground(p)||!t.near(p).length))return;
    return t.make('数模转换与模拟电压输出',[...peers,...outputs.map(p=>t.near(p)[0])],
      '这颗数模转换器把程序写入的数字变成模拟电压，送给后面的电路。',
      'I²C 数模转换器。'+wiring+outputs.map(p=>t.endpoint(p)+' 输出到 '+net(p)).join('，')+'。仅凭接线无法确定输出值。',
      '不装会失去这一路模拟输出。','核对参考电压、编程值、负载和输出摆幅。');
  }
  if(io.test(model)){
    const lines=t.pins.filter(p=>/^(?:GPIO|IO|P)[0-7](?:_[0-7])?$/.test(label(p))&&signal(p)&&t.near(p).length);
    if(!lines.length||!distinct(...lines,data,clock))return;
    return t.make('总线输入输出扩展',[...peers,...lines.map(p=>t.near(p)[0])],
      '这颗芯片用两根通信线为主控扩展输入输出引脚，让程序多读几路信号或控制更多外设。',
      'I²C 输入输出扩展器。'+wiring+'已引出的端口包括 '+lines.map(net).join('、')+'。各路方向取决于寄存器配置。',
      '不装会失去这些扩展端口。','检查复位默认值和外围控制的有效电平。');
  }
}

function radio(t:Trace) {
  const spi=group(t,/^(?:NSS|!?CS!?|SSEL)$/,/^SCK$/,/^(?:MISO|SDO)$/,/^(?:MOSI|SDI)$/);
  const ant=terminal(t,/^(?:ANT|RFIO)$/);
  if(!spi||!ant||!signal(ant)||!distinct(...spi,ant))return;
  return t.make('无线收发模块',[...spi.map(p=>t.near(p)[0]),...t.near(ant)],
    '这块无线模块让主板收发数据。主板通过几根控制线和它通信，天线端负责连接射频电路。',
    '无线收发模块的 SPI 片选、时钟和两条数据线分别接 '+spi.map(net).join('、')+'。'+t.endpoint(ant)+' 接 '+net(ant)+'。网表不能确定工作频段和实际协议。',
    '不装会失去这一路无线通信。','核对实装型号、天线通路和固件配置。');
}

function audio(t:Trace) {
  const left=group(t,/^(?:INL\+|LIN\+)$/,/^(?:INL-|LIN-)$/,/^(?:OUTL\+|LOUT\+)$/,/^(?:OUTL-|LOUT-)$/);
  const right=group(t,/^(?:INR\+|RIN\+)$/,/^(?:INR-|RIN-)$/,/^(?:OUTR\+|ROUT\+)$/,/^(?:OUTR-|ROUT-)$/);
  const channels=[left,right].filter((ps):ps is Pin[]=>!!ps);
  if(!channels.length||!distinct(...channels.flat()))return;
  const ends=channels.flatMap(ps=>ps.slice(2).map(p=>t.near(p)[0]));
  return t.make('扬声器音频功放',ends,
    '这颗音频功放把较弱的声音信号放大，用成对的输出线推动扬声器。每对线的两端都是输出。',
    '音频功放。'+channels.map(([a,b,x,y])=>'输入 '+net(a)+'、'+net(b)+' 对应差分输出 '+t.endpoint(x)+'、'+t.endpoint(y)+'。').join('')+
    '需沿输出继续检查滤波和负载。',
    '不装会失去这一路扬声器驱动。','检查使能、增益和扬声器阻抗。');
}

function switcher(t:Trace,g:Pin) {
  const vin=terminal(t,/^(?:VBAT|VIN)$/),vout=terminal(t,/^VOUT(?:@\d+)?$/),sw=terminal(t,switchPin),fb=terminal(t,/^FB$/);
  if(!vin||!vout||!sw||!fb||!high(vin)||!signal(sw)||!signal(fb)||!distinct(g,vin,vout,sw,fb))return;
  const coil=t.one(sw,d=>/INDUCTOR|电感|\d\s*[uµμm]H\b/i.test(id(d)));
  if(!coil||t.far(coil)?.net!==vin.net)return;
  const top=t.one(fb,(d,p)=>resistance(d)&&t.far(p)?.net===vout.net);
  const bottom=t.one(fb,(d,p)=>resistance(d)&&t.far(p)?.net===g.net);
  if(!top||!bottom||t.near(fb,resistance).length!==2)return;
  return t.make('电感升压与输出反馈',[coil,t.far(coil),top,t.far(top),bottom,t.far(bottom)],
    '这颗升压芯片通过电感储存和释放能量，把输入电压升高。两颗电阻把输出电压的一部分送回芯片，让它据此调节输出。',
    '升压输入 '+net(vin)+' 经 '+t.owner(coil).ref+' 接 '+t.endpoint(sw)+'。'+net(vout)+' 经 '+t.owner(top).ref+' 和 '+t.owner(bottom).ref+' 分压，节点接 '+t.endpoint(fb)+'。',
    '少装会失去这一路受控升压。','复核使能、反馈分压和电感饱和电流。');
}

function charger(t:Trace,g:Pin,model:string){
  const input=terminal(t,/^(?:VIN|VDD)(?:[@_]?\d+)?$/),bat=terminal(t,/^VBAT(?:[@_]?\d+)?$/);
  const prog=terminal(t,/^PROG1?$/);
  if(!input||!high(input)||!bat||!prog||!signal(prog)||!distinct(g,input,bat,prog))return;
  const set=t.one(prog,(d,p)=>resistance(d)&&t.far(p)?.net===g.net);
  if(!set)return;
  const output=terminal(t,/^V?OUT(?:[@_]?\d+)?$/);
  const path=/MCP73871/i.test(model);
  if(path&&(!output||!distinct(g,input,bat,prog,output)))return;
  const extra=path&&output?'系统输出 '+net(output)+' 和电池端分开。':'';
  return t.make(path?'电池充电与系统供电管理':'电池充电管理',[set,t.far(set),t.near(bat)[0],output&&t.near(output)[0]],
    '它管理电池充电，旁边的电阻参与设定充电电流。'+(path?'它还参与给板上的负载供电。':''),
    '充电输入接 '+net(input)+'，电池端接 '+net(bat)+'。'+t.endpoint(prog)+' 经 '+t.owner(set).ref+' 到地。'+extra,
    '不装将失去这条充电路径。'+(path?'还要核对系统供电是否中断。':''),'复核电池规格、温度检测和电流设定。');
}

// A pin's purpose and both ends of each resistor must agree. Avoid promoting
// a pull-up, program resistor or feedback chain to a removable bus resistor.
function bias(t:Trace) {
  const {pins,part}=t;
  if(!resistance(part)||pins.length!==2||!distinct(...pins))return;
  const otherBias=interfaceBias(t)??divider(t);
  if(otherBias)return otherBias;
  for(const [node,other] of [[pins[0],pins[1]],[pins[1],pins[0]]]){
    if(!signal(node))continue;
    const ic=t.one(node,(c,p)=>charge.test(id(c))&&/^(?:PROG[13]?|THERM|VPCC)$/.test(label(p))||
      boost.test(id(c))&&/^(?:FB|LBI)$/.test(label(p)));
    if(!ic)continue;
    const chip=t.owner(ic),name=label(ic);
    if(name==='THERM'||name.startsWith('PROG')){
      if(!ground(other)||t.near(node).length!==1)continue;
      const what=name==='THERM'?'充电温度检测偏置':name==='PROG3'?'充电终止电流设置':'充电电流设置';
      return t.make(what,[ic],name==='THERM'?'这颗电阻接在充电芯片的温度检测脚上。仅凭接线无法证明它能跟踪电池温度。':
        '这颗电阻参与充电芯片的电流设定。改变阻值会改变设定条件。',
        t.endpoint(ic)+' 经 '+part.ref+' 到地，用于'+what+'。','不装会断开这条设定路径。','按实装芯片手册复核电阻和电池要求。');
    }
    const rails=name==='FB'?/^VOUT$/:name==='LBI'?/^VBAT$/:/^VIN\d*$/;
    const source=t.by(chip,rails);
    const mate=t.one(node,resistance),end=mate&&t.far(mate);
    if(!source||!mate||!end||!distinct(node,end,other)||t.near(node).length!==2||
       !(other.net===source.net&&ground(end)||end.net===source.net&&ground(other)))continue;
    const purpose=name==='FB'?'升压反馈':name==='LBI'?'低电压检测':'充电输入电压控制';
    return t.make(purpose+'分压电阻',[source,ic,mate,end],
      '它和 '+t.owner(mate).ref+' 把电压按比例分低，让芯片可以检测这一路电压。',
      net(source)+' 与地之间的分压点 '+net(node)+' 接 '+t.endpoint(ic)+'，用于'+purpose+'。',
      '少装会破坏原来的分压关系。','核实两颗电阻的阻值、参考电压和检测门限。');
  }
}


// Trace a two-resistor network to the sensing pin, without assuming that
// the ADC is enabled or that the attached port has no external load.
function divider(t:Trace) {
  const [a,b]=t.pins;
  const node=signal(a)?a:b,side=node===a?b:a;
  if(!signal(node)||signal(side))return;
  const mate=t.one(node,resistance),far=mate&&t.far(mate);
  if(!mate||!far||!distinct(node,side,far))return;
  const top=ground(side)?far:side,bottom=top===far?side:far;
  if(!high(top)||!ground(bottom))return;
  const sink=t.one(node,(c,p)=>/^(?:U|IC|CN|J)\$?\d/i.test(c.ref)&&(
    /(?:^|[/(_])(?:AIN|ADC)\d+(?:$|[/)_])/.test(label(p))||
    /^VBUS$/.test(label(p))&&/CP210/i.test(id(c))||
    /^D[+-]$/.test(label(p))&&/USB[_ -]?TYPE[_ -]?A/i.test(id(c))));
  if(!sink)return;
  const pin=label(sink),usb=/^D[+-]$/.test(pin),detect=pin==='VBUS';
  const kind=usb?'USB 数据脚偏置':detect?'USB 供电检测分压':'模拟输入分压';
  return t.make(kind,[mate,far,sink],
    '这两颗电阻把较高的电压分低。'+(usb?'中间的电压加在 USB 接口的数据脚上。':'芯片可以从中间的接点检测电压。'),
    net(top)+' 和地之间由 '+t.part.ref+' 与 '+t.owner(mate).ref+' 分压，'+net(node)+' 接 '+t.endpoint(sink)+'。'+
    (usb?'无法仅凭这个偏置确定充电协议。':detect?'需核对芯片供电检测门限。':'该脚可复用，实际采样取决于程序和外接负载。'),
    '少装会改变这个脚的电平，可能失去原来的检测或偏置条件。','核对输入范围、外接设备与实测电压。');
}

// Check the actual source, drain and gate across a level translator. This
// does not establish the chosen SPI/I2C mode and never authorizes omission.
const envSensor=/B(?:ME|MP)(?:280|388|390|68[08])|SHT(?:3[0-5X]|4[0-5X])/i;
function interfaceBias(t:Trace){
  const rail=t.pins.find(high),line=t.pins.find(signal);
  if(!rail||!line)return;
  const sensor=(p:Pin)=>t.one(p,(c,q)=>envSensor.test(id(c))&&/^(?:SDI|SDO|SCK|SDA|SCL)$/.test(label(q)));
  const direct=sensor(line);
  const fet=t.one(line,(c,q)=>/BSS138/i.test(id(c))&&/^[SD]$/.test(label(q)));
  let peer=direct,other:Pin|undefined,gate:Pin|undefined;
  if(fet){
    const device=t.owner(fet);
    gate=t.by(device,/^G$/);
    other=t.by(device,label(fet)==='S'?/^D$/:/^S$/);
    if(!gate||!other||!high(gate)||!signal(other)||!distinct(gate,line,other))return;
    peer=direct??sensor(other);
  }
  if(!peer)return;
  const supply=t.by(t.owner(peer),/^VDDIO$/)??t.by(t.owner(peer),/^VDD$/);
  if(!supply||!high(supply)||!t.pinsOf(t.owner(peer)).some(ground))return;
  if(direct&&rail.net!==supply.net||gate&&gate.net!==supply.net)return;
  if(!direct&&(!fet||label(fet)!=='D'||rail.net===supply.net))return;
  return t.make('传感器接口上拉',[peer,fet,gate,other,supply],
    '这颗电阻把传感器接口的一根线拉向电源，让没有被主动拉低的线有确定的高电平。',
    t.part.ref+' 从 '+net(rail)+' 上拉 '+net(line)+'。'+(direct?'同网有 ':'经 '+t.owner(fet!).ref+' 的电平转换支路连接 ')+t.endpoint(peer)+'。具体接口模式需要确认。',
    '少装可能改变默认电平或信号上升时间。','核对接口模式、两侧供电和其他上拉。');
}

export function devicePaths(t:Trace) {
  if(t.part.excluded)return;
  if(t.pins.length===2)return bias(t);
  if(t.pins.length<4)return;
  const model=id(t.part);
  const g=t.pins.find(p=>ret.test(label(p))&&ground(p)&&t.near(p).length);
  if(!g)return;
  if(boost.test(model))return switcher(t,g);
  if(charge.test(model))return charger(t,g,model);
  const power=t.pins.find(p=>/^(?:PVDD[LR]?|[AD]?VDD|VCC|VIN)(?:[@_]?\d+)?$/.test(label(p))&&
    (high(p)||/^(?:AVDD|DVDD|PVDD)$/i.test(net(p)))&&t.near(p).length);
  if(!power)return;
  if(/RFM(?:6[89]|9[568])|SX127[2689]/i.test(model))return radio(t);
  if(/TPA2016D2|TPA2012D2/i.test(model))return audio(t);
  return busDevice(t,model,power);
}
