import type { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { connections, groundName, isZeroOhm, kind, pinRole, resetInput, supplyName, type Explanation } from './explanations';

export type MountingRole = 'enable-bias' | 'boot-select' | 'usb-cc' | 'usb-detect' | 'usb-data' | 'regulation' |
  'supply-cap' | 'oscillator' | 'crystal-load' | 'port' | 'debug-port' | 'processor' | 'bus-device' |
  'test-point' | 'solder-link' | 'reset-control' | 'line-bias' | 'functional' | 'series-filter' | 'diode-path' |
  'multiline-protection' | 'reference-cap' | 'single-shunt';
type Connection = ReturnType<typeof connections>[number];
export interface MountingRule {
  role: MountingRole; feature: string; loss: string; verify: string; evidence: string[];
  advice?: string; short?: string; summary?: { beginner: string; engineer: string };
}

const pin = (e: Endpoint) => (e.pinName || '').trim().toUpperCase();
const net = (p: Connection) => p.net.name || p.net.id;
const grounded = (p: Connection) => groundName.test(net(p));
const powered = (p: Connection) => supplyName.test(net(p));
const signal = (p: Connection) => !grounded(p) && !powered(p);
const clockPin = /(?:^|[-_/ (])(?:OSC(?:32)?_(?:IN|OUT)|XTAL[12]|XT[12]|XIN|XOUT|OSC[IO])(?:$|[ )/])/i;
const controller = (c: Component) => kind(c) === 'mcu';
const regulator = (c: Component) => kind(c) === 'regulator' || /^(?:NCP1117|LM1117|LD1117|AP2112|MC33269)/i.test(c.value || c.model);
const port = (c: Component) => kind(c) === 'usb' || kind(c) === 'header' ||
  /^(?:CONN[_-]?\d+|RJ45|QWIIC[_-]|POWERSUPPLY_DC|PINHD-)/i.test(c.model);
const solder = (c: Component) => /^(?:JUMPER-SMT|SOLDER[_ -]?JUMPER)|\bsolder jumper\b|焊锡跳线/i.test([c.model,c.description].join(' '));
const clockPart = (c: Component) => kind(c) === 'crystal' || /(?:ceramic resonator|陶瓷谐振器|^CSTCE)/i.test([c.model,c.description].join(' '));
const isPad = (c: Component) => c.bareTestPad || /^(?:TP_SP|TP-SP|TESTPOINT|TEST_POINT)$/i.test(c.model) ||
  /(?:测试点|test point)/i.test(c.description || '');

export function boardContact(index: CircuitIndex, c: Component): 'test-point'|'solder-link'|undefined {
  if (c.bareTestPad) return 'test-point';
  if (!isPad(c) && !solder(c)) return;
  const pins = connections(index,c);
  if (isPad(c) && pins.length === 1 && (pin(pins[0].endpoint)==='TESTP' || /测试点|test point/i.test(c.description||''))) return 'test-point';
  if (solder(c) && [2,3].includes(pins.length) && new Set(pins.map(p=>p.net.id)).size === pins.length) return 'solder-link';
}

/** Only grant a role when the selected part's own endpoints support it. This
 * function does not authorize omission. External circuits and firmware remain unknown. */
export function mountingRule(index: CircuitIndex, c: Component, reading: Explanation, pins=connections(index,c)): MountingRule | undefined {
  const type = kind(c), ref = c.ref;
  const label = (e: Endpoint) => (index.components.get(e.componentId)?.ref || e.componentId) + '.' + e.pin +
    (e.pinName && e.pinName !== e.pin ? ' (' + e.pinName + ')' : '');
  const peers = (n: Net, test: (owner:Component, e:Endpoint)=>boolean) => n.endpoints.filter(e=>{
    const owner=index.components.get(e.componentId);
    return owner && owner.id !== c.id && test(owner,e);
  });
  const seen = new Set<string>();
  const proof = (p:Connection, others:Endpoint[]=[]) => {
    const endpoints = others.length ? others : peers(p.net,()=>true).slice(0,2);
    seen.add(net(p) + '　' + [p.endpoint,...endpoints].map(label).join(' ↔ '));
  };
  const rule = (role:MountingRole,feature:string,loss:string,verify:string,advice?:string,short?:string):MountingRule => {
    if (!seen.size) pins.forEach(p=>proof(p));
    return {role, feature, loss, verify, advice, short, evidence:[...seen]};
  };
  const explain = (r:MountingRule, beginner:string, engineer?:string) => ({
    ...r, summary:{beginner,engineer:engineer ?? r.evidence.slice(0,3).join('。')+'。'+r.loss+r.verify}
  });
  const nets = [...new Map(pins.map(p=>[p.net.id,p])).values()];
  const gnd=nets.find(grounded), rail=nets.find(powered);
  if (!pins.length) return;
  const contact=boardContact(index,c);
  if (pins.length===1 && contact==='test-point') {
    const name=net(pins[0]);
    return explain(rule('test-point', name+' 的测试位置',
      '取消这个测量位置会影响探针接触和故障排查。', '对照 PCB 焊盘、焊膏层和测试工装，核实是否有另购的接触件。'),
      '这里留给表笔或探针测量 '+name+'。'+(c.bareTestPad?'这是裸铜焊盘，不需要另买元件。':'先看 PCB 和用料清单。只有焊盘时，没有可省的零件。')+'去掉测量位置前，要确认生产测试和维修还用不用它。');
  }
  if (contact==='solder-link') {
    const names=nets.map(net).join('、');
    return explain(rule('solder-link', ref+' 的焊接配置',
      '改变焊桥可能切换供电、信号或地址。网表不能单独证明当前焊桥状态。','核对 PCB 上的默认铜桥、已焊端和配置表。'),
      '这几个焊盘连到 '+names+'。它们用来选择线路接法。板上可能已经有铜线连着，少上锡也可能仍接通。先看实际走线和装配说明。');
  }
  if (nets.length<2) return;
  if (type==='resistor' && pins.length===2 && !isZeroOhm(c)) {
    for (const line of pins.filter(signal)) {
      const far=pins.find(p=>p!==line)!;
      if (powered(far) || grounded(far)) {
        const up=powered(far), action=up?'上拉':'下拉';
        const cross='用导线代替会把 '+net(line)+' 直接接到 '+net(far)+'，须先核对其他驱动端和电压。';
        const enable=peers(line.net,(owner,e)=>regulator(owner) && pinRole(owner,e)==='enable');
        if (enable.length===1) {
          const chip=index.components.get(enable[0].componentId)!;
          const out=connections(index,chip).find(p=>pinRole(chip,p.endpoint)==='vout');
          const output=out?'给 '+net(out)+' 供电':'供电';
          proof(line,enable);proof(far);
          return rule('enable-bias',chip.ref+' 的使能脚'+action,
            '留空会去掉这条'+action+'通路。'+chip.ref+' 能否启动，还取决于内部电路和其他控制信号。',
            '查 '+chip.ref+' 手册里的使能极性、输入阈值和内部上下拉，再检查替代驱动，实测启动时的输出电压。',
            '要靠 '+chip.ref+' '+output+'，先保留 '+ref+'。没有其他控制时，少了它可能无法正常启动。',cross);
        }
        const cc=!up && peers(line.net,(o,e)=>kind(o)==='usb' && /^CC[12]?$/.test(pin(e)));
        if (cc && cc.length===1) {
          proof(line,cc); proof(far);
          const terminal=label(cc[0]);
          return rule('usb-cc',terminal+' 的 USB-C 受电识别下拉',
            '这根配置线少了对地电阻。使用支持识别的电源时，可能有一个插头方向无法供电。',
            '核对接口角色、下拉阻值和另一根 CC 线。检查是否有控制芯片内置下拉，再把插头正反两面都试一次。',
            '需要从这里取电，先保留这一路。另一根 CC 线上的电阻不能替代它。',cross);
        }
        const dp=peers(line.net,(o,e)=>kind(o)==='usb' && pinRole(o,e)==='dp');
        const mcu=peers(line.net,(o,e)=>controller(o) && pinRole(o,e)==='dp');
        if (up && dp.length && mcu.length) {
          proof(line,[dp[0],mcu[0]]); proof(far);
          return rule('usb-detect',net(line)+' 的 USB 数据上拉',
            '没有等效上拉时，电脑可能检测不到设备。','核对芯片内部上拉和固件配置，实测 USB 枚举。它与 CC 受电识别作用不同。',
            '要通过这个接口传输 USB 数据，先保留 '+ref+'。',cross);
        }
        const reset=peers(line.net,(o,e)=>resetInput(o,e)||controller(o)&&/^!?RESET$/.test(pin(e)));
        if (reset.length===1) {
          proof(line,reset);proof(far);
          return explain(rule('reset-control',net(line)+' 的复位'+action,'这条复位默认电平通路会断开。','检查内部上下拉、按钮和复位芯片的输出，再测试上电和手动复位。','需要稳定复位时先保留 '+ref+'。',cross),
            '这个电阻把复位脚拉向 '+net(far)+'，让它在没人操作时有比较确定的电压。少了它，能否正常启动要看还有谁在控制这条线。');
        }
        const bus=peers(line.net,(_,e)=>/(?:^|[(\/])(?:SDA|SCL)\d*(?:[)\/]|$)/.test(pin(e)));
        const diff=peers(line.net,(_,e)=>/^DS(?:CL|DA)[+-]$/.test(pin(e)));
        if ((up && bus.length) || diff.length) {
          proof(line,diff.length?diff:bus);proof(far);
          const what=diff.length?'差分线单侧偏置':'总线上拉';
          return explain(rule('line-bias',net(line)+' 的'+what,'少装会去掉这一路'+action+'，信号电平或时序可能变化。',
            diff.length?'核对配对线、跨线终端和接收端电压。':'检查同一电压的其他上拉和真实负载下的上升时间。','保留通信时先保留这一颗，替代条件需要测量。',cross),
            '这颗电阻把 '+net(line)+' 这条线的电压拉向 '+net(far)+'。'+(diff.length?'它只接一侧，没有跨接两根差分线。':'需要它时，设备松开这条线后，电压才能及时升回去。')+'少装前先核对其他电阻和信号波形。');
        }
      }
      const boot=peers(line.net,(o,e)=>controller(o)&&pinRole(o,e)==='boot');
      const selector=peers(far.net,o=>port(o));
      if (boot.length && selector.length && signal(far)) {
        proof(line,boot);proof(far,selector);
        return rule('boot-select',net(line)+' 的启动配置通路','不装会断开启动脚与这个接头之间的电阻通路。',
          '检查上电时的默认电平、跳线和内部上下拉，分别测试启动与下载。','使用此接头选择启动方式时要保留。');
      }
      const usb=peers(line.net,(o,e)=>kind(o)==='usb' && ['dp','dm'].includes(pinRole(o,e)??''));
      const other=usb.length && peers(far.net,(o,e)=>controller(o) && pinRole(o,e)===pinRole(index.components.get(usb[0].componentId)!,usb[0]));
      if (usb.length && other && other.length && signal(far)) {
        proof(line,usb);proof(far,other);
        return explain(rule('usb-data','USB 数据线的串联电阻','留空会断开这根数据线经 '+ref+' 的通路。',
          '核对另一根数据线和主控参考设计规定的串联阻值。','用这个接口传 USB 数据就保留。','短接不能代替对信号完整性和阻值的核对。'),
          '这颗电阻串在 USB 接口和芯片之间，数据要经过它。焊盘空着，这条路就断了。要用 USB 传数据就装上。');
      }
    }
  }
  if (type==='capacitor' && pins.length===2 && gnd) {
    const other=pins.find(p=>p!==gnd)!;
    const osc=peers(other.net,(o,e)=>controller(o) && clockPin.test(pin(e)));
    const xtal=peers(other.net,o=>clockPart(o));
    if(osc.length && xtal.length){
      proof(other,[xtal[0],osc[0]]);proof(gnd);
      return rule('crystal-load',label(xtal[0])+' 的时钟负载电容','少装会改变晶体看到的负载，可能影响起振或频率。',
        '查晶体负载电容、另一侧电容和走线寄生，复测起振时间与频率。','使用这颗外部晶体时先保留，不能当成普通电源电容省掉。','短接会把振荡端接到地。');
    }
    const regs=peers(other.net,(o,e)=>regulator(o)&&['vin','vout'].includes(pinRole(o,e)??''));
    const powerPins=peers(other.net,(o,e)=>!port(o) && /^(?:V(?:CC|DD)[AB]?|AVCC|VDDA|DVDD|V\+|VBUS)(?:[@_]\d+)?$/.test(pin(e)));
    if(regs.length || (powerPins.length && powered(other))){
      proof(other,regs.length?regs:powerPins.slice(0,3));proof(gnd);
      const side=regs.length?(pinRole(index.components.get(regs[0].componentId)!,regs[0])==='vin'?'输入':'输出'):'供电';
      return rule('supply-cap',net(other)+' 上的'+side+'电容','留空不会切断这根电源线，但会少一处缓冲，负载变化时电压可能不稳。',
        '按手册核对有效电容和串联电阻范围，并检查摆放位置和负载变化时的波形。','保留该路供电时先装。接在同一电源网上的电容未必能互相替代。','短接会把 '+net(other)+' 接到地。');
    }
    const refPins=peers(other.net,(_,e)=>/^(?:AREF|VREF\+?|UCAP)$/.test(pin(e)));
    if(refPins.length){
      proof(other,refPins);proof(gnd);
      const desc=pin(refPins[0])==='UCAP'?'芯片 UCAP 脚':'模拟参考电压';
      return explain(rule('reference-cap',desc+' 的对地电容','留空后这里的电压更容易随干扰波动。','按器件手册核对此脚规定的容量和接线。','使用该芯片时先保留。'), '这颗电容接在'+desc+'与地之间，帮助减小电压波动。不要因为电源线上也有电容就省掉它。');
    }
  }
  if (type==='switch' && nets.length===2 && gnd) {
    const other=nets.find(p=>p!==gnd)!;
    const reset=peers(other.net,(o,e)=>resetInput(o,e)||controller(o)&&/^!?RESET$/.test(pin(e)));
    if(reset.length) {
      proof(other,reset);proof(gnd);
      return rule('reset-control',ref+' 的手动复位通路','留空会失去从这个开关把复位线接地的能力。',
        '核对常开或常闭状态、复位有效电平以及烧录、调试和验收需求。','需要这个开关控制复位时应保留。','短接会让复位线持续接地。');
    }
  }
  if (regulator(c)) {
    const a=pins.find(p=>pinRole(c,p.endpoint)==='vin'), b=pins.find(p=>pinRole(c,p.endpoint)==='vout');
    if(a && b && a.net.id!==b.net.id && !grounded(a) && !grounded(b)){
      proof(a);proof(b);
      const en=pins.find(p=>pinRole(c,p.endpoint)==='enable');
      if(en)proof(en);
      return explain(rule('regulation',net(a)+' 到 '+net(b)+' 的稳压供电','不装会断开经 '+ref+' 供电的通路。其他供电入口仍需核对。',
        '确认输出电压、最大负载和使能条件，替代供电前核对反向电流。','需要它给 '+net(b)+' 供电就保留。'),
        '这颗芯片从 '+net(a)+' 取电，给 '+net(b)+' 提供稳定的电压。少了它，靠这一路供电的器件可能不工作。');
    }
  }
  if(clockPart(c)){
    const points=nets.filter(signal).map(p=>({p,ends:peers(p.net,(o,e)=>controller(o)&&clockPin.test(pin(e)))})).filter(r=>r.ends.length);
    if (points.length===2 && points[0].ends.some(e=>points[1].ends.some(q=>q.componentId===e.componentId))) {
      points.forEach(x=>proof(x.p,x.ends));
      return explain(rule('oscillator',ref+' 的外部时钟','留空会使这一路外部振荡器失去频率基准。','检查固件的时钟来源、启动设置和精度要求。','程序选用这路外部时钟时要保留。'),
        '这颗元件给芯片提供稳定的节拍。如果程序靠它计时，少了它可能无法启动或计时不准。');
    }
  }
  if(controller(c) && gnd && pins.some(p=>/^(?:VCC|AVCC|VDD|VDDA)(?:[_@]\d+)?$/.test(pin(p.endpoint))) && nets.some(signal)){
    return rule('processor',ref+' 的程序执行和接口控制','不装这颗控制器，它负责的程序和接口控制将无法运行。',
      '沿供电、复位和实际通信引脚核对外设，具体程序功能还需结合固件。','保留这颗控制器负责的功能就要装它。');
  }
  const line=(name:string)=>pins.find(p=>pin(p.endpoint)===name);
  const sda=line('SDA'), scl=line('SCL');
  if(!reading.functional && !port(c) && !controller(c) && gnd && sda && scl && sda.net.id!==scl.net.id && signal(sda)&&signal(scl)
    && pins.some(p=>/^(?:VCC|V\+|VDD[AB]?)$/.test(pin(p.endpoint))) && /^U\d|^IC\d/i.test(c.ref)) {
    proof(sda);proof(scl);proof(gnd);
    return explain(rule('bus-device', ref+' 的 I²C 通信','不装将失去该芯片参与的总线功能。','检查芯片用途、地址设定、上拉和其他总线设备。','需要与这颗芯片通信就保留。'),
      '芯片通过 '+net(sda)+' 传数据，靠 '+net(scl)+' 确定读写节拍。去掉它就失去了这颗芯片的功能，其他设备是否受影响还要看各自的接线。');
  }
  if (!reading.functional && port(c) && nets.some(p=>peers(p.net,()=>true).length)) {
    const usb=type==='usb', debug=pins.some(p=>peers(p.net,(o,e)=>controller(o)&&pinRole(o,e)==='swdio').length) &&
      pins.some(p=>peers(p.net,(o,e)=>controller(o)&&pinRole(o,e)==='swclk').length);
    const purpose=debug?'SWD 调试连接':usb?'USB 连接':'对外连接';
    const names=nets.filter(signal).slice(0,3).map(net).join('、') || nets.map(net).slice(0,3).join('、');
    return explain(rule(debug?'debug-port':'port',ref+' 的'+purpose+'（'+names+'）',
      '不装将无法从这里插接外部设备。板上的同名接点和外部跳线作用需分别核对。',
      debug?'检查烧录、调试、工装和其他引出脚。':'核对线缆、外部供电、跳线和生产测试。不能只看板内网表判断外部用途。'),
      '这是板子和外面接线的地方，接到了 '+names+' 等线路。少装就不能在这里插接。先确认供电、调试和出厂测试都用不到这个位置。');
  }
  if (type==='tvs' && gnd && nets.some(signal)) return rule('multiline-protection',ref+' 的接口保护',
    '去掉后会失去这个器件提供的保护。','逐条检查外露信号、钳位电压和整机抗扰测试。','保留对外接口时先保留保护器件。');
  if (reading.feature && reading.loss && reading.verify && !reading.needsModelSummary && reading.evidence.length) {
    const role=reading.functional ? 'functional' : /^(?:L|FB)\d/i.test(ref) && pins.length===2 ? 'series-filter' :
      pins.length===2 && pins.some(p=>pin(p.endpoint)==='A') && pins.some(p=>/^(K|C)$/.test(pin(p.endpoint))) && type!=='led'
        ? 'diode-path' : undefined;
    if (role) return {role,feature:reading.feature,loss:reading.loss,verify:reading.verify,evidence:reading.evidence,
      advice:'需要保留这条通路时请保留 '+ref+'。'+reading.loss};
  }
}
