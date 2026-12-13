import { assemblyPlan } from './assembly';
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
): RemovalPreview {
  const part = index.components.get(selected);
  if (!part) throw new Error('当前原理图已经没有这个元件。');
  const plan = assemblyPlan(index, part);
  if (plan.signature !== signature) throw new Error('元件或接线已变化，请重新选择。');
  if (scope === 'feature' && (plan.role !== 'indicator' || plan.parts.length < 2))
    throw new Error('这项功能尚未找到独占的整组元件。');
  let members = scope === 'feature' ? plan.parts : [part];
  if (scope === 'custom') {
    if (!Array.isArray(chosen) || !chosen.length || new Set(chosen).size !== chosen.length)
      throw new Error('请勾选功能包含的元件。');
    members = chosen.map((id) => {
      const p = index.components.get(id);
      if (!p) throw new Error('已选元件发生变化。');
      return p;
    });
  }
  const targets = members.map((p) => {
    const matches = primitives.filter(
      (live) => live.ref === p.ref && index.componentFor(live.unique || live.id, live.ref, page)?.id === p.id,
    );
    if (matches.length !== 1) throw new Error('当前图页不能唯一定位 ' + p.ref + '，请回到该元件所在图页。');
    return { id: matches[0].id, ref: p.ref };
  });
  const wiring = members.map((p) => [
    p.id,
    ...index
      .netsFor(p.id)
      .map((n) => [n.id, n.name, n.endpoints.map((e) => [e.componentId, e.pin, e.pinName]).sort()])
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
    key: JSON.stringify([projectScope, page, selected, signature, scope, targets, wiring, packageLoss]),
    feature: scope === 'custom' ? '自选功能组' : plan.feature,
    loss:
      scope === 'custom'
        ? '这些器件将从其所在支路断开。关联网络包括 ' +
          [...new Set(members.flatMap((p) => index.netsFor(p.id).map((n) => n.name || n.id)))]
            .slice(0, 15)
            .join('、') +
          '。' + packageLoss
        : packageLoss || plan.loss,
    targets,
  };
}

export async function confirmRemoval(
  read: () => Promise<RemovalPreview>,
  confirm: (preview: RemovalPreview) => Promise<boolean>,
  remove: (ids: string[]) => Promise<boolean>,
  existing: () => Promise<string[]>,
): Promise<string> {
  const preview = await read();
  if (!(await confirm(preview))) return '已取消删除。';
  const fresh = await read();
  if (fresh.key !== preview.key) throw new Error('确认期间图页、元件或接线发生变化，请重新选择。');
  const ids = fresh.targets.map((p) => p.id);
  const refs = fresh.targets.map((p) => p.ref).join('、');
  let acknowledged = false;
  try {
    acknowledged = await remove(ids);
  } catch {
    /* The editor may already have applied part of the change. */
  }
  const survivors = new Set(await existing());
  const left = fresh.targets.filter((p) => survivors.has(p.id)).map((p) => p.ref);
  if (left.length) return '删除后复查，' + left.join('、') + ' 仍在原图。请核对 ' + refs + ' 的当前状态。';
  return (acknowledged ? '已从原理图删除 ' : '已在原图复查，以下元件已移除：') + refs + '。';
}
