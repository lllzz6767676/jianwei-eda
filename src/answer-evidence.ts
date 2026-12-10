import type { AnalysisContext } from './analysis';
import { passiveValue } from './calculations';
import { CircuitIndex, Component, Endpoint, Net, record } from './circuit';
import { connections, groundName, kind, ledPolarity, outputPin, supplyName } from './explanations';

type BranchTopology = 'supply' | 'gpio-source' | 'gpio-sink' | 'reverse' | 'unknown';
const topologies: BranchTopology[] = ['supply', 'gpio-source', 'gpio-sink', 'reverse', 'unknown'];
const reasons = {
  ambiguous: '发现多条可能的灯支路。请分别核对各器件。',
  shared: '电阻与灯之间还有其他端点或跨页连接。仅凭这一段不能判断为独立串联。',
  incomplete: '电阻或灯的连接不完整，无法证明整条串联支路。',
  polarity: '网表没有给出可核对的一对阳极和阴极。',
  drive: '没有确认两端的供电、地或可用的驱动引脚。',
} as const;
type BranchReason = keyof typeof reasons;

interface BranchPin {
  componentId: string;
  pin: string;
  label: string;
  name: string | null;
}
interface BranchNet {
  id: string;
  citation: string | null;
  name: string;
  scope: string | null;
  endpointCount: number;
}
interface BranchPath {
  resistorOuter: BranchNet;
  junction: BranchNet;
  ledOuter: BranchNet;
  pins: { resistorOuter: BranchPin; resistorJunction: BranchPin; anode: BranchPin; cathode: BranchPin };
  junctionAtAnode: boolean;
}
interface BranchSignal {
  net: BranchNet;
  endpoint: BranchPin;
}
type BranchControl = BranchSignal & { level: 'high' | 'low' };
type BranchData = {
  version: 1;
  topology: BranchTopology;
  reason: BranchReason | null;
  resistor: string;
  led: string;
  path: BranchPath | null;
  control: BranchControl | null;
  outOfBranch: BranchSignal[];
  resistanceOhms: number | null;
  assembly: { resistorUnfitted: 'open' | 'unknown'; omitPair: 'if-unused' | 'review-required'; bypass: 'bypasses-resistor' | 'unknown' };
};
export interface BranchEvidence extends BranchData {
  evidenceId: string;
}
export interface BranchReview {
  status: 'verified' | 'local-review' | 'needs-confirmation';
  evidenceId: string;
  evidence: BranchEvidence;
  assemblyDecision: BranchEvidence['assembly']['omitPair'];
  conclusion: string;
  issues: string[];
}

const key = (pin: Endpoint) => JSON.stringify([pin.componentId, pin.pin]);
const otherPin = (index: CircuitIndex, part: Component, junction: Net) => {
  const ends = connections(index, part);
  if (ends.length !== 2 || new Set(ends.map(end => end.endpoint.pin)).size !== 2 ||
      ends.filter(end => end.net.id === junction.id).length !== 1) return;
  return ends.find(end => end.net.id !== junction.id);
};

function branchIdentity(data: BranchData) {
  // A canonical identity preserves every graph-dependent input without hash collisions or asynchronous UI work.
  function sorted(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sorted);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => [k, sorted(v)]));
    }
    return value;
  }
  return JSON.stringify(sorted(data));
}

function branchPartKind(part: Component) {
  const known = kind(part);
  return known === 'unknown' && [part.model, part.value, part.description].some(text => /light[- ]emitting diode/i.test(text ?? ''))
    ? 'led' : known;
}

