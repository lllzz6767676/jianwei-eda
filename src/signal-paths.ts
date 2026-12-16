import {Trace,type Pin,byName,distinct,ground,high,signal,id,label,net,logic,resistance,bridge} from './branch-context';
import type {Component} from './circuit';

const light=(d:Component)=>/PHOTOTRANSISTOR|ALS[-_ ]?PT|光敏三极管/i.test(id(d));
const audio=(d:Component)=>/PAM8301/i.test(id(d));
const pixels=(d:Component)=>/WS2812|SK6812/i.test(id(d));
const speaker=(d:Component)=>/SPEAKER|扬声器|喇叭/i.test(id(d));
const shift=(d:Component)=>/74(?:\*|[A-Z]+)165(?!\d)/i.test(id(d));
const button=(d:Component)=>/SWITCH_TACT|TACTILE|轻触/i.test(id(d));
const names=(t:Trace,d:Component,re:RegExp)=>t.pinsOf(d).filter(a=>re.test(label(a)));
const adc=(d:Component,a:Pin)=>logic(d)&&/(?:AIN|ADC)\d+/.test(label(a));
const pinSets=(t:Trace,pins:Pin[],n:number)=>pins.length===n&&distinct(...pins)&&pins.every(p=>signal(p)&&t.near(p).length);

function optical(t:Trace){
  const {part,pins}=t;
  const isLight=light(part);
  if(!isLight&&(!resistance(part)||pins.length!==2||!pins.some(ground)))return;
  const x=pins.find(signal);
  if(!x)return;
  const sensor=isLight?x:t.one(x,light);
  const r=isLight?t.one(x,resistance):x;
  if(!sensor||!r||label(sensor)!=='E')return;
  const d=t.owner(sensor),collector=t.by(d,/^C$/),ret=t.far(r),chip=t.one(x,adc);
  if(!collector||!high(collector)||!ret||!ground(ret)||!chip||t.near(x).length!==2)return;
  return t.make(isLight?'光照检测':'光照采样电阻',[chip,sensor,collector,r,ret],
    '照到 '+d.ref+' 上的光越强，通过它的电流通常越大。电流经过 '+t.owner(r).ref+' 流向地，在电阻上产生电压，芯片能用这个电压判断明暗。',
    t.endpoint(collector)+' 接 '+net(collector)+'，'+t.endpoint(sensor)+' 与 '+t.endpoint(chip)+' 同网。在线性区且采样端负载可忽略时，采样电压约为光电流乘以 '+t.owner(r).ref+' 的阻值。换算照度仍要标定。',
    isLight?'不装就失去这一路感光能力，读数可能一直很低。':'少装就没了把光照变化转换成稳定电压的这条路，读数会失真。','核对输入量程、传感器方向和明暗两端的电压。');
}

function addressable(t:Trace){
  const {part,pins}=t;
  if(!pixels(part))return;
  const input=byName(pins,/^(DI|DIN)$/),out=byName(pins,/^(DO|DOUT)$/),v=byName(pins,/^V(DD|CC)$/),g=byName(pins,/^(GND|VSS)$/);
  if(!input||!v||!g||!ground(g)||!high(v)||!signal(input)||!t.near(input).length)return;
  const before=t.one(input,(d,a)=>pixels(d)&&/^DO(UT)?$/.test(label(a))||logic(d));
  if(!before)return;
  const src=t.owner(before);
  const prev=pixels(src)?'前一颗灯 '+src.ref:'控制芯片 '+src.ref;
  if(out&&(!signal(out)||!distinct(input,out)))return;
  const next=out&&t.one(out,(d,a)=>pixels(d)&&/^DI(N)?$/.test(label(a)));
  if(next&&t.owner(next)===src)return;
  const forward=next?'再从 '+t.endpoint(out!)+' 传到 '+t.endpoint(next)+'。':'没有看到输出直连下一颗灯的输入脚。';
  return t.make(next?'串接彩灯的数据中继':'可编程彩灯与输出端',[before,next],
    '这颗彩灯接收来自'+prev+' 的颜色指令。'+(next?'后面的 '+t.owner(next).ref+' 也要经过这里才能收到指令。':'图上还看不出有下一颗灯靠它接收指令。'),
    t.endpoint(before)+' 送入 '+t.endpoint(input)+'，'+forward+'灯珠的电源和传递数据的线路分开。',
    next?'留空会断开数据通路，后面的灯即使有电也可能不亮。':'去掉会少一个发光点。还要检查输出有没有用于外接灯和程序里的灯数设置。','核对供电、数据方向、实际装配和灯的编号。');
}

