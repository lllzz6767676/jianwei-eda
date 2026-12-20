import {boardPaths} from './device-path';
import { explainTerms } from './reading-terms';
import { CircuitIndex } from './circuit';
import type { Component, Net } from './circuit';
import { mallLink } from './pricing';
import { catalogWidgets } from './catalog-widget';
import { boardHandbooks } from './handbook';
import { componentCard, netCard, netTitle, product, readMode, readings } from './reader';
import type { Mode } from './reader';
import { questionWidget } from './question-widget';
import type { AnalysisContext } from './analysis';

type Box = [number, number, number, number];
type Segment = [number, number, number, number];
interface Geometry {
  rects: Box[];
  segments?: Segment[];
}
interface RecordedCase {
  id: string;
  target: string;
  question: string;
  change?: { ref: string; pin: string; from: string; to: string };
  nets: AnalysisContext['nets'];
  findings: string[];
  replies: { model: string; service: string; date: string; answer?: string; error?: string; citations: string[]; warnings: string[];
    review?: { verdict: string; note: string } }[];
}
interface Board {
  catalog?:import('./catalog').CatalogItem[];
  components: Component[];
  nets: Net[];
  geometry: { width: number; height: number; components: Record<string, Geometry>; nets: Record<string, Geometry> };
  artwork: string;
  analysis: { board: AnalysisContext; objects: Record<string, AnalysisContext> };
  recorded: RecordedCase[];
}

const board: Board = JSON.parse(document.querySelector('#board-data')!.textContent!);
const index = new CircuitIndex(board.components, board.nets);
const boardManuals=boardHandbooks(index);
const picker = document.querySelector<HTMLSelectElement>('#object-picker')!;
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('#mode button[data-mode]')];
const drawing = document.querySelector<SVGSVGElement>('#schematic')!;
const viewport = document.querySelector<HTMLElement>('#drawing-view')!;
const selection = document.querySelector<HTMLElement>('#selection')!;
const reviewPanel = questionWidget(document.querySelector<HTMLElement>('#ask')!, document.querySelector<HTMLElement>('#recorded')!);
const catalog=catalogWidgets(board.catalog);
const status = document.querySelector<HTMLElement>('#selection-status')!;
const zoomIn = document.querySelector<HTMLButtonElement>('#zoom-in')!;
const zoomOut = document.querySelector<HTMLButtonElement>('#zoom-out')!;
const objects = new Map<string, { card: ReturnType<typeof componentCard>; bounds: Geometry; code?: string; href?: string }>();
const mobile = matchMedia('(max-width: 860px)');

let mode: Mode = 'beginner';
let current: string | undefined;
let zoom = 1;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function shape<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
}

function addTargets(layer: SVGGElement, key: string, geometry: Geometry, labels: boolean): void {
  const group = shape('g', { class: 'hotspot', 'data-key': key });
  if (labels) {
    for (const [x, y, width, height] of geometry.rects) group.append(shape('rect', { x, y, width, height, rx: 1.5 }));
  } else {
    for (const [x1, y1, x2, y2] of geometry.segments ?? []) group.append(shape('line', { x1, y1, x2, y2 }));
  }
  if (!group.childElementCount) return;
  layer.append(group);
}

const componentOptions = element('optgroup');
componentOptions.label = '元件';
const netOptions = element('optgroup');
netOptions.label = '线路';
for (const component of board.components) {
  const key = `component:${component.id}`;
  const card = componentCard(index, component);
  const identity = product(component);
  objects.set(key, { card, bounds: board.geometry.components[component.id], code: identity.code, href: mallLink(identity) });
  componentOptions.append(new Option(card.title, key));
}
for (const net of board.nets) {
  const key = `net:${net.id}`;
  objects.set(key, { card: netCard(index, net), bounds: board.geometry.nets[net.id] });
  netOptions.append(new Option(netTitle(index, net), key));
}
picker.append(componentOptions, netOptions);

const rectangles = [...objects.values()].flatMap(({ bounds }) => bounds.rects);
const segments = [...objects.values()].flatMap(({ bounds }) => bounds.segments ?? []);
const left = Math.max(0, Math.min(...rectangles.map(r => r[0]), ...segments.flatMap(s => [s[0], s[2]])) - 18);
const top = Math.max(0, Math.min(...rectangles.map(r => r[1]), ...segments.flatMap(s => [s[1], s[3]])) - 15);
const right = Math.min(board.geometry.width, Math.max(...rectangles.map(r => r[0] + r[2]), ...segments.flatMap(s => [s[0], s[2]])) + 18);
const bottom = Math.min(board.geometry.height, Math.max(...rectangles.map(r => r[1] + r[3]), ...segments.flatMap(s => [s[1], s[3]])) + 15);
const viewWidth = right - left;
const viewHeight = bottom - top;
drawing.setAttribute('viewBox', `${left} ${top} ${viewWidth} ${viewHeight}`);
drawing.append(shape('image', { href: board.artwork, width: board.geometry.width, height: board.geometry.height, 'pointer-events': 'none' }));
const wires = shape('g', {});
const labels = shape('g', {});
const bodies = shape('g', {});
for (const [key, { bounds, card }] of objects) {
  if (card.kind === 'net') addTargets(wires, key, bounds, false);
  addTargets(card.kind === 'net' ? labels : bodies, key, bounds, true);
}
const highlight = shape('g', { 'pointer-events': 'none', class: 'highlight' });
drawing.append(wires, labels, bodies, highlight);

