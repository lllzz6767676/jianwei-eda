import type { CircuitIndex, Component, Net } from './circuit';
import {sensePath,senseCalc,evaluateSense} from './current-sense';
import {busCalculation, evaluateBus} from './i2c-review';
import { busPullup, connections, groundName, kind, ledPath, resetInput, supplyName } from './explanations';
import { isF103, isNcdLed } from './handbook';

export interface CalcField {
  key: string;
  label: string;
  unit: string;
  value?: number;
  source: string;
}
export interface Calculation {
  internalPullup?: { min:number; typical:number; max:number };
  type: 'led' | 'rc' | 'i2c' | 'sense';
  family?: '219' | '226';
  bus?: {blocked?:boolean;keys:string[];ref:string;omit?:string;cap:number};
  title: string;
  branch: string;
  assumption: string;
  fields: CalcField[];
}

export const stripPackage=(s:string)=>s.trim().replace(/\s+(?:01005|0201|0402|0603|0805|1206|1210|1812|2010|2512)$/,'');
/** Accept explicit engineering units and common embedded decimal notation. */
export function passiveValue(text: string | undefined, type: 'R' | 'C'): number | undefined {
  if (!text) return;
  const bare=stripPackage(text);
  // A separated numeric field is never an embedded decimal digit.
  if(/\s+\d/.test(bare))return;
  const normalized = bare.replace(/\s+/g, '').replace(/[µμ]/g, 'u');
  const suffix = type === 'R' ? /(?:ohms?|[ΩΩ])$/i : /F$/i;
  const value = (type === 'C' ? normalized.replace(/N(?=F$)/i,'n') : normalized).replace(suffix, '');
  const scale: Record<string, number> = type === 'R'
    ? { R: 1, r: 1, k: 1e3, K: 1e3, M: 1e6, m: 1e-3 } : { p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3 };
  const match = /^(\d+(?:\.\d+)?|\.\d+)([a-zA-Z]?)(\d*)$/.exec(value);
  if (!match || (match[2] && !Object.hasOwn(scale, match[2]))) return;
  if (type === 'C' && !match[2] && !suffix.test(normalized)) return;
  if (match[3] && (match[1].includes('.') || !match[2])) return;
  const parsed = Number(match[1] + (match[3] ? '.' + match[3] : '')) * (scale[match[2]] ?? 1);
  if (Number.isFinite(parsed)) return parsed;
}

export function railVoltage(name: string): number | undefined {
  const match = /^(?:V(?:DD|CC|BUS|BAT)[_-])?\+?(\d+(?:\.\d+)?)V(\d*)$/i.exec(name);
  if (!match || (match[1].includes('.') && match[2])) return;
  return Number(match[1] + (match[2] ? '.' + match[2] : ''));
}
const manual = '待确认，可据器件手册或实测填写';
const field = (key: string, label: string, unit: string, source = manual, value?: number): CalcField =>
  ({ key, label, unit, source, value });
function passive(part: Component, type: 'R' | 'C'): CalcField {
  const raw = part.value || part.model;
  const parsed = passiveValue(raw, type);
  return field(type, part.ref + (type === 'R' ? ' 阻值' : ' 电容量'), type === 'R' ? 'Ω' : 'nF',
    '网表 ' + part.ref + ' · ' + (raw || '未注明') + (parsed === undefined ? '，数值待确认' : ''),
    parsed === undefined ? undefined : Number((parsed * (type === 'R' ? 1 : 1e9)).toPrecision(12)));
}
function supply(net: Net): CalcField {
  const nominal = railVoltage(net.name);
  return field('vs', net.name + ' 电压', 'V', nominal === undefined ? manual : '网名标称 ' + net.name + '，可用实测值替换', nominal);
}

