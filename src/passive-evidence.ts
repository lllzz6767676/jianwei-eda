import { type CircuitIndex, type Component, type Endpoint, type Net, record } from './circuit';
import { connections, groundName, kind, supplyName } from './explanations';
import { passiveValue } from './calculations';

type Landmark = { net: Net; endpoint: Endpoint };
interface Shunt {
  kind: 'differential-to-ground' | 'bus-capacitor';
  signal: Landmark;
  ground: Landmark;
  chipSignal: Endpoint;
  other: Landmark;
  capacitancePf?: number;
}

/** Inspect the full graph before choosing which nets and pins to put in the model's excerpt. */
export function shuntConnections(index: CircuitIndex, part: Component): Shunt | undefined {
  const type = kind(part);
  if (type !== 'resistor' && type !== 'capacitor') return;
  const pads = connections(index, part);
  if (pads.length !== 2) return;
  const ground = pads.find(p => groundName.test(p.net.name));
  const signal = pads.find(p => !groundName.test(p.net.name) && !supplyName.test(p.net.name));
  if (!ground || !signal) return;
  const matches: Shunt[] = [];
  for (const pin of signal.net.endpoints) {
    const chip = index.components.get(pin.componentId);
    if (!chip || !/^(?:U|IC)\d/i.test(chip.ref)) continue;
    const name = pin.pinName?.toUpperCase() ?? '';
    const diff = /^(DSCL|DSDA)([+-])$/.exec(name);
    const mates = connections(index, chip).filter(p => {
      if (p.net.id === signal.net.id || p.net.id === ground.net.id) return false;
      if (type === 'resistor') return diff && p.endpoint.pinName?.toUpperCase() === diff[1] + (diff[2] === '+' ? '-' : '+');
      return /^(?:SCL|SDA)$/.test(name) && /^(?:V\+|VDD|VCC|VDDA|AVDD)$/i.test(p.endpoint.pinName ?? '') && supplyName.test(p.net.name);
    });
    if (mates.length === 1) matches.push({kind:type === 'resistor' ? 'differential-to-ground' : 'bus-capacitor',
      signal, ground, chipSignal:pin, other:mates[0],
      ...(type === 'capacitor' && passiveValue(part.value, 'C') !== undefined ? {capacitancePf:passiveValue(part.value, 'C')! * 1e12} : {}) });
  }
  // A shared bus may contain several ICs. Do not guess which one the capacitor belongs to.
  if (matches.length === 1) return matches[0];
}

interface CitedPad { net: string; cite: string; pin: string }
export interface ShuntEvidence {
  kind: Shunt['kind']; target: string; signal: CitedPad; ground: CitedPad; other: CitedPad; chipSignal: string;
  capacitancePf?: number;
}

export function citeShunt(path: Shunt, target: string, ids: Map<Net,string>, pinText: (pin: Endpoint) => string): ShuntEvidence {
  const cite = ({net, endpoint}: Landmark) => ({net:net.name || net.id, cite:ids.get(net) ?? '', pin:pinText(endpoint)});
  return {kind:path.kind, target, signal:cite(path.signal), ground:cite(path.ground), other:cite(path.other), chipSignal:pinText(path.chipSignal),
    ...(path.capacitancePf !== undefined ? {capacitancePf:path.capacitancePf} : {})};
}

