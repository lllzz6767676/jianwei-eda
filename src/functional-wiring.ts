import {Trace, type Pin, id, label, high, ground, distinct, net, logic, signal, resistance} from './branch-context';
import {kind} from './explanations';
import type {ComponentFunction} from './component-functions';

const powered=(p:Pin)=>high(p)||/^(?:[ADP]VDD|VDDIO|VCCIO|IOVDD|VCC_\d|VCC\d|VMOTOR|VLOGIC)$/i.test(net(p));
const line=(p:Pin)=>signal(p)&&!powered(p);
const supply=/^(?:VDD|VCC|VDDA|VDDD|VIN|VDDIN|AVDD|DVDD|IOVDD|VM|V\+)(?:[@_]?\d+)?$/;
const ret=/^(?:[ADPRO]?GND|GND[AD]|VSS[AD]?)(?:[@_]?\d+)?$/;
const connected=(t:Trace,p:Pin)=>t.near(p).length>0;

// Parallel package pads may represent one terminal. They must agree; two
// different channels must not be satisfied by one terminal or one wire.
function terminal(t:Trace,re:RegExp) {
  const pins=t.pins.filter(p=>re.test(label(p)));
  return pins.length && pins.every(p=>p.net===pins[0].net) && connected(t,pins[0]) ? pins[0] : undefined;
}
function unique(pins:(Pin|undefined)[]):pins is Pin[] {
  return pins.every((p):p is Pin=>!!p) && distinct(...pins);
}
function named(t:Trace,...names:RegExp[]) {
  const pins=names.map(re=>terminal(t,re));
  if (unique(pins)&&pins.every(line))return pins;
}

function describe(t:Trace,feature:string,plain:string,pins:Pin[],check:string,loss:string) {
  const paths=pins.map(p=>t.endpoint(p)+' 接 '+net(p));
  const peers=pins.flatMap(p=>t.near(p).slice(0,2));
  return {feature,beginner:plain+loss,engineer:feature+'。'+paths.join('，')+'。'+check+loss,
    evidence:t.desc(...pins,...peers),loss,verify:check};
}

