import { assemblyPlan, type AssemblyPlan } from './assembly';
import { boardContact } from './mounting';
import type { CircuitIndex } from './circuit';
import { arrayCircuit, arrayObservations } from './resistor-arrays';

export type RemovalScope = 'part' | 'feature' | 'custom';
export interface LivePart {
  id: string;
  unique: string;
  ref: string;
}
export interface RemovalPreview {
  key: string;
  feature: string;
  loss: string;
  targets: { id: string; ref: string }[];
  expected: RemovalSnapshot;
  blocked?: string;
}

export interface RemovalSnapshot {
  live: Map<string, string>;
  components: Map<string, string>;
  specifications: Map<string, string>;
  pins: Map<string, { label: string; net: string; group: string }>;
}

/** Compare retained endpoints, not editor enumeration order or generated net IDs.
 * A split or merge can keep the same displayed net name. Store one shared
 * membership signature per network, after removing only the planned targets. */
export function removalSnapshot(index: CircuitIndex, primitives: LivePart[], removed = new Set<string>(),
  removedLive = new Set<string>()): RemovalSnapshot {
  const live = new Map<string, string>(), components = new Map<string, string>();
  const specifications = new Map<string,string>();
  const pins: RemovalSnapshot['pins'] = new Map();
  for (const p of primitives) {
    if (!p.ref || removedLive.has(p.id)) continue;
    if (!p.id || live.has(p.id)) throw new Error('图页器件标识缺失或重复，无法核对 ' + p.ref + '。');
    live.set(p.id, p.ref);
  }
  for (const p of index.components.values()) {
    if (removed.has(p.id)) continue;
    components.set(p.id, p.ref);
    specifications.set(p.id, JSON.stringify([p.sheetId,p.model,p.value,p.partNumber]));
  }
  for (const net of index.nets.values()) {
    const endpoints = net.endpoints.filter(p => !removed.has(p.componentId));
    const ids = endpoints.map(p => JSON.stringify([p.componentId, p.pin]));
    const group = JSON.stringify([net.scope, [...ids].sort()]);
    endpoints.forEach((p, i) => {
      const label = (components.get(p.componentId) ?? p.componentId) + '.' + p.pin;
      const previous = pins.get(ids[i]);
      if (previous && (previous.group !== group || previous.net !== net.name))
        throw new Error('引脚 ' + label + ' 在网表中有多组连接，无法唯一核对。');
      pins.set(ids[i], { label, net: net.name, group });
    });
  }
  return { live, components, specifications, pins };
}

function differences(expected: RemovalSnapshot, actual: RemovalSnapshot): string[] {
  const missing = new Set<string>(), added = new Set<string>(), changed = new Set<string>();
  for (const type of ['live','components'] as const) {
    for (const [id, ref] of expected[type]) if (actual[type].get(id) !== ref) missing.add(ref);
    for (const [id, ref] of actual[type]) if (expected[type].get(id) !== ref) added.add(ref);
  }
  const partChanges = [...expected.specifications].filter(([id,spec]) =>
    actual.components.has(id) && actual.specifications.get(id) !== spec).map(([id]) => expected.components.get(id)!);
  for (const [key, before] of expected.pins) {
    const after = actual.pins.get(key);
    if (!after || before.net !== after.net) changed.add(before.label + '（' + (before.net || '未命名') + ' → ' + (after ? after.net || '未命名' : '未连接') + '）');
    else if (before.group !== after.group) changed.add(before.label + '（同网端点变化）');
  }
  for (const [key, after] of actual.pins) {
    if (!expected.pins.has(key)) changed.add(after.label + '（新增连接 ' + after.net + '）');
  }
  const describe = (items: Set<string>) => [...items].slice(0, 6).join('、') + (items.size > 6 ? ' 等 ' + items.size + ' 项' : '');
  return [missing.size ? '计划外缺少 ' + describe(missing) : '', added.size ? '出现计划外器件 ' + describe(added) : '',
    partChanges.length ? '保留器件的规格或图页发生变化 ' + describe(new Set(partChanges)) : '',
    changed.size ? '保留引脚接线变化 ' + describe(changed) : ''].filter(Boolean);
}