export function deriveBranchEvidence(index: CircuitIndex, component: Component, shown: Map<Net, string>,
  displayRef: (part: Component) => string): BranchEvidence | undefined {
  const selected = branchPartKind(component);
  if (selected !== 'resistor' && selected !== 'led') return;
  const opposite = selected === 'resistor' ? 'led' : 'resistor';
  const candidates = index.netsFor(component.id).filter(junction => !groundName.test(junction.name) && !supplyName.test(junction.name))
    .flatMap(junction => junction.endpoints.flatMap(pin => {
      const neighbor = index.components.get(pin.componentId);
      return neighbor && neighbor.id !== component.id && branchPartKind(neighbor) === opposite ? [{ junction, neighbor }] : [];
    }));
  if (!candidates.length) return;
  const { junction, neighbor } = candidates[0];
  const resistor = selected === 'resistor' ? component : neighbor;
  const led = selected === 'led' ? component : neighbor;
  const resistanceOhms = passiveValue(resistor.value ?? resistor.model, 'R') ?? null;
  const data: BranchData = { version: 1, topology: 'unknown', reason: null, resistor: displayRef(resistor), led: displayRef(led),
    path: null, control: null, outOfBranch: [], resistanceOhms,
    assembly: { resistorUnfitted: 'unknown', omitPair: 'review-required', bypass: 'unknown' } };
  const finish = (reason: BranchReason | null) => ({ ...data, reason, evidenceId: branchIdentity({ ...data, reason }) });
  if (candidates.length !== 1) return finish('ambiguous');
  const rJoin = junction.endpoints.find(p => p.componentId === resistor.id);
  const dJoin = junction.endpoints.find(p => p.componentId === led.id);
  if (!rJoin || !dJoin || junction.endpoints.length !== 2 || junction.scope === 'global' || junction.scope === 'cross-page') return finish('shared');
  const rOuter = otherPin(index, resistor, junction);
  const dOuter = otherPin(index, led, junction);
  if (!rOuter || !dOuter || rOuter.net.id === dOuter.net.id) return finish('incomplete');
  const joinPolarity = ledPolarity(dJoin);
  if (!joinPolarity || ledPolarity(dOuter.endpoint) !== (joinPolarity === 'A' ? 'K' : 'A')) return finish('polarity');
  const pin = (endpoint: Endpoint): BranchPin => {
    const owner = index.components.get(endpoint.componentId)!;
    return { componentId: owner.id, pin: endpoint.pin, label: displayRef(owner) + '.' + endpoint.pin, name: endpoint.pinName ?? null };
  };
  const wire = (net: Net): BranchNet => ({ id: net.id, citation: shown.get(net) ?? null, name: net.name || net.id,
    scope: net.scope ?? null, endpointCount: net.endpoints.length });
  data.path = { resistorOuter: wire(rOuter.net), junction: wire(junction), ledOuter: wire(dOuter.net), junctionAtAnode: joinPolarity === 'A',
    pins: { resistorOuter: pin(rOuter.endpoint), resistorJunction: pin(rJoin),
      anode: pin(joinPolarity === 'A' ? dJoin : dOuter.endpoint), cathode: pin(joinPolarity === 'K' ? dJoin : dOuter.endpoint) } };
  data.assembly.resistorUnfitted = 'open';
  data.assembly.bypass = 'bypasses-resistor';
  const outputPins = (net: Net) => {
    const first = outputPin(index, net);
    if (!first) return [];
    const other = outputPin(index, { ...net, endpoints: net.endpoints.filter(p => key(p) !== key(first)) });
    return other ? [first, other] : [first];
  };
  const role = (net: Net) => {
    const ground = groundName.test(net.name);
    const power = !ground && supplyName.test(net.name);
    if (ground || power) return { kind: ground ? 'ground' : 'power' };
    const driver = outputPins(net);
    return driver.length === 1 ? { kind: 'gpio', endpoint: driver[0] } : { kind: 'unknown' };
  };
  const [aWire, kWire] = joinPolarity === 'A' ? [rOuter.net, dOuter.net] : [dOuter.net, rOuter.net];
  const a = role(aWire);
  const k = role(kWire);
  if (a.kind === 'power' && k.kind === 'ground') data.topology = 'supply';
  else if (a.kind === 'gpio' && a.endpoint && k.kind === 'ground') {
    data.topology = 'gpio-source';
    data.control = { net: wire(aWire), endpoint: pin(a.endpoint), level: 'high' };
  } else if (a.kind === 'power' && k.kind === 'gpio' && k.endpoint) {
    data.topology = 'gpio-sink';
    data.control = { net: wire(kWire), endpoint: pin(k.endpoint), level: 'low' };
  } else if ((a.kind === 'ground' && ['power', 'gpio'].includes(k.kind)) || (a.kind === 'gpio' && k.kind === 'power')) {
    data.topology = 'reverse';
  }
  if (data.topology === 'unknown') return finish('drive');
  const uses = [led.model, led.value, led.description, aWire.name, kWire.name, junction.name].join(' ');
  if (data.topology !== 'reverse' && (!data.control || data.control.net.endpointCount === 2) &&
      resistanceOhms !== null && resistanceOhms > 0 &&
      !/红外|紫外|背光|光耦|光反馈|光通信|照明|infrared|ultraviolet|backlight|optocoupl|opto.?isolat|illumination|(?:^|[^a-z])ir[_ -]?(?:tx|led|emit)/i.test(uses)) {
    data.assembly.omitPair = 'if-unused';
  }
  if (data.topology === 'supply') {
    const branchIds = new Set([junction.id, aWire.id, kWire.id]);
    const detachedOutputs = [...index.nets.values()].filter(net => net.endpoints.length === 1);
    for (const net of new Set([...detachedOutputs, ...shown.keys()])) {
      if (branchIds.has(net.id) || !net.name || groundName.test(net.name) || supplyName.test(net.name)) continue;
      const [output] = outputPins(net);
      if (output) data.outOfBranch.push({ net: wire(net), endpoint: pin(output) });
      if (data.outOfBranch.length >= 8) break;
    }
  }
  return finish(null);
}