// Reuse a functional role only with its required interface and secondary
// terminals. These are capability statements, never claims about live traffic.
interface Profile {
  family:RegExp;
  feature:string;
  plain:string;
  pins:RegExp[];
  check:string;
  loss:string;
  bus?:boolean;
  analogOutput?:boolean;
  direction?:boolean;
  modulePorts?:boolean;
}
const profiles:Profile[]=[
  {family:/ADS(?:101[345]|111[345])/,bus:true,pins:[/^AIN(?:0|P)$/],
    feature:'模数转换与采样',plain:'这颗模数转换器把外部的模拟电压变成数字，供程序读取。',
    check:'采样范围、差分配置和采样率由寄存器与输入接线决定。',loss:'留空后少了这一路电压采样。'},
  {family:/AD56(?:91|92|93)R?(?!\d)|MCP47(?:16|26)/,bus:true,analogOutput:true,pins:[/^V?OUT$/],
    feature:'数模转换与电压输出',plain:'这颗数模转换器把程序写入的数字变成模拟输出电压。',
    check:'实际输出值需要参考电压和寄存器配置。',loss:'留空后没有来自它的模拟电压输出。'},
  {family:/DS(?:323[12]|1307)|PCF85(?:23|63)|RV[-_]?3028/,bus:true,pins:[],
    feature:'实时时钟',plain:'这颗实时时钟芯片记录日期和时间，让程序能读到当前时刻。',
    check:'断电后能否继续走时要检查备用供电。',loss:'不装后程序无法再从它读取时间。'},
  {family:/PCA9685/,bus:true,pins:[/^PWM0$/, /^PWM1$/],
    feature:'多通道 PWM 输出',plain:'它把程序的设置转换成多路 PWM 脉冲，常用于调光和舵机控制。',
    check:'各通道频率、占空比和使能状态需另查。',loss:'缺装后失去这些可编程脉冲输出。'},
  {family:/SI5351/,bus:true,pins:[/^CLK0$/, /^CLK1$/],
    feature:'可编程时钟发生器',plain:'这颗芯片按配置产生多路时钟信号，给外部电路提供节拍。',
    check:'需核对参考源、使能和频率配置。',loss:'不装会失去这些时钟输出。'},
  {family:/AW9523|MCP230(?:08|17)/,bus:true,pins:[/^(?:P0_0|GPA?0)$/, /^(?:P0_1|GPA?1)$/],
    feature:'输入输出扩展',plain:'这颗输入输出扩展器把多根引脚接到通信总线上，供程序读取或控制。',
    check:'端口的方向和模式需要检查固件。',loss:'不装会失去这组扩展引脚。'},
  {family:/(?:TCA|PCA)954[568]/,bus:true,pins:[/^SDA0$/, /^SCL0$/, /^SDA1$/, /^SCL1$/],
    feature:'I²C 多路选通',plain:'它让主控在多组数据线和时钟线之间切换通道，可以分开访问不同支路。',
    check:'不能从接线判断哪些通道当前被选中。',loss:'留空会切断经这颗芯片访问下游的路径。'},
  {family:/PCA9615/,bus:true,pins:[/^DSDA\+$/, /^DSDA-$/, /^DSCL\+$/, /^DSCL-$/],
    feature:'I²C 差分总线缓冲',plain:'它把两线通信接到成对的差分信号线上，供电缆另一端的接口收发。',
    check:'核对两侧供电、终端电阻和使能。',loss:'不装会失去这一路差分通信。'},
  {family:/TLC59(?:40|47)/,pins:[/^SIN$/, /^SCLK$/, /^XLAT$/, /^OUT0$/, /^OUT1$/],
    feature:'多路 LED 恒流驱动',plain:'它接收串行数据，分路控制 LED 亮度。',
    check:'核对设定电阻和输出使能，网表无法确认当前亮度。',loss:'不装会失去这些灯的驱动通道。'},
  {family:/74(?:LCX|LVC|HC|HCT|AHC|ACT|LV|AXC)245/,direction:true,pins:[/^A1$/, /^B1$/, /^A2$/, /^B2$/],
    feature:'并行总线缓冲',plain:'这是总线缓冲器，分组传递两侧的数据，方向由控制脚决定。',
    check:'核对方向与输出使能，不能把两侧直接当成同一条线。',loss:'不装会失去这些缓冲通道。'},
  {family:/DRV88(?:71|72|76)|DRV8210/,pins:[/^IN1$/, /^IN2$/, /^OUT1$/, /^OUT2$/],
    feature:'电机驱动',plain:'控制信号通过这颗驱动芯片控制电机，两根输出线接向负载。',
    check:'运行方向、限流和制动状态要核对控制设置。',loss:'留空会失去这一路电机驱动。'},
  {family:/MCP25625/,pins:[/^!?CS!?$/, /^SCK$/, /^(?:MOSI|SI)$/, /^(?:MISO|SO)$/, /^CANH$/, /^CANL$/],
    feature:'CAN 总线控制与收发',plain:'它连接主控的串行接口和 CAN 总线，负责传递总线报文。',
    check:'检查总线终端、时钟和通信速率。',loss:'留空后失去这条 CAN 通信路径。'},
  {family:/UDA1334|PCM51(?:01|02|21|22)/,pins:[/^(?:BCK|BCLK)$/, /^(?:WS|LRCK)$/, /^(?:DATAI|DIN)$/, /^V?OUTL$/, /^V?OUTR$/],
    feature:'双声道音频数模转换',plain:'它把数字音频变成左右两路模拟声音信号，是一颗音频数模转换器。',
    check:'检查输入格式、时钟、静音和输出耦合。',loss:'留空后没有来自它的模拟音频输出。'},
  {family:/MAX9744/,pins:[/^INL$/, /^INR$/, /^OUTL\+(?:@\d+)?$/, /^OUTL-(?:@\d+)?$/, /^OUTR\+(?:@\d+)?$/, /^OUTR-(?:@\d+)?$/],
    feature:'双声道音频功放',plain:'这颗功放把左右两路声音信号放大，分别推动扬声器。',
    check:'每个声道的两个输出端都需要核对负载接法。',loss:'不装会失去这两路扬声器驱动。'},
  {family:/VS1000/,pins:[/^LEFT$/, /^RIGHT$/, /^USBP$/, /^USBN$/],
    feature:'音频播放与双声道输出',plain:'这颗芯片可以解码并播放音频，把左右声道信号送到后级。',
    check:'音源和触发方式需结合存储和固件核对。',loss:'不装会失去这一路播放功能。'},
  {family:/SI47(?:21|20)/,pins:[/^FMI$/, /^TXO$/, /^SCLK$/, /^SDIO$/, /^LIN$/, /^LOUT$/],
    feature:'调频收发与音频接口',plain:'这颗调频芯片连接音频输入、输出和射频支路，支持收发调频信号。',
    check:'当前工作模式和频率取决于配置。',loss:'少装会失去这颗芯片提供的调频功能。'},
  {family:/TFP401/,pins:[/^RX0\+$/, /^RX0-$/, /^RX1\+$/, /^RX1-$/, /^RX2\+$/, /^RX2-$/, /^QE0$/, /^QE1$/],
    feature:'数字视频接收',plain:'这颗芯片接收成对传来的数字视频信号，转换成显示电路使用的并行数据。',
    check:'核对输入、像素时钟和输出使能。',loss:'缺装会失去这一路视频接收。'},
  {family:/NRF51(?:822|422)|MDBT40/,modulePorts:true,pins:[/^SWDIO(?:\/NRESET)?$/, /^SWCLK$/],
    feature:'低功耗蓝牙模块',plain:'这个模块可以通过蓝牙交换数据，板上还引出了调试和通用信号脚。',
    check:'蓝牙业务、引脚复用和空中连接状态要查固件。',loss:'留空会失去这个模块提供的无线功能。'},
];

