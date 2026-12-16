import type { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { instrument } from './instrumentation';
import { sensePath } from './current-sense';
import { busPullup, clockOrDataTermination, connections, explainComponent, groundName, kind, ledPath, outputPin, regulatorPins, resetInput, reviewConnections, supplyName, type Explanation } from './explanations';
import { parallelPort } from './parallel-port';
import { inspectPullups } from './i2c-review';
import { calculateFor } from './calculations';
import { handbookFor } from './handbook';
import { shuntConnections } from './passive-evidence';
import { arrayCircuit, arrayObservations } from './resistor-arrays';
import { mountingRule, type MountingRole, type MountingRule } from './mounting';

export type AssemblyRole = MountingRole | 'parallel-port' | 'indicator' | 'resistor-array' | 'reset-button' | 'pullup' | 'bus-pullup' | 'termination' | 'decoupling' | 'timing' | 'fuse' | 'protection' | 'unknown';
export interface AssemblyPlan {
  role: AssemblyRole;
  key: string;
  signature: string;
  wiring: string;
  feature: string;
  parts: { id: string; ref: string }[];
  branch?: { labels: string[]; junction?: string };
  evidence: string[];
  loss: string;
  short?: string;
  verify: string;
  designIssue?: string;
  omissionReview?: string;
  busReview?: 'conflict' | 'mux';
  excluded?: string;
  advice?: string;
  keepPort?: string;
  summary?: MountingRule['summary'];
}
export interface AssemblyIntent {
  goal: 'undecided' | 'keep' | 'omit' | 'review';
  noDebug: boolean;
  noAcceptance: boolean;
  externalPullup?: true;
  busMeasured?: true;
  portIndependent?: true;
  portAccessible?: true;
}
export interface SavedAssembly extends AssemblyIntent {
  key: string;
  signature: string;
  wiring?: string;
  partId: string;
}
export interface AssemblyVerdict { status: '应保留' | '建议保留' | '省装候选' | '待确认'; reason: string }

export function readIntent(value?: Partial<AssemblyIntent> | null): AssemblyIntent {
  const goal = value?.goal === 'keep' || value?.goal === 'omit' || value?.goal === 'review' ? value.goal : 'undecided';
  return { goal, noDebug: goal === 'omit' && value?.noDebug === true, noAcceptance: goal === 'omit' && value?.noAcceptance === true,
    ...(goal === 'omit' && value?.externalPullup === true ? {externalPullup: true} : {}),
    ...(goal === 'omit' && value?.portIndependent === true ? {portIndependent:true} : {}),
    ...(goal === 'omit' && value?.portAccessible === true ? {portAccessible:true} : {}),
    ...(goal === 'omit' && value?.busMeasured === true ? {busMeasured: true} : {}) };
}

const netName = (net: Net) => net.name || net.id;
function pinLabel(index: CircuitIndex, p: Endpoint) {
  return (index.components.get(p.componentId)?.ref ?? p.componentId) + '.' + p.pin +
    (p.pinName && p.pinName !== p.pin ? ' (' + p.pinName + ')' : '');
}
function link(index: CircuitIndex, net: Net, pins: Endpoint[]) {
  return netName(net) + '　' + pins.map(p => pinLabel(index, p)).join(' ↔ ');
}

export function assemblyPlan(index: CircuitIndex, part: Component, explanation?: Explanation): AssemblyPlan {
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
    const proof = parts.map(c => [c.id, c.ref, c.sheetId, c.value, c.model, c.description, c.partNumber, c.excluded, c.resistorSections, connections(index, c)
      .map(p => JSON.stringify([p.net.id, p.net.name, p.net.scope, p.endpoint.pin, p.endpoint.pinName])).sort()]);
    const signals = new Set(parts.flatMap(c => index.netsFor(c.id)).filter(n => !groundName.test(n.name) && !supplyName.test(n.name)));
    const wiring = JSON.stringify([...signals].map(n => JSON.stringify([n.id, n.name, n.scope, n.endpoints.map(p => {
      const peer=index.components.get(p.componentId);
      return JSON.stringify([p.componentId,p.pin,p.pinName,peer?.ref,peer?.model,peer?.value,peer?.partNumber,peer?.excluded,peer?.resistorSections]);
    }).sort()])).sort());
    return { role, key: JSON.stringify([role, ...parts.map(c => c.id)]), signature: JSON.stringify([proof, feature, [...evidence].sort()]),
      wiring, feature, parts: parts.map(c => ({ id: c.id, ref: c.ref })), evidence, loss, verify, short, branch,
      ...(parts.some(c=>c.excluded) ? {excluded:parts.filter(c=>c.excluded).map(c=>c.ref).join('、')+' 已标为不装配或不进 BOM。请先确认图纸版本及实际装配状态。'} : {}) };
  };
  const sense=sensePath(index,part);
  if(sense){
    const s=sense.reading;
    const plan=finish('functional',[part],s.feature,s.evidence,s.loss,s.verify,
      sense.r===part?'短接将旁路采样电阻，原来的电流换算失效。':undefined);
    plan.advice=s.loss;
    return plan;
  }
  const measurement=instrument(index,part,pins);
  if(measurement){
    const {feature,evidence,loss,verify}=measurement;
    const plan=finish('functional',[part],feature,evidence,loss,verify);
    plan.advice=loss;
    return plan;
  }
  const pairOfPorts=parallelPort(index,part);
  if(pairOfPorts){
    const {reading:r,optional,keep,witness}=pairOfPorts;
    const plan=finish(optional===part?'parallel-port':'functional',[part],r.feature,r.evidence,r.loss,r.verify);
    plan.wiring=JSON.stringify([plan.wiring,witness]);
    if(optional===part)plan.keepPort=keep.ref;
    else plan.advice=r.loss;
    return plan;
  }
  const array = arrayCircuit(index, part);
  if (array) {
    const facts = arrayObservations(index, array);
    const plan = finish(array.lamp ? 'indicator' : 'resistor-array', [part], facts.feature, facts.evidence, facts.loss, facts.verify);
    if (array.lamp) {
      const lamp = array.lamp;
      plan.branch = {labels: [netName(lamp.rail), array.pack.ref + ' (' + lamp.sections.map(s => s.name).join('、') + ')', part.ref, netName(lamp.outer.net)], junction: lamp.junction.net.id};
      plan.short = '短接 ' + part.ref + ' 的两个焊盘会把原本由灯连接的两端直接相连，限流通路仍在。应将放弃的灯位留空。';
      if (lamp.mode === 'shared') plan.omissionReview = facts.verify;
    }
    return plan;
  }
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
    if(lamp.feed){
      const {jumper,rail,peer,entry}=lamp.feed;
      plan.evidence.unshift(link(index,rail.net,[rail.endpoint]),link(index,entry.net,[peer,entry.endpoint]));
      plan.verify='先核对 '+jumper.ref+' 是否连通。焊桥留在板上，只核算灯和限流电阻。'+plan.verify;
      plan.branch={labels:[netName(rail.net),jumper.ref,...(lamp.selfOuter===entry?[lamp.resistor.ref,lamp.led.ref]:[lamp.led.ref,lamp.resistor.ref]),netName(lamp.ground!.net)],junction:lamp.junction.net.id};
      plan.wiring=JSON.stringify([plan.wiring,jumper.id,jumper.model,jumper.ref,rail.net.id,rail.net.name,rail.endpoint.pin]);
    }
    const issue=handbookFor(index,{part}).notes.find(n=>n.conflict);
    if (issue) plan.designIssue=issue.ref+' · '+issue.text+'（手册第 '+issue.page+' 页）';
    if (lamp.gpio && control) {
      const others = lamp.gpio.net.endpoints.filter(p => p !== control && p.componentId !== lamp.resistor.id && p.componentId !== lamp.led.id);
      if (others.length) {
        const peers = others.map(p => pinLabel(index, p)).join('、');
        plan.verify += ' 同一根控制线还接到 ' + peers + '，需核对外接用途。';
        if (others.some(p => {
          const c = index.components.get(p.componentId);
          return !c || kind(c) !== 'header' && !/^TP\d/i.test(c.ref);
        })) plan.omissionReview = '控制线同时接到 ' + peers + '。先确认这条支路是否还给其他电路提供电流或设定电平。';
      }
    }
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
  const reading = explanation ?? explainComponent(index,part);
  if (reading.branchReading && reading.feature && reading.loss && reading.verify) {
    const plan=finish('functional',[part],reading.feature,reading.evidence,reading.loss,reading.verify);
    plan.advice=reading.loss;
    return plan;
  }
  const classify = (): AssemblyPlan | undefined => {
    const rule = mountingRule(index, part, reading, pins);
    if (!rule) return;
    const plan = finish(rule.role, [part], rule.feature, rule.evidence, rule.loss, rule.verify, rule.short);
    return {...plan, advice:rule.advice, summary:rule.summary};
  };
  if (pins.length === 2 && pins[0].net.id !== pins[1].net.id) {
    if (type === 'fuse') return finish('fuse', [part], '保留 ' + netName(pins[0].net) + ' 与 ' + netName(pins[1].net) + ' 之间的过流保护通路',
      ownLinks(), '焊盘留空会切断经过 ' + part.ref + ' 的这条通路。其他并行供电情况需要另行核对。',
      '确认下游负载、替代供电和保护要求。', '用导线跨接会失去这颗保险器提供的过流保护。',
      { labels: [netName(pins[0].net), part.ref, netName(pins[1].net)] });
    const ground = pins.find(p => groundName.test(p.net.name));
    const signal = pins.find(p => !groundName.test(p.net.name));
    if (type === 'capacitor' && ground && signal && supplyName.test(signal.net.name)) {
      const supplyPin = signal.net.endpoints.find(p => /^(?:V\+|VCC|VDD|VDDA|AVDD|DVDD)(?:[@_]\d+)?$/i.test(p.pinName ?? '') &&
        /^(?:U|IC)\d/i.test(index.components.get(p.componentId)?.ref ?? ''));
      if (supplyPin && !regulatorPins(index,signal.net).shared) return finish('decoupling', [part], netName(signal.net) + ' 上的供电旁路',
        [link(index, signal.net, [signal.endpoint, supplyPin]), link(index, ground.net, [ground.endpoint])],
        '留空后芯片仍与电源相连，但这里少了一颗能缓解电压波动的电容。',
        '核对芯片手册规定的容值和布局。在实际负载下测量芯片供电脚的电压，再决定能否减少去耦。', '短接焊盘会把电源直接连到地。');
    }
    if (type === 'tvs' && signal && ground) return finish('protection', [part], '保留 ' + netName(signal.net) + ' 的瞬态电压保护',
      ownLinks(), '这颗保护管并在信号线与地之间。留空通常不会切断信号线，但会少一道应对插拔或静电冲击的保护。',
      '核对接口暴露方式、所需抗扰等级、替代保护及样机测试结果。', '短接焊盘会把这条线直接接地。');
    if (type === 'resistor') {
      const end = clockOrDataTermination(index, part, pins);
      if (end) return finish('termination', [part], end.line + ' 差分线的终端匹配',
        [link(index, end.positive.net, [end.positive.endpoint, end.plus]), link(index, end.negative.net, [end.negative.endpoint, end.minus])],
        '留空就少了横跨这两根线的终端电阻。电缆末端没有等效终端时，信号反射可能导致通信不稳。',
        '查明本板在电缆的哪个位置、两端各装了哪些终端，再核对阻值与波形。',
        '短接会把差分的两根线直接连在一起，无法正常传递压差。');
      const pull = busPullup(index, part, pins);
      if (pull) {
        const evidence = [link(index, pull.signal.net, [pull.signal.endpoint, pull.input]),
          link(index, pull.far.net, [pull.far.endpoint, ...(pull.bridgePin ? [pull.bridgePin] : [])])];
        if (pull.supply) evidence.push(link(index, pull.rail, [pull.supply.endpoint]));
        const scan=inspectPullups(index,pull.signal.net);
        const plan=finish('bus-pullup', [part], netName(pull.signal.net) + ' 通过 ' + part.ref + ' 回到 ' + netName(pull.rail),
          evidence, (pull.jumper ? '在 ' + pull.jumper.ref + ' 对应焊盘连通时，' : '') + '留空这颗电阻会去掉本板给这根线提供的上拉，其他线仍要单独检查。',
          '确认整机在同一条线上有接到相同电压的替代上拉，并在不装本电阻时以实际速率和负载复测电平、上升时间。', '短接电阻会取消限流，芯片拉低这根线时可能产生过大电流。');
        if(scan)plan.wiring=JSON.stringify([plan.wiring,scan.witness]);
        if(scan?.problems.length){
          plan.busReview='conflict';plan.omissionReview=scan.problems.join('');
        }
        else if(scan?.mux){
          plan.busReview='mux';plan.omissionReview='这根线接到复用引脚。先核对固件的开漏配置和其他功能对上拉的要求，暂不列为省装候选。';
        }
        if(scan)plan.wiring=JSON.stringify([plan.wiring,scan.paths.map(({part:p,path:q})=>[p.id,q.rail.id,q.rail.name,q.jumper?.id,q.supply?.endpoint.pin,q.bridgePin?.pin]).sort()]);
        return plan;
      }
      const shunt = shuntConnections(index, part);
      if (shunt?.kind === 'differential-to-ground') return finish('single-shunt', [part], part.ref + ' 接在 ' + netName(shunt.signal.net) + ' 和地之间',
        [link(index, shunt.signal.net, [shunt.signal.endpoint, shunt.chipSignal]), link(index, shunt.ground.net, [shunt.ground.endpoint]),
          link(index, shunt.other.net, [shunt.other.endpoint])],
        '留空会去掉这一侧的对地负载。另一根线 ' + netName(shunt.other.net) + ' 没连到这颗电阻。',
        '核对它是单边偏置，还是本应跨在两根线之间的终端电阻。确认电缆两端的接法后再定装配。', '短接会把这一根差分信号线直接接地。');
      const a = netName(pins[0].net), b = netName(pins[1].net);
      const identified = classify();
      if (identified) return identified;
      if (reading.feature && reading.loss && reading.verify) return finish('unknown',[part],reading.feature,reading.evidence,reading.loss,reading.verify,
        '短接会绕过 ' + part.ref + '，将 ' + a + ' 和 ' + b + ' 直接相连。',{labels:[a,part.ref,b]});
      const review = reviewConnections(index, part, pins);
      return finish('unknown', [part], part.ref + ' 的装配用途', ownLinks(), review.loss, review.check,
        '跨接焊盘会把 ' + a + ' 与 ' + b + ' 直接相连，绕过 ' + part.ref + '。', { labels: [a, part.ref, b] });
    }
  }
  const identified = classify();
  if (identified) return identified;
  if (reading.feature && reading.loss && reading.verify)
    return finish('unknown', [part], reading.feature, reading.evidence, reading.loss, reading.verify);
  const review = reviewConnections(index, part, pins);
  return finish('unknown', [part], part.ref + ' 的装配用途', ownLinks(), review.loss || review.connected, review.check);
}