export function removalPreview(
  index: CircuitIndex,
  page: string,
  projectScope: string,
  selected: string,
  signature: string,
  scope: RemovalScope,
  primitives: LivePart[],
  chosen?: string[],
  selectedWiring?: string,
  savedBlock?: (plan:AssemblyPlan)=>string|undefined,
): RemovalPreview {
  const part = index.components.get(selected);
  if (!part) throw new Error('当前原理图已经没有这个元件。');
  const plan = assemblyPlan(index, part);
  if (plan.signature !== signature || selectedWiring !== undefined && selectedWiring !== plan.wiring)
    throw new Error('元件或接线已变化，请重新选择。');
  if (scope === 'feature' && (plan.role !== 'indicator' || plan.parts.length < 2))
    throw new Error('这项功能尚未找到独占的整组元件。');
  let members = scope === 'feature' ? plan.parts.map(p => {
    const member = index.components.get(p.id);
    if (!member || member.ref !== p.ref) throw new Error('功能组成员已变化，请重新选择。');
    return member;
  }) : [part];
  if (scope === 'custom') {
    if (!Array.isArray(chosen) || !chosen.length || new Set(chosen).size !== chosen.length)
      throw new Error('请勾选功能包含的元件。');
    members = chosen.map((id) => {
      const p = index.components.get(id);
      if (!p) throw new Error('已选元件发生变化。');
      return p;
    });
  }
  const blocks = members.flatMap(p=>{
    const check=p===part?plan:assemblyPlan(index,p);
    const reason=check.removalBlock || savedBlock?.(check);
    return reason ? [reason] : [];
  });
  // Multiple symbols may represent one physical part. Explain the specific
  // package hazard before asking the editor to resolve individual symbols.
  const blocked=[...new Set(blocks)].join(' ');
  if(blocked && members.some(p=>primitives.filter(row=>row.ref===p.ref).length!==1))
    throw Error('已拦截删除。'+blocked);
  const targets = members.map((p) => {
    if (p.sheetId && p.sheetId !== page) throw new Error('请回到 ' + p.ref + ' 所在图页。');
    if (p.bareTestPad) throw new Error(p.ref + ' 是无焊膏测试焊盘，没有独立装配件。请在 PCB 中复核测试需求。');
    if (boardContact(index,p)) throw new Error(p.ref + ' 是测试位置或焊桥。请先核对 PCB 和装配方式，不能在这里当作独立器件删除。');
    const matches = primitives.filter(
      (live) => live.ref === p.ref && index.componentFor(live.unique || live.id, live.ref, page)?.id === p.id,
    );
    if (matches.length !== 1) throw new Error('当前图页不能唯一定位 ' + p.ref + '，请回到该元件所在图页。');
    const match = matches[0];
    if (!match.id || (match.unique && index.components.has(match.unique) && match.unique !== p.id))
      throw new Error('当前图页器件标识不一致，请重新选择 ' + p.ref + '。');
    return { id: match.id, ref: p.ref };
  });
  const removedLive = new Set(targets.map(t => t.id));
  if (removedLive.size !== targets.length) throw new Error('多个器件对应同一图元，请检查后重新选择。');
  const expected = removalSnapshot(index, primitives, new Set(members.map(p => p.id)), removedLive);
  const wiring = members.map((p) => [
    p.id, p.ref, p.sheetId, p.value, p.model, p.partNumber, p.resistorSections,
    ...index
      .netsFor(p.id)
      .map((n) => [n.id, n.name, n.scope, n.endpoints.map((e) => [e.componentId, e.pin, e.pinName]).sort()])
      .sort(),
  ]);
  const packageLoss = members.flatMap(member => {
    const p = index.components.get(member.id);
    const array = p?.resistorSections && arrayCircuit(index, p);
    if (!array) return [];
    const facts = arrayObservations(index,array);
    return [facts.engineer, ...facts.evidence];
  }).join(' ');
  return {
    ...(blocked?{blocked}:{}),
    key: JSON.stringify([projectScope, page, selected, signature, scope, targets, wiring, packageLoss,
      primitives.filter(p => p.ref).map(p=>JSON.stringify([p.id,p.unique,p.ref])).sort()]),
    expected,
    feature: scope === 'custom' ? '自选功能组' : plan.feature,
    loss:
      scope === 'custom'
        ? '这些器件将从其所在支路断开。关联网络包括 ' +
          [...new Set(members.flatMap((p) => index.netsFor(p.id).map((n) => n.name || n.id)))]
            .slice(0, 15)
            .join('、') +
          '。' + packageLoss
        : [packageLoss || plan.loss, plan.omissionReview, plan.designIssue].filter(Boolean).join(' '),
    targets,
  };
}

