import type { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { connections, groundName, kind, ledPath, outputPin, resetInput, reviewConnections, supplyName } from './explanations';
import { calculateFor } from './calculations';
import { handbookFor } from './handbook';

export type AssemblyRole = 'indicator' | 'reset-button' | 'pullup' | 'timing' | 'fuse' | 'protection' | 'unknown';
export interface AssemblyPlan {
  role: AssemblyRole;
  key: string;
  signature: string;
  feature: string;
  parts: { id: string; ref: string }[];
  branch?: { labels: string[]; junction?: string };
  evidence: string[];
  loss: string;
  short?: string;
  verify: string;
  designIssue?: string;
}
export interface AssemblyIntent {
  goal: 'undecided' | 'keep' | 'omit' | 'review';
  noDebug: boolean;
  noAcceptance: boolean;
}
export interface SavedAssembly extends AssemblyIntent {
  key: string;
  signature: string;
  partId: string;
}
export interface AssemblyVerdict { status: '应保留' | '省装候选' | '待确认'; reason: string }

export function readIntent(value?: Partial<AssemblyIntent> | null): AssemblyIntent {
  const goal = value?.goal === 'keep' || value?.goal === 'omit' || value?.goal === 'review' ? value.goal : 'undecided';
  return { goal, noDebug: goal === 'omit' && value?.noDebug === true, noAcceptance: goal === 'omit' && value?.noAcceptance === true };
}

const netName = (net: Net) => net.name || net.id;
function pinLabel(index: CircuitIndex, p: Endpoint) {
  return (index.components.get(p.componentId)?.ref ?? p.componentId) + '.' + p.pin +
    (p.pinName && p.pinName !== p.pin ? ' (' + p.pinName + ')' : '');
}
function link(index: CircuitIndex, net: Net, pins: Endpoint[]) {
  return netName(net) + '　' + pins.map(p => pinLabel(index, p)).join(' ↔ ');
}

export function assemblyPlan(index: CircuitIndex, part: Component): AssemblyPlan {
  const pins = connections(index, part);
  function ownLinks() {
    return pins.map(p => {
      const shown = [p.endpoint];
      for (const other of p.net.endpoints) {
        if (other.componentId !== part.id) shown.push(other);
        if (shown.length === 3) break;
      }
      return link(index, p.net, shown);
    });
  }
  const finish = (role: AssemblyRole, parts: Component[], feature: string, evidence: string[], loss: string, verify: string,
    short?: string, branch?: AssemblyPlan['branch']): AssemblyPlan => {
    // Electrical IDs, pin names and roles bind a saved choice to the actual branch even when display names match.
    const proof = parts.map(c => [c.id, c.ref, c.sheetId, c.value, c.model, c.description, connections(index, c)
      .map(p => JSON.stringify([p.net.id, p.net.name, p.net.scope, p.endpoint.pin, p.endpoint.pinName])).sort()]);
    return { role, key: JSON.stringify([role, ...parts.map(c => c.id)]), signature: JSON.stringify([proof, feature, [...evidence].sort()]),
      feature, parts: parts.map(c => ({ id: c.id, ref: c.ref })), evidence, loss, verify, short, branch };
  };
  const pair = ledPath(index, part);
  // Derive the same proof when either series part is selected.
  const lamp = pair && ledPath(index, pair.resistor);
  if (lamp) {
    const control = lamp.gpio && outputPin(index, lamp.gpio.net);
    const rOuter = lamp.selfOuter, lOuter = lamp.ledOuter;
    const rPeers = [rOuter.endpoint], lPeers = [lOuter.endpoint];
    if (control) (rOuter.net.id === lamp.gpio?.net.id ? rPeers : lPeers).push(control);
    const feature = lamp.gpio ? lamp.gpio.net.name + ' 的状态指示灯 ' + lamp.led.ref :
      netName(lamp.power!.net) + ' 的电源指示灯 ' + lamp.led.ref;
    const plan=finish('indicator', [lamp.resistor, lamp.led], feature, [link(index, rOuter.net, rPeers),
      link(index, lamp.junction.net, [lamp.junction.endpoint, lamp.partnerPin]), link(index, lOuter.net, lPeers)],
      '空着 ' + lamp.resistor.ref + ' 的焊盘，这条串联支路就断了，' + lamp.led.ref + ' 不会亮。省掉整组会失去这盏灯的指示。',
      '确认调试和生产验收是否用这盏灯观察运行状态。',
      '用导线跨接 ' + lamp.resistor.ref + ' 会绕过限流电阻，可能损坏灯或驱动脚。',
      { labels: [netName(rOuter.net), lamp.resistor.ref, lamp.led.ref, netName(lOuter.net)], junction: lamp.junction.net.id });
    const issue=handbookFor(index,{part}).notes.find(n=>n.conflict);
    if (issue) plan.designIssue=issue.ref+' · '+issue.text+'（手册第 '+issue.page+' 页）';
    return plan;
  }
  const type = kind(part);
  const reset = pins.find(p => !groundName.test(p.net.name) && !supplyName.test(p.net.name) && p.net.endpoints.some(e => {
    const c = index.components.get(e.componentId);
    return c && resetInput(c, e);
  }));
  if (reset && (type === 'resistor' || type === 'capacitor' || type === 'switch')) {
    const rc = calculateFor(index, { net: reset.net });
    const resetPin = reset.net.endpoints.find(e => {
      const c = index.components.get(e.componentId);
      return c && resetInput(c, e);
    })!;
    const evidence = pins.map(p => link(index, p.net, p.net.id === reset.net.id ? [p.endpoint, resetPin] : [p.endpoint]));
    if (rc?.type === 'rc') {
      if (type === 'resistor' && pins.some(p => supplyName.test(p.net.name))) {
        const supply = pins.find(p => supplyName.test(p.net.name))!;
        return finish('pullup', [part], '经 ' + part.ref + ' 将 ' + netName(reset.net) + ' 拉回高电平', evidence,
          '不焊 ' + part.ref + '，从 ' + netName(supply.net) + ' 经这颗电阻给复位线充电的通路会断开。芯片能否正常启动，还取决于是否有其他上拉。',
          '查芯片手册的内部上拉和复位要求，确认替代通路，并在试板上验证上电和按键复位。',
          '短接电阻后，若按键将复位线接地，电源可能被直接接到地。');
      }
      if (type === 'capacitor' && pins.some(p => groundName.test(p.net.name))) return finish('timing', [part],
        '保留 ' + netName(reset.net) + ' 现有的充电延时和抗干扰能力', evidence,
        '少了这颗电容，复位线可能回升得更快，也更容易受短暂干扰。',
        '核对芯片复位时序，并在试板上测量复位线回升的电压。',
        '用导线跨接这颗电容的焊盘会把复位脚一直连到地。');
      const unique = new Set(pins.map(p => p.net.id));
      if (type === 'switch' && unique.size === 2 && pins.some(p => groundName.test(p.net.name)) &&
        [part.value, part.model, part.description].some(s => /常开|SPST[- ]NO|normally.open/i.test(s ?? ''))) {
        return finish('reset-button', [part], '使用 ' + part.ref + ' 手动复位', evidence,
          '按键焊盘留空后，用户不能再从这里按键重启。复位线上的上拉电阻和电容仍各有作用。',
          '确认调试和生产验收是否需要按键重启。',
          '跨接按键两只电气端会让复位线一直连到地，芯片可能一直处于复位。');
      }
    }
  }
  if (pins.length === 2 && pins[0].net.id !== pins[1].net.id) {
    if (type === 'fuse') return finish('fuse', [part], '保留 ' + netName(pins[0].net) + ' 与 ' + netName(pins[1].net) + ' 之间的过流保护通路',
      ownLinks(), '焊盘留空会切断经过 ' + part.ref + ' 的这条通路。其他并行供电情况需要另行核对。',
      '确认下游负载、替代供电和保护要求。', '用导线跨接会失去这颗保险器提供的过流保护。',
      { labels: [netName(pins[0].net), part.ref, netName(pins[1].net)] });
    const ground = pins.find(p => groundName.test(p.net.name));
    const signal = pins.find(p => !groundName.test(p.net.name));
    if (type === 'tvs' && signal && ground) return finish('protection', [part], '保留 ' + netName(signal.net) + ' 的瞬态电压保护',
      ownLinks(), '这颗保护管并在信号线与地之间。留空通常不会切断信号线，但会少一道应对插拔或静电冲击的保护。',
      '核对接口暴露方式、所需抗扰等级、替代保护及样机测试结果。', '短接焊盘会把这条线直接接地。');
    if (type === 'resistor') {
      const a = netName(pins[0].net), b = netName(pins[1].net);
      const review = reviewConnections(index, part, pins);
      return finish('unknown', [part], part.ref + ' 的装配用途', ownLinks(), review.loss, review.check,
        '跨接焊盘会把 ' + a + ' 与 ' + b + ' 直接相连，绕过 ' + part.ref + '。', { labels: [a, part.ref, b] });
    }
  }
  const review = reviewConnections(index, part, pins);
  return finish('unknown', [part], part.ref + ' 的装配用途', ownLinks(), review.loss || review.connected, review.check);
}

export function assemblyVerdict(plan: AssemblyPlan, incoming?: Partial<AssemblyIntent>): AssemblyVerdict {
  const intent = readIntent(incoming);
  if (plan.role === 'unknown') return { status: '待确认', reason: plan.verify };
  if (intent.goal === 'undecided' || intent.goal === 'review') return { status: '待确认', reason: '先选这次装板是否需要「' + plan.feature + '」。' };
  const refs = plan.parts.map(p => p.ref).join('、');
  if (intent.goal === 'keep' && plan.designIssue) return {status:'待确认',reason:plan.designIssue};
  if (intent.goal === 'keep') return { status: '应保留', reason: '你要保留这项功能。按当前接线，应装上 ' + refs + '。' };
  if (!canOmit(plan)) return { status: '待确认', reason: plan.loss + plan.verify };
  if (!intent.noDebug || !intent.noAcceptance) {
    const missing = [!intent.noDebug && '调试', !intent.noAcceptance && '生产验收'].filter(Boolean).join('和');
    return { status: '待确认', reason: '已接受失去这项产品功能，还需确认' + missing + '是否依赖它。' };
  }
  return { status: '省装候选', reason: '产品、调试和生产验收都用不到这项功能，可将 ' + refs +
    (plan.parts.length > 1 ? ' 一起列为省装候选。' : ' 列为省装候选。') };
}

export function savedAssembly(plan: AssemblyPlan, partId: string, intent: Partial<AssemblyIntent>): SavedAssembly | undefined {
  const normalized = readIntent(intent);
  if (normalized.goal === 'undecided' || (plan.role === 'unknown') !== (normalized.goal === 'review') || !plan.parts.some(p => p.id === partId)) return;
  if (!canOmit(plan)) { normalized.noDebug = false; normalized.noAcceptance = false; }
  return { key: plan.key, signature: plan.signature, partId, ...normalized };
}

export function canOmit(plan: AssemblyPlan): boolean {
  return plan.role === 'indicator' || plan.role === 'reset-button';
}

export function validAssembly(plan: AssemblyPlan, candidate: unknown): SavedAssembly | undefined {
  if (!candidate || typeof candidate !== 'object') return;
  const item = candidate as Partial<SavedAssembly>;
  if (item.key === plan.key && item.signature === plan.signature && typeof item.partId === 'string') {
    return savedAssembly(plan, item.partId, item);
  }
}