const displayPin = (pin: BranchPin) => pin.label + (pin.name && pin.name !== pin.pin ? '(' + pin.name + ')' : '');
const displayNet = (net: BranchNet) => (net.citation ? net.citation + ' ' : '') + net.name + (net.scope ? ' [' + net.scope + ']' : '');
const branchSides = (path: BranchPath) => path.junctionAtAnode ? [path.resistorOuter, path.ledOuter] : [path.ledOuter, path.resistorOuter];

export function branchAnchor(evidence: BranchEvidence) {
  const p = evidence.path;
  if (!p) return evidence.reason === 'polarity' ? '此支路未标明完整极性。' : undefined;
  const path = [displayNet(p.resistorOuter), displayPin(p.pins.resistorOuter), displayPin(p.pins.resistorJunction),
    displayNet(p.junction), displayPin(p.junctionAtAnode ? p.pins.anode : p.pins.cathode),
    displayPin(p.junctionAtAnode ? p.pins.cathode : p.pins.anode), displayNet(p.ledOuter)];
  return '按 A 到 K 排列的支路引脚：' + (p.junctionAtAnode ? path : path.reverse()).join(' → ');
}

function localConclusion(evidence: BranchEvidence, assemblyDecision = evidence.assembly.omitPair) {
  const { path, topology, resistor, led, control, reason, assembly, resistanceOhms } = evidence;
  if (!path) return (reason ? reasons[reason] : reasons.incomplete) + ' 当前装配保持待确认。';
  const [aSide, kSide] = branchSides(path);
  const driver = control ? displayPin(control.endpoint) + '（' + control.net.name + '）' : '';
  const operation = topology === 'supply'
    ? '从 ' + aSide.name + ' 接到 ' + kSide.name + '。供电正常且压差足够时，' + led + ' 作电源指示。' +
      (evidence.outOfBranch.length ? ' ' + evidence.outOfBranch.map(s => s.net.name).join('、') + ' 未直接接入这条灯支路。' : '')
    : topology === 'gpio-source'
      ? '实际驱动端为 ' + driver + '。该脚配置为输出且能提供足够电流时，输出高电平可点亮 ' + led + '。'
      : topology === 'gpio-sink'
        ? '实际驱动端为 ' + driver + '。该脚配置为输出且能吸收足够电流时，输出低电平可点亮 ' + led + '。'
        : topology === 'reverse'
          ? '灯的阳极侧为 ' + aSide.name + '，阴极侧为 ' + kSide.name + '。按已识别的供电方向不能正常得到正向压差，请核对灯的极性。'
          : reasons.drive;
  const protection = resistanceOhms === null || resistanceOhms === 0
    ? ' 当前阻值未确认有效限流，请核对器件值和额定电流。' : '';
  const omission = assemblyDecision === 'if-unused' ? ' 完全不需要该支路用途时，两件可一起留空。'
    : assembly.omitPair === 'if-unused'
      ? ' 本次按保留 ' + resistor + ' 和 ' + led + ' 处理。仍需要指示功能时，两件都要装。'
      : ' 整条支路是否可以省装，仍需确认功能及其他连接。';
  return resistor + ' 与 ' + led + ' 的中间网只接 ' + path.pins.resistorJunction.label + ' 和 ' +
    (path.junctionAtAnode ? path.pins.anode.label : path.pins.cathode.label) + '。' + operation +
    ' ' + resistor + ' 的焊盘留空时支路开路。短接焊盘会绕过原电阻。' + protection + omission;
}