function ledCalculation(index: CircuitIndex, part: Component): Calculation | undefined {
  const path = ledPath(index, part);
  if (!path) return;
    const { led, resistor, gpio, power, ground, junction } = path;
  const source = power ? supply(power.net) : field('vs', gpio!.net.name + ' 带载高电平 VOH', 'V');
  const fields = [passive(resistor, 'R'), source, field('vf', led.ref + ' 正向压降 Vf', 'V')];
  if (isNcdLed(led)) fields[2].source = '原厂手册第 1 页：25 ℃、20 mA 时典型 2.0 V。须按本支路实际电流取值。';
  if (!ground) fields.push(field('vol', gpio!.net.name + ' 带载低电平 VOL', 'V'));
  fields.push(field('ledLimit', led.ref + ' 设计允许连续电流（选填）', 'mA'));
  if (gpio) fields.push(field('pinLimit', gpio.net.name + ' 引脚允许' + (ground ? '输出' : '吸收') + '电流（选填）', 'mA'));
  return { type: 'led', title: '指示灯电流复核', branch: [power?.net.name ?? gpio!.net.name,
    resistor.ref + ' 与 ' + led.ref + ' 在 ' + (junction.net.name || junction.net.id) + ' 串联', ground?.net.name ?? gpio!.net.name].join(' → '),
    assumption: (path.feed?'仅在焊桥 '+path.feed.jumper.ref+' 连通时计算，焊桥断开时此支路无电流。':'')+'按灯持续点亮、正向导通估算。压降应取对应工作电流和温度下的值。允许电流请查器件推荐工作条件。', fields };
}

function rcCalculation(index: CircuitIndex, net: Net): Calculation | undefined {
  if (!net.endpoints.some(pin => {
    const part = index.components.get(pin.componentId);
    return part && resetInput(part, pin);
  })) return;
  let r: Component | undefined, c: Component | undefined, rail: Net | undefined, ground: Net | undefined;
  const exposed: string[] = [];
  for (const pin of net.endpoints) {
    const part = index.components.get(pin.componentId);
    if (!part) return;
    if (resetInput(part, pin) || (/^TP\d/i.test(part.ref) && connections(index, part).length === 1)) continue;
    if (kind(part) === 'header') { exposed.push(part.ref + '.' + pin.pin); continue; }
    const pins = connections(index, part);
    const others = [...new Set(pins.filter(p => p.net.id !== net.id).map(p => p.net))];
    if (others.length !== 1) return;
    const other = others[0];
    const k = kind(part);
    if (k === 'switch' && groundName.test(other.name)) continue;
    if (pins.length !== 2) return;
    if (k === 'resistor' && supplyName.test(other.name) && !r) { r = part; rail = other; }
    else if (k === 'capacitor' && groundName.test(other.name) && !c) { c = part; ground = other; }
    else return;
  }
  if (!r || !c || !rail || !ground) return;
  const documented = net.endpoints.some(p=>{const chip=index.components.get(p.componentId);return chip && isF103(chip) && resetInput(chip,p);});
  const sharedSupply=rail.endpoints.some(p=>{const chip=index.components.get(p.componentId);return chip && isF103(chip) &&
    /^VDD(?:_?\d+)?$/i.test(p.pinName??'') && net.endpoints.some(n=>n.componentId===chip.id && resetInput(chip,n));});
  return { type: 'rc', title: '复位支路充电时间复核',
    internalPullup:documented && sharedSupply ? {min:30000,typical:40000,max:50000}:undefined,
    branch: rail.name + ' → ' + r.ref + ' → ' + net.name + ' → ' + c.ref + ' → ' + ground.name,
    assumption: '按按键断开、电容初始电压为 0 V、电源稳定、复位输入为高阻估算。' +
      (exposed.length ? '假定外部接口 ' + exposed.join('、') + ' 悬空或呈高阻。' : '') +
      '内部上拉、漏电、器件公差和芯片内部延时都可能改变实测结果。',
    fields: [passive(r, 'R'), passive(c, 'C'), supply(rail), documented
      ? field('threshold','复位脚保证识别为高电平的电压','V','DS5319 Rev 18 第 66 页表 38 · VIH(NRST) 最小值，实际翻转点会有差异',2)
      : field('threshold', '复位输入释放阈值 Vth', 'V')] };
}

export function calculateFor(index: CircuitIndex, target: { part: Component } | { net: Net }): Calculation | undefined {
  if ('net' in target) return rcCalculation(index, target.net) ?? busCalculation(index,target.net);
  const part = target.part;
  const sense=sensePath(index,part);
  if(sense)return senseCalc(sense,passiveValue);
  const led = ledCalculation(index, part);
  if (led) return led;
  const pull=busPullup(index,part);
  if(pull)return busCalculation(index,pull.signal.net,part);
  const k = kind(part);
  if (k !== 'switch' && k !== 'capacitor' && k !== 'resistor') return;
  for (const net of index.netsFor(part.id)) {
    if (groundName.test(net.name) || supplyName.test(net.name)) continue;
    const result = rcCalculation(index, net);
    if (result) return result;
  }
}

