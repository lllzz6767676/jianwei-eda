import { Trace, type Pin, bridge, byName, distinct, ground, high, id, label, logic, net, resistance, signal } from './branch-context';
import { kind } from './explanations';

const connector=/HEADER|TERMBLOCK|TERMINAL BLOCK|CONNECTOR|I2C_STANDARD|QWIIC|STEMMA|^M0\d\b|CON_JST_|排针|排母|接线端子/i;
const control=/^(?:!?CSB?!?|SSEL|SS|RESET|RST|N?RST|SDZ|SHUTDOWN|EN|ENABLE|VREF[12]|SCL[12]?|SDA[12]?|NSS)$/;
const rail=(p:Pin)=>high(p)||/^(?:I2C_VCC|VCCIO|AVDD|DVDD|IOVDD|VREF[12])$/i.test(net(p));
const liveSignal=(p:Pin)=>signal(p)&&!rail(p);
const cls=(p:Pin)=>label(p).replace(/[!#~]/g,'');

// Metadata provides a device category, not a connection. Require a pair of
// distinct bus pins with real peers plus supply and return on the selected IC.
const categories:[RegExp,string][]=[
  [/humidity|humidit[yé]|湿度/i,'湿度检测'],
  [/barometr|pressure sensor|气压|压力传感/i,'压力检测'],
  [/accelerometer|acceleration sensor|加速度/i,'加速度检测'],
  [/gyroscope|陀螺仪/i,'角速度检测'],
  [/magnetometer|compass sensor|磁力计/i,'磁场检测'],
  [/ambient light|lux sensor|light sensor|环境光/i,'光照检测'],
  [/proximity sensor|接近传感/i,'接近检测'],
  [/distance sensor|time.of.flight|测距/i,'距离测量'],
  [/color sensor|颜色传感/i,'颜色检测'],
  [/temperature sensor|digital thermometer|温度传感/i,'温度测量'],
  [/real.time clock|实时时钟/i,'实时时钟计时'],
  [/analog.to.digital converter|模数转换/i,'模数转换'],
  [/digital.to.analog converter|数模转换/i,'数模转换'],
  [/\bEEPROM\b/i,'非易失数据存储'],
  [/led driver|LED驱动/i,'LED 驱动'],
  [/i\/?o expander|端口扩展/i,'输入输出扩展'],
  [/gas sensor|air quality sensor|气体传感/i,'气体检测'],
  [/current (?:and power )?(?:sensor|monitor)|电流检测/i,'电流检测'],
];
export function documentedBus(t:Trace) {
  if (t.part.excluded || !logic(t.part) || t.pins.length<4) return;
  const text=[t.part.description,t.part.catalogName].filter(Boolean).join(' ').split(/https?:\/\//)[0];
  const roles=categories.filter(([pattern])=>pattern.test(text)).map(([,role])=>role);
  if (!roles.length || roles.length>3 || /(?:connector|breakout for|compatible with|interface for|socket|插座)/i.test(text)) return;
  const one=(re:RegExp)=>{
    const list=t.pins.filter(p=>re.test(label(p)));
    return list.length && list.every(p=>p.net===list[0].net) && t.near(list[0]).length ? list[0] : undefined;
  };
  const sda=one(/^(SDA|SDA\/SDI|SDI\/SDA|SDA\/SDO|SDA\/MOSI)$/),scl=one(/^(SCL|SCL\/SCK|SCK\/SCL|SCL\/SCLK)$/);
  const v=one(/^(?:VDD|VCC|VIN|V\+)(?:[@_]?\d+)?$/),g=one(/^(?:GND|VSS)(?:[@_]?\d+)?$/);
  if (!sda||!scl||!v||!g||!distinct(sda,scl,v,g)||!liveSignal(sda)||!liveSignal(scl)||!rail(v)||!ground(g))return;
  const auxiliary=t.pins.filter(p=>/^(VDDIO|VIO|IOVDD|VDD_IO)$/.test(label(p)));
  if (auxiliary.some(p=>!rail(p)||!t.near(p).length)) return;
  const peers=[sda,scl].map(p=>t.near(p,c=>logic(c)||connector.test(id(c)))[0]);
  if (peers.some(p=>!p)) return;
  const role=roles.join('、');
  const select=byName(t.pins,/^(?:!?CSB?!?|NCS|\/CS|CS#)$/);
  const mixed=select && (/(?:SDI|SDO|MOSI)/.test(label(sda)) || /SCK|SCLK/.test(label(scl)));
  const mode=mixed ? t.endpoint(select)+' 接 '+net(select)+'。引脚复用涉及 I²C 与 SPI，需核对片选、上电状态和固件设置。' :
    '仅凭这些接线无法确认通信模式和固件配置。';
  return t.make(role+'与通信接口',[...peers,select],
    '按元件库说明，这颗芯片用于'+role+'。图上引出了数据和时钟两根线，可供外部设备与它通信。',
    '元件库标注的用途为'+role+'。'+t.endpoint(v)+' 接 '+net(v)+'，'+t.endpoint(g)+' 接 '+net(g)+'。'+
    t.endpoint(sda)+' 接 '+net(sda)+'，'+t.endpoint(scl)+' 接 '+net(scl)+'。'+mode,
    '不装将失去这颗芯片提供的功能。','核对实际料号、接口模式、上拉和供电。');
}

function portDetail(t:Trace) {
  const {part,pins}=t, model=id(part);
  if (!connector.test(model) || !/^(?:(?:J|JP|X|CN|CONN?)\d+|VBAT|VSYS|VBUS)$/i.test(part.ref)) return;
  const g=pins.find(ground), v=pins.find(rail);
  const byPin=(p:Pin,re:RegExp)=>t.near(p,(c,x)=>logic(c)&&re.test(label(x)));
  if (pins.length===2 && distinct(...pins)) {
    const [a,b]=pins;
    const plus=byPin(a,/^OUT[LR][+-]$/),minus=byPin(b,/^OUT[LR][+-]$/);
    const first=plus.find(p=>minus.some(q=>t.owner(p)===t.owner(q)&&label(p).slice(0,-1)===label(q).slice(0,-1)&&label(p)!==label(q)));
    const second=first&&minus.find(q=>t.owner(first)===t.owner(q)&&label(first).slice(0,-1)===label(q).slice(0,-1)&&label(first)!==label(q));
    if (first&&second&&liveSignal(a)&&liveSignal(b))return t.make('差分输出接线端子',[first,second],
      '这个端子引出同一声道的一对输出。两个接点都是输出端。',
      t.endpoint(first)+' 与 '+t.endpoint(second)+' 分别接 '+net(a)+'、'+net(b)+'，是同一声道的差分输出。',
      '留空后无法从这里接负载。','核对功放型号、声道和负载。');
    const out=g&&pins.find(p=>!ground(p)), driver=out&&byPin(out,/^VOUT$/)[0];
    if (g&&out&&driver) {
      const analog=/MCP47|DAC|DIGITAL.TO.ANALOG/i.test(id(t.owner(driver)));
      const what=analog?'模拟电压输出':'电压输出';
      return t.make(what+'接口',[driver],'这里把芯片的'+what+'和地引到板外。',
        t.endpoint(driver)+' 经 '+net(out)+' 接到 '+t.endpoint(out)+'，另一个引脚接 '+net(g)+'。',
        '不装只会失去这里的接入位置。','先查芯片能驱动的负载和外接设备。');
    }
    if (g&&v&&t.near(v).length&&t.near(g).length)return t.make('电源与地接线端子',[t.near(v)[0]],
      '这一对接点把电源和地引出来。图上没有说明外接设备如何供电。',
      t.endpoint(v)+' 接 '+net(v)+'，'+t.endpoint(g)+' 接 '+net(g)+'。不能仅凭网名确定电流方向。',
      '不装会少一个电源接入位置。','核对供电来源和端子极性。');
  }
  const lines=pins.filter(liveSignal);
  const connected=lines.map(p=>t.near(p,(c,q)=>logic(c)&&!!q.endpoint.pinName)[0]).filter(Boolean);
  if (connected.length<2||!distinct(...connected))return;
  if (!g&&!v) {
    const pins=connected.filter(p=>/^(?:P\d+_\d+|GPIO\d+|IO\d+|P[A-Z]\d+)$/.test(label(p)));
    if (pins.length>=3&&pins.every(p=>t.owner(p)===t.owner(pins[0])))return t.make('多路端口引出',pins,
      '这排接点把同一颗芯片的多个端口引到板外。',pins.slice(0,4).map(p=>t.endpoint(p)+' 接 '+net(p)).join('，')+'。端口方向取决于配置。',
      '不装会失去这里的外接位置。','检查外设电压和端口配置。');
    return;
  }
  const data=connected.find(p=>/^(?:SDA\d?|SDI\/SDA)$/.test(label(p)));
  const clock=data&&connected.find(p=>t.owner(p)===t.owner(data)&&/^(?:SCL\d?|SCK\/SCL)$/.test(label(p))&&
    label(p).replace(/^\D+/,'')===label(data).replace(/^\D+/,''));
  const pair=data&&clock;
  if (!pair&&connected.length<3)return;
  const what=pair?'数据与时钟接口':'多路信号扩展接口';
  const evidence=pair?[data!,clock!]:connected.slice(0,4);
  return t.make(what,evidence,'这排接点把芯片的'+(pair?'数据和时钟线':'多根信号线')+'引到板外，可用于外接设备。',
    what+'。'+evidence.map(p=>t.endpoint(p)+' 经 '+net(p)+' 引出').join('，')+'。外设与复用配置需另行核对。',
    '不装会失去这里的外接位置，其他并联接口仍需分别核对。','查外接模块、引脚复用与供电方向。');
}

function resistorDetail(t:Trace) {
  const {pins,part}=t;
  if (pins.length!==2||!distinct(...pins)||!resistance(part)||!pins.every(p=>t.near(p).length))return;
  for (const [node,other] of [pins,[...pins].reverse()]) {
    if (!liveSignal(node)) continue;
    const driver=t.one(node,(c,p)=>logic(c)&&/^(?:STAT[12]?|PG|CHG|DONE|LBO)(?:\/LBO)?$/.test(cls(p)));
    const led=t.one(other,(c,p)=>kind(c)==='led'&&/^(?:K|C|CATHODE)$/.test(label(p)));
    const anode=led&&t.far(led);
    if (driver&&led&&anode&&rail(anode)&&label(anode)==='A'&&t.near(other).length===1&&distinct(node,other,anode))
      return t.make('状态灯串联限流',[driver,led,anode],'这颗电阻限制状态灯电流。芯片的状态脚可以通过这一路控制灯。',
        t.endpoint(driver)+' 经 '+part.ref+' 接 '+t.endpoint(led)+'，灯的另一端接 '+net(anode)+'。亮灯条件要查状态脚定义。',
        '少装后这条灯支路断开，状态脚的其他连接仍需检查。','核对状态脚允许电流和指示需求。');
    const gate=t.one(other,(c,p)=>/MOSFET|[NP][-_ ]?CH(?:ANNEL)?\b/i.test(id(c))&&/^G$/.test(label(p)));
    const output=t.one(node,(c,p)=>logic(c)&&/^(?:Y|OUT|GATE|DRV)$/.test(label(p)));
    if (gate&&output&&liveSignal(other)&&t.near(other).length===1)return t.make('栅极串联电阻',[output,gate],
      '芯片通过这颗电阻控制场效应管的栅极。',t.endpoint(output)+' 经 '+part.ref+' 接 '+t.endpoint(gate)+'，它参与栅极的充放电。',
      '留空会断开这一路驱动。','核对栅极其他偏置与上电状态。');
    const tx=t.one(node,(c,p)=>logic(c)&&/\bTXD?\d*\b/.test(cls(p)));
    const rx=t.one(other,(c,p)=>logic(c)&&/\bRXD?\d*\b/.test(cls(p)));
    if (tx&&rx&&t.owner(tx)!==t.owner(rx)&&liveSignal(other)) return t.make('串口收发串联电阻',[tx,rx],
      '一个芯片的串口发送脚经过这颗电阻接到另一个芯片的接收脚。',
      t.endpoint(tx)+' 经 '+part.ref+' 接 '+t.endpoint(rx)+'，通信方向和复用需核对程序。',
      '少装会断开这条串口支路。','确认是否共用下载和调试线路。');
    const term=t.one(node,(c,p)=>logic(c)&&control.test(cls(p)));
    const select=t.one(node,(c,p)=>logic(c)&&/^(?:ADDR\d*|ADR\d*|SDO\/ADR|A[0-3]|!?(?:RESET|RST)|NRST|EN|ENABLE|OE|STBY|SLEEP|SEN|BOOT\d*|SHDN|SDZ|MUTE|XSHUT|WAKE|INT\d*|IRQ|ALERT|CSB?)$/.test(cls(p)));
    if (select&&(ground(other)||rail(other))&&!t.near(node,resistance).length) {
      const role=ground(other)?'下拉':'上拉';
      return t.make('引脚'+role+'偏置',[select],
        '这颗电阻给信号脚提供'+role+'偏置，其他器件没有主动驱动时，它会把电平拉向'+(ground(other)?'地。':'电源。'),
        t.endpoint(select)+' 经 '+part.ref+' 接 '+net(other)+'，形成'+role+'支路。还需核对内部偏置、引脚复用和外部驱动。',
        '少装会去掉这一路偏置，不能据此确定引脚最终电平。','核对实际逻辑门限和启动时序。');
    }
    const set=t.one(node,(c,p)=>logic(c)&&/^(?:ISET|ILIM|IREF|PROG|RSET)$/.test(cls(p)));
    if (set&&ground(other)&&t.near(node).length===1) {
      return t.make('电流设定支路',[set],'这颗电阻接在芯片的电流设定或参考脚上，阻值参与设定工作条件。',
        t.endpoint(set)+' 只经 '+part.ref+' 接地。具体电流和开路行为取决于芯片型号。',
        '少装会断开这条设定支路。','查芯片手册的引脚定义和设定公式。');
    }
    if (liveSignal(other)&&t.near(node).length===1&&t.near(other).length===1) {
      const port=t.one(other,c=>connector.test(id(c))&&!bridge(c));
      const channel=t.one(node,(c,p)=>logic(c)&&/^(?:PWM\d+|GPIO\d+|P\d+_\d+|P[A-K]\d+|OUT\d+|TXD?|RXD?|SCK|MISO|MOSI|SCL|SDA|D[+-])(?:\/.*)?$/.test(label(p)));
      if (channel&&port)return t.make('接口串联电阻',[channel,port],
        '芯片和外接端子之间串着这颗电阻。',t.endpoint(channel)+' 经 '+part.ref+' 到 '+t.endpoint(port)+'。单看接线不能确定限流或信号整形的设计目标。',
        '少装会断开这条外接支路。','确认外设、工作电平和信号时序。');
    }
    if (term&&rail(other)) {
      const name=cls(term),ref=/^VREF/.test(name);
      const feature=ref?'参考电压偏置':'信号上拉';
      return t.make(feature,[term],ref?'这颗电阻参与芯片参考脚的偏置。':'这颗电阻把信号线拉向电源，给未被主动驱动的线路提供偏置。',
        part.ref+' 从 '+net(other)+' 接到 '+t.endpoint(term)+' 所在的 '+net(node)+'，形成'+feature+'支路。实际电平受同网器件影响。',
        '少装会移除这一路偏置。','核实电源电压、并联支路及芯片规定。');
    }
    const link=t.one(other,bridge);
    if (link&&term&&t.near(other).length===1) {
      const feed=t.pinsOf(t.owner(link)).find(p=>p.net!==other.net&&rail(p));
      if (feed&&distinct(feed,other,node))return t.make('可配置偏置电阻',[term,link,feed],
        '这颗电阻通过焊桥接到电源一侧。只有相应焊盘相连，才形成上拉。',
        t.endpoint(term)+' 经 '+part.ref+' 接 '+t.endpoint(link)+'。'+t.endpoint(feed)+' 接 '+net(feed)+'，焊桥通断需实物核对。',
        '留空会去掉这条可配置的偏置支路。','核对实际焊桥状态和其他上拉。');
    }
  }
}

// Last-resort explanations must never make a new part eligible for omission.
export function connectedReading(t:Trace) {
  const {pins,part}=t;
  if (part.excluded || !pins.length || new Set(pins.map(p=>p.endpoint.pin)).size!==pins.length)return;
  const model=id(part);
  if (pins.length===1 && (/^TP\d+$/i.test(part.ref)&&/^(?:TP\b|TEST[_ -]?POINT)/i.test(model)||/ALLIGATORCLIP/i.test(model))) {
    const clip=/ALLIGATORCLIP/i.test(model),pin=pins[0],peer=t.near(pin,logic)[0];
    if (peer) return t.make(clip?'外接夹线触点':'信号测试点',[peer],
      clip?'这个触点可以用夹线接入外部电路。':'这里给探针留出了测量位置。',
      t.endpoint(pin)+' 和 '+t.endpoint(peer)+' 同接 '+net(pin)+'，不串在其他器件之间。',
      '取消该位置会影响从这里接触这条线的方式。','核对焊盘、夹具和测试要求。');
  }
  if (pins.length<2)return;
  if (bridge(part)&&/JUMPER[-_]PAD|SOLDER[-_ ]?BRIDGE|焊桥/i.test(model)&&pins.length<=3&&distinct(...pins)&&pins.every(p=>t.near(p).length)) {
    const feeds=pins.filter(p=>rail(p)||ground(p));
    if (!feeds.length||!pins.some(liveSignal))return;
    const peers=pins.filter(liveSignal).map(p=>t.near(p)[0]);
    return t.make('焊桥配置位',peers,'这组焊盘用于配置接线。实际连通状态需要查看铜箔和焊锡。',
      '焊桥的电源或地端接 '+feeds.map(net).join('、')+'，其他端接 '+peers.map(p=>t.endpoint(p)).join('、')+'。',
      '没有装配元件也可能已有铜箔连接。','核对板上默认连接和配置要求。');
  }
  const specific=portDetail(t)??resistorDetail(t);
  if (specific)return specific;
  const g=pins.find(ground);
  if (!g)return;
  if (/RESONATOR|谐振器/i.test(model)&&pins.length===3&&distinct(...pins)) {
    const legs=pins.filter(liveSignal).map(p=>t.one(p,(c,pin)=>logic(c)&&/^XTAL[12]$/.test(label(pin))));
    const [a,b]=legs;
    if (a&&b&&t.owner(a)===t.owner(b)&&label(a)!==label(b))return t.make('外部时钟谐振器',[a,b],
      '这个谐振器为芯片提供外部时钟基准。',t.endpoint(a)+' 和 '+t.endpoint(b)+' 分别接谐振器两端，中间支路接地。',
      '缺装会失去这一外部时钟来源。','核对时钟配置和起振条件。');
  }
  if (/BATTERY|电池/i.test(model)&&pins.length===2&&label(g)==='-') {
    const v=byName(pins,/^\+$/),bat=v&&t.near(v,(c,p)=>logic(c)&&/^VBAT\d*$/.test(label(p)))[0];
    if (v&&bat&&distinct(g,v))return t.make('电池连接',[bat],'这里接入电池的正负极。',
      t.endpoint(v)+' 接 '+t.endpoint(bat)+'，负端接地。仅凭符号不能确认电池型号或充电条件。',
      '留空会失去该电池连接。','核对实际器件、极性和电池规格。');
  }
  if (/SWITCH[_ -]TACT|TACTILE/i.test(model)&&new Set(pins.map(p=>p.net)).size===2) {
    const line=pins.find(liveSignal),input=line&&t.one(line,(c,p)=>logic(c)&&/^(?:GPIO\d+|P[A-Z]\d+|NRST|RESET|RST)(?:\/.*)?$/.test(cls(p)));
    if (input)return t.make('按键输入',[input],'按下时，这个按键把芯片的信号脚接到地。',
      t.endpoint(input)+' 与按键同网，另一端接地。按键动作由软件定义。',
      '不装会失去这一路手动操作。','核对按键类型、上拉和程序逻辑。');
  }
  if (/AUDIO[_ -]JACK/i.test(model)) {
    const tip=byName(pins,/^TIP$/),ring=byName(pins,/^RING$/);
    if (tip&&ring&&distinct(tip,ring,g)&&liveSignal(tip)&&liveSignal(ring)&&[tip,ring].every(p=>t.near(p,resistance).length))return t.make('双通道音频插座',[t.near(tip,resistance)[0],t.near(ring,resistance)[0]],
      '该插座把两路音频信号接到板上。',t.endpoint(tip)+' 和 '+t.endpoint(ring)+' 分别接 '+net(tip)+'、'+net(ring)+'，公共端接地。',
      '少装后无法在这里插接音频线。','检查插头标准及插入后的切换触点。');
  }
  if (/level shifter|电平转换/i.test(model)) {
    const find=(n:string)=>pins.find(p=>label(p)===n&&liveSignal(p)&&t.near(p).length);
    const bus=['SDA1','SCL1','SDA2','SCL2'].map(find);
    const pairs=pins.flatMap(p=>{
      const n=label(p).match(/^(\d+)A$/)?.[1],out=n&&find(n+'Y');
      return out&&liveSignal(p)&&t.near(p).length?[p,out]:[];
    });
    const wires=bus.every((p):p is Pin=>!!p)?bus:pairs;
    const v=pins.find(p=>/^(?:VCC|VDD|VREF1)$/.test(label(p))&&rail(p));
    if (v&&wires.length>=2&&distinct(v,...wires,g))return t.make('信号电平转换',wires.map(p=>t.near(p)[0]),
      '它给两侧的信号做电平转换，让使用不同电压的电路能够传递信号。',
      '元件库标为电平转换器。'+wires.map(p=>t.endpoint(p)+' 接 '+net(p)).join('，')+'。接线不能证明通道已使能。',
      '留空会失去经这颗芯片的信号通路。','核对两侧电压、使能与信号方向。');
  }
}
