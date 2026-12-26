import {boardPaths} from './device-path';
import {pinWidget,type PinState} from './pin-widget';
import type {Point,Trace} from './pin-reading';
import {pinMap} from './pin-map';
import { explainTerms } from './reading-terms';
import {roleLine} from './stage-widget';
import {firstRoutes} from './board-guide';
import {openReview,reviewActions} from './review-space';
import { lessonWidget, openGuide } from './guide-widget';
import { CircuitIndex } from './circuit';
import { pathImpact } from './path-impact';
import { pathWidget } from './path-widget';
import { encodeProjectData, type ProjectData, type ProjectReference, type RecordedQuestion, type SchematicData } from './project-data';
import { componentCard, netCard, netTitle, readMode, readings, type Card, type Mode } from './reader';
import { makeAnalysisContext } from './analysis';
import { questionWidget } from './question-widget';
import { calculationWidget } from './calculation-widget';
import { schematicArt, highlightArt } from './project-art';
import { assemblyWidget, designWarning } from './assembly-widget';
import { catalogWidgets } from './catalog-widget';
import { openBoard } from './board-widget';
import { openRevisionPair } from './revision-widget';
import { makeRevision } from './revision';
import { BoardPlan } from './board-plan';
import { boardHandbooks, type ManualPart } from './handbook';
import { boardPages } from './board-pages';
import { assemblyPlan, assemblyVerdict, savedAssembly, validAssembly, type AssemblyPlan, type SavedAssembly } from './assembly';

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
// Capture the original viewer before any form values, model answers or visual selections enter the DOM.
const shell = document.documentElement.cloneNode(true) as HTMLElement;
shell.querySelector('#project-data')!.textContent = '';
const project: ProjectData = JSON.parse(get('project-data').textContent!);
const catalog=catalogWidgets(project.catalog, row=>{
  project.catalog=[...(project.catalog??[]).filter(r=>r.code!==row.code),row];
});
const pages = project.schematics.flatMap(s => s.pages.map(p => ({ schematic: s, page: p })));
const pagesMenu = get<HTMLSelectElement>('page-picker'), picker = get<HTMLSelectElement>('object-picker');
const drawing = get('drawing'), selection = get('selection');
const diagram=element('div');
drawing.before(diagram);
const reviewPanel = questionWidget(get('ask'), get('records'));
let index: CircuitIndex, board: ReturnType<typeof makeAnalysisContext>;
let boardManuals:ManualPart[]=[];
let segments:ReturnType<typeof boardPages>;
let opening = project.start;
let mode: Mode = readMode(opening?.mode), zoom = 1, art: SVGSVGElement | undefined;
type Choice = { plan: AssemblyPlan; saved: SavedAssembly };
const decisions = new Map<SchematicData, Map<string, Choice>>();
function choicesFor(s: SchematicData, circuit: CircuitIndex) {
  const known = decisions.get(s);
  if (known) return known;
  const choices = new Map<string, Choice>();
  for (const entry of Array.isArray(s.assemblyChoices) ? s.assemblyChoices : []) {
    const part = entry && circuit.components.get(entry.partId);
    if (!part) continue;
    const plan = assemblyPlan(circuit, part), saved = validAssembly(plan, entry);
    if (saved) choices.set(plan.key, { plan, saved });
  }
  decisions.set(s, choices);
  return choices;
}
function currentChoices() { return choicesFor(pages[Number(pagesMenu.value)].schematic, index); }
const calculationCards = new Map<string, HTMLDetailsElement>();
const sort = new Intl.Collator('zh-CN', { numeric: true });
document.title = project.title + ' · 见微原理图点读';
get('project-title').textContent = project.title;
if (project.notice) {
  get('project-notice').textContent = project.notice;
  get('project-notice').hidden = false;
}
for (const [i, row] of pages.entries()) pagesMenu.add(new Option(row.schematic.name + ' / ' + row.page.name, String(i)));
const initialPage = opening && pages.findIndex(p => p.schematic.id === opening!.schematic && p.page.id === opening!.page);
if (typeof initialPage === 'number' && initialPage >= 0) pagesMenu.value = String(initialPage);
else opening = undefined;
function paintMode() {
  for (const b of get('mode').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
}
paintMode();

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
      if (part){
        const end=link('component:' + part.id, part.ref + '.' + pin.pin + (pin.pinName && pin.pinName !== pin.pin ? ' / ' + pin.pinName : ''), 'end');
        end.dataset.pin=pin.pin;end.dataset.net=net.id;row.append(end);
      }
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
function showDetails(parent: HTMLElement, title: string, items: string[]) {
  if (!items.length) return;
  const details = element('details', undefined, 'selection-details');
  const list = element('ul');
  for (const item of items) list.append(element('li', item));
  details.append(element('summary', title), list); parent.append(details);
}

function showReferences(parent: HTMLElement, references: ProjectReference[]) {
  for (const reference of references) {
    const details = element('details', undefined, 'selection-details');
    const list = element('ul');
    for (const item of reference.items) {
      const line = element('li', item.text);
      if (item.url) {
        try {
          const url = new URL(item.url);
          if (url.protocol === 'https:' && !url.username && !url.password) {
            const anchor = element('a', item.link ?? '查看来源');
            anchor.href = url.href; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer';
            line.append(' ', anchor);
          }
        } catch { /* Keep the text when a source link is invalid. */ }
      }
      list.append(line);
    }
    details.append(element('summary', reference.title), list);
    parent.append(details);
  }
}

function showRecords(records: RecordedQuestion[]) {
  const root = get('records');
  root.replaceChildren(); root.hidden = !records.length;
  const labels = {
    'independent-first-pass': '模型首答通过自动评分', 'model-retry': '模型复答通过自动评分', 'local-review': '由本机复核接管',
    'needs-confirmation': '装配待确认', 'needs-review': '模型原答待复核', 'no-answer': '未取得可读模型原文',
  };
  for (const record of records) {
    const group = element('details', undefined, 'record-group');
    group.append(element('summary', (record.key === 'board' ? '整板' : '当前对象') + ' · ' + record.answers.length + ' 款模型实测记录'),
      element('p', record.question));
    for (const a of record.answers) {
      const row = element('details', undefined, 'record-answer');
      row.append(element('summary', a.model + ' · ' + (a.review?.verdict || (a.answer ? '待复核' : '未取得正文'))));
      if (a.automation) {
        row.append(element('p', '自动核对 · ' + labels[a.automation.status], 'record-automation'));
        if (a.automation.check === 'single-branch') row.append(element('p', '实测时的单边接线核对未发现冲突。'));
        const presentation = a.automation.presentation;
        if (presentation) {
          const label = presentation.status === 'package-review' ? '本机按同一封装的实际引脚复核' :
            '当前点读页采用本机结论' + (presentation.status === 'needs-confirmation' ? ' · 装配待确认' : '');
          row.append(element('p', label, 'record-presentation'));
        }
        const conclusion = presentation?.conclusion || a.automation.conclusion;
        if (conclusion) row.append(element('p', conclusion));
        for (const issue of new Set([...(presentation?.warnings ?? []), ...(a.automation.issues ?? [])])) row.append(element('p', issue));
      }
      if (a.review) row.append(element('p', '人工复核 · ' + a.review.note, 'record-note'));
      row.append(element('p', a.answer || a.error || '未取得可读回答。'));
      const cites = element('ul');
      for (const n of a.sources) cites.append(element('li', n.id + '　' + n.line));
      row.append(cites, element('small', 'API 调用结束 · ' + a.finishedAt));
      group.append(row);
    }
    root.append(group);
  }
}
function showPlan() {
  const list = get('assembly-list'), choices = currentChoices();
  const candidates = new Set<string>();
  list.replaceChildren();
  for (const { plan, saved } of choices.values()) {
    const { status } = assemblyVerdict(plan, saved);
    if (status === '省装候选') for (const part of plan.parts) candidates.add(part.id);
    const go = nodeForChoice(plan, saved, status);
    list.append(go);
  }
  get('assembly-summary').textContent = choices.size ? '已记录 ' + choices.size + ' 项功能需求，省装候选 ' + candidates.size + ' 个装配位。' :
    '点图上的元件，选出这次装板需要的功能。';
}
function nodeForChoice(plan: AssemblyPlan, saved: SavedAssembly, status: string) {
  const go = link('component:' + saved.partId, plan.parts.map(p => p.ref).join('、') + ' · ' + status, 'plan-entry');
  go.addEventListener('click', () => {
    picker.value = go.dataset.key!; select();
    selection.scrollIntoView({ block: 'nearest' });
  });
  return go;
}
function locateObject(key:string){
  const s=pages[Number(pagesMenu.value)].schematic;
  const part=key.startsWith('component:')?index.components.get(key.substring(10)):undefined;
  const sheet=part?.sheetId;
  const page=sheet&&s.pages.find(p=>p.id===sheet);
  if(page&&page!==pages[Number(pagesMenu.value)].page){
    pagesMenu.value=String(pages.findIndex(row=>row.schematic===s&&row.page===page));
    opening={schematic:s.id,page:page.id,object:key,mode};
    openPage();
  }else if([...picker.options].some(o=>o.value===key)){
    picker.value=key;select();
  }
  selection.scrollIntoView({block:'nearest'});
}
get('guide-open').addEventListener('click',()=>openGuide(index,mode,undefined,locateObject,reviewPanel.boardAction(index)));
function requestReview(details=false,point?:Point){
  const {page,schematic:s}=pages[Number(pagesMenu.value)];
  openReview(index,{mode,key:picker.value,title:s.name,page:page.name,details,point,joint:s.joint,locate:locateObject,reviewModels:reviewPanel.reviewModels,
    choices:[...currentChoices().values()].map(c=>c.saved)});
}
get('pair-open').addEventListener('click',()=>requestReview());
let pinState:PinState={stack:[]};
function markPin(point:Point,path?:Trace){
  const points=path?[point,...path.via,path.end]:[point];
  const nets=path?.nets??[point.net];
  if(art){
    highlightArt(art,'component:'+point.id,undefined,{parts:points.map(p=>p.id),nets});
    return;
  }
  for(const item of drawing.querySelectorAll<HTMLElement>('[data-key]')){
    const lit=item.dataset.pin?points.some(p=>item.dataset.key==='component:'+p.id&&item.dataset.pin===p.pin&&item.dataset.net===p.net):
      nets.some(n=>item.dataset.key==='net:'+n);
    item.toggleAttribute('data-jp-lit',lit);
  }
  const first=drawing.querySelector<HTMLElement>('[data-jp-lit]');
  if(first){
    const dy=first.getBoundingClientRect().top-drawing.getBoundingClientRect().top;
    if(dy<0||dy>drawing.clientHeight-50)drawing.scrollTop+=dy-28;
  }
}
function renderCard(card: Card, references: ProjectReference[]) {
  selection.replaceChildren(element('h2', card.title, 'part-title'));
  if (card.detail) selection.append(element('div', card.detail, 'detail'));
  designWarning(selection,card.assembly);
  selection.append(roleLine(card),reviewActions(requestReview));
  selection.append(pinWidget(index,picker.value,{state:pinState,expert:mode==='engineer',
    diagram:art?undefined:(r,visit)=>{
      const map=pinMap(index,r,visit,path=>markPin(r.at,path));
      diagram.replaceChildren();
      if(map)diagram.append(map);
    },
    review:point=>requestReview(true,point),models:reviewPanel.reviewModels,mark:markPin}));
  for (const reading of readings) {
    if (mode !== 'both' && mode !== reading.mode) continue;
    const section = element('section', undefined, 'reading');
    section.dataset.mode = reading.mode;
    section.append(element('h3', reading.title), element('p', card[reading.mode]));
    if(reading.mode==='beginner')explainTerms(section,card.beginner);
    selection.append(section);
  }
  if(card.lesson)selection.append(lessonWidget(card.lesson,locateObject,mode));
  if (card.kind==='component') {
    const key=picker.value;
    const current=art;
    const report=pathImpact(index,new Set([key.slice('component:'.length)]));
    selection.append(pathWidget(report,current ? path=>highlightArt(current,key,card.assembly,path) : undefined));
  }
  const sources = reviewPanel.mount(selection, JSON.stringify([pagesMenu.value, picker.value, mode]),card);
  const market = catalog.render(card);
  sources.append(market.manuals);
  selection.append(market.price);
  const plan = card.assembly;
  if (plan) {
    const choices = currentChoices(), partId = picker.value.slice('component:'.length);
    const widget = assemblyWidget(plan, choices.get(plan.key)?.saved, intent => {
      const saved = savedAssembly(plan, partId, intent);
      if (saved) choices.set(plan.key, { plan, saved });
      else choices.delete(plan.key);
      showPlan();
    });
    selection.append(widget);
  }
  showReferences(selection, references);
  if (mode !== 'beginner' && card.calculation) {
    let widget = calculationCards.get(picker.value);
    if (!widget) { widget = calculationWidget(card.calculation); calculationCards.set(picker.value, widget); }
    sources.prepend(widget);
  }
  showDetails(sources, '对照网表接线', card.evidence);
  showDetails(sources, '全部端点（' + card.endpoints.length + '）', card.endpoints);
}
let lastFocus = '';
function select(point?:Point) {
  diagram.replaceChildren();
  const key = picker.value;
  get('guide-open').textContent=mode==='engineer'?'项目速览与整图导读':'整图导读';
  const focus = pagesMenu.value+'|'+key;
  pinState.stop?.();
  if(lastFocus!==focus||point)pinState={point,stack:[]};
  const pane = selection.closest('aside');
  if(lastFocus!==focus && pane)pane.scrollTop=0;
  lastFocus=focus;
  const i = key.indexOf(':'), kind = key.slice(0, i), id = key.slice(i + 1);
  const part = kind === 'component' ? index.components.get(id) : undefined;
  const net = kind === 'net' ? index.nets.get(id) : undefined;
  const schematic = pages[Number(pagesMenu.value)].schematic;
  const card = part ? componentCard(index, part) : net ? netCard(index, net) : undefined;
  const custom = part && schematic.partReadings?.[part.id];
  reviewPanel.update({ board, panelPaths:boardPaths(index), boardManuals, pages: segments, selectedManuals: card?.handbook?.materials,
    selected: part || net ? makeAnalysisContext(index, part ? 'component' : 'net', id, { followConnectedDevices: true }) : undefined }, !custom && card?.needsModelSummary,mode);
  if (card) renderCard(custom ? { ...card, ...custom, needsModelSummary:undefined } : card, schematic.references ?? []);
  else {
    selection.replaceChildren(element('p', '这张图还没有可点读的网表对象。'));
    reviewPanel.mount(selection, 'no-selection');
  }
  if (art) {
    if(!pinState.point||!point&&!pinState.stack.length)highlightArt(art, key, card?.assembly);
  }
  else for (const button of drawing.querySelectorAll<HTMLElement>('[data-key]')) button.setAttribute('aria-pressed', String(button.dataset.key === key));
  showRecords((schematic.records ?? []).filter(r => r.key === key || r.key === 'board'));
}
function openPage() {
  pinState.stop?.();pinState={stack:[]};
  calculationCards.clear();
  const { schematic, page } = pages[Number(pagesMenu.value)];
  index = new CircuitIndex(schematic.components, schematic.nets); board = makeAnalysisContext(index, 'board');
  boardManuals=boardHandbooks(index);
  segments=boardPages(index,board);
  const preview=get('board-overview');
  preview.replaceChildren();
  for(const route of firstRoutes(index)){
    const link=element('button',route.label);
    link.onclick=()=>openGuide(index,mode,route.key,locateObject,reviewPanel.boardAction(index));
    preview.append(link);
  }
  preview.hidden=!preview.childElementCount;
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
  get('drawing-note').textContent = page.note ?? (art ? '点图上的元件或导线查看接线。也可以在右侧按位号和网名选择。' :
    '此图页没有可显示的原始图形。每行是一条网表网络，点网名或引脚可查看作用和判断依据。');
  const first = art?.querySelector<SVGElement>('[data-key^="component:"]')?.dataset.key;
  if (first) picker.value = first;
  const recorded = schematic.records?.find(r => r.key !== 'board');
  if (recorded) picker.value = recorded.key;
  if (page.startObject && [...picker.options].some(option => option.value === page.startObject)) picker.value = page.startObject;
  const reviewed = [...currentChoices().values()][0];
  if (reviewed) picker.value = 'component:' + reviewed.saved.partId;
  if (opening && [...picker.options].some(option => option.value === opening!.object)) picker.value = opening.object;
  opening = undefined;
  showPlan();
  select();
}
drawing.addEventListener('click', event => {
  const target = (event.target as Element).closest<HTMLElement>('[data-key]');
  if (target?.dataset.key) {
    pinState.stop?.();pinState={stack:[]};
    picker.value = target.dataset.key;
    select(target.dataset.pin&&target.dataset.net?{id:picker.value.slice(10),pin:target.dataset.pin,net:target.dataset.net}:undefined);
    if (matchMedia('(max-width: 850px)').matches) picker.scrollIntoView({ block: 'start' });
  }
});
get('mode').addEventListener('click', event => {
  const button = (event.target as Element).closest<HTMLButtonElement>('button[data-mode]');
  if (!button || button.dataset.mode === mode) return;
  mode = readMode(button.dataset.mode);
  paintMode();
  select();
});
get('zoom').addEventListener('click', event => {
  const b = (event.target as Element).closest<HTMLButtonElement>('button');
  if (!b || !art) return;
  zoom = b.id === 'fit' ? 1 : Math.min(8, Math.max(1, zoom * Number(b.dataset.factor)));
  art.style.width = zoom * 100 + '%';
});
pagesMenu.addEventListener('change', openPage);
picker.addEventListener('change', ()=>select());
if(project.revisionPair){
  const {before,after}=project.revisionPair;
  const original=project.schematics.find(s=>s.id===before),variant=project.schematics.find(s=>s.id===after);
  if(original&&variant&&original!==variant){
    const compare=element('button','对比两版接线');compare.type='button';compare.id='revision-open';
    get('board-open').before(compare);
    const side=(s:SchematicData)=>{
      const circuit=new CircuitIndex(s.components,s.nets);
      const saved=[...choicesFor(s,circuit).values()].map(c=>c.saved);
      return makeRevision(circuit,s.name,new BoardPlan(circuit,saved));
    };
    compare.onclick=()=>openRevisionPair({
      before:side(original),after:side(variant),
      focus:(name,ref)=>{
        const s=name==='before'?original:variant;
        const p=s.components.find(c=>c.ref===ref);
        if(!p)return;
        const page=s.pages.find(v=>v.id===p.sheetId)||s.pages[0];
        pagesMenu.value=String(pages.findIndex(row=>row.schematic===s&&row.page===page));
        opening={schematic:s.id,page:page.id,object:'component:'+p.id,mode};
        openPage();
        selection.scrollIntoView({block:'nearest'});
      }
    });
  }
}
get('board-open').addEventListener('click',()=>{
  const {schematic:s}=pages[Number(pagesMenu.value)],choices=currentChoices();
  openBoard({token:'',label:s.name||project.title,components:s.components,nets:s.nets,batch:s.batch,
    entries:[...choices.values()].map(c=>c.saved),catalog:project.catalog??[],quotes:[]},{
    lookup:catalog.lookup,
    apply:(plan,boards)=>{
      choices.clear();
      for(const saved of plan.saved()){
        const f=plan.byKey.get(saved.key);
        if(f)choices.set(saved.key,{plan:f.plan,saved});
      }
      s.batch=boards;
      showPlan();select();
    }
  });
});
get('save-plan').addEventListener('click', () => {
  const { schematic, page } = pages[Number(pagesMenu.value)];
  const data: ProjectData = { ...project, start: { schematic: schematic.id, page: page.id, object: picker.value, mode },
    schematics: project.schematics.map(s => {
      const choices = decisions.get(s) ?? choicesFor(s, new CircuitIndex(s.components, s.nets));
      return { ...s, assemblyChoices: [...choices.values()].map(c => c.saved) };
    }) };
  shell.querySelector('#project-data')!.textContent = encodeProjectData(data);
  const url = URL.createObjectURL(new Blob(['<!doctype html>\n', shell.outerHTML], { type: 'text/html;charset=utf-8' }));
  const download = element('a'); download.href = url;
  download.download = (project.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 92) || '工程') + '-装配方案.html';
  document.body.append(download); download.click(); download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});
openPage();
