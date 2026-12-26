import type { CircuitIndex } from './circuit';
import type { ProjectPage } from './project-data';
import type { AssemblyPlan } from './assembly';

const ns = 'http://www.w3.org/2000/svg';
const elements = new Set('svg g defs pattern mask clipPath rect line polyline polygon path circle ellipse text tspan image use title desc'.split(' '));
const visual = new Set(('fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity ' +
  'opacity color font-size font-family font-style font-weight text-anchor dominant-baseline alignment-baseline baseline-shift letter-spacing white-space vector-effect shape-rendering display visibility clip-path mask').split(' '));
const geometry = new Set(('viewBox preserveAspectRatio x y dx dy x1 y1 x2 y2 width height transform points d cx cy r rx ry ' +
  'patternUnits patternContentUnits patternTransform maskUnits maskContentUnits clipPathUnits').split(' '));
const localId = /^[A-Za-z0-9_.:-]+$/;
const readId = (map: Record<string, string> | undefined, id: string) => map && Object.hasOwn(map, id) ? map[id] : undefined;

function paint(element: SVGElement, name: string, value: string) {
  if (!visual.has(name)) return;
  const local = /^url\(\s*#([A-Za-z0-9_.:-]+)\s*\)$/.exec(value);
  if (local) element.setAttribute(name, 'url(#jw-' + local[1] + ')');
  else if (/^[\w#.,%\s'"+-]+$/u.test(value)) element.setAttribute(name, value);
  else if (/^(?:rgb|rgba)\([\d.,% \t]+\)$/i.test(value)) element.setAttribute(name, value);
}

/** Reconstruct drawing primitives only, preserving local SVG references and electrical identities. */
export function schematicArt(page: ProjectPage, index: CircuitIndex): SVGSVGElement | undefined {
  if (!page.svg) return;
  const source = new DOMParser().parseFromString(page.svg, 'image/svg+xml').documentElement;
  if (source.localName !== 'svg' || source.namespaceURI !== ns) return;
  function copy(original: Element): SVGElement | undefined {
    if (original.namespaceURI !== ns || !elements.has(original.localName)) return;
    const item = document.createElementNS(ns, original.localName) as SVGElement;
    for (const attr of original.attributes) {
      const { name, value } = attr;
      if (name === 'id' && localId.test(value)) item.setAttribute('id', 'jw-' + value);
      else if (geometry.has(name)) item.setAttribute(name, value);
      else if (visual.has(name)) paint(item, name, value);
      else if (name === 'style') for (const entry of value.split(';')) {
        const i = entry.indexOf(':');
        if (i > 0) paint(item, entry.slice(0, i).trim(), entry.slice(i + 1).trim());
      }
      else if (attr.localName === 'href' && (original.localName === 'use' || original.localName === 'image')) {
        if (value.startsWith('#') && localId.test(value.slice(1))) item.setAttribute('href', '#jw-' + value.slice(1));
        else if (original.localName === 'image' && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(value)) item.setAttribute('href', value);
      }
    }
    for (const child of original.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const next = copy(child as Element);
        if (next) item.append(next);
      } else if (child.nodeType === Node.TEXT_NODE && /^(?:text|tspan|title|desc)$/.test(original.localName)) {
        item.append(document.createTextNode(child.textContent ?? ''));
      }
    }
    const type = original.getAttribute('c_partid');
    let key: string | undefined;
    if (type === 'part' || original.hasAttribute('data-component')) {
      const explicit = original.getAttribute('data-component') ?? '';
      const ids = new Set<string>();
      const add = (id: string | undefined) => { if (id && index.components.has(id)) ids.add(id); };
      add(index.components.has(explicit) ? explicit : index.componentFor('', explicit, page.id)?.id);
      for (const pin of original.querySelectorAll('[c_partid="part_pin"][id]')) add(readId(page.componentIds, pin.id.split('-')[0]));
      if (!ids.size) for (const label of original.querySelectorAll('text[c_partid="part_attr"]')) {
        const text = label.textContent?.trim();
        if (text) add(index.componentFor('', text, page.id)?.id);
      }
      if (ids.size === 1) key = 'component:' + [...ids][0];
    } else if (type === 'wire' || original.hasAttribute('data-net')) {
      const explicit = original.getAttribute('data-net') ?? '';
      const id = readId(page.wireIds, original.getAttribute('data-group-id') || original.id) ??
        (explicit ? index.netFor({ name: explicit, id: explicit, sheetId: page.id })?.id : undefined);
      if (id && index.nets.has(id)) key = 'net:' + id;
    }
    if (key) {
      item.dataset.key = key;
      if (key.startsWith('component:')) item.style.pointerEvents = 'bounding-box';
      else if (/^(?:polyline|line|path)$/.test(item.localName)) {
        const group = document.createElementNS(ns, 'g');
        group.dataset.key = key;
        delete item.dataset.key;
        const hit = item.cloneNode(false) as SVGElement;
        hit.removeAttribute('id');
        hit.setAttribute('fill', 'none'); hit.setAttribute('stroke', 'transparent');
        hit.setAttribute('stroke-width', '9'); hit.setAttribute('pointer-events', 'stroke');
        group.append(hit, item);
        return group;
      }
    }
    return item;
  }
  const svg = copy(source) as SVGSVGElement;
  if (!svg.hasAttribute('viewBox')) {
    const w = parseFloat(source.getAttribute('width') || ''), h = parseFloat(source.getAttribute('height') || '');
    if (!(w > 0 && h > 0)) return;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  }
  svg.removeAttribute('height'); svg.removeAttribute('width'); svg.classList.add('art');
  svg.setAttribute('aria-label', page.name + ' 原理图');
  return svg;
}

export function highlightArt(svg: SVGSVGElement, key: string, plan?: AssemblyPlan, route?:Pick<import('./path-impact').Route,'parts'|'nets'>) {
  svg.querySelectorAll('.selected-part,.selected-wire,.branch-part,.branch-wire').forEach(node => node.remove());
  const branch = new Set<string>();
  if (route) {
    for (const part of route.parts) branch.add('component:'+part);
    for (const net of route.nets) branch.add('net:'+net);
  } else if (plan?.branch?.junction) {
    for (const p of plan.parts) branch.add('component:' + p.id);
    branch.add('net:' + plan.branch.junction);
  }
  for (const match of svg.querySelectorAll<SVGGraphicsElement>('[data-key]')) {
    const identity = match.dataset.key!, selected = identity === key;
    if (!selected && !branch.has(identity)) continue;
    if (identity.startsWith('net:')) {
      const shape = match.localName === 'g' ? match.lastElementChild : match;
      if (!shape || !/^(?:path|polyline|line)$/.test(shape.localName)) continue;
      const mark = shape.cloneNode(false) as SVGElement;
      mark.removeAttribute('id'); mark.removeAttribute('data-key');
      mark.classList.add(selected ? 'selected-wire' : 'branch-wire');
      shape.after(mark);
    } else {
      const box = match.getBBox();
      const mark = document.createElementNS(ns, 'rect');
      mark.setAttribute('x', String(box.x - 2)); mark.setAttribute('y', String(box.y - 2));
      mark.setAttribute('width', String(box.width + 4)); mark.setAttribute('height', String(box.height + 4));
      mark.classList.add(selected ? 'selected-part' : 'branch-part');
      if (match.localName === 'g') match.append(mark);
      else { if (match.hasAttribute('transform')) mark.setAttribute('transform', match.getAttribute('transform')!); match.after(mark); }
    }
  }
}