const sensorTypes:[RegExp,string,string][]=[
  [/BMP(?:085|180)|MPL3115|LPS2[25]|DPS310/,'气压检测','测量周围的气压'],
  [/VL53L[01345]|VL6180/,'光学测距','利用光信号测量目标距离'],
  [/SGP(?:30|4[01])|CCS811|ENS160/,'气体检测','感知环境中的气体变化'],
  [/LSM303/,'加速度与磁场检测','测量加速度和磁场'],
  [/ADXL3\d\d|LIS[23]|MMA84\d\d/,'加速度检测','测量运动时的加速度'],
  [/MPU60[05]0|LSM6|ICM[-_]?20/,'加速度和角速度检测','检测加速度和转动'],
  [/SHT[2-4]\d|SI702[01]|AHT[12]0|HDC10\d\d/,'湿度与温度检测','测量空气湿度和温度'],
  [/MCP9808|TMP11[67]|TMP10[27]/,'温度检测','测量温度'],
  [/TSL25\d\d|BH1750|VEML7[76]00/,'环境光检测','测量周围的光照'],
];
function busPins(t:Trace) {
  const pair=named(t,/^(?:SDA|SDA\/SDI|SDI\/SDA)$/, /^(?:SCL|SCL\/SCK|SCK\/SCL)$/);
  if (!pair) return;
  // A resistor to a rail or a shunt capacitor alone is not a signal peer.
  if (pair.every(p=>t.near(p,(c,q)=>logic(c)||kind(c)==='header'||/^(?:CONN?|J|JP|P|RPI)\d/i.test(c.ref)||
    (/^[QUT]\$?\d/i.test(c.ref)&&/^(?:[SD]\d*|\d*[SD])$/.test(label(q)))).length))return pair;
}
function physicalPort(t:Trace,model:string) {
  if (/^WIICHUCK\b/.test(model)) {
    const pair=busPins(t);
    const v=t.pins.find(p=>powered(p)&&label(p)==='VCC'&&connected(t,p)),g=t.pins.find(p=>ground(p)&&connected(t,p));
    if (pair&&v&&g)return describe(t,'手柄接口','这个接口把手柄的电源、地、数据和时钟引到板上。',
      [...pair,v,g],'需核对外设供电和通信电平。','留空会失去这个手柄的接入口。');
  }
  if (/ARDUINO[_-](?:R3|UNO|MEGA)/.test(model)) {
    const reset=terminal(t,/^\/?RESET$/),g=t.pins.find(p=>ground(p)&&connected(t,p));
    const bank=t.pins.filter(p=>/^[AD]\d+$/.test(label(p))&&line(p)&&connected(t,p));
    const supply=t.pins.find(p=>powered(p)&&connected(t,p));
    if(reset&&g&&supply&&bank.length>=4&&distinct(...bank,g,supply,reset))return describe(t,'Arduino 扩展板接口',
      '这组排针把扩展板上的信号、电源和复位线接到 Arduino 主板。',[...bank.slice(0,4),reset,g,supply],
      '检查排针方向和信号电平。','留空会失去这组插接位置。');
  }
  if (/^\d+[-_]PIN\b/.test(model)&&t.pins.length===parseInt(model)&&distinct(...t.pins)&&
     t.pins.every(p=>t.near(p,c=>/^(?:J|JP|P)\d/i.test(c.ref)).length)) {
    return describe(t,'逐脚转接焊盘','这组焊盘把每个引脚分别转接到排针上。',t.pins.slice(0,4),
      '只确认焊盘到排针的关系，实际功能取决于焊上的器件。','空置不等于断开板上的铜箔。');
  }
}