export function validShunt(value: unknown, target: unknown, nets: {id:string; line:string}[]): value is ShuntEvidence {
  const s = record(value);
  if (!['differential-to-ground', 'bus-capacitor'].includes(String(s.kind)) || s.target !== target || typeof target !== 'string') return false;
  if (s.capacitancePf !== undefined && (s.kind !== 'bus-capacitor' || typeof s.capacitancePf !== 'number' || !Number.isFinite(s.capacitancePf) || s.capacitancePf < 0)) return false;
  const observed = (pad: unknown, extraPin?:unknown) => {
    const {net, cite, pin} = record(pad);
    const row = nets.find(n => n.id === cite)?.line;
    if (!row || typeof net !== 'string' || typeof pin !== 'string') return false;
    const split = row.indexOf(' = ');
    const name = row.slice(0, split);
    if (name !== net && !name.startsWith(net + ' [')) return false;
    const pins = row.slice(split + 3).split(' …')[0].split(', ');
    return pins.includes(pin) && (extraPin === undefined || typeof extraPin === 'string' && pins.includes(extraPin));
  };
  const [signal, ground, other] = [s.signal,s.ground,s.other].map(record);
  if (typeof s.chipSignal !== 'string' || typeof ground.net !== 'string' || !groundName.test(ground.net) ||
      new Set([signal.cite, ground.cite, other.cite]).size !== 3 ||
      ![signal,ground].every(p => typeof p.pin === 'string' && p.pin.startsWith(target + '.'))) return false;
  return observed(s.signal, s.chipSignal) && observed(s.ground) && observed(s.other);
}

export function shuntAnchor(s: ShuntEvidence) {
  return [s.signal, s.ground, s.other].map(p => p.pin + ' → ' + p.net + ' [' + p.cite + ']').join('，') +
    '；' + s.chipSignal + ' → ' + s.signal.net + ' [' + s.signal.cite + ']';
}

export function shuntConclusion(s: ShuntEvidence) {
  const path = s.signal.pin + ' 接 ' + s.signal.net + '，' + s.ground.pin + ' 接 ' + s.ground.net + '。';
  return path + (s.kind === 'differential-to-ground'
    ? s.target + ' 给一根线提供对地负载。另一根差分线在 ' + s.other.pin + '（' + s.other.net + '）。若本板需要跨线终端，必须核对是否另有合适端接，或将跨线电阻的两端分别接到这对线上。'
    : s.target + ' 增加了 ' + s.signal.net + ' 的对地电容，可能拖慢信号上升。要给 ' + s.other.pin + ' 供电去耦，应跨接 ' + s.other.net + ' 和 ' + s.ground.net + '，再核对容值和波形。');
}

export function shuntIssues(s: ShuntEvidence, answer: string) {
  const saysTermination = /终端|端接|匹配/.test(answer);
  const clauses = answer.split(/[。；;！？!?\n]/);
  const pairedDistinction = clauses.some(line => {
    if (/(?:如果|假如|一旦|若).{0,15}(?:省|不装|不焊|移除|去掉|拆除)/.test(line)) return false;
    const distinction = /(?:并非|不是|不再|不能作为|不能提供|不能形成|不构成|无法|缺少|未跨|没有跨|恢复|应改|接回|改回|需改|重接|应.{0,3}跨|另.{0,3}设|重新).{0,48}(?:终端|端接|匹配|差分|跨接|DSCL|DSDA)/i;
    const distinctBias = /(?:对地偏置|单边偏置|偏置支路|单边下拉).{0,55}(?:跨线|跨接).{0,12}(?:电阻\s*R\d+|另一颗电阻)/i;
    return distinction.test(line) || distinctBias.test(line);
  });
  if (s.kind === 'differential-to-ground' && saysTermination && !pairedDistinction) {
    return ['这颗电阻的另一端是地。请区分单线对地的偏置与横跨差分对的终端，并在本题要求的端接条件下重新检查。'];
  }
  if (s.kind === 'bus-capacitor' && /去耦|旁路/.test(answer) &&
    !/时钟|信号线|总线负载|负载电容|上升时间|边沿|时序|容性负载/.test(answer)) {
    return ['电容接在总线引脚和地之间。请按本次实际电气连接检查它能否给芯片的电源旁路。'];
  }
  if (s.kind === 'bus-capacitor' && (s.capacitancePf ?? 0) > 550 && clauses.some(line =>
    /建议保留|建议照装|正常焊接即可|直接焊上|可直接装|应按原图装/.test(line) &&
    !/不建议|若|如果|经实测|确认.{0,8}合格|改接后|接回.{0,10}(?:供电|电源)/.test(line))) {
    return ['这颗电容单独的标称容量已超过常见 I²C 标准、快速和快速增强模式的总线电容指标。不能用滤波作为直接保留的理由，请核对接线和上升时间。'];
  }
  return [];
}