function pinRecord(value: unknown) {
  const pin = record(value);
  return ['componentId', 'pin', 'label'].every(k => typeof pin[k] === 'string' && pin[k].length > 0 && pin[k].length <= 512)
    && (pin.name === null || typeof pin.name === 'string' && pin.name.length <= 512);
}

export function validBranchEvidence(value: unknown, nets: { id: string; line: string }[]): value is BranchEvidence {
  const { evidenceId, ...data } = record(value);
  const assembly = record(data.assembly);
  if (typeof evidenceId !== 'string' || evidenceId.length > 24000 || data.version !== 1 ||
      !topologies.includes(data.topology as BranchTopology) ||
      !(data.reason === null || typeof data.reason === 'string' && Object.hasOwn(reasons, data.reason)) ||
      ![data.resistor, data.led].every(ref => typeof ref === 'string' && ref.length > 0 && ref.length <= 225) ||
      !(data.resistanceOhms === null || typeof data.resistanceOhms === 'number' && Number.isFinite(data.resistanceOhms) && data.resistanceOhms >= 0) ||
      !['open', 'unknown'].includes(String(assembly.resistorUnfitted)) || !['if-unused', 'review-required'].includes(String(assembly.omitPair)) ||
      !['bypasses-resistor', 'unknown'].includes(String(assembly.bypass))) return false;
  const short = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 512;
  const netRecord = (value: unknown) => {
    const n = record(value);
    if (!short(n.id) || !short(n.name) || !(n.scope === null || short(n.scope)) ||
        typeof n.endpointCount !== 'number' || !Number.isSafeInteger(n.endpointCount) || n.endpointCount < 1) return false;
    if (n.citation === null) return true;
    const label = (text: unknown) => String(text).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 90);
    const prefix = label(n.name) + (n.scope ? ' [' + label(n.scope) + ']' : '') + ' = ';
    return nets.some(wire => wire.id === n.citation && wire.line.startsWith(prefix));
  };
  const signal = (value: unknown) => {
    const s = record(value);
    return netRecord(s.net) && pinRecord(s.endpoint);
  };
  const labelsIn = (net: unknown) => {
    const n = record(net);
    const row = nets.find(item => item.id === n.citation);
    const rendered = row?.line.split(' = ').at(-1);
    return rendered?.split(' …')[0].split(/, (?![^(]*\))/).map(label => label.split('(')[0]);
  };
  const includesPins = (net: unknown, expected: unknown[]) => {
    if (record(net).citation === null) return true;
    const labels = labelsIn(net);
    return Boolean(labels && expected.every(pin => labels.includes(String(record(pin).label))));
  };
  const path = record(data.path);
  const pins = record(path.pins);
  if (data.path !== null) {
    const ends = [path.resistorOuter, path.junction, path.ledOuter];
    if (!ends.every(netRecord) || new Set(ends.map(n => record(n).id)).size !== 3 || record(path.junction).endpointCount !== 2 ||
        typeof path.junctionAtAnode !== 'boolean' || !['resistorOuter', 'resistorJunction', 'anode', 'cathode'].every(k => pinRecord(pins[k])) ||
        assembly.resistorUnfitted !== 'open' || assembly.bypass !== 'bypasses-resistor') return false;
    const [innerLed, outerLed] = path.junctionAtAnode ? [pins.anode, pins.cathode] : [pins.cathode, pins.anode];
    const seen = labelsIn(path.junction);
    if (!includesPins(path.junction, [pins.resistorJunction, innerLed]) || seen && seen.length !== 2 ||
        !includesPins(path.resistorOuter, [pins.resistorOuter]) || !includesPins(path.ledOuter, [outerLed])) return false;
  } else if (data.topology !== 'unknown' || assembly.resistorUnfitted !== 'unknown' || assembly.omitPair !== 'review-required') return false;
  const control = record(data.control);
  if (data.topology === 'gpio-source' || data.topology === 'gpio-sink') {
    if (!signal(control) || control.level !== (data.topology === 'gpio-source' ? 'high' : 'low')) return false;
    const side = (data.topology === 'gpio-source') === path.junctionAtAnode ? path.resistorOuter : path.ledOuter;
    if (record(side).id !== record(control.net).id || !includesPins(control.net, [control.endpoint])) return false;
  } else if (data.control !== null) return false;
  if (!Array.isArray(data.outOfBranch) || data.outOfBranch.length > 8 || !data.outOfBranch.every(signal)) return false;
  return evidenceId === branchIdentity(data as BranchData);
}