function sound(t:Trace){
  const {part,pins}=t;
  if(audio(part)){
    const input=byName(pins,/^IN$/),a=byName(pins,/^VO_N$/),b=byName(pins,/^VO_P$/),en=byName(pins,/^\/SD$/);
    if(!input||!a||!b||!en||!pins.some(ground)||!pins.some(high)||!pinSets(t,[input,a,b,en],4))return;
    const destinations=[a,b].map(p=>t.near(p,d=>speaker(d)||bridge(d)||/MOLEX/.test(id(d)))[0]);
    if(!destinations.every(Boolean))return;
    const shared=/SWCLK/.test(net(en));
    return t.make('扬声器音频功放',[...destinations,...t.near(input),...t.near(en).slice(0,2)],
      '它把很小的声音信号放大，让扬声器能响起来。扬声器接在两个输出之间，两边的电压都会变化。',
      t.endpoint(input)+' 输入音频，差分输出为 '+net(a)+' 和 '+net(b)+'。'+t.endpoint(en)+' 接 '+net(en)+'。'+(shared?'关断脚与调试时钟共网，需检查调试期间的状态。':'')+'要按实际引脚区分输出，不能把其中一端当地。',
      '不装就少了这一路声音。若要保留外接扬声器，也要保留它。','复核扬声器接法、阻抗、音频输入和使能信号。');
  }
  if((speaker(part)||/CON_MOLEX_2P/i.test(id(part)))&&pins.length===2&&distinct(...pins)){
    for(const a of pins){
      const src=t.one(a,(d,p)=>audio(d)&&/^VO_[PN]$/.test(label(p)));
      if(!src)continue;
      const b=pins.find(p=>p!==a)!,m=t.owner(src);
      const other=t.by(m,label(src)==='VO_P'?/^VO_N$/:/^VO_P$/);
      if(!other)continue;
      const j=t.one(b,bridge),far=j&&t.far(j);
      const direct=b.net===other.net;
      if(!direct&&far?.net!==other.net)continue;
      const on=speaker(part);
      return t.make(on?'板载扬声器':'外接扬声器接口',[src,other,...(direct?[]:[j,far])],
        (on?'它把电信号变成能听见的声音。':'这里接外面的扬声器。')+'两根线都接功放输出，不能把其中一根当成地线。',
        t.endpoint(src)+' 和 '+t.endpoint(other)+' 构成差分输出。'+(direct?'两端直接引出。':'其中一端要经焊桥 '+t.owner(j!).ref+' 接通。'),
        on?'少装就没有这只扬声器发声。还需单独检查外接接口。':'少装就不能从这里接扬声器。','确认板载和外接负载能否同时使用。');
    }
  }
  if(resistance(part)&&pins.length===2&&distinct(...pins)){
    for(const x of pins.filter(signal)){
      const y=pins.find(a=>a!==x)!;
      const input=t.one(x,(d,p)=>audio(d)&&label(p)==='IN');
      const cap=input&&t.one(y,d=>/^C\d/.test(d.ref));
      const far=cap&&t.far(cap);
      if(input&&cap&&far&&signal(y)&&signal(far)&&distinct(x,y,far))return t.make('功放输入串联电阻',[input,cap,far],
        '声音信号先经过电容和这颗电阻，再送到负责推动扬声器的芯片。电阻会影响声音大小。',
        net(far)+' 经 '+t.owner(cap).ref+' 和 '+part.ref+' 到 '+t.endpoint(input)+'。电容隔开直流，输入电阻也参与决定增益和低频响应。',
        '留空会断开这个声音输入，直接换成导线也可能改变音量。','按功放手册核对增益、信号幅度和输入电容。');
    }
  }
}