export function reviewOnly(plan: AssemblyPlan) {
  return !!plan.excluded || plan.role === 'unknown' || plan.role === 'test-point' || plan.role === 'solder-link' || plan.role === 'single-shunt';
}

export function assemblyVerdict(plan: AssemblyPlan, incoming?: Partial<AssemblyIntent>): AssemblyVerdict {
  const intent = readIntent(incoming);
  if (plan.excluded) return {status:'待确认',reason:plan.excluded};
  if (reviewOnly(plan)) return { status: '待确认', reason: plan.verify };
  if (plan.designIssue && intent.goal !== 'omit') return {status:'待确认',reason:plan.designIssue};
  if (intent.goal === 'undecided' && plan.advice) return {status:'建议保留',reason:plan.advice};
  if (intent.goal === 'undecided' || intent.goal === 'review') return { status: '待确认', reason: '先选这次装板是否需要「' + plan.feature + '」。' };
  const refs = plan.parts.map(p => p.ref).join('、');
  if (intent.goal === 'keep') return { status: '应保留', reason: '你要保留这项功能。按当前接线，应装上 ' + refs + '。' };
  if (plan.omissionReview) return {status:'待确认', reason:plan.omissionReview};
  if (!canOmit(plan)) return { status: '待确认', reason: plan.loss + plan.verify };
  if (plan.role === 'bus-pullup') {
    return intent.externalPullup && intent.busMeasured
      ? { status: '省装候选', reason: '整机已有同电压的上拉，且不装 ' + refs + ' 时该线的实测电平和上升时间都合格。' }
      : { status: '待确认', reason: '确认替代上拉和不焊本电阻时的实测结果后，再决定是否省装。' };
  }
  if (plan.role==='parallel-port') {
    if (!intent.portAccessible||!intent.portIndependent) return {status:'待确认',reason:plan.verify};
    if (intent.noDebug&&intent.noAcceptance)return {status:'省装候选',reason:'只省 '+refs+'，保留 '+plan.keepPort+' 和总线设备。核对上拉，装板后复测供电和通信。'};
  }
  if (!intent.noDebug || !intent.noAcceptance) {
    const missing = [!intent.noDebug && '调试', !intent.noAcceptance && '生产验收'].filter(Boolean).join('和');
    return { status: '待确认', reason: '已接受失去这项产品功能，还需确认' + missing + '是否依赖它。' };
  }
  return { status: '省装候选', reason: '产品、调试和生产验收都用不到这项功能，可将 ' + refs +
    (plan.parts.length > 1 ? ' 一起列为省装候选。' : ' 列为省装候选。') };
}