export function expectedBranchJudgment(ctx: AnalysisContext, requestId: string) {
  const evidence = ctx.branchEvidence;
  if (!evidence?.path || evidence.topology === 'unknown') return;
  const { path, topology, control, assembly } = evidence;
  const [anodeSide, cathodeSide] = branchSides(path);
  if (!anodeSide.citation || !path.junction.citation || !cathodeSide.citation || control && !control.net.citation) return;
  return {
    requestId, topology, nets: { anodeSide: anodeSide.citation, junction: path.junction.citation, cathodeSide: cathodeSide.citation },
    pins: { anode: path.pins.anode.label, cathode: path.pins.cathode.label, resistorOuter: path.pins.resistorOuter.label,
      resistorJunction: path.pins.resistorJunction.label },
    control: control ? { net: control.net.citation, pin: control.endpoint.label, level: control.level } : null,
    resistorUnfitted: assembly.resistorUnfitted, omitPair: assembly.omitPair,
  };
}

export function branchProtocol(ctx: AnalysisContext, requestId: string): string {
  if (!expectedBranchJudgment(ctx, requestId)) return '';
  // Provide the response shape and vocabulary. The model must select the real pins, nets and conclusion.
  return '支路核对编号 ' + requestId + '\n' +
    '请在 JSON 中另外返回 branchJudgment，含 requestId（照抄核对编号）、topology（supply / gpio-source / gpio-sink / reverse）、' +
    'nets（填写整个电阻与 LED 串联支路的三个 N 编号。anodeSide 是 A 方向最外端，cathodeSide 是 K 方向最外端。' +
    'junction 是电阻与 LED 共用的中间网。若电阻在某侧，沿该方向跨过电阻找外端，外端和中间网必须是不同的 N 编号）。' +
    'pins（anode、cathode、resistorOuter、resistorJunction，写物理位号.脚号，可附上网表实际脚名）。' +
    'control（无直接可控引脚填 null，否则为 {net: N 编号,pin: 位号.脚号,level: high 或 low}）。' +
    'resistorUnfitted（open 或 unknown）。omitPair（能确认这次不需要指示，并且不会失去其他用途时填 if-unused。' +
    '本批装配或验收仍需要指示灯，或用途有待核对时，填 review-required 并在原文说明保留）。' +
    ' citations 须覆盖三个支路网络。无法核对的内容请留待确认。';
}

export function branchJudgmentIssues(ctx: AnalysisContext, requestId: string, value: unknown, citations: string[]) {
  const expected = expectedBranchJudgment(ctx, requestId);
  const evidence = ctx.branchEvidence;
  if (!expected || !evidence?.path) return [];
  const received = record(value);
  if (received.requestId !== requestId) return ['支路结构化结论缺失或不属于这次请求。'];
  const issues: string[] = [];
  if (received.topology !== expected.topology) issues.push('供电或驱动方式与网表不符。');
  const same = (part: unknown, wanted: Record<string, unknown>) => Object.entries(wanted).every(([key, value]) => record(part)[key] === value);
  const matchesPin = (value: unknown, pin: BranchPin) => value === pin.label || Boolean(pin.name && value === pin.label + '(' + pin.name + ')');
  const pins = record(received.pins);
  if (!same(received.nets, expected.nets)) issues.push('串联支路的两个外端或中间网编号与网表不符。');
  if (!Object.entries(evidence.path.pins).every(([key, pin]) => matchesPin(pins[key], pin))) issues.push('器件的物理脚号或附注脚名与网表不符。');
  const control = record(received.control);
  if (expected.control && evidence.control
    ? control.net !== expected.control.net || control.level !== expected.control.level || !matchesPin(control.pin, evidence.control.endpoint)
    : received.control !== null) issues.push('控制引脚或点亮电平与网表不符。');
  if (received.resistorUnfitted !== expected.resistorUnfitted ||
      received.omitPair !== expected.omitPair && received.omitPair !== 'review-required') issues.push('留空开路或省装条件与本机接线复核不符。');
  if (!Object.values(expected.nets).every(id => citations.includes(id))) issues.push('网络引用未覆盖支路的三个网络。');
  return issues;
}