function keys(t:Trace){
  const {part,pins}=t;
  if(shift(part)&&pins.some(ground)&&pins.some(high)){
    const line=names(t,part,/^(SH\/!LD|CLK|QH)$/);
    const inputs=names(t,part,/^[A-H]$/);
    if(!pinSets(t,line,3)||!pinSets(t,inputs,8)||!distinct(...inputs,...line))return;
    const host=t.near(line[0],logic).find(p=>line.every(a=>t.near(a,d=>d===t.owner(p)).length));
    const switches=inputs.map(p=>t.near(p,button)[0]);
    if(host&&switches.every(Boolean))return t.make('八路按键并行采集',[...switches,...line.flatMap(p=>t.near(p,d=>d===t.owner(host)))],
      '这颗芯片一次记下八个按钮有没有按下，再按顺序把结果送给主控。这样主控就不用给每个按钮各留一根线。',
      'A 至 H 分别接八路按键。'+line.map(p=>t.endpoint(p)+' 接 '+net(p)).join('，')+'。锁存后按时钟串行读出，键序还要对照程序。',
      '少装会同时失去这一组按钮的读数。','复核输入偏置、锁存极性、按键顺序和时钟。');
  }
  if(button(part)&&new Set(pins.map(a=>a.net.id)).size===2){
    const v=pins.find(high),x=pins.find(signal);
    if(!v||!x)return;
    const peer=t.one(x,(d,a)=>shift(d)&&/^[A-H]$/.test(label(a))||logic(d)&&/BUTTON/.test(net(a)));
    if(!peer)return;
    const scan=shift(t.owner(peer));
    return t.make(scan?'按键采集输入':'主控按键输入',[peer],
      '按下按钮，把这根信号线接到 '+net(v)+'。'+(scan?'芯片先记下按钮状态，再和别的按键一起送给主控。':'主控可以直接读取这个变化。'),
      net(x)+' 接 '+t.endpoint(peer)+'，按下时接高电平。松开后的电平还取决于下拉和输入配置。',
      '不装就不能用这个按键。若它也用来进入设置或自检，要保留。','确认软件按键映射和松开时的电压。');
  }
}

function dataDevice(t:Trace){
  const {part,pins}=t,model=part.model+' '+part.value;
  const g=pins.find(ground),v=pins.find(p=>high(p)&&/^V(?:DD|CC)$/.test(label(p)));
  if(!v||!g)return;
  if(/SPI[_ -]?FLASH|(?:W25Q|GD25Q|MX25L|IS25LP)(?:\d|XX)/i.test(model)){
    const groups=[/^(SSEL|!?CS!?|CS#|NSS)$/, /^(MOSI|DI|D0\/DI|IO0|SI)$/, /^(MISO|DO|D1\/DO|IO1|SO)$/, /^(SCK|CLK|SCLK)$/]
      .map(pattern=>names(t,part,pattern));
    const wires=groups.every(group=>group.length===1) ? groups.flat() : [];
    if(pinSets(t,wires,4)){
      const host=t.near(wires[0],logic).find(p=>wires.every(w=>t.near(w,d=>d===t.owner(p)).length));
      if(host)return t.make('外部闪存',[...wires.flatMap(w=>t.near(w,d=>d===t.owner(host)))],
        '它用来保存程序或数据，断电后内容还能留下。主控用一根线选中它，再用其他线读写。',
        t.owner(host).ref+' 通过 '+wires.map(net).join('、')+' 连接串行闪存。是否承载启动程序、文件系统或资源取决于固件。',
        '不装可能导致不能启动，也可能只是缺了图片或数据。先核对程序从哪里读取内容。','确认启动配置、容量和写入流程。');
    }
  }
  const data=byName(pins,/^SDA$/),clock=byName(pins,/^SCL$/);
  if(!data||!clock||!pinSets(t,[data,clock],2)||!distinct(g,v,data,clock))return;
  const same=t.near(data).find(a=>t.near(clock,d=>d===t.owner(a)).length);
  if(!same)return;
  const other=t.near(clock,d=>d===t.owner(same))[0];
  const pair=[same,other],bus=net(data)+' 与 '+net(clock)+' 也接到 '+t.owner(same).ref+'。';
  if(/MAX17048/i.test(model)){
    const cell=byName(pins,/^CELL$/);
    if(!cell||cell.net!==v.net||!t.near(cell).length)return;
    return t.make('电池电量估算',pair,
      '它测量电池的电压变化，估算还剩多少电。主控可以读取电量，决定何时提醒充电。',
      t.endpoint(cell)+' 和 VDD 共接 '+net(cell)+'，MAX17048 通过两线接口上报电量。'+bus+'没有用它来设定充电电流。',
      '拿掉后，程序可能读不到剩余电量。充电电路是否正常要另外确认。','核对电池模型、低电量提醒和程序处理方式。');
  }
  const temp=/ADT7410/i.test(model),env=/MS8607/i.test(model);
  if(temp||env){
    const what=temp?'温度':'气压、温度和湿度';
    return t.make(what+'检测',pair,
      '它测量周围的'+what+'，主控用两根通信线读取测量结果。',
      part.ref+' 通过 I²C 返回'+what+'数据。'+bus+'电源接 '+net(v)+'。实际采样间隔和数据用途要核对程序。',
      '不装会失去这些读数。若程序用读数来修正其他测量结果，也会受影响。','核对地址、供电、主机依赖及传感器配置。');
  }
}

export function signalPaths(t:Trace){
  if(t.part.excluded)return;
  return optical(t)??addressable(t)??sound(t)??keys(t)??dataDevice(t);
}
