import type { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { packageDiagram } from './package-diagram';

export interface ConnectedPin { net: Net; endpoint: Endpoint }
export interface ComponentFunction {
  feature: string;
  beginner: string;
  engineer: string;
  loss: string;
  verify: string;
  evidence: string[];
}

const name = (p: ConnectedPin) => p.net.name || p.net.id;
const label = (p: ConnectedPin) => (p.endpoint.pinName ?? '').toUpperCase();
const find = (pins: ConnectedPin[], pattern: RegExp) => pins.find(p => pattern.test(label(p)));
const ground = (p: ConnectedPin) => /^(?:[ADP]?GND|VSS|0V|地)$/i.test(name(p));
const external = (p: ConnectedPin) => p.net.endpoints.some(other => other.componentId !== p.endpoint.componentId);
const distinct = (...pins: ConnectedPin[]) => new Set(pins.map(p => p.net.id)).size === pins.length;
const metadata = (c?: Component) => c ? [c.model, c.catalogName, c.description, c.value].filter(Boolean).join(' ') : '';
const pinText = (c: Component, p: ConnectedPin) => c.ref + '.' + p.endpoint.pin + (label(p) ? ' (' + label(p) + ')' : '');
const path = (c: Component, p: ConnectedPin) => pinText(c,p) + ' 接 ' + name(p);

function describe(index: CircuitIndex, c: Component, pins: ConnectedPin[], feature: string, role: string, loss: string,
  engineering: string, verify: string): ComponentFunction {
  const evidence = [...new Set(pins)].map(p => {
    const peer = p.net.endpoints.find(q => q.componentId !== c.id);
    return path(c,p) + (peer ? ' ↔ ' + (index.components.get(peer.componentId)?.ref ?? peer.componentId) + '.' + peer.pin +
      (peer.pinName && peer.pinName !== peer.pin ? ' (' + peer.pinName + ')' : '') : '');
  });
  return {feature, beginner:role + loss, engineer:engineering, evidence, loss, verify};
}

// These are nominal voltages explicitly encoded in a net name. Other names stand as drawn.
function rail(p: ConnectedPin): string {
  const match = name(p).match(/(?:^|[_+])(\d+)(?:V(\d+)|(\.\d+)?V)(?:$|_)/i);
  return match ? match[1] + (match[2] ? '.' + match[2] : match[3] ?? '') + ' V' : name(p);
}

const signalNames: [RegExp, string][] = [
  [/(?:^|_)(?:SCLK|SCK)(?:_|$)/i, '时钟'], [/(?:^|_)MOSI(?:_|$)/i, '数据'],
  [/(?:^|_)DC(?:_|$)/i, '区分命令和数据的信号'], [/(?:^|_)CS(?:_|$)/i, '片选'],
  [/(?:^|_)(?:RST|RESET)(?:_|$)/i, '复位'], [/(?:^|_)(?:INT|IRQ)(?:_|$)/i, '中断'],
];
const signalLabel = (netName: string) => signalNames.find(([pattern]) => pattern.test(netName))?.[1] ?? netName;
const signalName = (p: ConnectedPin) => signalLabel(name(p));

// Follow at most one discrete series resistor, and never infer a destination through a shared rail.
function peripheralPins(index: CircuitIndex, start: ConnectedPin) {
  const paths: {owner:string; signal:string; text:string}[] = [];
  const terminal = (net: Net, via = '') => {
    for (const end of net.endpoints) {
      if (end.componentId === start.endpoint.componentId) continue;
      const part = index.components.get(end.componentId);
      if (part && (/^(?:J|CN|P)\d/i.test(part.ref) || /display controller|显示控制器/.test(metadata(part))))
        paths.push({owner:part.id,signal:signalLabel(net.name),text:via + part.ref + '.' + end.pin});
    }
  };
  terminal(start.net);
  for (const e of start.net.endpoints) {
    const r = index.components.get(e.componentId);
    if (!r || !/^R\d+[A-Z]?$/i.test(r.ref)) continue;
    const nets = index.netsFor(r.id);
    if (nets.length !== 2 || nets.some(n => n.endpoints.filter(p => p.componentId === r.id).length !== 1)) continue;
    const far = nets.find(n => n.id !== start.net.id)!;
    if (far.endpoints.length > 8 || !/^(?:LCD|DISP|TFT|TP|TOUCH)_/i.test(far.name) ||
      signalNames.every(([re]) => !re.test(far.name)) || /(?:^|_)(?:VCC|VDD|VCI|IO_\dV)/i.test(far.name)) continue;
    terminal(far,r.ref + ' → ' + far.name + ' → ');
  }
  return paths;
}

/** Direction comes from paired port pins and the part family, never from pin order or an _MCU suffix. */
function translator(index: CircuitIndex, c: Component, pins: ConnectedPin[]) {
  const fixed = /^TXUN?0(?:10[124]|20[24]|304)/i.test(c.model);
  const i2c = /^TCA9406/i.test(c.model) || /双向电平转换|bidirectional.{0,18}(?:level|voltage) translat/i.test(metadata(c));
  if (!fixed && !i2c && !/定向.{0,6}电平转换|固定方向电平转换|fixed.direction.{0,20}(?:level|voltage) translat/i.test(metadata(c))) return;
  const a = find(pins,/^VCCA$/), b = find(pins,/^VCCB$/), oe = find(pins,/^OE$/);
  if (!a || !b || ground(a) || ground(b)) return;
  const pairs: {input:ConnectedPin; output:ConnectedPin}[] = [];
  if (i2c && !fixed) {
    for (const signal of ['SDA','SCL']) {
      const input = pins.find(p => label(p).replace(/_/g,'') === signal + 'A');
      const output = pins.find(p => label(p).replace(/_/g,'') === signal + 'B');
      if (input && output) pairs.push({input,output});
    }
  } else {
    for (const input of pins) {
      const m = label(input).match(/^([AB])([1-8]?)$/);
      if (!m) continue;
      const out = (m[1] === 'A' ? 'B' : 'A') + m[2] + 'Y';
      const output = pins.find(p => label(p) === out);
      if (output) pairs.push({input,output});
    }
    pairs.sort((p,q) => label(p.input).localeCompare(label(q.input),'en',{numeric:true}));
  }
  if (!pairs.length) return;
  const live = pairs.filter(({input,output}) => external(input) && external(output) &&
    distinct(input,output) && [input,output].every(p => !ground(p) && p.net.id !== a.net.id && p.net.id !== b.net.id));
  const twoWay = i2c && !fixed;
  const activeHigh = /^TXU0|^TCA9406/i.test(c.model);
  const activeLow = /^TXUN0104/i.test(c.model);
  const disabled = oe && ((ground(oe) && activeHigh) || (activeLow && [a.net.id,b.net.id].includes(oe.net.id)));
  const allAB = live.every(p => label(p.input).startsWith('A'));
  const destinations = new Map(live.map(({output}) => [output,peripheralPins(index,output)]));
  const display = live.length > 0 && live.every(({input,output}) =>
    [input,output].every(p => /^(?:LCD|DISP|TFT)_/i.test(name(p)))) &&
    destinations.get(live[0].output)!.some(end => live.every(({output}) =>
      destinations.get(output)!.some(other => other.owner === end.owner && other.signal === signalName(output))));
  const controllers = live.map(({input}) => input.net.endpoints.filter(e =>
    /^(?:GPIO\d+|P[A-Z]\d+)$/i.test(e.pinName ?? '') && /^(?:ESP32|STM32|RP2|ATMEGA)|microcontroller|微控制器/i.test(metadata(index.components.get(e.componentId))))
    .map(e => e.componentId));
  const fromController = controllers[0]?.some(id => controllers.every(group => group.includes(id))) ?? false;
  const touch = live.length && live.every(({input,output}) => [input,output].some(p => /^(?:TP|TOUCH)_/i.test(name(p))));
  const lines = [...new Set(live.map(({input,output}) => signalName(input) === signalName(output) ? signalName(input) : name(input) + ' 到 ' + name(output)))];
  const crossed = live.find(({output}) => {
    const ends = destinations.get(output)!;
    return ends.length && signalName(output) !== name(output) && ends.every(end => end.signal !== signalName(output));
  });
  const feature = twoWay ? (touch ? '触摸接口的 I²C 通信' : 'I²C 总线的电平转换') : display ? '屏幕接口的信号电平转换' : touch ? '触摸接口的信号电平转换' : '信号电平转换';
  const levels = rail(a) + ' 和 ' + rail(b);
  const screenBus = display && allAB && fromController && ['时钟','数据','片选','区分命令和数据的信号'].every(s => lines.includes(s));
  let role: string;
  if (disabled) role = '这颗芯片负责转换信号电压。图上使能脚接到 ' + name(oe!) + '，两侧之间的输出处于关闭状态。';
  else if (!live.length) role = '这是一颗信号电压转换芯片。当前接线里没有找到两端都连到其他器件的独立信号通路。';
  else if (twoWay) role = '这颗芯片让' + (touch ? '触摸器件和主板' : '两边的器件') + '用各自的电压收发数据。图上两边用的是 ' + levels + '，接通的有' +
    live.map(p => label(p.input).startsWith('SDA') ? '数据线' : '时钟线').join('和') + '。';
  else if (screenBus) role = '主控用 ' + rail(a) + ' 发信号，屏幕接口用 ' + rail(b) +
    '。这颗芯片把信号电压转到屏幕能接收的范围，主控就能选中屏幕，按时钟节拍发送命令和画面数据。';
  else if (display && allAB) {
    const signals = lines.length === 1 ? lines[0] + '信号' : lines.join('、') + '这几路信号';
    role = (fromController ? '主控用 ' : '输入端用 ') + rail(a) + ' 传信号，屏幕接口用 ' + rail(b) +
      '。这颗芯片把' + signals + '转换成屏幕能接收的电压。';
  } else role = '这颗芯片让两侧用各自的电压传信号。' + live.map(({input,output}) =>
    (touch ? '触摸' + signalName(input) + '从 ' : '从 ') + name(input) + ' 送到 ' + name(output)).join('，') + '。';
  if (crossed) role += name(crossed.output) + ' 顺着电阻接到接口的' + destinations.get(crossed.output)![0].signal + '线，两端标注的用途不同，要核对接线。';
  const loss = disabled || !live.length ? '先核对使能和通道接法，再决定是否装配。' :
    screenBus ? '要靠这个接口刷新画面，就保留它。留空后，主控发出的这些信号到不了屏幕。' :
    display && allAB ? '要用这条接口' + (lines.length === 1 && lines[0] === '复位' ? '给屏幕复位' : '控制屏幕') + '就保留它。留空后，' + (lines.length === 1 ? '这一路信号' : '这些信号') + '就送不过去了。' :
    '要保留' + feature + '就装这颗芯片。留空会断开经过它的信号通路。';
  const arrows = pairs.map(({input,output}) => name(input) + '（' + pinText(c,input) + '）' +
    (twoWay ? ' ↔ ' : ' → ') + name(output) + '（' + pinText(c,output) + '）' +
    (input.net.id === output.net.id ? '，两脚已在同一网上' : !external(input) || !external(output) ? '，一侧缺少外部端点' :
      [input,output].some(p => ground(p) || p.net.id === a.net.id || p.net.id === b.net.id) ? '，其中一端固定接电源或地' : ''));
  const partial = pairs.findIndex(pair => !live.includes(pair));
  const example = partial >= 0 ? partial : crossed ? pairs.indexOf(crossed) : 0;
  const representative = pairs.length <= 2 ? arrows.join('。') : '共 ' + pairs.length + ' 组输入输出。' + arrows[example] +
    (destinations.get(pairs[example].output)?.length ? '，再经 ' + destinations.get(pairs[example].output)![0].text : '');
  const enable = oe ? path(c,oe) + (disabled ? '，输出关闭' : activeHigh ? '，高电平使能' : activeLow ? '，低电平使能' : '') + '。' : '';
  const reading = describe(index,c,[a,b,...pairs.flatMap(p => [p.input,p.output]),...(oe ? [oe] : [])],feature,role,loss,
    path(c,a) + '，' + path(c,b) + '。' + representative + '。' + enable, '检查两侧电源、收发方向与使能电平。跨接前须核对接收端允许的输入电压。');
  reading.evidence.push(...arrows);
  for (const [output,paths] of destinations) for (const end of paths)
    reading.evidence.push(pinText(c,output) + ' → ' + name(output) + ' → ' + end.text);
  return reading;
}

// The TLV9062 D package pin table comes from TI SBOS839, section 5.
// Other op-amps must supply explicit channel labels. A model name alone
// cannot establish the gain or feedback topology.
function signalDevice(index:CircuitIndex,c:Component,pins:ConnectedPin[]):ComponentFunction|undefined {
  const info=metadata(c);
  const tlv=[c.model,c.value].some(v=>/^TLV9062ID(?:R|T)?$/i.test(v?.trim()||''));
  const opamp=tlv||/运算放大器|运放|\bop[ -]?amp\b|operational amplifier/i.test(info);
  if(opamp) {
    const channels:string[]=[],proof:ConnectedPin[]=[],used:string[]=[];
    for(const [alias,n,o,m,p] of [['A','1','1','2','3'],['B','2','7','6','5'],['C','3','','',''],['D','4','','','']]){
      if(tlv&&!o)continue;
      function get(role:'OUT'|'IN-'|'IN+',num:string){
        const matches=pins.filter(pin=>{
          const l=label(pin).replace(/[\s_]/g,'').replace(/[−–]/g,'-');
          const base=role==='OUT'?'OUT':'IN',sign=role==='OUT'?'':role.slice(-1);
          if(tlv&&pin.endpoint.pin!==num)return false;
          if(tlv&&(!l||l===num))return true;
          const suffixes=alias==='A'?[alias,n,'']:[alias,n];
          return suffixes.some(x=>[base+x+sign,base+sign+x,x+base+sign].includes(l));
        });
        return matches.length===1?matches[0]:undefined;
      }
      const out=get('OUT',o),minus=get('IN-',m),plus=get('IN+',p);
      if(!out||!minus||!plus||new Set([out,minus,plus].map(x=>x.endpoint.pin)).size!==3)continue;
      proof.push(out,minus,plus);
      const same=out.net.id===minus.net.id;
      if(same&&plus.net.id!==out.net.id&&!ground(out)&&!/^(?:VCC|VDD|VSS|\+?\d+V\d*)$/i.test(name(out))){
        used.push(alias);
        channels.push(alias+' 路的 '+c.ref+'.'+out.endpoint.pin+' 输出与 '+c.ref+'.'+minus.endpoint.pin+' 反相输入同接 '+name(out)+
          '，'+c.ref+'.'+plus.endpoint.pin+' 同相输入接 '+name(plus)+'。这是电压跟随器，在线性工作范围内 Vout ≈ Vin，电压增益约为 1。');
      }else{
        channels.push(alias+' 路'+[out,minus,plus].map(x=>path(c,x)).join('，')+'。'+
          (same?'还需核查这一路是否闲置或接到了固定电位。':'输出没有直接接回反相输入，需沿反馈元件复核增益。'));
      }
    }
    const both=tlv||channels.length>1;
    const loss='少装整颗 '+c.ref+' 会失去它提供的'+(tlv?'两路运放功能。':'信号处理功能。');
    const check=both?'先核对同一颗芯片内的其他通道，不能只看一路决定省掉整颗芯片。':'先确认这颗芯片的其他通道和前后级都不需要它。';
    const role=used.length?'这颗芯片的 '+used.join('、')+' 路让输出电压跟着输入电压变化。后面的电路需要电流时，主要由这颗芯片来提供，前面的信号源就不用直接带动它。':
      '这是'+(tlv?'一颗带两路放大电路的芯片。':'一颗运算放大器。')+'它根据两个输入端的电压差改变输出，具体怎样处理信号取决于周围的接线。';
    return describe(index,c,proof.length?proof:pins.slice(0,8),used.length?used.join('、')+' 路电压跟随与缓冲':'运算放大器的信号处理',
      role,loss+check,(tlv?c.ref+' 是双路运算放大器。':'')+(channels.join('')||'当前接线没有给出完整的输入、输出和反馈路径，无法确定闭环增益。')+
      (tlv?'去掉整颗会同时移除 A、B 两路。':''),'核对供电、输入共模范围、输出摆幅及负载。'+check);
  }
  // An SMA connector alone tells us neither the direction nor the remote device.
  const sma=[c.model,c.value].some(v=>/^(?:KH-)?SMA[-_]KE5\.4$/i.test(v?.trim()||''))||
    (/(?:^|[^A-Z\d])(?:RP[-_ ]?)?SMA(?:$|[^A-Z\d])/i.test(info)&&/同轴|射频连接器|coaxial|RF connector|SMA[ -]?(?:连接器|插座|母头|公头|jack|socket)/i.test(info));
  if(!sma)return;
  const signals=pins.filter(p=>!ground(p));
  const unique=signals.length===1?signals[0]:undefined;
  const ends=unique?.net.endpoints.filter(e=>e.componentId!==c.id).slice(0,3).map(e=>(index.components.get(e.componentId)?.ref||e.componentId)+'.'+e.pin);
  const via=unique?path(c,unique)+(ends?.length?'，同网还连到 '+ends.join('、'):'')+'。':'';
  const loss='不装它就不能从这个位置接同轴线。';
  return describe(index,c,[...signals,...pins.filter(ground)].slice(0,8),'SMA 同轴线接口',
    '这是接同轴线的插座，可以把信号送到板上，也可以把板上的信号引出来。',loss+'如果这里只在调试时用，先确认成品和出厂测试都不需要这个口。',
    c.ref+' 是 SMA 同轴连接器。'+via+'仅凭接口型号和网名不能确定信号方向，也不能断定这里接天线。'+loss,
    '沿非地引脚追到前后级，结合封装图核实中心触点和外壳接地。确认外接、调试和验收需求。');
}

export function componentFunction(index: CircuitIndex, c: Component, pins: ConnectedPin[]): ComponentFunction | undefined {
  const signal=signalDevice(index,c,pins);
  if(signal)return signal;
  const converted = translator(index,c,pins);
  if (converted) return converted;
  const model = metadata(c);
  const read = (re: RegExp) => find(pins,re);
  const gnd = pins.find(ground);
  const pinout = packageDiagram({code:c.partNumber,model:c.model})?.npn;
  if (pinout || /\bNPN\b/i.test(model)) {
    const terminal = (role:'base'|'collector'|'emitter', names:RegExp) => {
      if (!pinout) return read(names);
      return pins.find(p=>p.endpoint.pin === pinout[role] && (!label(p) || label(p) === p.endpoint.pin || names.test(label(p))));
    };
    const b = terminal('base',/^(?:B|BASE)$/), e = terminal('emitter',/^(?:E|EMITTER)$/), cc = terminal('collector',/^(?:C|COLLECTOR)$/);
    if (b && e && cc && ground(e) && distinct(b,e,cc) && external(b) && external(cc)) {
      const gate = cc.net.endpoints.find(p=>p.componentId !== c.id && /^(?:G|GATE)$/i.test(p.pinName ?? ''));
      const owner = gate && index.components.get(gate.componentId);
      const load = owner ? owner.ref + ' 的开关控制脚' : name(cc) + ' 这条线';
      return describe(index,c,[b,e,cc],name(cc) + ' 的受控下拉',
        '有电流送进这颗三极管的控制脚时，它会把' + load + '的电压拉低。',
        '要保留这种控制方式就装。留空后，这颗管子就不能再把这里拉低。',
        '基极 ' + path(c,b) + '，发射极 ' + path(c,e) + '，集电极 ' + path(c,cc) +
          (gate && owner ? '，同网连接 ' + owner.ref + '.' + gate.pin + '（' + gate.pinName + '）' : '') +
          '。导通时集电极可经发射极向地放电，留空后仍需核对该网上其余支路。',
        '按基极串阻和实际驱动电压复核基极电流，结合负载判断能否拉低。');
    }
  }
  const vdd = read(/^(?:VDD|VCC)$/), input = read(/^(?:VIN|IN)$/), sw = read(/^SW$/), fb = read(/^FB$/);
  const use = (items:ConnectedPin[], feature:string, role:string, loss:string, verify:string) =>
    describe(index,c,items,feature,role,loss,items.map(p => path(c,p)).join('，') + '。' + verify,verify);
  const data = read(/^SDA$/), clock = read(/^SCL$/), xi = read(/^(?:OSCI|XIN)$/), xo = read(/^(?:OSCO|XOUT)$/);
  if (vdd && data && clock && xi && xo && distinct(data,clock,xi,xo) && /PCF85(?:063|63)|实时时钟|real.time clock/i.test(model)) {
    const interrupt = read(/^INT#?$/);
    return use([vdd,xi,xo,data,clock,...(interrupt?[interrupt]:[])],'时钟和日历',
      '这颗芯片靠外部晶体计时，主控可以通过两根通信线读写日期和时间。','如果产品需要靠它记住时间，就要装。留空后，主控就读不到这颗时钟。','检查时钟供电和外接晶体，再确认固件是否使用它的计时或闹钟。');
  }
  const sense = read(/^SENSE$/), reset = read(/^(?:NRESET|RESET[#_N]*|\/RESET)$/), ct = read(/^CT$/);
  if (vdd && sense && reset && distinct(sense,reset) && /TPS3890|监控器|supervisor/i.test(model)) return use([sense,reset,...(ct?[ct]:[]),vdd],
    '电压监控和启动控制','它监看 ' + name(sense) + ' 的电压，通过 ' + name(reset) + ' 控制后面的电路何时可以启动。',
    '少了它就失去这一级电压监控。后面的电路能否启动，要看控制线还有谁在拉高或拉低。','核对监控门限、输出极性和控制线上已有的上拉。');
  const micData = read(/^(?:DATA|DOUT)$/), micClock = read(/^(?:CLK|CLOCK)$/);
  if (vdd && micData && micClock && distinct(micData,micClock) && /麦克风|数字硅麦|microphone|MMICT3902|\bPDM\b/i.test(model)) {
    return use([vdd,micClock,micData],'数字收音','它把声音变成数字信号，按 ' + name(micClock) + ' 给的节拍从 ' + name(micData) + ' 送出去。',
      '要用这只麦克风收音就保留它。去掉它，这一路便采不到声音。','核对时钟频率、数据采样边沿和通道选择。');
  }
  const battery = read(/^BATS?$/), iset = read(/^ISET$/);
  if (input && sw && battery && iset && distinct(input,sw,battery) && /ETA6098|电池充电|battery charg/i.test(model))
    return use([input,sw,battery,iset],'电池充电','这颗芯片从 ' + name(input) + ' 取电，控制给电池充电的过程。',
      '靠这个入口给电池充电，就要装它。留空会失去这一路充电功能。','按手册和设定电阻复核充电电流，电池电压检测与开关输出分别核对。');
  if (input && sw && fb && distinct(input,sw,fb) && /PAM2804|LED.{0,10}驱动|LED driver/i.test(model)) {
    const en = read(/^EN$/);
    return use([input,sw,fb,...(en?[en]:[])],'LED 电流驱动','它控制送到' + (/LCD_|BACKLIGHT/i.test(name(fb)) ? '屏幕背光灯' : '灯') + '的电流。',
      '需要这路照明就保留它。留空后，灯失去这一路驱动。','沿 SW 查电感和灯，按 FB 反馈电压与取样电阻复核设定电流。');
  }
  const gate = read(/^(?:G|GATE)$/), source = read(/^(?:S|SOURCE)$/), drain = read(/^(?:D|DRAIN)$/);
  if (gate && source && drain && distinct(gate,source,drain) && /[PN]沟道|MOSFET|AO340[01]/i.test(model)) return use([gate,source,drain],
    '受控开关通路','它是用电压控制的开关。' + name(gate) + ' 相对 ' + name(source) + ' 的电压决定电流能否经过它在 ' + name(source) + ' 和 ' + name(drain) + ' 之间流动。',
    '留空会断开这颗开关提供的通路。还要靠这条路送电，就保留它。','检查栅源电压、体二极管方向和其他并联通路。');
  if (gnd && pins.length === 2 && distinct(...pins) && /^(?:J|CN|P)\d/i.test(c.ref)) {
    const power = pins.find(p => !ground(p) && /^(?:V(?:BAT|IN|BUS|CC)|\+?\d+(?:\.\d+)?V\d*)$/i.test(name(p)));
    if (power) return use([power,gnd],'外接电源连接','这是外接' + (/BAT/i.test(name(power)) ? '电池' : '电源') + '的接口，两根线分别接 ' + name(power) + ' 和地。',
      '要从这个位置接电就装。留空后，这个接口无法使用。','核对插头极性和额定电流。');
  }
}