export function savedAssembly(plan: AssemblyPlan, partId: string, intent: Partial<AssemblyIntent>): SavedAssembly | undefined {
  const normalized = readIntent(intent);
  if (normalized.goal === 'undecided' || reviewOnly(plan) !== (normalized.goal === 'review') || !plan.parts.some(p => p.id === partId)) return;
  if (plan.role!=='parallel-port') { delete normalized.portIndependent; delete normalized.portAccessible; }
  if (!canOmit(plan)) { normalized.noDebug = false; normalized.noAcceptance = false; }
  if (plan.role === 'bus-pullup') { normalized.noDebug = false; normalized.noAcceptance = false; }
  else { delete normalized.externalPullup; delete normalized.busMeasured; }
  return { key: plan.key, signature: plan.signature, wiring:plan.wiring, partId, ...normalized };
}

export function canOmit(plan: AssemblyPlan): boolean {
  return !plan.excluded && !plan.omissionReview && (plan.role === 'indicator' || plan.role === 'reset-button' || plan.role === 'bus-pullup' || plan.role === 'parallel-port' && !!plan.keepPort);
}

export function validAssembly(plan: AssemblyPlan, candidate: unknown): SavedAssembly | undefined {
  if (!candidate || typeof candidate !== 'object') return;
  const item = candidate as Partial<SavedAssembly>;
  if (item.key === plan.key && item.signature === plan.signature && item.wiring === plan.wiring && typeof item.partId === 'string') {
    return savedAssembly(plan, item.partId, item);
  }
}