export function evaluateCalculation(plan: Calculation, entries: Record<string, string>): string[] {
  const missing: string[] = [];
  const values: Record<string, number> = {};
  for (const item of plan.fields) {
    const raw = (entries[item.key] ?? (item.value === undefined ? '' : String(item.value))).trim();
    if (!raw) { if (!item.key.endsWith('Limit') && item.key!=='other') missing.push(item.label); continue; }
    const n = Number(raw);
    const allowZero=item.key==='vol'||item.key==='tol';
    if (!Number.isFinite(n) || n < 0 || (n === 0 && !allowZero)) return [item.label + ' 输入无效，请填写' + (allowZero ? '非负' : '正') + '数，单位 ' + item.unit + '。'];
    values[item.key] = n;
  }
  const fmt = (v: number) => Number(v.toPrecision(5)).toString();
  if(plan.type==='sense')return evaluateSense(plan,values).concat(missing.length?['待确认 · '+missing.join('、')]:[]);
  if(plan.type==='i2c')return evaluateBus(plan,values).concat(missing.length?['待确认 · '+missing.join('、')]:[]);
  const { R, C, vs, vf, threshold, vol = 0 } = values;
  const result: string[] = [];
  if (plan.type === 'rc') {
    result.push('时间常数 τ = R × C');
    if (R && C) result.push('τ = ' + fmt(R) + ' Ω × ' + fmt(C) + ' nF = ' + fmt(R * C * 1e-6) + ' ms');
    result.push('到达阈值的时间 t = −τ × ln(1 − Vth / Vs)');
    if (threshold && vs && threshold >= vs) result.push('阈值必须小于供电电压，按当前输入无法到达该阈值。');
    else if (R && C && vs && threshold) result.push('t = −' + fmt(R * C * 1e-6) + ' ms × ln(1 − ' + fmt(threshold) + ' V / ' + fmt(vs) + ' V) = ' + fmt(-R * C * 1e-6 * Math.log1p(-threshold / vs)) + ' ms');
    if (R && C && plan.internalPullup) {
      const pull=plan.internalPullup;
      const tau=(internal:number)=>(R*internal/(R+internal))*C*1e-6;
      result.push('计入芯片弱上拉的近似值 · τ = (R外 ∥ R内) × C。按表 38 的 '+pull.min/1000+'～'+pull.max/1000+
        ' kΩ 估算为 '+fmt(tau(pull.min))+'～'+fmt(tau(pull.max))+' ms，典型 '+fmt(tau(pull.typical))+' ms。该阻值的测试条件是复位脚接地。');
      if (vs && threshold && threshold<vs) result.push('按典型并联阻值，回升到 '+fmt(threshold)+' V 约需 '+
        fmt(-tau(pull.typical)*Math.log1p(-threshold/vs))+' ms。器件内部复位时序还需单独核对。');
    }
  } else {
    const sink = plan.fields.some(f => f.key === 'vol');
    result.push(sink ? 'I = (Vs − Vf − VOL) / R' : 'I = (Vs − Vf) / R');
    if (!missing.length) {
      const current = (vs - vf - vol) / R * 1000;
      if (current <= 0) result.push('按给定电压无法满足所填正向压降，当前简化公式无法估算点亮电流。');
      else {
        result.push('I = (' + fmt(vs) + ' V − ' + fmt(vf) + ' V' + (sink ? ' − ' + fmt(vol) + ' V' : '') + ') / ' + fmt(R) + ' Ω = ' + fmt(current) + ' mA');
        for (const item of plan.fields.filter(f => f.key.endsWith('Limit'))) {
          const limit = values[item.key];
          result.push(item.label.replace('（选填）', '') + (limit === undefined ? '待确认。' : '为 ' + fmt(limit) + ' mA，估算电流' + (current > limit ? '超出' : '未超出') + '该值。'));
        }
      }
    }
  }
  if (missing.length) result.push('待确认 · ' + missing.join('、'));
  return result;
}
