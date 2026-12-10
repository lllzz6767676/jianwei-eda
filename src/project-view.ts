import { CircuitIndex } from './circuit';
import type { ProjectData, RecordedQuestion } from './project-data';
import { componentCard, netCard, netTitle, readMode, type Card, type Mode } from './reader';
import { makeAnalysisContext } from './analysis';
import { questionWidget } from './question-widget';
import { calculationWidget } from './calculation-widget';
import { schematicArt, highlightArt } from './project-art';

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
const project: ProjectData = JSON.parse(get('project-data').textContent!);
const pages = project.schematics.flatMap(s => s.pages.map(p => ({ schematic: s, page: p })));
const pagesMenu = get<HTMLSelectElement>('page-picker'), picker = get<HTMLSelectElement>('object-picker');
const drawing = get('drawing'), selection = get('selection');
const updateQuestions = questionWidget(get('ask'));
let index: CircuitIndex, board: ReturnType<typeof makeAnalysisContext>;
let mode: Mode = 'both', zoom = 1, art: SVGSVGElement | undefined;
const calculationCards = new Map<string, HTMLDetailsElement>();
const sort = new Intl.Collator('zh-CN', { numeric: true });
document.title = project.title + ' · 见微原理图点读';
get('project-title').textContent = project.title;
if (project.notice) {
  get('project-notice').textContent = project.notice;
  get('project-notice').hidden = false;
}
for (const [i, row] of pages.entries()) pagesMenu.add(new Option(row.schematic.name + ' / ' + row.page.name, String(i)));

function link(key: string, title: string, cls: string) {
  const node = element('button', title, cls);
  node.type = 'button'; node.dataset.key = key;
  return node;
}
function showConnections() {
  const list = element('div', undefined, 'connections');
  for (const net of index.nets.values()) {
    const row = element('div', undefined, 'connection-row');
    row.append(link('net:' + net.id, net.name || net.id, 'net'));
    for (const pin of net.endpoints) {
      const part = index.components.get(pin.componentId);
      if (part) row.append(link('component:' + part.id, part.ref + '.' + pin.pin + (pin.pinName && pin.pinName !== pin.pin ? ' / ' + pin.pinName : ''), 'end'));
    }
    list.append(row);
  }
  const isolated = [...index.components.values()].filter(p => !index.netsFor(p.id).length);
  if (isolated.length) {
    const row = element('div', '未列出连网引脚', 'connection-row');
    for (const part of isolated) row.append(link('component:' + part.id, part.ref, 'end'));
    list.append(row);
  }
  drawing.append(list);
}
function showDetails(title: string, items: string[]) {
  if (!items.length) return;
  const details = element('details', undefined, 'selection-details');
  const list = element('ul');
  for (const item of items) list.append(element('li', item));
  details.append(element('summary', title), list); selection.append(details);
}