function processor(t:Trace,model:string,power:Pin,g:Pin) {
  if (!/ATSAMD(?:09|10|11|20|21|51)|STM32F4\d\d|ATMEGA(?:168|328)/.test(model))return;
  const reset=t.pins.find(p=>/RESET|NRST/.test(label(p))&&line(p)&&connected(t,p));
  const io=t.pins.filter(p=>/(?:^|\))P[A-K]\d+/.test(label(p))&&line(p)&&connected(t,p)&&p.net!==reset?.net);
  const distinctIO=[...new Map(io.map(p=>[p.net.id,p])).values()];
  if (!reset || distinctIO.length<2) return;
  return describe(t,'运行程序的主控芯片','这颗微控制器执行程序，通过多根引脚读取或控制板上电路。',
    [power,g,reset,...distinctIO.slice(0,3)],'仅按已连接的复位与接口脚判断，不能确认程序、启动方式或引脚复用。',
    '少装后这颗芯片负责的控制逻辑无法运行。');
}

function externalBoost(t:Trace,model:string,power:Pin,g:Pin) {
  if (!/AP3012|FAN533[13]/.test(model)||label(power)!=='VIN')return;
  const sw=terminal(t,/^SW$/),fb=terminal(t,/^FB$/);
  if (!sw||!fb||!line(sw)||!line(fb)||!distinct(sw,fb,power,g))return;
  const coil=t.one(sw,c=>/INDUCTOR|电感|\d\s*[uµμm]H\b/i.test(id(c)));
  const diode=t.one(sw,(c,p)=>/DIODE|SCHOTT|二极管/i.test(id(c))&&label(p)==='A');
  const output=diode&&t.far(diode);
  if (!coil||!diode||!output||!powered(output)||!/^[CK]$/.test(label(output))||t.far(coil)?.net!==power.net||
    !distinct(output,sw,fb,power,g))return;
  const bottom=t.one(fb,(c,p)=>resistance(c)&&t.far(p)?.net===g.net);
  const top=t.one(fb,(c,p)=>resistance(c)&&t.far(p)?.net===output.net);
  const display=t.one(fb,c=>/FPC|DISPLAY|LCD|TFT/i.test(id(c))&&t.pinsOf(c).some(p=>p.net===output.net));
  if (!bottom||!(top||display))return;
  return describe(t,top?'升压电源与反馈':'背光升压与电流反馈',
    '这颗芯片控制电感升压，能量通过二极管送到输出端。'+(top?'分压支路把输出变化反馈给芯片。':'背光端和反馈脚相连。'),
    [power,coil,sw,diode,output,fb,bottom,top??display!],
    '网名不能证明实际输出电压。','缺装后失去这一支路的受控升压。');
}

