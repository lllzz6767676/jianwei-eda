import type { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { matchedPin, multiplexedBus } from './i2c-signals';
import { instrument } from './instrumentation';
import { sensePath } from './current-sense';
import { peripheral } from './peripherals';
import { parallelPort } from './parallel-port';
import { sensingDivider, dualChannel } from './topology';
import { componentFunction } from './component-functions';

import {Trace,isolatedTerminal} from './branch-context';
import {biasReading} from './bias-reading';
import {loadReading} from './load-reading';
import {powerPaths} from './power-paths';
import {interfacePaths} from './interface-paths';
import {controlPaths} from './control-paths';
import {modulePaths} from './module-paths';
import {signalPaths} from './signal-paths';
import {devicePaths} from './device-paths';
import {connectedReading,documentedBus} from './connected-reading';
import {functionalWiring} from './functional-wiring';
import {portReading} from './port-reading';

export interface Explanation {
  branchReading?: true;
  engineer: string;
  beginner: string;
  evidence: string[];
  needsModelSummary?: true;
  functional?: true;
  feature?: string;
  loss?: string;
  verify?: string;
}

interface NetExplanation extends Explanation {
  keyEndpoints?: Endpoint[];
}

type PartKind = 'resistor' | 'capacitor' | 'led' | 'switch' | 'crystal' | 'regulator' | 'mcu' | 'usb' | 'header' | 'tvs' | 'fuse' | 'unknown';
type PinRole = 'reset' | 'boot' | 'swdio' | 'swclk' | 'hse' | 'lse' | 'dp' | 'dm' | 'cc' | 'vin' | 'vout' | 'enable' | 'supply' | 'gpio';
type ConnectedPin = { net: Net; endpoint: Endpoint };

const partPatterns: [PartKind, RegExp][] = [
  ['tvs', /\bTVS\b|瞬态(?:电压)?抑制|transient.voltage.suppressor|静电保护二极管|ESD protection diode|^TPD[1-8]E\d/i],
  ['fuse', /\b(?:fuse|polyfuse|PPTC)\b|\bMF-MSMF\d|保险丝|熔断器|自恢复保险/i],
  ['usb', /\btype[-_ ]?c\b|\b(?:micro|mini)[-_ ]usb\b|\busb[-_ ](?:a|b|connector|receptacle)\b|USB接口/i],
  ['switch', /(?:tactile|push[ -]?button|\bswitch\b|SPST[- ]NO|按钮|按键|开关|^TS[-_]\d)/i],
  ['led', /(?:\bled\b|light emitting diode|发光二极管|发光颜色[:：]|^NCD0603)/i],
  ['regulator', /(?:\bldo\b|linear (?:voltage )?regulator|线性稳压|^ME6211|^AMS1117|^AP2112|^TLV755\d{2}P)/i],
  ['mcu', /(?:^STM32|^ATmega|^RP20(?:40|50)|^ESP32(?:[-_]|$)|microcontroller|微控制器|\bMCU\b)/i],
  ['crystal', /(?:\bcrystal\b|\bxtal\b|晶振(?!类型[:：]外)|晶体(?!管)|^\d+(?:\.\d+)?\s*[kM]Hz\b)/i],
  ['header', /(?:pin header|\bconnector\b|排针|排母|电源接口|接线端子|(?:^|\s)(?:PZ|DZ)254\w*[-_]|2\.54[-_ ]\d+\s*[*xX])/i],
  ['capacitor', /(?:\bcapacitor\b|陶瓷电容|电解电容|\d(?:\.\d+)?\s*[pnumμµ]F\b|^CL\d{2}[A-Z]\d{3}|^GRM\d)/i],
  ['resistor', /(?:\bresistor\b|电阻|[ΩΩ]|\b\d+(?:\.\d+)?\s*[kKmM]?ohms?\b|\b\d+[RKM]\d*\b|^(?:RC\d{4}|\d{4}WGF))/i],
];

export const groundName = /^(?:gnd|[adp]gnd|vss|vssa|0v|地)(?:[-_]\w+)?$/i;
export const supplyName = /^(?:\+?\d+(?:\.\d+)?V\d*|V(?:CC|DD|BAT|BUS|DDA|REF\+))(?:[-_]\w+)?$/i;
const gpioName = /(?:^|[^A-Z0-9])(?:P[A-K]\d{1,2}|GPIO[_-]?\d{1,3})(?=$|[^A-Z0-9])/i;
const pinPatterns: [PinRole, RegExp][] = [
  ['reset', /^(?:NRST|NRESET|RESET_N|RESET#|RST_N|\/RESET)$/i],
  ['boot', /\bBOOT[01]?\b/i],
  ['swdio', /\bSWDIO\b/i],
  ['swclk', /\bSWCLK\b/i],
  ['hse', /\b(?:OSC_(?:IN|OUT)|HSE_(?:IN|OUT))\b/i],
  ['lse', /\b(?:OSC32_(?:IN|OUT)|LSE_(?:IN|OUT))\b/i],
  ['dp', /\b(?:USB[_-]?DP|DP[12]?)\b|(?:^|[/ ])(?:USB[_-]?)?D\+(?:$|[/ _])/i],
  ['dm', /\b(?:USB[_-]?DM|D[MN][12]?)\b|(?:^|[/ ])(?:USB[_-]?)?D-(?:$|[/ _])/i],
  ['cc', /\bCC[12]\b/i],
  ['vin', /^(?:IN|VIN|VI)$/i],
  ['vout', /^(?:OUT|VOUT|VO)$/i],
  ['enable', /^(?:CE|EN|ENABLE)$/i],
  ['supply', /^(?:VBAT|VBUS|VCC|VDD|VDDA)(?:_?\d+)?$/i],
  ['gpio', gpioName],
];

// STM32F103x8/xB LQFP48 and ME6211 M5 pin roles for symbols with abbreviated or missing pin names.
const stm32Pins: Record<string, PinRole> = {
  1: 'supply', 2: 'gpio', 3: 'lse', 4: 'lse', 5: 'hse', 6: 'hse', 7: 'reset', 9: 'supply',
  20: 'boot', 24: 'supply', 32: 'dm', 33: 'dp', 34: 'swdio', 36: 'supply', 37: 'swclk', 44: 'boot', 48: 'supply',
};
const me6211Pins: Record<string, PinRole> = { 1: 'vin', 3: 'enable', 5: 'vout' };

export function kind(component?: Component): PartKind {
  if (!component) return 'unknown';
  const properties = [component.model, component.value ?? '', component.description ?? '', component.catalogName ?? ''];
  // Ratings such as switch frequency and on-resistance describe many ICs and transistors.
  if (/^[QT]\d/i.test(component.ref) && properties.some(p => /[PN]沟道|MOSFET|晶体管类型|\b(?:NPN|PNP)\b/i.test(p))) return 'unknown';
  if (/^L\d/i.test(component.ref) && properties.some(p => /电感值|\d\s*[munμµ]H\b/i.test(p))) return 'unknown';
  if (/^(?:KH-)?SMA[-_]KE5\.4$/i.test(component.model)||/运算放大器|运放|同轴连接器|coaxial connector|operational amplifier/i.test(properties.join(' ')))return 'unknown';
  const identified = partPatterns.find(([, pattern]) => properties.some(property => pattern.test(property)))?.[0];
  if (identified) return identified;
  if (/^R\d+[A-Z]?$/i.test(component.ref)) return 'resistor';
  if (/^C\d+[A-Z]?$/i.test(component.ref)) return 'capacitor';
  if (/^LED\d+/i.test(component.ref)) return 'led';
  return 'unknown';
}

export function pinRole(component: Component, endpoint: Endpoint): PinRole | undefined {
  const symbolRole = pinPatterns.find(([, pattern]) => pattern.test(endpoint.pinName ?? ''))?.[0];
  if (symbolRole && symbolRole !== 'gpio') return symbolRole;
  if (/^STM32F103C[8B]T\d/i.test(component.model)) return stm32Pins[endpoint.pin] ?? symbolRole;
  if (/^ME6211[\w-]*M5/i.test(component.model)) return me6211Pins[endpoint.pin] ?? symbolRole;
  return symbolRole;
}

export function connections(index: CircuitIndex, component: Component): ConnectedPin[] {
  return index.netsFor(component.id).flatMap(net => net.endpoints
    .filter(endpoint => endpoint.componentId === component.id).map(endpoint => ({ net, endpoint })));
}

export function isRegulator(part: Component) {
  return kind(part) === 'regulator' || /^(?:NCP1117|LM1117|LD1117|AP2112|MC33269)/i.test(part.value || part.model);
}

// A rail can simultaneously be an upstream output and a downstream input.
// Keep the actual pads for evidence, including multiple OUT pads on one device.
export function regulatorPins(index: CircuitIndex, net: Net) {
  const inputs: Endpoint[] = [], outputs: Endpoint[] = [];
  for (const pin of net.endpoints) {
    const owner = index.components.get(pin.componentId);
    if (!owner || owner.excluded || !isRegulator(owner)) continue;
    const role = pinRole(owner,pin);
    if (role === 'vin') inputs.push(pin);
    if (role === 'vout') outputs.push(pin);
  }
  return {inputs,outputs,shared:inputs.length > 0 && outputs.length > 0};
}

/** Require a matching pin on an IC. A label on an otherwise unrelated wire is insufficient. */
function chipPin(index: CircuitIndex, net: Net, names: RegExp) {
  return net.endpoints.find(pin => {
    const chip = index.components.get(pin.componentId);
    return chip && (/^(?:U|IC)\d/i.test(chip.ref) || kind(chip) === 'mcu') && names.test(pin.pinName ?? '');
  });
}

export function busPullup(index: CircuitIndex, part: Component, pins = connections(index, part)) {
  if (kind(part) !== 'resistor' || pins.length !== 2 || pins[0].net.id === pins[1].net.id || isZeroOhm(part)) return;
  for (const signal of pins) {
    const input = signal.net.endpoints.find(e=>{
      const c=index.components.get(e.componentId);
      return c&&!c.excluded&&(/^(?:U|IC)\d/i.test(c.ref)||kind(c)==='mcu')&&matchedPin(e.pinName,signal.net.name);
    });
    if (!input || groundName.test(signal.net.name) || supplyName.test(signal.net.name)) continue;
    const far = pins.find(p => p !== signal)!;
    if (!groundName.test(far.net.name) && (supplyName.test(far.net.name) || chipPin(index,far.net,/^(?:VCCA?|VCCB|VDD|VIO)$/i)))
      return { signal, input, far, rail: far.net };
    if (groundName.test(far.net.name)) continue;
    // Several lines can share a switched bias supply. A shared rail is
    // evidence of a possible path, not evidence the jumper is closed.
    const peers=far.net.endpoints.filter(p=>p.componentId!==part.id);
    if(peers.length!==1&&!/^(?:[a-z0-9]+[_-])+(?:VCC|VDD)$/i.test(far.net.name))continue;
    const candidates=peers.filter(e=>kind(index.components.get(e.componentId))!=='resistor');
    if(candidates.length!==1)continue;
    const bridgePin = candidates[0];
    const jumper = bridgePin && index.components.get(bridgePin.componentId);
    if (!jumper || jumper.excluded || !/jumper|solder.?bridge|焊桥|跳线/i.test([jumper.model, jumper.description].join(' '))) continue;
    const otherPins = connections(index, jumper);
    const supplyPins = otherPins.filter(p => supplyName.test(p.net.name));
    if (otherPins.length > 3 || supplyPins.length !== 1) continue;
    const supply = supplyPins[0];
    return { signal, input, far, rail: supply.net, jumper, bridgePin, supply };
  }
}

export function clockOrDataTermination(index: CircuitIndex, part: Component, pins = connections(index, part)) {
  if (kind(part) !== 'resistor' || pins.length !== 2 || pins[0].net.id === pins[1].net.id || isZeroOhm(part)) return;
  for (const line of ['DSCL', 'DSDA']) {
    for (const positive of pins) {
      const plus = chipPin(index, positive.net, new RegExp('^' + line + '\\+$', 'i'));
      if (!plus) continue;
      const negative = pins.find(p => p !== positive)!;
      const minus = negative.net.endpoints.find(p => p.componentId === plus.componentId && p.pinName?.toUpperCase() === line + '-');
      if (minus) return { positive, negative, plus, minus, line };
    }
  }
}

function neighbor(index: CircuitIndex, net: Net, partKind: PartKind, role?: PinRole): Endpoint | undefined {
  return net.endpoints.find(endpoint => {
    const component = index.components.get(endpoint.componentId);
    if (!component) return false;
    if (partKind === 'mcu' && role === 'reset') return resetInput(component, endpoint);
    return kind(component) === partKind && (!role || pinRole(component, endpoint) === role);
  });
}

export function resetInput(part: Component, pin: Endpoint): boolean {
  const text = [part.model, part.description].join(' ');
  return (kind(part) === 'mcu' || (/^U\d/i.test(part.ref) && /复位输入|reset input|reset pin/i.test(text))) &&
    pinRole(part, pin) === 'reset' && !/(?:复位输出|reset output|supervisor)/i.test(text);
}

export function outputPin(index: CircuitIndex, net: Net): Endpoint | undefined {
  if (groundName.test(net.name) || supplyName.test(net.name)) return;
  return net.endpoints.find(pin => {
    const part = index.components.get(pin.componentId);
    if (!part || !(kind(part) === 'mcu' || /^U\d/i.test(part.ref))) return false;
    if (pinRole(part, pin) === 'gpio') return true;
    const name = pin.pinName;
    if (!name) return false;
    return (part.description ?? '').split(/[。；;，,\n]/).some(clause =>
      clause.split(/[^\w]+/).includes(name) && /推挽输出|push.pull output/i.test(clause) && !/非推挽|不是推挽/i.test(clause));
  });
}

function partRef(index: CircuitIndex, endpoint: Endpoint): string {
  return index.components.get(endpoint.componentId)?.ref ?? endpoint.componentId;
}

function pinText(index: CircuitIndex, endpoint: Endpoint): string {
  const name = endpoint.pinName && endpoint.pinName !== endpoint.pin ? `/${endpoint.pinName}` : '';
  return `${partRef(index, endpoint)} · ${endpoint.pin}${name}`;
}

function netName(net: Net): string {
  return net.name || '未命名网络';
}

function plainPin(index: CircuitIndex, pin: Endpoint): string {
  const name = pin.pinName && pin.pinName !== pin.pin ? '（' + pin.pinName + '）' : '';
  const part = index.components.get(pin.componentId);
  return (kind(part) === 'header' ? '接口 ' : '') + partRef(index, pin) + ' 的 ' + pin.pin + ' 脚' + name;
}

function otherEnd(index: CircuitIndex, pin: ConnectedPin): string {
  if (groundName.test(pin.net.name)) return '地线 ' + pin.net.name;
  if (supplyName.test(pin.net.name)) return '电源线 ' + pin.net.name;
  const peers = pin.net.endpoints.filter(p => p.componentId !== pin.endpoint.componentId);
  if (peers.length === 1) return plainPin(index, peers[0]);
  if (pin.net.name) return pin.net.name + ' 这条线';
  if (peers.length) return '与' + plainPin(index, peers[0]) + '相连的线';
  return '一条未命名的线';
}

const batteryPin = /^(?:V?BAT|VBATT)(?:$|[_-])/i;
const cellularModule = /\b(?:ML307[A-Z]?|LTE|CAT[ .-]?1)\b|4G(?:通信|模组|模块|核心板)/i;
const loadSwitch = /负载开关|\bload switch\b|^TPS22965/i;
const isLoadSwitch = (part?: Component) => !!part && [part.model, part.description ?? ''].some(value => loadSwitch.test(value));
const isCellular = (part?: Component) => !!part && [part.model, part.value ?? ''].some(value => cellularModule.test(value));
const pinName = (pin: ConnectedPin) => pin.endpoint.pinName ?? '';

function supplySource(index: CircuitIndex, { net, endpoint }: ConnectedPin) {
  return net.endpoints.find(peer => peer.componentId !== endpoint.componentId &&
    /^(?:VOUT|VO|OUT)(?:_?\d+)?$/i.test(peer.pinName ?? '') && isLoadSwitch(index.components.get(peer.componentId)));
}

function moduleSupply(index: CircuitIndex, { net, endpoint }: ConnectedPin) {
  return net.endpoints.find(peer => peer.componentId !== endpoint.componentId &&
    batteryPin.test(peer.pinName ?? '') && isCellular(index.components.get(peer.componentId)));
}

function testPadsOnly(index: CircuitIndex, { net, endpoint }: ConnectedPin): boolean {
  const peers = net.endpoints.filter(peer => peer.componentId !== endpoint.componentId);
  return peers.length > 0 && peers.every(peer => {
    const part = index.components.get(peer.componentId);
    return /^TP(?:\d|_)/i.test(part?.ref ?? '') || /测试点|test[\s_-]*point/i.test(part?.description ?? '');
  });
}

function cellularReading(index: CircuitIndex, part: Component, pins: ConnectedPin[]) {
  if (!isCellular(part)) return;
  const ground = pins.find(pin => groundName.test(pin.net.name));
  const power = pins.find(pin => batteryPin.test(pinName(pin)) && !groundName.test(pin.net.name));
  const tx = pins.find(pin => /^TXD?(?:$|_)/i.test(pinName(pin)));
  const rx = pins.find(pin => /^RXD?(?:$|_)/i.test(pinName(pin)));
  if (!ground || !power || !tx || !rx || tx.net.id === rx.net.id ||
    ![tx, rx].every(pin => pin.net.endpoints.some(peer => peer.componentId !== part.id))) return;
  const source = supplySource(index, power);
  const path = [tx, rx].map(pin => {
    const peer = pin.net.endpoints.find(end => end.componentId !== part.id && !/^TP(?:\d|_)/i.test(partRef(index, end)));
    return part.ref + '.' + pin.endpoint.pin + ' ↔ ' + netName(pin.net) +
      (peer ? ' ↔ ' + partRef(index, peer) + '.' + peer.pin : '');
  }).join('，');
  const usb = pins.filter(pin => /^USB_(?:DP|DM)(?:$|_)/i.test(pinName(pin)));
  const testText = usb.length === 2 && new Set(usb.map(pin => pin.net.id)).size === 2 && usb.every(pin => testPadsOnly(index, pin))
    ? '两根 USB 数据线在此图只引到测试点。' : '';
  return {
    beginner: `这块 4G 小板从 ${netName(power.net)} 取电，通过串口收发数据。要用这路 4G 就保留 ${part.ref}。省掉它会失去这块小板提供的蜂窝通信。`,
    engineer: `${part.ref}.${power.endpoint.pin} 为电池侧供电脚，接 ${netName(power.net)}${source ? '，由 ' + partRef(index, source) + ' 的 ' + (source.pinName ?? source.pin) + ' 供电' : ''}。串口接线为 ${path}。${testText}`,
    evidence: evidenceFor(index, [power, tx, rx, ...usb, ground], source ? [source] : []),
    loss: `移除 ${part.ref} 会失去板上通过该核心板提供的 4G 通信。`,
    feature: part.ref + ' 的蜂窝通信',
    verify: '要一并移除相关供电、串口或维护器件，先确认它们是否还服务其他功能，以及固件是否依赖这块小板。',
  };
}

function powerPathReading(index: CircuitIndex, part: Component, pins: ConnectedPin[]): Explanation | undefined {
  const switching = /降压型|降压转换|buck(?: regulator| converter)/i.test(part.description ?? '');
  const switched = isLoadSwitch(part);
  if (!switching && !switched) return;
  const input = pins.find(pin => /^(?:VIN|IN)$/i.test(pinName(pin)));
  const enable = pins.find(pin => /^(?:ON|EN|ENABLE)$/i.test(pinName(pin)));
  const sw = pins.find(pin => /^SW$/i.test(pinName(pin)));
  const sense = pins.find(pin => /^FB$/i.test(pinName(pin)));
  let output = pins.find(pin => /^(?:VOUT|OUT)$/i.test(pinName(pin)));
  let inductor: ConnectedPin | undefined;
  if (switching && sw && sense) {
    for (const peer of sw.net.endpoints) {
      const coil = index.components.get(peer.componentId);
      if (!coil || !/^L\d/i.test(coil.ref)) continue;
      const far = connections(index, coil).find(pin => pin.net.id !== sw.net.id && pin.net.id === sense.net.id);
      if (far) { output = sense; inductor = far; break; }
    }
  }
  if (!input || !output || input.net.id === output.net.id) return;
  const load = moduleSupply(index, output);
  return {
    beginner: switched
      ? `它控制 ${netName(output.net)} 这路电什么时候接通。${load ? partRef(index, load) + ' 靠这路电工作。' : ''}少了它，从 ${netName(input.net)} 经过这里的供电就会断开。`
      : `它把 ${netName(input.net)} 的电压降下来，给 ${netName(output.net)} 这路供电。省掉它，靠这路电的零件就失去这个电源。`,
    engineer: `${pinText(index, input.endpoint)} 接 ${netName(input.net)}。${inductor
      ? '开关节点 ' + netName(sw!.net) + ' 经 ' + partRef(index, inductor.endpoint) + ' 到 ' + netName(output.net) + '，' + pinText(index, output.endpoint) + ' 在此取反馈。'
      : pinText(index, output.endpoint) + ' 接 ' + netName(output.net) + (load ? '，给 ' + pinText(index, load) + ' 供电。' : '。')}${enable ? '控制脚接 ' + netName(enable.net) + '。' : ''}`,
    evidence: evidenceFor(index, [input, ...(sw ? [sw] : []), output, ...(enable ? [enable] : [])], load ? [load] : []),
    feature: netName(input.net) + ' 向 ' + netName(output.net) + ' 的' + (switched ? '受控供电' : '降压供电'),
    loss: '留空后，经过 ' + part.ref + ' 的这一路供电断开。不能据此推断整板都没电。',
    verify: '核对同网负载、使能电平和备用电源，确认其他电源不会从输出端倒灌。',
  };
}

function bufferReading(index: CircuitIndex, part: Component, pins: ConnectedPin[]): Explanation | undefined {
  if (!/^SN74LVC2G126/i.test(part.model)) return;
  const channels = ['1', '2'].flatMap(n => {
    const input = pins.find(pin => pinName(pin) === n + 'A');
    const output = pins.find(pin => pinName(pin) === n + 'Y');
    const enable = pins.find(pin => pinName(pin) === n + 'OE');
    return input && output && input.net.id !== output.net.id ? [{input, output, enable}] : [];
  });
  if (!channels.length) return;
  const enables = [...new Set(channels.flatMap(c => c.enable ? [netName(c.enable.net)] : []))];
  const path = channels.map(c => netName(c.input.net) + ' → ' + netName(c.output.net)).join('，');
  return {
    beginner: '这颗芯片让信号沿各自的方向通过。少了它，从 ' + channels.map(c => netName(c.input.net)).join('、') + ' 经过这里的信号就传不过去。',
    engineer: `这是两路输出可关断的缓冲器。已接通路为 ${path}。${enables.length ? '使能网为 ' + enables.join('、') + '，OE 为高时对应输出开启。' : ''}`,
    evidence: evidenceFor(index, channels.flatMap(c => [c.input, c.output, ...(c.enable ? [c.enable] : [])])),
    feature: part.ref + ' 的信号缓冲',
    loss: '移除后会同时断开这些通道的传输路径。' + path + '。',
    verify: '逐路核对使能、两侧工作电压和其他接收端，不能把两侧直接相连。',
  };
}

/** Retain facts that follow from the pins even when the intended assembly option is undocumented. */
export function reviewConnections(index: CircuitIndex, part: Component, pins = connections(index, part)) {
  const ref = part.ref, type = kind(part);
  if (!pins.length) return {
    connected: ref + ' 在这份网表里没有引脚连接记录。', loss: '',
    check: '请在原图核对 ' + ref + ' 的引脚与连线，判断它是否接入电路。',
  };
  if (type === 'resistor' && pins.length === 2 && pins[0].net.id !== pins[1].net.id) {
    const connector = pins.filter(p => !supplyName.test(p.net.name) && !groundName.test(p.net.name) && p.net.endpoints.length === 2)
      .flatMap(p => p.net.endpoints).find(p => kind(index.components.get(p.componentId)) === 'header');
    return {
      connected: ref + ' 把 ' + otherEnd(index, pins[0]) + '连到' + otherEnd(index, pins[1]) + '。',
      loss: '少焊 ' + ref + '，经过这颗电阻的路就断了。',
      check: connector ? '如果外接设备还要用这个接口脚，就保留 ' + ref + '。' :
        '先核对 ' + netName(pins[0].net) + ' 和 ' + netName(pins[1].net) + ' 之间是否还需要经过这颗电阻的电流。',
    };
  }
  if (pins.length === 1 && /^TP(?:\d|_)/i.test(ref) && (part.bareTestPad || /测试点|test[\s_-]*point/i.test([part.model, part.value, part.description].join(' ')))) {
    const where = netName(pins[0].net);
    if (part.bareTestPad) return {connected: ref + ' 是留给表笔或探针接触的裸铜焊盘，可以在这里测 ' + where + '。',loss: '制板时就有这块铜，无需买料焊上去。',check: '去掉焊盘会少一个测量位置，先核对调试和出厂检测是否用它。'};
    return { connected: ref + ' 是给表笔或测试探针碰的地方，可以从这里量 ' + where + ' 这条线的电压。',
      loss: '如果这里是裸铜焊盘，做电路板时就已经有了，无需另买零件。',
      check: '如果准备在 ' + ref + ' 上焊测试针，先确认调试或出厂检测是否要从这里测量。' };
  }
  const modem = cellularReading(index, part, pins);
  if (modem) return { connected: modem.engineer, loss: modem.loss, check: modem.verify };
  if (type === 'unknown' && /^U\d/i.test(ref)) {
    const supply = pins.find(p => pinRole(part, p.endpoint) === 'supply' && !groundName.test(p.net.name));
    const powerText = supply ? ref + ' 从 ' + netName(supply.net) + ' 取电。' : '';
    for (const { net, endpoint } of pins) {
      if (groundName.test(net.name) || supplyName.test(net.name)) continue;
      const driver = outputPin(index, net);
      if (driver?.componentId !== part.id || driver.pin !== endpoint.pin) continue;
      for (const peer of net.endpoints) {
        const next = index.components.get(peer.componentId);
        const branch = next && ledPath(index, next);
        if (branch?.gpio?.net.id !== net.id) continue;
        return { connected: powerText + plainPin(index, endpoint) + ' 通过电阻 ' + branch.resistor.ref + ' 控制灯 ' + branch.led.ref + '。',
          loss: '少了 ' + ref + '，它就不能再控制这盏灯的亮灭。',
          check: '如果要去掉 ' + ref + '，还需核对它的其他引脚有没有承担别的功能。' };
      }
    }
    const reset = pins.find(p => resetInput(part, p.endpoint));
    const button = reset && resetSwitch(index, reset.net);
    if (reset && button) return {
      connected: powerText + plainPin(index, reset.endpoint) + ' 接在 ' + netName(reset.net) + ' 上。' + partRef(index, button) + ' 把这只脚接到地时，' + ref + ' 就进入复位。',
      loss: '', check: '要判断少装 ' + ref + ' 会少哪项板上功能，还需核对它在产品中负责的工作。',
    };
  }
  const peers = pins.flatMap(pin => pin.net.endpoints.filter(e => e.componentId !== part.id)
    .map(peer => ({pin,peer})));
  const preferred = peers.filter(({pin}) => !groundName.test(pin.net.name) && !supplyName.test(pin.net.name));
  const closest = (preferred.length ? preferred : peers).sort((a,b) => a.pin.net.endpoints.length - b.pin.net.endpoints.length)[0];
  if (!closest) return {connected: ref + ' 的引脚在这份网表里都没有连到其他器件。', loss: '',
    check: '请核对这些引脚是否通过其他图页或板外接线参与工作。', limited: true as const};
  const {pin,peer} = closest;
  const tag=ref+'.'+pin.endpoint.pin+(pin.endpoint.pinName&&pin.endpoint.pinName!==pin.endpoint.pin?'（'+pin.endpoint.pinName+'）':'');
  const signal=netName(pin.net),peerTag=partRef(index,peer)+'.'+peer.pin;
  const other=pins.find(x=>x.net!==pin.net);
  const check=!preferred.length?'对照电源树和回流，核实 '+tag+' 的供电域。':
    pins.length===2&&other?'核对 '+signal+' 与 '+netName(other.net)+' 间的器件特性和其他支路。':
    '从 '+peerTag+' 核对 '+signal+' 的信号来源，再查 '+tag+' 的脚表。';
  return {connected:tag+' 与'+plainPin(index,peer)+' 同接 '+signal+'。',
    loss:'不装 '+ref+' 会移去它在该网上的接点，其他端点间的接线保留。',check,limited:true as const};
}

function trace(index: CircuitIndex, net: Net, endpoints: Endpoint[]): string {
  return `${endpoints.map(endpoint => pinText(index, endpoint)).join(' ↔ ')}（${netName(net)}）`;
}

function evidenceFor(index: CircuitIndex, pins: ConnectedPin[], preferred: Endpoint[] = []): string[] {
  return pins.slice(0, 8).map(({ net, endpoint }) => {
    const peers = net.endpoints.filter(peer => peer.componentId !== endpoint.componentId);
    const main = [...new Set([...preferred.filter(peer => peers.includes(peer)), ...peers])].slice(0, 2);
    return trace(index, net, [endpoint, ...main]);
  });
}

function endpointNames(index: CircuitIndex, endpoints: Endpoint[]): string {
  return endpoints.map(endpoint => pinText(index, endpoint)).join('、');
}

function resetSwitch(index: CircuitIndex, net: Net): Endpoint | undefined {
  const endpoint = neighbor(index, net, 'switch');
  const component = endpoint && index.components.get(endpoint.componentId);
  return component && index.netsFor(component.id).some(other => groundName.test(other.name)) ? endpoint : undefined;
}

function resistorPaths(index: CircuitIndex, net: Net): { local: Endpoint; remote: ConnectedPin }[] {
  return net.endpoints.flatMap(local => {
    const component = index.components.get(local.componentId);
    if (!component || kind(component) !== 'resistor') return [];
    const pins = connections(index, component);
    const remote = pins.length === 2 && pins.find(pin => pin.net.id !== net.id);
    return remote ? [{ local, remote }] : [];
  });
}

export function isZeroOhm(component: Component): boolean {
  return /^0+(?:[.,]0+)?\s*(?:[ΩΩ]|ohms?|R0*)?$/i.test((component.value || component.model).trim());
}

function isBootSelector(pins: ConnectedPin[]): boolean {
  return pins.length === 3 && new Set(pins.map(pin => pin.net.id)).size === 3
    && pins.some(pin => groundName.test(pin.net.name)) && pins.some(pin => supplyName.test(pin.net.name));
}

export function ledPolarity(endpoint: Endpoint): 'A' | 'K' | undefined {
  const label = (endpoint.pinName || endpoint.pin).trim().toUpperCase();
  if (['A', 'ANODE', '阳极', '正极'].includes(label)) return 'A';
  if (['K', 'C', 'CATHODE', '阴极', '负极'].includes(label)) return 'K';
}

// Two-terminal normally closed solder link in a private power-light path.
// The jumper itself stays on the board, and its fitted state is not observable.
function lightFeed(index:CircuitIndex,entry:ConnectedPin) {
  const net=entry.net;
  if(net.scope==='global'||net.scope==='cross-page'||net.endpoints.length!==2)return;
  const peer=net.endpoints.find(e=>e.componentId!==entry.endpoint.componentId);
  const jumper=peer&&index.components.get(peer.componentId);
  if(!jumper||jumper.excluded||!/^JUMPER-SMT[_-]2[_-]NC(?:[_-]|$)/i.test(jumper.model))return;
  const contacts=connections(index,jumper);
  const rail=contacts.find(p=>supplyName.test(p.net.name));
  if(!rail||contacts.length!==2||rail.net.id===net.id||rail.endpoint.pin===peer!.pin)return;
  return {jumper,rail,entry,peer:peer!};
}

export function ledPath(index: CircuitIndex, component: Component, pins = connections(index, component)) {
  const selfKind = kind(component);
  if (selfKind !== 'led' && selfKind !== 'resistor') return;
  const baseKind = selfKind === 'resistor' ? 'led' : 'resistor';
  if (pins.length !== 2 || pins[0].net.id === pins[1].net.id) return undefined;
  for (const junction of pins) {
    if (supplyName.test(junction.net.name) || groundName.test(junction.net.name)
      || junction.net.scope === 'global' || junction.net.scope === 'cross-page') continue;
    const partnerPin = neighbor(index, junction.net, baseKind);
    const partner = partnerPin && index.components.get(partnerPin.componentId);
    if (!partner || !partnerPin || junction.net.endpoints.length !== 2) continue;
    const partnerPins = connections(index, partner);
    const partnerOuter = partnerPins.find(pin => pin.net.id !== junction.net.id);
    const selfOuter = pins.find(pin => pin !== junction)!;
    if (!partnerOuter || partnerPins.length !== 2 || selfOuter.net.id === partnerOuter.net.id) continue;

    const outer = [selfOuter, partnerOuter];
    const gpioPins = outer.filter(pin => outputPin(index, pin.net));
    const gpio = gpioPins[0];
    const power = outer.find(pin => supplyName.test(pin.net.name));
    const ground = outer.find(pin => groundName.test(pin.net.name));
    const feed=ground&&!power&&!gpio?lightFeed(index,outer.find(p=>p!==ground)!):undefined;
    if (gpioPins.length > 1 || (gpio && (gpio === power || gpio === ground))) continue;
    if (!feed && (!gpio || (!power && !ground)) && (!power || !ground)) continue;

    const led = selfKind === 'led' ? component : partner;
    const resistor = selfKind === 'resistor' ? component : partner;
    if (isZeroOhm(resistor)) continue;
    const use = [led.model, led.value, led.description, ...outer.map(p => p.net.name), junction.net.name].join(' ');
    if (/红外|紫外|背光|光耦|光反馈|光通信|照明|infrared|ultraviolet|backlight|optocoupl|opto.?isolat|illumination|(?:^|[^a-z])ir[_ -]?(?:tx|led|emit)/i.test(use)) continue;
    const ledPin = selfKind === 'led' ? junction.endpoint : partnerPin;
    const ledOuter = selfKind === 'led' ? selfOuter : partnerOuter;
    const ledOuterPolarity = ledPolarity(ledOuter.endpoint);
    if (!ledOuterPolarity || !ledPolarity(ledPin) || ledPolarity(ledPin) === ledOuterPolarity) continue;
    const positive = power ?? feed?.entry ?? gpio;
    // The outside LED pin is the anode on the high side and the cathode on the low side.
    if (ledOuterPolarity === 'A' && ledOuter !== positive || ledOuterPolarity === 'K' && ledOuter === positive) continue;
    if(feed&&(!/^(?:[0-9]+([.][0-9]+)?[kK]?|[0-9]+[kKR][0-9]+)(?:ohms?|Ω)?$/i.test((resistor.value||resistor.model).trim())||/背光|红外|光耦|infrared|backlight|opto/i.test(feed.rail.net.name)))continue;
    return { resistor, led, ledPin, ledOuter, junction, partnerPin, outer, power:power??feed?.rail, ground, gpio, selfOuter, partnerOuter, feed };
  }
}

function ledBranch(index: CircuitIndex, component: Component, pins: ConnectedPin[]): Explanation | undefined {
    const branch = ledPath(index, component, pins);
    if (!branch) return;
    const { resistor, led, junction, partnerPin, outer, power, ground, gpio, selfOuter, partnerOuter } = branch;
    const selfKind = kind(component);
    const driver = gpio && outputPin(index, gpio.net);
    const program = driver && kind(index.components.get(driver.componentId)) === 'mcu';
    const control = gpio ? (program ? '主控 ' : '') + gpio.net.name + ' 控制的指示灯' : power!.net.name + ' 电源指示灯';
    const limited = `${resistor.ref} 与 ${led.ref} 串联在 ${netName(selfOuter.net)} 和 ${netName(partnerOuter.net)} 之间。支路导通时，电阻给${control}限流。`;
    const purpose = gpio ? (program ? '主控程序通过 ' : '电路通过 ') + gpio.net.name + ' 让 ' + led.ref + ' 亮或灭。'
      : led.ref + ' 用来显示 ' + netName(power!.net) + ' 这一路有没有电。';
    const omission = gpio
      ? `如果调试和使用都用不到这盏灯，可把 ${led.ref} 和 ${resistor.ref} 一起留空。`
      : `如果用不到电源指示，可把 ${led.ref} 和 ${resistor.ref} 一起留空，用万用表测 ${power!.net.name} 对 ${ground!.net.name} 的电压。`;
    const beginner = selfKind === 'resistor'
      ? `${purpose}${resistor.ref} 让流过灯的电流别太大。要用这盏灯，就把电阻也装上。${omission}`
      : `${purpose}装灯时要一起装 ${resistor.ref}，让流过灯的电流别太大。焊接前对准图上标出的阳极和阴极。${omission}`;
    const assembly = resistor.ref + ' 的两只焊盘留空时，这条支路断开，灯不会亮。用导线短接两只焊盘，会绕过限流电阻，灯或驱动端可能过流。';
    if(branch.feed){
      const {jumper,rail,peer,entry}=branch.feed;
      const condition='只有焊桥 '+jumper.ref+' 连通，电流才能从 '+rail.net.name+' 经过这条支路。';
      return {engineer:condition+limited+assembly,beginner:condition+beginner+'焊桥本身不用买。',evidence:[trace(index,rail.net,[rail.endpoint]),trace(index,entry.net,[peer,entry.endpoint]),trace(index,junction.net,[junction.endpoint,partnerPin]),...evidenceFor(index,outer)]};
    }
    return { engineer: limited + assembly, beginner: beginner + assembly, evidence: [trace(index, junction.net, [junction.endpoint, partnerPin]), ...evidenceFor(index, outer)] };
}

function explainResistor(index: CircuitIndex, component: Component, pins: ConnectedPin[]): Explanation | undefined {
  const led = ledBranch(index, component, pins);
  if (led || pins.length !== 2) return led;
  const end = clockOrDataTermination(index, component, pins);
  if (end) return {
    engineer: `${component.ref} 横跨 ${pinText(index, end.plus)} 与 ${pinText(index, end.minus)}，给两根差分线提供终端负载。装在电缆端点时应核对电缆阻抗、两端的端接配置与器件手册。`,
    beginner: '这两根线配合传信号。电缆很长时，信号到尽头可能反弹，妨碍下一次读数。这颗电阻跨在两根线之间，帮助减小反弹。板子在电缆末端且没有别的终端时，要保留。',
    evidence: evidenceFor(index, pins, [end.plus, end.minus]),
  };
  const pullup = busPullup(index, component, pins);
  if (pullup) {
    const path = pullup.jumper ? '在 ' + pullup.jumper.ref + ' 对应焊盘连通时，' : '';
    const mux=multiplexedBus(index,pullup.signal.net);
    return { engineer: path + component.ref + ' 将 ' + pinText(index, pullup.input) + ' 所在的 ' + netName(pullup.signal.net) +
        ' 上拉至 ' + netName(pullup.rail) + '。'+(mux?'引脚可复用，先核对固件是否启用了开漏总线。':'')+'可按并联电阻和总线电容估算上升时间，再以目标速率和满负载实测。',
      beginner: path + '芯片停止把 ' + netName(pullup.signal.net) + ' 拉到低电压后，这颗电阻给线上的电容充电，让电压升回去。少了它，电压可能升得太慢，下一位数据就会读错。'+
        (mux?'这个脚还能做别的事，确认程序怎么用它之前先保留。':'只有其他电阻能接替它，而且少焊后实测电压和上升速度都合格，才考虑省掉。'),
      evidence: [...evidenceFor(index, pins, [pullup.input]), ...(pullup.supply ? [trace(index, pullup.rail, [pullup.supply.endpoint])] : [])] };
  }
  const bootPin = pins.find(pin => neighbor(index, pin.net, 'mcu', 'boot'));
  const headerPin = pins.find(pin => pin !== bootPin && !supplyName.test(pin.net.name) && !groundName.test(pin.net.name));
  const strap = headerPin && neighbor(index, headerPin.net, 'header');
  const selector = strap && index.components.get(strap.componentId);
  if (bootPin && headerPin && strap && selector && isBootSelector(connections(index, selector))) return {
    engineer: `${component.ref} 串接 ${netName(bootPin.net)} 和 ${pinText(index, strap)}。启动输入可经此电阻读取跳线设置的电平。`,
    beginner: `把 ${partRef(index, strap)} 的小帽套在不同针脚上，${netName(bootPin.net)} 就会通过这颗电阻接到电源或地。芯片开机时根据这只脚的电压决定怎么启动。要用跳线帽就装这颗电阻。想固定开机方式，先确认有别的接法能给启动脚正确的电压。`,
    evidence: evidenceFor(index, [bootPin, headerPin]),
  };
  const rail = pins.find(pin => supplyName.test(pin.net.name) || groundName.test(pin.net.name));
  const signal = pins.find(pin => pin !== rail);
  if (!rail || !signal || rail.net.id === signal.net.id || isZeroOhm(component)) return undefined;
  const reset = neighbor(index, signal.net, 'mcu', 'reset');
  const boot = neighbor(index, signal.net, 'mcu', 'boot');
  const up = supplyName.test(rail.net.name);
  const action = up ? '上拉' : '下拉';
  if (reset || boot) {
    const pin = reset ?? boot!;
    const subject = reset ? '复位信号' : '启动配置输入';
    const control = resetSwitch(index, signal.net);
    return {
      engineer: `${component.ref} 将 ${signal.net.name} ${action}至 ${rail.net.name}，给 ${pinText(index, pin)} 的${subject}提供默认电平。${control && up ? `按下 ${partRef(index, control)} 时，该网络接地并进入复位。` : '外部驱动或跳线可改变信号电平。'}`,
      beginner: reset && up
        ? `芯片上有个管重启的脚，图上叫 ${netName(signal.net)}。平时这颗电阻让它保持接近供电电压，芯片就不容易意外重启。第一次装板建议保留。想省掉它，先确认芯片自己也能稳住这个脚的电压，再试试开机和重启。`
        : `平时，这颗电阻让 ${netName(signal.net)} 的电压接近 ${netName(rail.net)}。第一次装板先保留。想省掉时，先确认还有别的接法能给这只脚正确的电压。`,
      evidence: evidenceFor(index, [rail, signal], [pin, ...(control ? [control] : [])]),
    };
  }
  const cc = !up && neighbor(index, signal.net, 'usb', 'cc');
  if (cc) return {
    engineer: `${component.ref} 将 ${pinText(index, cc)} 的配置通道经电阻接到 ${rail.net.name}。符合受电端 Rd 要求的阻值会让对端识别受电端。`,
    beginner: `这颗电阻接在 ${partRef(index, cc)} 的 ${cc.pinName ?? 'CC'} 脚，告诉充电器或电脑这块板需要供电。少装一颗，插头朝某个方向插时可能没电。要从 USB-C 取电，就按图装上。`,
    evidence: evidenceFor(index, [rail, signal], [cc]),
  };
  const dp = up && neighbor(index, signal.net, 'usb', 'dp');
  if (dp && neighbor(index, signal.net, 'mcu', 'dp')) return {
    engineer: `${component.ref} 把 ${signal.net.name}（USB D+）上拉至 ${rail.net.name}。符合 USB 满速规范的阻值和供电可让主机检测满速设备，枚举仍依赖主控和固件。`,
    beginner: `这颗电阻把 ${rail.net.name} 的电压送到 USB 的 D+ 线上，让电脑发现有设备插上。要传数据就装。如果只用 USB 取电，且这条数据线没有别的用途，可留空这颗。负责让充电器供电的 CC 电阻还要装。`,
    evidence: evidenceFor(index, [rail, signal], [dp]),
  };
  const enable = up && neighbor(index, signal.net, 'regulator', 'enable');
  if (enable) return {
    engineer: `${component.ref} 将 ${pinText(index, enable)} 的使能脚拉向 ${rail.net.name}。稳压器在使能极性和输入条件满足时工作。`,
    beginner: `这颗电阻给 ${partRef(index, enable)} 控制开关的那只脚提供电压。用这颗芯片给电路供电，就先装上电阻。想省掉时，先确认有别的办法让这颗芯片正常打开。`,
    evidence: evidenceFor(index, [rail, signal], [enable]),
  };
  const input = neighbor(index, signal.net, 'mcu', 'gpio');
  if (input) return {
    engineer: `${component.ref} 在 ${signal.net.name} 和 ${rail.net.name} 间提供${action}路径。${pinText(index, input)} 处于高阻输入时，该路径可建立默认电平。`,
    beginner: `芯片从 ${netName(signal.net)} 读信号时，如果外部暂时没有信号，这颗电阻让它保持接近 ${netName(rail.net)} 的电压。这个输入还要用，就先保留电阻。想省掉时，先确认有别的电路能稳住它的电压。`,
    evidence: evidenceFor(index, [rail, signal], [input]),
  };
  return undefined;
}

function explainCapacitor(index: CircuitIndex, pins: ConnectedPin[]): Explanation | undefined {
  const ground = pins.find(pin => groundName.test(pin.net.name));
  const signal = pins.find(pin => !groundName.test(pin.net.name));
  if (pins.length !== 2 || !ground || !signal) return undefined;
  const { net } = signal;
  const selected = index.components.get(signal.endpoint.componentId)!;
  const rail = regulatorPins(index,net);
  if (rail.shared) {
    const endpoints = [...rail.outputs,...rail.inputs];
    return {
      beginner: `${netName(net)} 同时接着稳压器的输出脚和输入脚。这颗电容能减小这条线上的电压波动。先保留它，再对照板上位置和两端的要求。`,
      engineer: `${selected.ref} 跨接 ${netName(net)} 和 ${netName(ground.net)}。同网稳压器输出端有 ${endpointNames(index,rail.outputs)}，输入端有 ${endpointNames(index,rail.inputs)}。仅凭网表无法确定它靠近哪一端，需结合布局与两端的有效电容要求复核。`,
      evidence: [trace(index,net,[signal.endpoint,...endpoints]),trace(index,ground.net,[ground.endpoint])],
    };
  }
  const timed = chipPin(index,net,/^CT$/i);
  if (timed) {
    const controller = index.components.get(timed.componentId)!;
    const switchTime = isLoadSwitch(controller);
    if (switchTime || /TPS3890|supervisor|监控器/i.test([controller.model,controller.catalogName,controller.description].join(' '))) return {
      beginner: '这颗电容通过充放电设定' + controller.ref + (switchTime ? ' 接通电源时电压升高得有多快。' : ' 等多久才放开启动或复位信号。') +
        '留空会改变这个时间。保留原来的启动顺序，就按图装。',
      engineer: pinText(index,timed) + ' 的 CT 定时端经 ' + selected.ref + ' 接地。按该型号的 CT 公式和有效电容量复核' + (switchTime ? '上升时间与浪涌电流。' : '复位释放延时。'),
      evidence:evidenceFor(index,[signal,ground],[timed]) };
  }
  const pu = chipPin(index,net,/^CHIP_PU$/i);
  if (pu && /^ESP32/i.test(index.components.get(pu.componentId)?.model ?? '')) {
    const optional = /not fitted|\bDNP\b|不装|不贴/i.test(selected.description ?? '');
    return {beginner:(optional ? '图中把这颗电容标为默认不装。' : '') + '它接在主控的启动脚和地之间。装上后，启动线电压上升得更慢。' +
      (optional ? '按现有方案装板时可以留空，改变配置前要核对主控启动时序。' : '改变这颗电容前，要确认主控仍能按要求启动。'),
      engineer: pinText(index,pu) + ' 所在的 ' + netName(net) + ' 通过此电容对地充放电。结合上拉和其他复位驱动核对 CHIP_PU 上升沿与上电延时。',
      evidence:evidenceFor(index,[signal,ground],[pu]) };
  }
  const load = moduleSupply(index, signal);
  if (load) {
    const ref = partRef(index, load);
    return {
      engineer: `电容从 ${netName(net)} 接到 ${netName(ground.net)}，与 ${pinText(index, load)} 的供电脚同网，提供电源旁路。按实际电压和负载电流复核有效电容与允许压降。`,
      beginner: `这颗电容接在 ${ref} 的供电线上。小板突然需要更多电流时，它能先放电，让电压少掉一点。要用这块小板，先保留这颗电容。想少装，试板上要测用电最多时电压会掉到多少。`,
      evidence: evidenceFor(index, [signal, ground], [load]),
    };
  }
  const bus = chipPin(index, net, /^(?:SCL|SDA)$/i);
  if (bus && !supplyName.test(net.name)) return {
    engineer: `该电容从 ${pinText(index, bus)} 所在的 ${netName(net)} 接地，增加总线负载。按实际上拉电阻和总电容复核上升时间，并单独检查芯片供电脚的去耦。`,
    beginner: `现在这颗电容接在传信号的 ${netName(net)} 和地之间。电容充电需要时间，信号从低电压升回高电压会变慢。若原本想给芯片供电补电，应把它接回芯片的电源脚和地之间。`,
    evidence: evidenceFor(index, [signal, ground], [bus]) };
  const crystal = neighbor(index, net, 'crystal');
  const oscillator = chipPin(index,net,/^(?:OSCI|OSCO|XTAL_[NP]|XIN|XOUT)$/i);
  const clock = neighbor(index, net, 'mcu', 'hse') ?? neighbor(index, net, 'mcu', 'lse') ?? oscillator;
  const reset = neighbor(index, net, 'mcu', 'reset');
  const mcuSupply = neighbor(index, net, 'mcu', 'supply') ?? chipPin(index, net, /^(?:V\+|VCCA?|VCCB|VDD|AVDD|DVDD|VDD3P3)(?:[@_][\w]+)?$/i);
  const regulatorOutput = rail.outputs[0];
  const regulatorInput = rail.inputs[0];
  const preferred = [crystal, clock, reset, regulatorOutput, regulatorInput, mcuSupply]
    .filter((endpoint): endpoint is Endpoint => Boolean(endpoint));
  const evidence = evidenceFor(index, [ground, signal], preferred);
  if (crystal && (clock || /^Y\d/i.test(partRef(index,crystal)))) return {
    engineer: `该电容由 ${net.name} 接地，为 ${partRef(index, crystal)} 所在的振荡支路提供负载电容。实际负载还受寄生电容和另一端负载影响。`,
    beginner: `晶体 ${partRef(index, crystal)} 有规律地振动，能给芯片提供节拍。这颗电容帮它按设计的频率振动。只要还用 ${partRef(index, crystal)}，就按图装这颗电容。如果程序已改用别的节拍，试过板子也能正常工作，这一组才可以一起省掉。`, evidence,
  };
  if (reset) return {
    engineer: `该电容由复位网 ${net.name} 接地，和支路的等效电阻形成 RC 响应，抑制短干扰并影响复位释放时间。`,
    beginner: `电容充放电需要时间。有短暂干扰时，这颗电容让重启线 ${netName(net)} 的电压不容易突然变化，减少意外重启。第一次装板先保留。想省掉时，先在试装板上多试几次上电和按键重启。`, evidence,
  };
  const regulator = regulatorOutput ?? regulatorInput;
  if (regulator) {
    const side = regulatorOutput ? '输出' : '输入';
    const ref = partRef(index, regulator);
    return {
      engineer: `该电容跨接 ${netName(net)} 和 ${netName(ground.net)}，为 ${ref} 的${side}端提供电源旁路。稳压器所需的有效电容及布局以器件规格为准。`,
      beginner: `这颗电容靠充放电减小 ${ref} 的${side}电压波动。第一次装板先按图装。想少用几颗电容，先按芯片手册核对留下的电容有多大、焊在哪里，再实测电压${mcuSupply ? '，确认给主控的电也稳' : ''}。`, evidence,
    };
  }
  if (mcuSupply || supplyName.test(net.name)) return {
    engineer: `该电容跨接 ${netName(net)} 和 ${netName(ground.net)}，为本电源网提供旁路，有助于降低电压扰动。${mcuSupply ? `同网供电端包括 ${pinText(index, mcuSupply)}。` : ''}`,
    beginner: mcuSupply
      ? `芯片突然需要更多电流时，这颗电容会放电，让 ${netName(net)} 这条电源线的电压不容易一下子掉下去。第一次装板建议保留。几颗电容即使接在同一条线上，也可能各自给附近的芯片脚补电。想少装，先在试板上确认那些位置的电压也能保持稳定。`
      : `这颗电容能存一点电荷。${netName(net)} 的电压短暂下降时，它能放电缓解波动。想省掉时，先查这条线给哪些零件供电，再核对这些零件对电容的要求。`, evidence,
  };
  return undefined;
}

function displayConnector(index: CircuitIndex, part: Component, pins: ConnectedPin[]): Explanation | undefined {
  if (!/^J\d/i.test(part.ref) && kind(part) !== 'header') return;
  const display = pins.filter(pin => /^(?:LCD|DISP)_(?:SCLK|SCK|MOSI|SDA|SCL|D[0-9]+|CS|DC|RST)$/i.test(pin.net.name));
  const touch = pins.filter(pin => /^(?:TP|TOUCH)_(?:SCL|SDA)$/i.test(pin.net.name));
  const supplies = [...new Map(pins.filter(pin => /^(?:LCD|DISP)_(?:VCI|IO|VDD)(?:$|_)/i.test(pin.net.name))
    .map(pin => [pin.net.id, pin])).values()];
  if (display.length < 2 || !supplies.length) return;
  const pinsOn = (group: ConnectedPin[]) => group.map(pin => pin.endpoint.pin + ' 脚接 ' + netName(pin.net)).join('、');
  return {
    beginner: `这是接屏幕的插座，给屏幕送电和显示数据${touch.length === 2 ? '，也接了触摸信号' : ''}。留空后，这个插座接不了屏幕${touch.length === 2 ? '，本接口的触摸也用不了' : ''}。`,
    engineer: `${part.ref} 的显示供电为 ${pinsOn(supplies)}。显示信号包括 ${pinsOn(display.slice(0, 2))}。${touch.length === 2 ? '触摸总线为 ' + pinsOn(touch) + '。' : ''}`,
    evidence: evidenceFor(index, [...supplies, ...display.slice(0, 3), ...touch]),
  };
}

function explainHeader(index: CircuitIndex, part: Component, pins: ConnectedPin[]): Explanation | undefined {
  if (!pins.length) return undefined;
  const data = pins.find(pin => neighbor(index, pin.net, 'mcu', 'swdio'));
  const clock = pins.find(pin => neighbor(index, pin.net, 'mcu', 'swclk'));
  const signalPins = pins.filter(pin => !supplyName.test(pin.net.name) && !groundName.test(pin.net.name));
  const directBoot = signalPins.filter(pin => neighbor(index, pin.net, 'mcu', 'boot'));
  const indirectBoot = signalPins.flatMap(pin => resistorPaths(index, pin.net)
    .filter(path => neighbor(index, path.remote.net, 'mcu', 'boot')).map(path => ({ ...path, pin })));
  const bootNets = [...new Set([...directBoot.map(pin => pin.net.name), ...indirectBoot.map(path => path.remote.net.name)])];
  if (data && clock && data.net.id !== clock.net.id) return {
    engineer: `此排针把 ${netName(data.net)}、${netName(clock.net)} 引出，为外部 SWD 调试器提供数据与时钟连接。使用时需要共同的地和匹配的信号电平。`,
    beginner: '把专用的小工具接到这排针上，电脑就能把程序写进芯片，也能检查程序运行到哪一步。需要这样做就装这排针。如果已经试过别的办法能写程序，也用不到这里的其他针脚，可以不装。',
    evidence: evidenceFor(index, [data, clock, ...pins.filter(pin => pin !== data && pin !== clock)]),
  };
  if (bootNets.length === 1 && isBootSelector(pins)) return {
    engineer: `排针${indirectBoot.length ? '经串联电阻' : ''}引出 ${bootNets.join('、')}，另两脚接电源和地。使用跳线帽可设定上电或复位时采样的电平。`,
    beginner: `把小帽套在相邻的两根针上，这两根针就接通了。芯片开机时会看 ${bootNets[0]} 这个脚的电压，决定从哪里读程序。要用小帽切换就装这排针。只用一种启动方式时，确认别的接线能把这个脚的电压固定好，才可以不装。`,
    evidence: [...evidenceFor(index, pins), ...evidenceFor(index, indirectBoot.map(path => path.remote))],
  };
  const ground = pins.find(pin => groundName.test(pin.net.name));
  const input = pins.find(pin => !groundName.test(pin.net.name) && (supplyName.test(pin.net.name) || supplyName.test(pin.endpoint.pinName ?? '')));
  if (pins.length === 2 && input && ground && /电源输入|\d\s*V\s*(?:输入|IN\b)|power input/i.test([part.value, part.model, part.description].join(' '))) {
    const fuse = neighbor(index, input.net, 'fuse');
    return { beginner: '外部电源从 ' + part.ref + ' 的 ' + input.endpoint.pin + ' 脚接到板上，' + ground.endpoint.pin + ' 脚接地。' +
        (fuse ? '这根电源线还连着保险丝 ' + partRef(index, fuse) + '。' : '') + '少焊这个接口，就不能再从这里插线给板子供电。',
      engineer: pinText(index, input.endpoint) + ' 接输入网 ' + netName(input.net) + '，' + pinText(index, ground.endpoint) + ' 接 ' + netName(ground.net) + '。' +
        (fuse ? '同网的保险丝端点为 ' + pinText(index, fuse) + '。' : '') + '省去该接口前应核对其他供电入口。',
      evidence: evidenceFor(index, [input, ground], fuse ? [fuse] : []) };
  }
  const powerExample = pins.find(pin => supplyName.test(pin.net.name));
  const example = powerExample ?? signalPins.find(pin => pin.net.name);
  const pinExample = example
    ? `比如第 ${example.endpoint.pin} 根针，连着图上标为 ${netName(example.net)} 的${powerExample ? '电源线' : '线'}。`
    : '';
  return {
    engineer: `此排针引出 ${new Set(pins.map(pin => pin.net.id)).size} 个原理图网络。具体 GPIO 的程序功能由固件决定。`,
    beginner: `这排金属针是留给外面接线用的。${pinExample}少装就不能从这里接线。先确认供电、通信和调试都不经过它。`, evidence: evidenceFor(index, pins),
  };
}

function simpleDevice(index: CircuitIndex, part: Component, pins: ConnectedPin[], type: PartKind): Explanation | undefined {
  const separate = [...new Map(pins.map(p => [p.net.id,p])).values()];
  const info = [part.model,part.value,part.catalogName,part.description].join(' ');
  const evidence = evidenceFor(index,pins);
  const [a,b] = separate;
  const point = (p:ConnectedPin) => pinText(index,p.endpoint) + ' 接 ' + netName(p.net);
  const mapped = separate.map(point).join('，') + '。';
  const make = (feature:string, role:string, loss:string, verify:string, engineer = mapped) =>
    ({feature, beginner:role + loss, engineer:engineer + verify, loss, verify, evidence});
  if (type === 'switch' && separate.length === 2 && /按钮|按键|轻触|tactile|push.?button|SPST[- ]NO/i.test(info)) {
    const gnd = separate.find(p => groundName.test(p.net.name)), line = separate.find(p => p !== gnd);
    if (gnd && line) return make('手动按键输入','按下这个按钮时，' + netName(line.net) + ' 被接到地，板上就能读到一次按键。',
      '少装它，会失去从这里手动触发的功能。','核对松开时的上拉，以及固件给这次按键安排的动作。');
  }
  if (type === 'crystal' && /晶体|晶振|crystal|^Y\d/i.test(info + ' ' + part.ref)) {
    const terminals = separate.filter(p => !groundName.test(p.net.name));
    if (terminals.length === 2 && terminals.every(p => p.net.endpoints.some(peer => peer.componentId !== part.id))) {
      const [x,y] = terminals;
      const clockChip = x.net.endpoints.find(e => /^(?:OSCI|OSCO|XIN|XOUT|XTAL_[NP])$/i.test(e.pinName ?? '') &&
        y.net.endpoints.some(f => f.componentId === e.componentId && /^(?:OSCI|OSCO|XIN|XOUT|XTAL_[NP])$/i.test(f.pinName ?? '')));
      const who = clockChip ? partRef(index,clockChip) : '';
      return make('外部时钟基准','这颗晶体按固定频率振动，给' + (who ? ' ' + who + ' ' : '这路电路') + '提供计时的节拍。',
        '还要靠这个节拍计时或运行，就保留它。留空会失去这一路时钟。','核对芯片的时钟来源、负载电容和起振条件。',point(x) + '，' + point(y) + '。');
    }
  }
  if (separate.length === 2 && pins.length === 2) {
    const ends = netName(a.net) + ' 和 ' + netName(b.net);
    if (type === 'resistor' && !isZeroOhm(part)) {
      for (const pin of separate) {
        const other = pin === a ? b : a;
        const buffer = chipPin(index,pin.net,/^(?:[AB][1-8]?Y|[1-8]Y)$/i);
        const plug = other.net.endpoints.find(p => /^(?:J|CN|P)\d/i.test(partRef(index,p)));
        if (buffer && plug && pin.net.endpoints.length === 2 && other.net.endpoints.length === 2) {
          const line = netName(other.net);
          return make(line + ' 的串联信号通路',
            '信号从 ' + partRef(index,buffer) + ' 发出，经过这颗电阻送到接口 ' + partRef(index,plug) + '。电阻的大小也会影响信号电压变化的快慢。',
            '要用接口的 ' + line + ' 信号，就保留这条通路。只把焊盘留空，信号就送不过去。',
            '结合实际阻值、驱动能力和走线波形复核边沿。',trace(index,pin.net,[buffer,pin.endpoint]) + '，' + trace(index,other.net,[other.endpoint,plug]) + '。');
        }
        const toGround = groundName.test(other.net.name);
        const feedback = toGround && chipPin(index,pin.net,/^FB$/i);
        const driver = feedback && index.components.get(feedback.componentId);
        if (driver && /PAM2804|LED driver|LED.{0,10}驱动/i.test([driver.model,driver.catalogName,driver.description].join(' ')))
          return make('灯电流检测','灯电流经过这颗电阻时会产生很小的电压。' + driver.ref + ' 读取这个电压，调节送给灯的电流。',
            '要保留这路灯，就按图装。留空会断开这条回流通路，用导线短接又会丢掉测量电流所需的电压。',
            '按原厂反馈基准和阻值，用 I ≈ V_FB / R 复核设定电流，并检查电阻功耗。');
        const control = chipPin(index,pin.net,/^(?:OE|[12]OE|EN|ENABLE|ON|CHIP_PU)$/i);
        if (control && !supplyName.test(pin.net.name) && !groundName.test(pin.net.name) && (toGround || supplyName.test(other.net.name) || chipPin(index,other.net,/^(?:VCC[AB]?|VDD)$/i)))
          return make(netName(pin.net) + ' 的默认控制电平','没有别的器件主动控制时，这颗电阻让 ' + partRef(index,control) + ' 的开启控制脚保持' +
            (toGround ? '低电压' : '接近 ' + netName(other.net) + ' 的电压') + '。',
            '留空会少掉这一条默认通路。上电时要保持确定的开关状态，就先保留它。','核对使能极性、内部上下拉和上电顺序。');
      }
    }
    if (/^(?:L|FB)\d/i.test(part.ref) && /电感|磁珠|inductor|ferrite|\d\s*(?:[munμµ]H)\b/i.test(info)) {
      const resonator = separate.find(p => neighbor(index,p.net,'crystal'));
      const oscillator = separate.find(p => chipPin(index,p.net,/^(?:XTAL_[NP]|OSC(?:I|O)|XIN|XOUT)$/i));
      if (resonator && oscillator && resonator.net.id !== oscillator.net.id) return make('外部晶体振荡支路',
        '这颗电感串在晶体和芯片的时钟脚之间。','如果芯片靠这颗晶体运行，就要保留这条通路。留空会断开振荡回路。','核对芯片参考设计、晶体负载与实际起振情况。');
      const switchEnd = separate.find(p => chipPin(index,p.net,/^(?:SW|LX)$/i));
      const far = separate.find(p => p !== switchEnd)!;
      return switchEnd ? make('开关电源的储能通路','这颗电感在开关电源工作时反复存能、放能，把电流送到 ' + netName(far.net) + '。',
        '这一路要供电，就保留它。留空会切断经过电感的电流。','复核电感量、饱和电流与纹波电流。') :
        make('串联滤波','它串在 ' + ends + ' 之间，让直流电流通过，同时减小快速变化的电流。',
          '留空会断开这条通路。短接会失去它的滤波作用。','核对负载电流、直流压降和替换后的噪声。');
    }
    const diode = /二极管|rectifier|schottky|diode|^MBR\d|^RB\d|^B5819/i.test(info) && /^D\d/i.test(part.ref) && type !== 'tvs' && type !== 'led';
    if (diode || type === 'led') {
      const anode = pins.find(p => ledPolarity(p.endpoint) === 'A'), cathode = pins.find(p => ledPolarity(p.endpoint) === 'K');
      const forward = anode && cathode ? '从 ' + netName(anode.net) + ' 流向 ' + netName(cathode.net) + ' ' : '在 ' + ends + ' 之间沿一个方向';
      if (type === 'led') return make('发光指示','电流' + forward + '经过这颗灯时，它会发光。',
        '留空会失去这盏灯的指示。要省掉它，先确认调试和使用时都用不到这个提示。','复核极性、支路限流和驱动条件。');
      const reading = make('单向导电通路','这颗二极管让电流' + forward + '通过，也限制反方向的电流。',
        '留空会断开经过它的这条路。如果用导线接过去，两边就能相互送电。',anode && cathode ? '复核正向压降、反向耐压和其他供电路径。' : '图中只给了数字脚号，须用对应封装的手册确认正负极。');
      return anode && cathode ? reading : {...reading,needsModelSummary:true};
    }
    if (type === 'capacitor') {
      const gnd = separate.find(p => groundName.test(p.net.name)), line = separate.find(p => p !== gnd)!;
      if (gnd) {
        const powerPin = chipPin(index,line.net,/^(?:V(?:IN|OUT|DD|CC|CCA|CCB|IO)|PMID|BATS|IN|OUT)$/i);
        const rail = powerPin && /^(?:V(?:IN|OUT|DD|CC|CCA|CCB|IO)|PMID|BATS)$/i.test(powerPin.pinName ?? '');
        if (rail) return make('电源旁路','这颗电容在 ' + netName(line.net) + ' 和地之间存放电荷。用电突然增加时，它可以放电，减小这条线上的电压波动。',
          '留空不会切断供电，但这条线少了一颗帮助稳住电压的电容。','查同网芯片要求的有效电容量，在负载变化时复测电压。');
        const analog = /(?:^|_)ADC(?:_|$)/i.test(netName(line.net));
        return make(analog ? '采样线滤波' : '对地电容','这颗电容让 ' + netName(line.net) + ' 上的电压变化得慢一些。' +
          (analog ? '板子测电压时，它可以减小短暂波动的影响。' : ''),
          '少装它，这根线仍然接通，但对快速电压变化的反应会改变。',
          analog ? '结合信号源阻抗和采样间隔复核稳定时间。' : '结合这根线的驱动阻抗和实际波形确认所需电容量。');
      }
      return make('两网间的电容','电容接在 ' + ends + ' 之间。两端电压变化时，它会充放电。',
        '留空会去掉这条电容支路。保留哪些信号或电源效果，要看两端还接了什么。','复核两端电位差和交流通路。');
    }
  }
  if (pins.length === 3 && /\b(?:NPN|PNP)\b|三极管/i.test(info)) {
    const reading = make('三极管控制','这颗三极管用较小的控制电流来改变另一条支路的电流。',
      '留空后，经过这颗管子的控制作用会消失。','按对应封装核对基极、集电极、发射极，再沿各脚确认驱动与负载。');
    return {...reading,needsModelSummary:true};
  }
}

export function explainComponent(index: CircuitIndex, component: Component): Explanation {
  const pins = connections(index, component);
  const evidence = evidenceFor(index, pins);
  const type = kind(component);
  const roleOf = (pin: ConnectedPin) => pinRole(component, pin.endpoint);
  // A complete device path gives more information than a generic SPI or I²C pin set.
  // An isolated signal still takes precedence over a device's nominal function.
  const context = new Trace(index,component,pins);
  const specific = devicePaths(context);
  if (specific) return {...(isolatedTerminal(context) ?? specific),functional:true,branchReading:true};
  const category=functionalWiring(context)??documentedBus(context);
  if (category) return {...(isolatedTerminal(context) ?? category),functional:true,branchReading:true};
  const functional = sensePath(index,component)?.reading ?? instrument(index,component,pins) ?? parallelPort(index,component)?.reading ?? dualChannel(index,component) ?? sensingDivider(index,component) ?? peripheral(index,component,pins) ?? componentFunction(index,component,pins) ?? cellularReading(index, component, pins) ?? powerPathReading(index, component, pins) ??
    bufferReading(index, component, pins) ?? displayConnector(index, component, pins);
  if (functional) return {...functional, functional:true};
  const device = isolatedTerminal(context) ?? signalPaths(context) ?? powerPaths(context) ?? interfacePaths(context) ?? controlPaths(context) ?? modulePaths(context) ?? portReading(context);
  if (device) return {...device,functional:true,branchReading:true};
  if (type === 'tvs' && pins.length >= 2) {
    const ground = pins.find(p => groundName.test(p.net.name));
    const protectedLines = [...new Map(pins.filter(p => !groundName.test(p.net.name) && !supplyName.test(p.net.name))
      .map(p => [p.net.id, p])).values()];
    const line = protectedLines[0];
    if (ground && line && pins.length === 2) return {
      engineer: component.ref + ' 跨接 ' + netName(line.net) + ' 与 ' + netName(ground.net) + '。正常时仅有漏电，瞬态超过工作范围时可钳位。核对最大工作电压、钳位电压、脉冲额定值，高速信号还要核对结电容。',
      beginner: '这颗保护管平时几乎不通电。插拔或静电让 ' + netName(line.net) + ' 的电压突然升高时，它能把一部分电流引到地。单独留空通常还能使用这条线，但少了一层保护。经常插拔、手能碰到的接口建议保留。想省成本，要先确认还有合适的保护，并在实际使用条件下做测试。焊盘短接会把这条线直接接地。',
      evidence,
    };
    if (ground && protectedLines.length >= 2) {
      const names = protectedLines.map(pin => netName(pin.net)).join('、');
      const through = protectedLines.every(pin => pin.net.endpoints.filter(peer => peer.componentId !== component.id).length >= 2);
      return {
        beginner: `这颗零件把 ${names} 上的静电冲击引到地。${through ? '少装后，这些线在图上的其他接点仍连通。' : ''}少了这颗保护器件，接口会少一层抗静电保护。`,
        engineer: `${component.ref} 将 ${names} 分别接到多通道静电保护器，在 ${pinText(index, ground.endpoint)} 泄放。复核钳位电压、结电容和接地回路。`,
        evidence: evidenceFor(index, [...protectedLines, ground]),
      };
    }
  }
  if (type === 'fuse' && pins.length === 2 && pins[0].net.id !== pins[1].net.id) {
    return { engineer: component.ref + ' 串接 ' + netName(pins[0].net) + ' 与 ' + netName(pins[1].net) + '。电流过大时起过流保护作用，须核对持续电流、动作特性和额定电压。',
      beginner: '这颗保险器串在两段线路中间。电流过大时，它会切断或限制电流。焊盘留空，这条路就断了。用导线跨过去能接通两端，却失去它的保护。靠这条路供电，就按图保留。', evidence };
  }
  if (type === 'resistor') {
    const explanation = explainResistor(index, component, pins);
    if (explanation) return explanation;
  } else if (type === 'led') {
    const explanation = ledBranch(index, component, pins);
    if (explanation) return explanation;
  } else if (type === 'capacitor') {
    const explanation = explainCapacitor(index, pins);
    if (explanation) return explanation;
  } else if (type === 'regulator') {
    const input = pins.find(pin => roleOf(pin) === 'vin');
    const output = pins.find(pin => roleOf(pin) === 'vout');
    const enable = pins.find(pin => roleOf(pin) === 'enable');
    const bias = enable && resistorPaths(index, enable.net).find(path => supplyName.test(path.remote.net.name));
    const enableText = bias ? `使能脚经 ${partRef(index, bias.local)} 上拉至 ${bias.remote.net.name}。` : enable ? `使能脚接 ${netName(enable.net)}。` : '';
    if (input && output && input.net.id !== output.net.id) return {
      engineer: `线性稳压器的输入 ${input.endpoint.pin} 脚接 ${netName(input.net)}，输出 ${output.endpoint.pin} 脚接 ${netName(output.net)}。${enableText}稳压成立需要合适的输入压差、负载及电容。`,
      beginner: `这颗芯片从 ${netName(input.net)} 取电，把电压调稳后送到 ${netName(output.net)} 这条线。靠它供电的零件还要用，就保留它。要省掉它，得先确认另一个电源能给这条线提供合适的电压和足够的电流。`,
      evidence: evidenceFor(index, [input, output, ...(enable ? [enable] : []), ...(bias ? [bias.remote] : [])]),
    };
  } else if (type === 'switch') {
    const reset = pins.find(pin => neighbor(index, pin.net, 'mcu', 'reset'));
    const ground = pins.find(pin => groundName.test(pin.net.name));
    const resetPin = reset && neighbor(index, reset.net, 'mcu', 'reset');
    if (reset && ground && reset.net.id !== ground.net.id) return {
      engineer: `按键导通时，把 ${reset.net.name} 短接到 ${ground.net.name}，将主控保持在低电平复位状态。释放后，电平由外围偏置决定。`,
      beginner: '这是重启键。按住它，芯片暂停运行。松开后，芯片就能从头运行程序。如果用不到手动重启，可以只省这个按键。这根线上帮助芯片正常启动的其他零件仍要保留。',
      evidence: evidenceFor(index, [reset, ground], resetPin ? [resetPin] : []),
    };
  } else if (type === 'crystal') {
    for (const [role, clock] of [['hse', '高速外部时钟'], ['lse', '低速外部时钟']] as const) {
      const clockPins = pins.flatMap(pin => {
        const controller = neighbor(index, pin.net, 'mcu', role);
        return controller ? [{ ...pin, controller }] : [];
      });
      if (new Set(clockPins.map(pin => pin.net.id)).size !== 2
        || new Set(clockPins.map(pin => pin.controller.componentId)).size !== 1) continue;
      return {
        engineer: `此晶体接在 ${clockPins.map(pin => pin.net.name).join(' 与 ')} 之间，为主控的${clock}振荡器提供频率基准。起振需要合适的负载，并由主控启用对应振荡器。`,
        beginner: role === 'hse'
          ? '这颗晶体振动得很有规律，芯片可以跟着它的节拍运行。如果程序要用这个节拍，晶体和旁边配套的电容都要装，少了可能开不了机。程序改用别的节拍后，确认速度和准确度够用，才可以一起省掉。'
          : '芯片可以数这颗晶体振动了多少次，算出过了多少秒。如果程序靠它计时，晶体和配套电容都要装。想省下这组零件，先确认程序用不到它，或者换了计时办法也能走得足够准。',
        evidence: clockPins.map(({ net, endpoint, controller }) => trace(index, net, [endpoint, controller])),
      };
    }
  } else if (type === 'mcu' && pins.length) {
    const roles: [PinRole, string][] = [['supply', '供电'], ['reset', '复位'], ['hse', '高速外部时钟'], ['lse', '低速外部时钟'], ['swdio', '调试数据'], ['swclk', '调试时钟'], ['boot', '启动配置']];
    const supply = pins.find(pin => /^VDD(?:_?\d+)?$/i.test(pin.endpoint.pinName ?? ''));
    const main = roles.flatMap(([role, label]) => {
      const connected = (role === 'supply' && supply) || pins.find(pin => roleOf(pin) === role);
      return connected ? [{ ...connected, label }] : [];
    });
    return {
      engineer: `这颗微控制器运行固件，控制板上的输入输出。${main.length ? `图上可确认${main.map(pin => ` ${pin.net.name}（${pin.label}）`).join('、')}。` : ''}应用逻辑需查阅固件。`,
      beginner: '板上的程序就在这颗微控制器里运行。少了它，即使接上电，板子也做不了程序安排的事，所以必须装。焊之前，看清芯片上哪个角是第 1 脚，对准电路板上的标记。',
      evidence: evidenceFor(index, main.length ? main : pins),
    };
  } else if (type === 'usb' && pins.length) {
    const power = pins.find(pin => /^VBUS$/i.test(pin.endpoint.pinName ?? '') || supplyName.test(pin.net.name));
    const data = pins.filter(pin => ['dp', 'dm'].includes(roleOf(pin) ?? '') && pin.net.endpoints.some(peer => peer.componentId !== component.id));
    const cc = pins.filter(pin => roleOf(pin) === 'cc');
    const regulator = power && neighbor(index, power.net, 'regulator', 'vin');
    const sink = power && cc.some(pin => resistorPaths(index, pin.net).some(path => {
      const resistor = index.components.get(path.local.componentId);
      const value = resistor?.value || resistor?.model || '';
      return groundName.test(path.remote.net.name) && /^5(?:[.,]1\s*k|k1)\s*(?:[ΩΩ]|ohms?)?$/i.test(value);
    }));
    const supplyDetail = power ? `供电脚接 ${netName(power.net)}${regulator ? `，并连到 ${partRef(index, regulator)} 的电源输入` : ''}` : '供电路径见端点';
    return {
      engineer: `USB 接口${supplyDetail}。${cc.length ? `配置脚 ${cc.map(pin => pin.endpoint.pinName).join('、')} 的接线见下方。` : ''}${data.length ? `数据脚引出到 ${[...new Set(data.map(pin => netName(pin.net)))].join('、')}，通信功能取决于连接和固件。` : '当前连接记录中，USB 数据脚未接到其他器件。'}`,
      beginner: sink
        ? `插上能供电的 USB 线，电就能沿着 ${netName(power.net)} 这条线${regulator ? `送到调节电压的芯片 ${partRef(index, regulator)}` : '送进板子'}。要从这里取电${data.length ? '或传数据' : ''}就装这个插座。如果有其他电源${data.length ? '，也用不到这个口传数据' : ''}，就可以省掉它。`
        : '这是插 USB 线的地方。要用这个插口就装。如果想省掉它，先确认板子供电和传数据都用不到它。',
      evidence: evidenceFor(index, [...new Set([...(power ? [power] : []), ...cc, ...data, ...pins])], regulator ? [regulator] : []),
    };
  } else if (type === 'header') {
    const explanation = explainHeader(index, component, pins);
    if (explanation) return explanation;
  }
  const branch = loadReading(context) ?? biasReading(context);
  if (branch) return {...branch,functional:true,branchReading:true};
  const simple = simpleDevice(index,component,pins,type);
  if (simple) return simple;
  const review = reviewConnections(index, component, pins);
  const limited=('limited' in review && review.limited) || (type === 'resistor' && !isZeroOhm(component));
  const fallback=limited && connectedReading(context);
  if (fallback) return {...fallback,functional:true,branchReading:true};
  const identity = component.ref + (component.value ? '（' + component.value + '）' : '');
  let engineering = review.connected + review.loss + review.check;
  if (type === 'resistor' && pins.length === 2 && pins[0].net.id !== pins[1].net.id) {
    engineering = identity + ' 串接 ' + pins.map(pin => netName(pin.net)).join(' 与 ') + '。留空会断开这条路。' +
      (isZeroOhm(component) ? '这是零欧姆跨接位，核对其装配配置。' :
      '以两个引脚的实际压差 ΔV 和非零阻值 R 复核电流，I = ΔV / R。');
  }
  return { beginner: review.connected + review.loss + review.check,
    engineer: engineering, evidence, ...(limited ? {needsModelSummary:true as const} : {}) };
}

function powerEndpoints(index: CircuitIndex, net: Net): Endpoint[] {
  const priority = { regulator: 0, mcu: 1, usb: 2, header: 4, fuse: 4, capacitor: 5, switch: 6, led: 7, resistor: 8, crystal: 9, tvs: 9, unknown: 10 };
  const biasPins = new Set(resistorPaths(index, net).filter(path => neighbor(index, path.remote.net, 'mcu', 'reset')
    || neighbor(index, path.remote.net, 'mcu', 'boot')).map(path => path.local));
  const rank = (endpoint: Endpoint) => biasPins.has(endpoint) ? 3 : priority[kind(index.components.get(endpoint.componentId))];
  const ranked = [...net.endpoints].sort((left, right) => rank(left) - rank(right));
  const unique = [...new Map(ranked.map(endpoint => [endpoint.componentId, endpoint])).values()];
  return [...unique, ...ranked.filter(endpoint => !unique.includes(endpoint))].slice(0, 6);
}

export function explainNet(index: CircuitIndex, net: Net): NetExplanation {
  const reset = neighbor(index, net, 'mcu', 'reset');
  if (reset) {
    const button = resetSwitch(index, net);
    const ground = button && index.netsFor(button.componentId).find(candidate => groundName.test(candidate.name));
    const groundPin = ground?.endpoints.find(endpoint => endpoint.componentId === button?.componentId);
    const keyEndpoints = [reset, ...(button ? [button] : []), ...net.endpoints.filter(endpoint => endpoint !== reset && endpoint !== button)].slice(0, 6);
    return {
      engineer: `${net.name} 连到主控的低电平复位脚 ${pinText(index, reset)}。${button ? `按下 ${partRef(index, button)} 会将 ${net.name} 拉到地，主控保持复位。` : '当该端点被拉低时，主控进入复位。'}`,
      beginner: button
        ? `按住按钮 ${partRef(index, button)}，这条线的电压会降到接近 0 伏，芯片就停下来。松开按钮后，等电压回到平时较高的值，芯片会重新启动。`
        : '这条线用来让芯片重启。外部电路让它的电压降得足够低时，芯片会停下来。电压升回平时较高的值，芯片就会重新启动。',
      evidence: [trace(index, net, keyEndpoints), ...(ground && groundPin ? evidenceFor(index, [{ net: ground, endpoint: groundPin }]) : [])], keyEndpoints,
    };
  }
  const header = neighbor(index, net, 'header');
  const debugData = neighbor(index, net, 'mcu', 'swdio');
  const debugClock = neighbor(index, net, 'mcu', 'swclk');
  const debug = debugData ?? debugClock;
  if (debug && header) return {
    engineer: debugData
      ? `${net.name} 是调试器与主控交换数据的 SWD 双向线，连接 ${endpointNames(index, [header, debug])}。`
      : `${net.name} 是 SWD 调试时钟线，连接 ${endpointNames(index, [header, debug])}。调试器提供时钟来同步通信。`,
    beginner: debugData
      ? `给板子写入新程序时，接在 ${partRef(index, header)} 的调试工具可以用这条线发送数据，芯片也能用同一条线回答。要能收发，板子得通电，调试线也得接齐。`
      : `接在 ${partRef(index, header)} 的调试工具用这条线打拍子。就像按拍子齐步走，芯片靠一连串电脉冲判断什么时候该读数据。`,
    evidence: [trace(index, net, [header, debug])], keyEndpoints: [header, debug],
  };
  const rail = regulatorPins(index,net);
  if (rail.shared && !groundName.test(net.name)) {
    const keyEndpoints = [...rail.outputs,...rail.inputs];
    return {
      engineer: `${netName(net)} 同时连接稳压器输出端 ${endpointNames(index,rail.outputs)} 和输入端 ${endpointNames(index,rail.inputs)}。需核对供电使能及实际电压。`,
      beginner: '这条线同时连到稳压器的输出脚和输入脚。点选两端的器件，核对前一级给哪一级供电。',
      keyEndpoints, evidence:[trace(index,net,keyEndpoints)],
    };
  }
  if (supplyName.test(net.name) || groundName.test(net.name)) {
    const isGround = groundName.test(net.name);
    const keyEndpoints = powerEndpoints(index, net);
    const output = rail.outputs[0];
    const usbPower = neighbor(index, net, 'usb', 'supply');
    const regulatorInput = rail.inputs[0];
    const mcuSupply = neighbor(index, net, 'mcu', 'supply');
    let beginner = '图上把这条线标作供电线。下方列出了它接到的地方，可以顺着这些接点看电从哪里来。';
    if (isGround) {
      beginner = '板子用这条地线作为 0 伏的参照。用万用表量某个点的电压时，黑表笔接地，红表笔碰要测的点。地线也是电流返回电源的通路。';
    } else if (output) {
      beginner = `${partRef(index, output)} 是帮电路稳住电压的零件。它通电并开启后，板上这一段就能从这条线得到电压较稳定的电源。`;
    } else if (usbPower && regulatorInput) {
      beginner = `从 USB 插座 ${partRef(index, usbPower)} 给板子供电时，电沿这条线送到 ${partRef(index, regulatorInput)}，供这个零件稳住电压。`;
    } else if (mcuSupply && /^VBAT$/i.test(mcuSupply.pinName ?? '')) {
      beginner = `这条线连到芯片 ${partRef(index, mcuSupply)} 接备用电源的地方。若接上合适的备用电池，平时用的电源关掉后，电池还能给芯片这个脚供电。`;
    } else if (mcuSupply) {
      beginner = `芯片 ${partRef(index, mcuSupply)} 从这条线取电。如果板子接了电、芯片却没反应，可以先量一量这条线和地线之间的电压。`;
    }
    return {
      engineer: `${net.name} 是${isGround ? '接地参考和电流回流网络' : '电源网络'}，当前有 ${net.endpoints.length} 个端点。${output ? `稳压输出来自 ${pinText(index, output)}。` : ''}`,
      beginner,
      evidence: keyEndpoints.length ? [trace(index, net, keyEndpoints)] : [], keyEndpoints,
    };
  }
  const boot = neighbor(index, net, 'mcu', 'boot');
  if (boot) {
    const path = resistorPaths(index, net).find(candidate => neighbor(index, candidate.remote.net, 'header'));
    const bootHeader = path && neighbor(index, path.remote.net, 'header');
    const keyEndpoints = [boot, ...net.endpoints.filter(endpoint => endpoint !== boot)].slice(0, 6);
    return {
      engineer: `${net.name} 接到 ${pinText(index, boot)} 的启动配置输入。${path && bootHeader ? `此网经 ${partRef(index, path.local)} 引到排针 ${pinText(index, bootHeader)}。` : ''}复位时采样的电平与其他启动脚共同决定启动模式。`,
      beginner: bootHeader
        ? `芯片刚通电或重新启动时，会看这条线和其他启动线的电压是高还是低，再决定从哪里开始运行。这条线经过一颗电阻接到 ${partRef(index, bootHeader)} 这组接线针。`
        : '芯片刚通电或重新启动时，会看这条线的电压是高还是低。这个结果和其他启动线一起决定它从哪里开始运行。',
      evidence: [trace(index, net, keyEndpoints), ...(path && bootHeader ? [trace(index, path.remote.net, [path.remote.endpoint, bootHeader])] : [])], keyEndpoints,
    };
  }
  const highSpeedClock = neighbor(index, net, 'mcu', 'hse');
  const clock = highSpeedClock ?? neighbor(index, net, 'mcu', 'lse');
  const crystal = neighbor(index, net, 'crystal');
  if (clock && crystal) return {
    engineer: `${net.name} 属于外部晶体振荡回路，连接 ${endpointNames(index, [clock, crystal])}。主控启用对应振荡器后，这条连接参与产生时钟。`,
    beginner: highSpeedClock
      ? `这条线把晶体 ${partRef(index, crystal)} 的一个脚接到芯片。晶体电路接齐并开启后，它能像节拍器那样提供规律的节拍，芯片可以用来安排操作的时间。`
      : `这条线把晶体 ${partRef(index, crystal)} 的一个脚接到芯片。晶体电路接齐并开启后，芯片可以像电子表一样，通过数晶体的振动次数来计时。`,
    evidence: [trace(index, net, [clock, crystal])], keyEndpoints: [clock, crystal],
  };
  const usbCC = neighbor(index, net, 'usb', 'cc');
  const usbPositive = neighbor(index, net, 'usb', 'dp');
  const usbData = usbPositive ?? neighbor(index, net, 'usb', 'dm');
  const usb = usbCC ?? usbData;
  if (usb) {
    const controller = usbCC ? undefined : neighbor(index, net, 'mcu', usbPositive ? 'dp' : 'dm');
    const keyEndpoints = [usb, ...net.endpoints.filter(endpoint => endpoint !== usb)].slice(0, 6);
    return {
      engineer: `${net.name} 连到 USB 接口的${usbCC ? '配置通道' : '差分数据脚'} ${pinText(index, usb)}${controller ? ` 与主控 ${pinText(index, controller)}` : ''}。`,
      beginner: usbCC
        ? '插入 USB-C 线时，两边的设备可以用这条线判断有没有接上。能不能识别，还要看两边的线路接法。'
        : controller
          ? `这根数据线叫 ${usbPositive ? 'D+' : 'D−'}，从 USB 插口通到芯片。要让电脑和板子传数据，还得接好另一根数据线，并在板子的程序里打开 USB 功能。`
          : '这是 USB 插口上的一根数据线。看下面的接点，可以确认图上它连到了哪里。',
      evidence: [trace(index, net, keyEndpoints)], keyEndpoints,
    };
  }
  const gpio = neighbor(index, net, 'mcu', 'gpio');
  const indicator = gpio && resistorPaths(index, net).find(path => {
    const resistor = index.components.get(path.local.componentId);
    return resistor && ledPath(index, resistor)?.gpio?.net.id === net.id;
  });
  const led = indicator && neighbor(index, indicator.remote.net, 'led');
  const keyEndpoints = [...new Set([...(gpio ? [gpio] : []), ...(header ? [header] : []), ...net.endpoints])].slice(0, 6);
  if (gpio && indicator && led) return {
    engineer: `${net.name} 将主控 ${pinText(index, gpio)} 经 ${partRef(index, indicator.local)} 接到 ${partRef(index, led)} 指示灯。${header ? `该网也引出到 ${pinText(index, header)}。` : ''}点亮逻辑取决于固件。`,
    beginner: `这条线把芯片接到小灯 ${partRef(index, led)} 的电路里。小灯电路接齐后，芯片可以通过这条线开关小灯，什么时候亮由程序决定。`,
    evidence: [trace(index, net, keyEndpoints), trace(index, indicator.remote.net, [indicator.remote.endpoint, led])], keyEndpoints,
  };
  let beginner: string;
  if (gpio && header) {
    const serial = /(?:^|\/)USART\d+_(TX|RX)$/i.exec(net.name)?.[1].toUpperCase();
    if (serial) {
      const direction = serial === 'TX' ? '发送' : '接收';
      beginner = `这条线接到 ${partRef(index, header)} 这组接线针。图上标明它用来${direction}数据，板上的程序设好这个功能后才能用。`;
    } else {
      beginner = `这条线把芯片的一个脚接到 ${partRef(index, header)} 这组接线针。外面要接按钮或其他零件时，可以从这里找到这个接点。怎么用还要看板上的程序。`;
    }
  } else if (keyEndpoints.length) {
    const shown = keyEndpoints.slice(0, 3);
    const pins = shown.map(pin => plainPin(index, pin)).join('、');
    const remaining = net.endpoints.length - shown.length;
    beginner = net.endpoints.length === 1
      ? `${netName(net)} 目前只找到一个接点，连在${pins}。可以在原图查找这个网名，核对另一端接在哪里。`
      : `${pins} 都连在 ${netName(net)} 这条线上。${remaining ? '这条线上还有 ' + remaining + ' 个接点。' : ''}`;
    if (header && net.endpoints.length > 1) beginner += '要从 ' + partRef(index, header) + ' 接外部设备，可以按这个脚号对线。';
  } else {
    beginner = netName(net) + ' 在这份网表里没有引脚记录。可以在原图查找这个网名，核对它连到了哪里。';
  }
  return {
    engineer: gpio && header
      ? `此网将主控 GPIO ${pinText(index, gpio)} 引到 ${pinText(index, header)}。程序赋予的用途仍待固件确认。`
      : `当前网表记录 ${net.endpoints.length} 个端点。${gpio ? `此网接到主控 GPIO ${pinText(index, gpio)}，用途仍待固件确认。` : '具体信号用途待确认。'}`,
    beginner,
    evidence: keyEndpoints.length ? [trace(index, net, keyEndpoints)] : [], keyEndpoints,
  };
}