function showRecords(records: RecordedQuestion[]) {
  const root = get('records');
  root.replaceChildren(); root.hidden = !records.length;
  for (const record of records) {
    const group = element('details', undefined, 'record-group');
    group.append(element('summary', (record.key === 'board' ? '整板' : '当前对象') + ' · ' + record.answers.length + ' 份 API 实测原文'),
      element('p', record.question));
    for (const a of record.answers) {
      const row = element('details', undefined, 'record-answer');
      row.append(element('summary', a.model + ' · ' + (a.review?.verdict || '未取得正文')));
      if (a.review) row.append(element('p', '接线复核 · ' + a.review.note, 'record-note'));
      row.append(element('p', a.answer || a.error || '未取得可读回答。'));
      const cites = element('ul');
      for (const n of a.sources) cites.append(element('li', n.id + '　' + n.line));
      row.append(cites, element('small', 'API 调用结束 · ' + a.finishedAt));
      group.append(row);
    }
    root.append(group);
  }
}
function renderCard(card: Card) {
  selection.replaceChildren(element('h2', card.title, 'part-title'));
  if (card.detail) selection.append(element('div', card.detail, 'detail'));
  for (const [type, title, text] of [['beginner', card.kind === 'component' ? '入门 · 要不要装' : '入门 · 这根线做什么', card.beginner],
    ['engineer', '工程师 · 作用与依据', card.engineer]]) {
    if (mode !== 'both' && mode !== type) continue;
    const section = element('section', undefined, 'reading');
    section.append(element('h3', title), element('p', text)); selection.append(section);
  }
  if (mode !== 'beginner' && card.calculation) {
    let widget = calculationCards.get(picker.value);
    if (!widget) { widget = calculationWidget(card.calculation); calculationCards.set(picker.value, widget); }
    selection.append(widget);
  }
  showDetails('对照网表接线', card.evidence);
  showDetails('全部端点（' + card.endpoints.length + '）', card.endpoints);
}
function select() {
  const key = picker.value;
  const i = key.indexOf(':'), kind = key.slice(0, i), id = key.slice(i + 1);
  const part = kind === 'component' ? index.components.get(id) : undefined;
  const net = kind === 'net' ? index.nets.get(id) : undefined;
  if (part) renderCard(componentCard(index, part));
  else if (net) renderCard(netCard(index, net));
  else selection.replaceChildren(element('p', '这张图还没有可点读的网表对象。'));
  if (art) highlightArt(art, key);
  else for (const button of drawing.querySelectorAll<HTMLElement>('[data-key]')) button.setAttribute('aria-pressed', String(button.dataset.key === key));
  updateQuestions({ board, selected: part || net ? makeAnalysisContext(index, part ? 'component' : 'net', id) : undefined });
  showRecords((pages[Number(pagesMenu.value)].schematic.records ?? []).filter(r => r.key === key || r.key === 'board'));
}
function openPage() {
  calculationCards.clear();
  const { schematic, page } = pages[Number(pagesMenu.value)];
  index = new CircuitIndex(schematic.components, schematic.nets); board = makeAnalysisContext(index, 'board');
  get('counts').textContent = '本原理图 · ' + index.components.size + ' 个元件 · ' + index.nets.size + ' 条网络';
  const parts = element('optgroup'), nets = element('optgroup');
  parts.label = '元件'; nets.label = '网络';
  for (const part of [...index.components.values()].sort((a, b) => sort.compare(a.ref, b.ref))) {
    parts.append(new Option([part.ref, part.value || part.model].filter(Boolean).join('　'), 'component:' + part.id));
  }
  for (const net of [...index.nets.values()].sort((a, b) => sort.compare(a.name, b.name))) nets.append(new Option(netTitle(index, net), 'net:' + net.id));
  picker.replaceChildren(parts, nets);
  drawing.replaceChildren(); zoom = 1;
  art = schematicArt(page, index);
  if (art) { art.style.width = '100%'; drawing.append(art); }
  else showConnections();
  get('zoom').hidden = !art;
  get('drawing-title').textContent = art ? page.name + ' · 原理图' : '网表连接视图';
  get('drawing-note').textContent = art ? '点图上的元件或导线查看接线。也可以在右侧按位号和网名选择。' :
    '此图页没有可显示的原始图形。每行是一条网表网络，点网名或引脚可查看作用和判断依据。';
  const first = art?.querySelector<SVGElement>('[data-key^="component:"]')?.dataset.key;
  if (first) picker.value = first;
  const recorded = schematic.records?.find(r => r.key !== 'board');
  if (recorded) picker.value = recorded.key;
  select();
}
drawing.addEventListener('click', event => {
  const target = (event.target as Element).closest<HTMLElement>('[data-key]');
  if (target?.dataset.key) { picker.value = target.dataset.key; select(); }
});
get('mode').addEventListener('click', event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-mode]');
  if (!button || button.dataset.mode === mode) return;
  mode = readMode(button.dataset.mode);
  for (const b of get('mode').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b === button));
  select();
});
get('zoom').addEventListener('click', event => {
  const b = (event.target as Element).closest<HTMLButtonElement>('button');
  if (!b || !art) return;
  zoom = b.id === 'fit' ? 1 : Math.min(8, Math.max(1, zoom * Number(b.dataset.factor)));
  art.style.width = zoom * 100 + '%';
});
pagesMenu.addEventListener('change', openPage);
picker.addEventListener('change', select);
openPage();