export async function confirmRemoval(
  read: () => Promise<RemovalPreview>,
  confirm: (preview: RemovalPreview) => Promise<boolean>,
  remove: (ids: string[]) => Promise<boolean>,
  existing: () => Promise<RemovalSnapshot | string[]>,
  beforeWrite?: (ids:string[])=>Promise<void>,
  verified?: (snapshot:RemovalSnapshot)=>void,
): Promise<string> {
  const preview = await read();
  if (preview.blocked) return '已拦截删除，已取消整次操作。'+preview.blocked;
  if (!(await confirm(preview))) return '已取消删除。';
  const fresh = await read();
  if (fresh.blocked) return '已拦截删除，已取消整次操作。'+fresh.blocked;
  if (fresh.key !== preview.key || differences(preview.expected, fresh.expected).length)
    throw new Error('确认期间图页、元件或接线发生变化，请重新选择。');
  const ids = fresh.targets.map((p) => p.id);
  const refs = fresh.targets.map((p) => p.ref).join('、');
  await beforeWrite?.(ids);
  let acknowledged = false;
  try {
    acknowledged = await remove(ids);
  } catch {
    /* The editor may already have applied part of the change. */
  }
  const waitingForNetlist = (snapshot:RemovalSnapshot) => {
    const pending = new Set(fresh.targets.map(t=>t.ref));
    return [...snapshot.components].some(([id,ref]) => pending.has(ref) && !fresh.expected.components.has(id));
  };
  let actual;
  try {
    actual = await existing();
    // The editor can return the preceding netlist after the drawing has already
    // changed. Poll only for the requested disappearance. Never repeat a write.
    for (const delay of [90,180,360,720,900]) {
      if (Array.isArray(actual)) break;
      const snapshot = actual;
      const pending = fresh.targets.some(t => snapshot.live.has(t.id)) || waitingForNetlist(snapshot);
      if (!pending) break;
      await new Promise(resolve => setTimeout(resolve,delay));
      actual = await existing();
    }
  }
  catch { return '删除后未能复查原图。请先回到原图核对 ' + refs + '、其余器件和接线，勿重复删除。'; }
  const survivors = new Set(Array.isArray(actual) ? actual : actual.live.keys());
  const left = fresh.targets.filter((p) => survivors.has(p.id)).map((p) => p.ref);
  if (!left.length && !Array.isArray(actual) && waitingForNetlist(actual))
    return '删除后未能复查原图。画布已没有 ' + refs + '，网表仍包含待删器件。请核对剩余器件和接线，勿重复删除或同步 PCB。';
  const issues = Array.isArray(actual)
    ? [...fresh.expected.live].filter(([id]) => !survivors.has(id)).map(([,ref]) => '计划外缺少 ' + ref)
    : differences(fresh.expected, actual);
  if (left.length) issues.unshift(left.join('、') + ' 仍在原图');
  if (issues.length) return '删除后复查异常。' + issues.join('。') + '。请先检查原图并按需撤销，暂勿继续删除或同步 PCB。';
  if (Array.isArray(actual)) return '已检查图元清单，尚未核对保留引脚的接线。请先检查网表。';
  verified?.(actual);
  return (acknowledged ? '已从原理图删除 ' : '已在原图复查，以下元件已移除：') + refs +
    '。已核对其余 ' + actual.components.size + ' 个器件和 ' + actual.pins.size + ' 个已连接引脚，未发现计划外变化。';
}