export function presentBranchReview(ctx: AnalysisContext, rawReview?: unknown, rawAnswer?: string): BranchReview | undefined {
  const evidence = ctx.branchEvidence;
  if (!evidence || !validBranchEvidence(evidence, ctx.nets)) return;
  const remote = record(rawReview);
  const bound = remote.evidenceId === evidence.evidenceId;
  const messages = bound && Array.isArray(remote.issues)
    ? remote.issues.filter(s => typeof s === 'string' && s.length <= 600).slice(0, 14) as string[] : [];
  const localIssues = rawAnswer ? branchConflicts(ctx, rawAnswer) : [];
  if (bound && evidence.assembly.omitPair === 'review-required' && remote.assemblyDecision === 'if-unused') {
    localIssues.push('模型可能放宽了本机仍待确认的装配条件。现有装配先保留。');
  }
  const issues = [...new Set([...messages, ...localIssues])];
  const hasProof = Boolean(expectedBranchJudgment(ctx, 'local'));
  const status = !hasProof ? 'needs-confirmation'
    : bound && remote.status === 'verified' && !issues.length ? 'verified' : 'local-review';
  const assemblyDecision = status === 'verified' && remote.assemblyDecision === 'review-required'
    ? 'review-required' : evidence.assembly.omitPair;
  return { status, evidenceId: evidence.evidenceId, evidence, assemblyDecision, conclusion: localConclusion(evidence, assemblyDecision), issues };
}

function seriesRails(ctx: AnalysisContext) {
  if (!ctx.series) return;
  const { outer, ledOuter, shared, led, ledPin } = ctx.series;
  const high = supplyName.test(outer) ? outer : supplyName.test(ledOuter) ? ledOuter : undefined;
  const low = groundName.test(outer) ? outer : groundName.test(ledOuter) ? ledOuter : undefined;
  if (!high || !low || high === low) return;
  const names = (line: string) => line.slice(0, line.indexOf(' = ')).replace(/ \[[^\]]+\]$/, '');
  const lookup = (name: string) => ctx.nets.filter(n => names(n.line) === name);
  const middle = lookup(shared), end = lookup(ledOuter);
  if (middle.length !== 1 || end.length !== 1) return;
  const sharedPins = middle[0].line.split(' = ')[1].split(', ');
  const outwardPins = end[0].line.split(' = ')[1].split(', ');
  const inside = sharedPins.find(p => p.startsWith(led + '.' + ledPin + '('));
  const outside = outwardPins.filter(p => p.startsWith(led + '.'));
  if (!inside || outside.length !== 1) return;
  const anodeInside = inside.endsWith('(A)') && outside[0].endsWith('(K)');
  const anodeOutside = inside.endsWith('(K)') && outside[0].endsWith('(A)');
  if (!((anodeInside && outer === high) || (anodeOutside && ledOuter === high))) return;
  const signals = ctx.nets.map(n => names(n.line)).filter(n => n && n !== shared && n !== outer && n !== ledOuter &&
    !supplyName.test(n) && !groundName.test(n));
  return { high, low, signals, groundedCathode: anodeInside && groundName.test(ledOuter), shared, sharedId: middle[0].id };
}