function fitScale(): number {
  // Scrollbars appear at higher zoom levels. Use the same full drawing area when returning to fit.
  return Math.min(viewport.offsetWidth / viewWidth, (viewport.offsetHeight - viewport.clientTop) / viewHeight);
}

function resize(): void {
  const scale = fitScale() * zoom;
  const height = viewHeight * scale;
  drawing.style.width = `${viewWidth * scale}px`;
  drawing.style.height = `${height}px`;
  drawing.style.marginTop = `${Math.max(0, (viewport.clientHeight - height) / 2)}px`;
  zoomIn.disabled = zoom >= 8;
  zoomOut.disabled = zoom <= 1;
}

function center(x: number, y: number): void {
  const scale = fitScale() * zoom;
  viewport.scrollLeft = (x - left) * scale - viewport.clientWidth / 2;
  viewport.scrollTop = (y - top) * scale - viewport.clientHeight / 2;
}

function setZoom(next: number): void {
  const scale = fitScale() * zoom;
  const x = left + (viewport.scrollLeft + viewport.clientWidth / 2) / scale;
  const y = top + (viewport.scrollTop + viewport.clientHeight / 2 - parseFloat(drawing.style.marginTop || '0')) / scale;
  zoom = Math.min(8, Math.max(1, next));
  resize();
  center(x, y);
}

function locate(key: string): void {
  const bounds = objects.get(key)?.bounds;
  if (!bounds) return;
  const rectangle = bounds.rects[0];
  const segment = bounds.segments?.[0];
  if (!rectangle && !segment) return;
  const [x, y] = rectangle
    ? [rectangle[0] + rectangle[2] / 2, rectangle[1] + rectangle[3] / 2]
    : [(segment![0] + segment![2]) / 2, (segment![1] + segment![3]) / 2];
  zoom = Math.max(zoom, mobile.matches ? 4 : 2);
  resize();
  center(x, y);
}

function evidence(title: string, items: string[]): HTMLDetailsElement | undefined {
  if (!items.length) return undefined;
  const details = element('details', undefined, 'evidence');
  const list = element('ul');
  for (const item of items) list.append(element('li', item));
  details.append(element('summary', title), list);
  return details;
}

const recordPanel = document.querySelector<HTMLDetailsElement>('#recorded')!;
const recordPicker = document.querySelector<HTMLSelectElement>('#recorded-case')!;
const recordTitles: Record<string,string> = {
  indicator: 'R14 · 原图的程序指示灯', 'rewired-indicator': 'R14 · 改接到 3V3 的副本',
  reset: 'NRST · 按住和松开按钮', supply: 'C6 · 芯片突然多用电', board: '整板 · 供电和调试',
};
for (const item of board.recorded) recordPicker.add(new Option(recordTitles[item.id] || item.target, item.id));
recordPanel.hidden = !board.recorded.length;

function renderRecord() {
  const item = board.recorded.find(row => row.id === recordPicker.value);
  if (!item) return;
  const change = item.change;
  document.querySelector('#recorded-scope')!.textContent = change
    ? '此题使用改接副本。' + change.ref + '.' + change.pin + ' 从 ' + change.from + ' 改到 ' + change.to + '。左侧图纸显示原图。'
    : '以下原文来自对这张 STM32 原图的 API 实测，可离线阅读。';
  document.querySelector('#recorded-question')!.textContent = item.question;
  const facts = document.querySelector<HTMLElement>('#recorded-findings')!;
  facts.hidden = !item.findings.length;
  facts.replaceChildren(element('strong', '由本题网表核对'), ...item.findings.map(line => element('p', line)));
  const container = document.querySelector<HTMLElement>('#recorded-replies')!;
  const replies = item.replies.map(reply => {
    const details = element('details');
    details.append(element('summary', reply.model), element('small', reply.date + ' · ' + reply.service + ' API'));
    for (const warning of reply.warnings) details.append(element('p', warning, 'ask-warning'));
    if (reply.review) {
      const aside = element('aside', undefined, 'record-review');
      aside.dataset.verdict = reply.review.verdict;
      aside.append(element('strong', '原文复核 · ' + reply.review.verdict), element('p', reply.review.note));
      details.append(aside);
    }
    details.append(element('p', reply.answer || '未取得可核对的回答。' + (reply.error || '')));
    const pins = evidence('核对这份回答引用的接线', item.nets.filter(net => reply.citations.includes(net.id)).map(net => net.id + '　' + net.line));
    if (pins) details.append(pins);
    return details;
  });
  const firstAvailable = item.replies.findIndex(reply => Boolean(reply.answer));
  if (firstAvailable >= 0) replies[firstAvailable].open = true;
  container.replaceChildren(...replies);
}
recordPicker.addEventListener('change', renderRecord);

