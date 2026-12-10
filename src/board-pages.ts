import type { AnalysisContext } from './analysis';
import type { CircuitIndex, Component } from './circuit';

/** Small schematics keep their enriched overview. Larger ones carry every pin and every component across numbered excerpts. */
export function boardPages(index: CircuitIndex, overview: AnalysisContext): AnalysisContext[] | undefined {
  if (
    !overview.truncated &&
    overview.components.length === index.components.size &&
    overview.nets.length === index.nets.size
  )
    return;
  const pages: AnalysisContext[] = [];
  const seen = new Set<string>(),
    refs = new Map<string, number>();
  for (const p of index.components.values()) refs.set(p.ref, (refs.get(p.ref) ?? 0) + 1);
  const ref = (p: Component) => p.ref + (refs.get(p.ref)! > 1 ? '[' + p.id + ']' : '');
  const fresh = (): AnalysisContext => ({
    scope: 'board',
    target: '整图',
    components: [],
    nets: [],
    anchors: [],
    traces: [],
    componentCount: overview.componentCount,
    netCount: overview.netCount,
    truncated: true,
  });
  let page = fresh(),
    size = 0,
    parts = new Set<string>();
  const finish = () => {
    if (page.components.length || page.nets.length) pages.push(page);
    page = fresh();
    size = 0;
    parts = new Set();
  };
  const describe = (p: Component) =>
    [ref(p), p.model, p.value, p.description].filter(Boolean).join(' · ').slice(0, 350);
  function add(line: string, ids: string[]) {
    const members = [...new Set(ids)].map((id) => index.components.get(id)).filter((p): p is Component => !!p);
    const added = members.filter((p) => !parts.has(p.id));
    if (
      size + line.length + added.reduce((sum, p) => sum + describe(p).length, 0) > 10800 ||
      parts.size + added.length > 145 ||
      page.nets.length >= 95
    )
      finish();
    for (const p of members)
      if (!parts.has(p.id)) {
        const entry = describe(p);
        parts.add(p.id);
        seen.add(p.id);
        page.components.push(entry);
        size += entry.length;
      }
    if (line) {
      page.nets.push({ id: 'N' + (page.nets.length + 1), line });
      size += line.length;
    }
  }
  for (const net of index.nets.values()) {
    const label =
      (net.name || net.id).slice(0, 170) + (net.scope ? ' [' + net.scope.slice(0, 80) + ']' : '') + ' = ';
    let ends: string[] = [],
      ids: string[] = [],
      length = label.length;
    for (const pin of net.endpoints) {
      const owner = index.components.get(pin.componentId);
      const text =
        (owner ? ref(owner) : pin.componentId).slice(0, 140) +
        '.' +
        pin.pin.slice(0, 75) +
        (pin.pinName ? '(' + pin.pinName.slice(0, 85) + ')' : '');
      if (ends.length && (length + text.length > 1650 || ends.length >= 20)) {
        add(label + ends.join(', '), ids);
        ends = [];
        ids = [];
        length = label.length;
      }
      ends.push(text);
      ids.push(pin.componentId);
      length += text.length + 2;
    }
    add(label + (ends.join(', ') || '未列出端点'), ids);
  }
  for (const p of index.components.values()) if (!seen.has(p.id)) add('', [p.id]);
  finish();
  pages.forEach((ctx, i) => (ctx.target = '整图分段 ' + (i + 1) + '/' + pages.length));
  return pages.length ? pages : undefined;
}