/** Flag a direct power-branch/control contradiction, preserving the independent reply verbatim. */
export function branchConflicts(ctx: AnalysisContext, answer: string): string[] {
  const proof = ctx.branchEvidence;
  if (proof) {
    const path = proof.path;
    if (!path) return [];
    const [a, k] = branchSides(path);
    const clauses = answer.split(/(?:[。！？!?\n；;]|但(?:是|仍)?|然而|实际上|不过)/).map(text => text.replace(/[\x60*]/g, ''));
    const mention = (part: string, target: string | null) => Boolean(target && new RegExp(
      '(?<![A-Za-z0-9_])' + target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'i').test(part));
    const irrelevant = /无关|没有关系|并未|未接|无论|不论|不影响|不决定|不控制|不参与|不依赖|不取决|不受|不在|无需|均亮|都亮/;
    const light = /亮|灭|发光|熄灭|导通/;
    const level = /高电平|低电平|拉高|拉低|置高|置低|拉至|控制|驱动/;
    const warnings: string[] = [];
    if (proof.topology === 'supply') {
      for (const { net, endpoint } of proof.outOfBranch) {
        if (clauses.some(part => light.test(part) && level.test(part) && !irrelevant.test(part)
          && [net.name, net.citation, endpoint.label, endpoint.name].some(id => mention(part, id)))) {
          warnings.push('回答把 ' + net.name + ' 的电平列为亮灭条件。网表中，这条串联支路的两端是 ' + a.name + ' 和 ' + k.name +
            '。电源已建立时，' + net.name + ' 没有直接接入这条支路。');
        }
      }
      if (groundName.test(k.name) && clauses.some(part =>
        /(?:把|将|使)?(?:[^，。]{0,25})拉低(?:到|至)?[^。]{0,45}(?:正向(?:电压|导通)|才(?:能)?亮|点亮|发光)/.test(part) &&
        (/阳极|正极/.test(part) || mention(part, path.junction.name) || mention(part, path.junction.citation)) &&
        !irrelevant.test(part))) {
        warnings.push('灯的阴极侧已接 ' + k.name + '，降低阳极电压会减小正向压差。');
      }
    }
    if (proof.control) {
      const wrongLevel = proof.control.level === 'high' ? /(?:低电平|输出低|拉低时|置低时)/ : /(?:高电平|输出高|拉高时|置高时)/;
      const wrong = new RegExp(wrongLevel.source + '.{0,22}(?:点亮|发光|灯亮|导通)');
      if (clauses.some(part => wrong.test(part) && !irrelevant.test(part)
        && !/(?:不(?:会|能)?|无法|不会继续)(?:点亮|发光|亮|导通)/.test(part))) warnings.push('回答中的点亮电平与已核对的引脚方向不符。');
    }
    return warnings;
  }
  const branch = seriesRails(ctx);
  if (!branch) return [];
  const sentences = answer.split(/[。！？!?\n；;]/);
  const warnings = branch.signals.filter(net => sentences.some(sentence => {
    const mentions = sentence.includes(net) && /高电平|低电平|拉高|拉低|置高|置低|控制.{0,8}(?:灯|亮|灭)/.test(sentence);
    return mentions && /(?:亮|灭|发光|熄|导通)/.test(sentence) &&
      !/无关|没有关系|并未|未接|无论|不论|不影响|不决定|不控制|不参与|不依赖|不取决|不受|不在|无需|均亮|都亮/.test(sentence);
  })).map(net => '回答把 ' + net + ' 的电平列为亮灭条件。网表中，这条串联支路的两端是 ' + branch.high + ' 和 ' + branch.low +
    '。该电源已建立时，' + net + ' 没有直接接入这条支路。');
  if (branch.groundedCathode && sentences.some(sentence =>
    (sentence.includes(branch.shared) || sentence.split(/[^\w]+/).includes(branch.sharedId)) &&
    /(?:被拉低|拉低至|拉低到|拉到地|接地电位).{0,75}(?:才亮|才能点亮|就会点亮)/.test(sentence))) {
    warnings.push('此处把降低阳极电压作为点亮条件。阴极已接 ' + branch.low + '，降低阳极 ' + branch.shared +
      ' 的电压会减小正向压差。请按二极管 A 到 K 的方向复核。');
  }
  return warnings;
}

function namedVoltage(name: string): number | undefined {
  const parts = /^([+-]?\d+)(?:v(\d+)|(?:\.(\d+))?v)$/i.exec(name);
  if (parts) return Number(parts[1] + '.' + (parts[2] ?? parts[3] ?? '0'));
}

function equalVoltageNets(ctx: AnalysisContext): string[] {
  const rails = new Map<number, { name: string; description: string }[]>();
  for (const { id, line } of ctx.nets) {
    const separator = line.indexOf(' = ');
    if (separator < 0) continue;
    const label = line.slice(0, separator);
    const name = label.replace(/ \[[^\]]+\]$/, '');
    const voltage = namedVoltage(name);
    if (voltage === undefined) continue;
    const pins = line.slice(separator + 3).split(' …')[0].split(/, (?![^(]*\))/).filter(Boolean);
    const electrical = pins.filter(pin => /\((?:VOUT|VIN|VBUS|VDDA?|VCC)\w*\)/i.test(pin));
    const examples = (electrical.length ? electrical : pins).slice(0, 2);
    const description = id + '「' + label + '」' + (examples.length ? '含 ' + examples.join('、') : '');
    if (!rails.has(voltage)) rails.set(voltage, []);
    rails.get(voltage)!.push({ name, description });
  }
  return [...rails.values()].filter(group => new Set(group.map(rail => rail.name)).size > 1).map(group =>
    group.map(rail => rail.description).join('，') + '。这些网名表示同一标称电压，网表分别列出了各自的端点。判断它们之间是否有供电路径，还需要看到实际连接。');
}