export function functionalWiring(t:Trace):ComponentFunction|undefined {
  if (t.part.excluded || !logic(t.part) || t.pins.length<4 ||
    new Set(t.pins.map(p=>p.endpoint.pin)).size!==t.pins.length)return;
  const model=[t.part.model,t.part.value||''].join(' ').trim().toUpperCase();
  const port=physicalPort(t,model);
  if (port)return port;
  const g=t.pins.find(p=>ret.test(label(p))&&ground(p)&&connected(t,p));
  const power=t.pins.find(p=>supply.test(label(p))&&powered(p)&&connected(t,p));
  if (!g)return;
  if (/BQ2518[56]/.test(model)) {
    const input=terminal(t,/^VBUS$/),battery=terminal(t,/^VBAT$/),sys=terminal(t,/^VSYS$/),iset=terminal(t,/^ISET$/);
    if (!input||!battery||!sys||!iset||ground(input)||ground(sys)||!powered(battery)||
        !distinct(input,battery,sys,iset,g)||!t.near(iset,resistance).length)return;
    return describe(t,'电池充电与系统供电路径','它连接外部电源、电池和系统负载，管理电池充电。',
      [input,battery,sys,iset,g],'检查输入、设定电阻和电池规格，无法据此判断正在充电。','不装会失去经这颗芯片的充电和供电路径。');
  }
  if (!power)return;
  const separate=t.pins.filter(p=>/^(?:VDDIO|VDD_IO|VLOGIC|VIO|VDDB|AVDDVCSEL|VDDH)$/.test(label(p)));
  if (separate.some(p=>!powered(p)||!connected(t,p)))return;
  const feature=processor(t,model,power,g)??externalBoost(t,model,power,g);
  if (feature)return feature;
  const profile=profiles.find(p=>p.family.test(model));
  if (profile) {
    const bus=profile.bus?busPins(t):[];
    const pins=profile.pins.map(re=>terminal(t,re));
    if (!bus || !unique(pins) || !distinct(...bus,...pins,power,g)) return;
    if (pins.some(p=>!line(p)&&!(profile.analogOutput&&/^VOUT$/i.test(net(p)))))return;
    const controls:Pin[]=[];
    if (profile.direction) {
      const dir=terminal(t,/^(?:T\/R|DIR)$/),oe=terminal(t,/^[!/]?OE!?$/);
      if (!dir||!oe||pins.some(p=>p.net===dir.net||p.net===oe.net))return;
      controls.push(dir,oe);
    }
    if (profile.modulePorts) {
      const io=t.pins.filter(p=>/^P\d+[._]\d+/.test(label(p))&&line(p)&&connected(t,p));
      const distinctIO=[...new Map(io.map(p=>[p.net.id,p])).values()];
      if (distinctIO.length<2)return;
      controls.push(...distinctIO.slice(0,2));
    }
    return describe(t,profile.feature,profile.plain,[...bus,...pins,...controls,power,g],profile.check,profile.loss);
  }
  const sensor=sensorTypes.find(([re])=>re.test(model));
  if (sensor) {
    const bus=busPins(t);
    if (!bus)return;
    return describe(t,sensor[1]+'传感器','这颗传感器用于'+sensor[2]+'，测量数据可通过接口读取。',
      [...bus,power,g,...separate],'采样配置和复用模式需要结合程序确认。','留空会失去这一路测量。');
  }
}