function render(): void {
  const entry = current && objects.get(current);
  if (!entry) return;
  const { card, code, href } = entry;
  reviewPanel.update({ selected: board.analysis.objects[current!], board: board.analysis.board, panelPaths:boardPaths(index), boardManuals:boardManuals,selectedManuals:card.handbook?.materials },card.needsModelSummary,mode);
  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  const article = element('article');
  const head = element('div', undefined, 'part-head');
  head.append(element('h2', card.title, 'part-title'));
  const detail = card.kind === 'component' ? card.detail : `连着 ${card.endpoints.length} 个引脚`;
  if (detail) head.append(element('p', detail, 'part-detail'));
  article.append(head);
  for (const reading of readings) {
    if (mode !== reading.mode && mode !== 'both') continue;
    const section = element('section', undefined, 'reading');
    section.dataset.mode = reading.mode;
    section.append(element('h3', reading.title), element('p', card[reading.mode]));
    if(reading.mode==='beginner')explainTerms(section,card.beginner);
    article.append(section);
  }
  const sources = reviewPanel.mount(article, JSON.stringify([current, mode]),card);
  const market = catalog.render(card);
  sources.append(market.manuals);
  article.append(market.price);
  if (href && !market.price.querySelector('a')) {
    const link = element('a', code ? `${code} · 去立创商城看价格` : '去立创商城看价格', 'mall');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    article.append(link);
  }
  const links = evidence('对照图上的接线', card.evidence);
  const pins = evidence(`查看全部接线（${card.endpoints.length}）`, card.endpoints);
  if (links) sources.append(links);
  if (pins) sources.append(pins);
  selection.replaceChildren(article);
}

function choose(key: string, reveal = false): void {
  const entry = objects.get(key);
  if (!entry) return;
  if (key !== current && board.recorded.length) {
    const record = board.recorded.find(item => item.target === board.analysis.objects[key].target && !item.change);
    recordPicker.value = record?.id ?? 'board';
    renderRecord();
  }
  current = key;
  picker.value = key;
  const matches = [...drawing.querySelectorAll<SVGGElement>('.hotspot')].filter(group => group.dataset.key === key);
  highlight.replaceChildren(...matches.map(group => {
    const copy = group.cloneNode(true) as SVGGElement;
    copy.removeAttribute('data-key');
    copy.classList.add('active');
    return copy;
  }));
  status.textContent = `已选中 ${entry.card.title}`;
  render();
  if (reveal && mobile.matches) selection.scrollIntoView({ block: 'nearest' });
}

interface Drag {
  id: number;
  x: number;
  y: number;
  left: number;
  top: number;
  moved: boolean;
}
let drag: Drag | undefined;
let dragged = false;
viewport.addEventListener('pointerdown', event => {
  dragged = false;
  if (event.pointerType !== 'mouse' || event.button !== 0 || zoom === 1) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, moved: false };
});
viewport.addEventListener('pointermove', event => {
  if (!drag || drag.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  if (!drag.moved) viewport.setPointerCapture(event.pointerId);
  drag.moved = true;
  viewport.classList.add('dragging');
  viewport.scrollLeft = drag.left - dx;
  viewport.scrollTop = drag.top - dy;
});
function stopDrag(event: PointerEvent): void {
  if (!drag || drag.id !== event.pointerId) return;
  dragged = drag.moved;
  drag = undefined;
  viewport.classList.remove('dragging');
}
window.addEventListener('pointerup', stopDrag);
window.addEventListener('pointercancel', stopDrag);
drawing.addEventListener('click', event => {
  if (dragged || !(event.target instanceof Element)) return;
  const key = event.target.closest<SVGGElement>('.hotspot')?.dataset.key;
  if (key) choose(key, true);
});
picker.addEventListener('change', () => { choose(picker.value); locate(picker.value); });
for (const button of modeButtons) button.addEventListener('click', () => { mode = readMode(button.dataset.mode); render(); });
zoomIn.addEventListener('click', () => setZoom(zoom * 1.5));
zoomOut.addEventListener('click', () => setZoom(zoom / 1.5));
document.querySelector('#zoom-fit')!.addEventListener('click', () => {
  zoom = 1;
  resize();
  viewport.scrollTo(0, 0);
});
document.querySelector('#locate')!.addEventListener('click', () => {
  if (current) locate(current);
  if (mobile.matches) viewport.scrollIntoView({ block: 'nearest' });
});

new ResizeObserver(resize).observe(viewport);
resize();
const exampleComponent = board.components.find(component => component.ref === 'R14') ?? board.components[0];
if (exampleComponent) choose(`component:${exampleComponent.id}`);