function capacitorFinding(ctx: AnalysisContext): string[] {
  const { target } = ctx;
  const component = ctx.components.find(line => line.startsWith(target + ' '));
  if (!/^C\d/i.test(target) || !component) return [];
  const capacitance = /^(?:\d+(?:\.\d+)?|\.\d+)\s*[fpnμµum]?f(?=\s|$)/i.exec(component.slice(target.length + 1))?.[0];
  if (!capacitance) return [];

  const ground = /^(?:[ADPSC]?GND|[AD]?VSS|0V)$/i;
  const isSupply = (name: string) => /^(?:[AD]?VDD|VCC|VBUS|VBAT)$/i.test(name) || Boolean(namedVoltage(name));
  for (const trace of ctx.traces) {
    const sections = trace.split(' — ');
    if (sections.length !== 3) continue;
    const [left, path, right] = sections;
    const pins = path.split(' / ');
    if (pins.length !== 2 || !pins.every(pin => pin.startsWith(target + '.'))) continue;
    const [zero, supply] = ground.test(left) ? [left, right] : [right, left];
    if (!ground.test(zero) || ground.test(supply) || !isSupply(supply)) continue;
    return ['网表接线为 ' + trace + '。' + target + '（' + capacitance + '）并联在供电网和地之间。电源电压短时下跌时，已充电的电容可以向同一供电网提供短时电流。'];
  }
  return [];
}

export function circuitFindings(ctx: AnalysisContext): string[] {
  if (ctx.scope === 'board') return equalVoltageNets(ctx);
  if (ctx.scope !== 'component') return [];
  if (ctx.branchEvidence) {
    const evidence = ctx.branchEvidence;
    const p = evidence.path;
    if (!p) return [];
    const pair = '网表接线为「' + p.resistorOuter.name + '」— ' + evidence.resistor + ' —「' + p.junction.name + '」— ' +
      evidence.led + ' —「' + p.ledOuter.name + '」。中间网只有 ' + p.pins.resistorJunction.label + ' 和 ' +
      (p.junctionAtAnode ? p.pins.anode.label : p.pins.cathode.label) + ' 两个引脚。';
    return [pair + (evidence.topology === 'unknown'
      ? '任一元件不焊且焊盘留空，这条支路就断开。短接 ' + evidence.resistor + ' 的两只焊盘会绕过原电阻。'
      : localConclusion(evidence))];
  }
  if (ctx.series) {
    const { resistor, led, shared, outer, ledOuter, resistorPin, ledPin } = ctx.series;
    const rails = seriesRails(ctx);
    return [
      '网表接线为「' + outer + '」— ' + resistor + ' —「' + shared + '」— ' + led + ' —「' + ledOuter + '」。中间网只有 ' +
        resistor + '.' + resistorPin + ' 和 ' + led + '.' + ledPin + ' 两个引脚，所以这两只元件串联。',
      '任一元件不焊且焊盘留空，这条支路就断开。短接 ' + resistor + ' 的两只焊盘会绕过原电阻。',
      ...(rails ? ['沿 A、K 和实际接线，此支路由 ' + rails.high + ' 接到 ' + rails.low + '。若电源电压足够且按图装配，' + led +
        ' 显示这路供电。' + (rails.signals.length ? '图上另列的 ' + rails.signals.slice(0, 3).join('、') + ' 并未直接串入灯支路。' : '')] : []),
    ];
  }
  return capacitorFinding(ctx);
}

/** The same verified graph observations can be supplied independently to either model on request. */
export function withCircuitEvidence(ctx: AnalysisContext): AnalysisContext {
  const findings = circuitFindings(ctx);
  if (!findings.length) return ctx;
  const extra = findings.map(finding => ('本机根据当前网表复核 · ' + finding).slice(0, 900));
  return { ...ctx, anchors: [...ctx.anchors.slice(0, Math.max(0, 16 - extra.length)), ...extra].slice(-16) };
}
