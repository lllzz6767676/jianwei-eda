import {boardPaths} from './device-path';
import {enrichCard} from './component-route';
import {readingDesk} from './reading-desk';
import {pinWidget,type PinState} from './pin-widget';
import type {Point} from './pin-reading';
import { explainTerms } from './reading-terms';
import {roleLine} from './stage-widget';
import {openReview,reviewActions} from './review-space';
import { lessonWidget, openGuide } from './guide-widget';
import { CircuitIndex } from './circuit';
import { pathWidget } from './path-widget';
import type { Component, Net } from './circuit';
import { PriceBook } from './pricing';
import { componentCard, MODE_KEY, netCard, netTitle, product, readMode, readings, READER_FRAME_ID, REQUEST_TOPIC, VIEW_TOPIC } from './reader';
import type { Request, View } from './reader';
import { questionWidget } from './question-widget';
import { installNativeSetup } from './native-setup';
import { makeAnalysisContext } from './analysis';
import { calculationWidget } from './calculation-widget';
import { assemblyWidget, designWarning } from './assembly-widget';
import { readIntent, type AssemblyIntent } from './assembly';
import { catalogWidgets } from './catalog-widget';
import { boardPages } from './board-pages';
import { boardHandbooks } from './handbook';
import { enableReaderDrag } from './floating-reader';
import catalogSnapshot from '../examples/catalog-v2.json';
import { BoardPlan } from './board-plan';
import { openBoard } from './board-widget';

const selection = document.querySelector<HTMLElement>('#selection')!;
const inEditor=!!document.getElementById('jw-workspace');
const reviewPanel = questionWidget(document.querySelector<HTMLElement>('#ask')!,undefined,installNativeSetup,inEditor);
const aiOpen=document.querySelector<HTMLButtonElement>('#jw-ai-open');
if(aiOpen){
  aiOpen.onclick=reviewPanel.openSettings;
  document.addEventListener('jw-leave-schematic',reviewPanel.suspend);
}
const modeButtons = [...document.querySelectorAll<HTMLButtonElement>('button[data-mode]')];
const notice = document.querySelector<HTMLElement>('#notice')!;
const form = document.querySelector<HTMLFormElement>('#quote-form')!;
const priceStatus = {
  live: '立创商城实时报价', cached: '已缓存报价', 'missing-code': '缺少立创 C 编号',
  'no-quote': '暂无报价，可导入立创商城报价单',
  offline: '当前离线，暂无缓存报价', unavailable: '商城查询不可用，可导入报价单',
  'model-mismatch': '商品型号与工程记录无法核对',
};
let send: (request: Request) => void = () => undefined;
const catalog = catalogWidgets(catalogSnapshot.rows, record => send({ action: 'catalog-record', record }));
let marketCard: {key:string; sections:ReturnType<typeof catalog.render>} | undefined;
let activeSelection: string | undefined;
let pins:{revision:number;mode:string;node:HTMLElement;state:PinState;ix:CircuitIndex;signature:string}|undefined;
function clearPins(){pins?.state.stop?.();pins?.node.remove();pins=undefined;}
document.addEventListener('jw-leave-schematic',clearPins);
let calculationCache: { key: string; widget: HTMLDetailsElement } | undefined;
let assemblyCache: { token: string; intent: string; options?: string; widget: HTMLElement } | undefined;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function list(items: string[], className?: string): HTMLUListElement {
  const group = element('ul', undefined, className);
  for (const item of items) group.append(element('li', item));
  return group;
}

const recovery=document.querySelector<HTMLElement>('#recovery')!;
document.querySelector<HTMLButtonElement>('#board-open')!.onclick=()=>{
  notice.hidden=false;notice.textContent='正在核对当前原理图的功能和料号…';
  send({action:'plan-scan'});
};
function requestGuide(key?:string){
  send({action:'guide',key});
}
document.querySelector<HTMLButtonElement>('#guide-open')!.onclick=()=>requestGuide();
function requestReview(details=false,point?:Point){
  notice.hidden=false;notice.textContent='核对同一板组。将临时打开 PCB 并返回本页…';
  send({action:'pair',selectionKey:activeSelection,details,point});
}
document.querySelector<HTMLButtonElement>('#pair-open')!.onclick=()=>requestReview();
export const desk=inEditor?readingDesk({settings:reviewPanel.openSettings,models:reviewPanel.reviewModels,
  guide:()=>requestGuide(),board:()=>document.getElementById('board-open')!.click(),pair:p=>requestReview(true,p)}):undefined;
function render(view: View): void {
  if(desk&&view.mode==='both')view={...view,mode:'beginner'};
  if(view.invalidateReview){
    const review=document.querySelector<HTMLDialogElement>('dialog.jw-trial[data-live][open]');
    if(review){
      review.close();
      notice.hidden=false;notice.textContent='检测到图纸或选区更新，已撤回复核副本。请重新读取图板。';
    }
    return;
  }
  if(view.pairData){
    notice.hidden=true;
    const data=view.pairData;
    openReview(new CircuitIndex(data.components,data.nets),{...data,mode:view.mode,locationOnly:!!desk,reviewModels:desk?undefined:reviewPanel.reviewModels,
      reload:()=>requestReview(!!data.details,data.point),jump:expected=>send({action:'pair',expected})});
    return;
  }
  if(view.guideData){
    const {components,nets,key}=view.guideData;
    const index=new CircuitIndex(components,nets);
    openGuide(index,view.mode,key,undefined,desk?undefined:reviewPanel.boardAction(index));
    return;
  }
  const guide=document.querySelector<HTMLButtonElement>('#guide-open')!;
  guide.textContent=view.mode==='engineer'&&!aiOpen?'项目速览与整图导读':'整图导读';
  guide.title=view.mode==='engineer'?'项目速览与整图导读':'整图导读，搜索引脚与网络';
  const overview=document.querySelector<HTMLElement>('#board-overview')!;
  overview.replaceChildren();
  for(const route of view.overview||[]){
    const link=element('button',route.label);
    link.onclick=()=>requestGuide(route.key);
    overview.append(link);
  }
  overview.hidden=!!desk||!overview.childElementCount;
  const input=view.planning;
  if(input)openBoard({...input,catalog:[...catalogSnapshot.rows,...input.catalog]},{
    lookup:catalog.lookup,
    apply:(_plan,_boards,choices)=>send({action:'plan-save',token:input.token,choices}),
    remove:choices=>send({action:'plan-delete',token:input.token,choices})
  });
  const backup=view.recovery;
  recovery.hidden=!backup;
  recovery.replaceChildren();
  if(backup){
    const title=element('small','删除前备份 · '+backup.refs.join('、')+' · '+new Date(backup.created).toLocaleString());
    const save=element('button','导出图页备份');
    save.onclick=()=>send({action:'backup-file',token:backup.token});
    recovery.append(title,save);
    if(backup.ready){
      const restore=element('button','恢复上次删除…');
      restore.onclick=()=>send({action:'restore',token:backup.token});
      recovery.append(restore);
    }
  }
  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === view.mode));
  notice.textContent = view.notice ?? '';
  notice.hidden = !view.notice;
  const attention = /^删除后(?:复查异常|未能复查)/.test(view.notice ?? '');
  notice.classList.toggle('review-alert', attention);
  if (attention && !notice.hidden) notice.setAttribute('role','alert');
  else notice.setAttribute('role','status');
  let card = view.card;
  reviewPanel.update(view.analysis,card?.needsModelSummary,view.mode);
  if (!card) {
    desk?.render({key:'empty',view,facts:element('div'),price:element('div')});
    clearPins();
    calculationCache = undefined;
    assemblyCache = undefined;
    activeSelection = undefined;
    selection.replaceChildren(element('p', view.hint, 'empty'));
    if(view.retryRead){
      const retry=element('button','重新读取原理图','jw-retry');
      retry.type='button';
      retry.onclick=()=>{
        retry.disabled=true;
        retry.textContent='正在读取…';
        send({action:'retry-read'});
      };
      selection.append(retry);
    }
    if(!desk)reviewPanel.mount(selection, 'no-selection');
    return;
  }

  const key = view.selectionKey ?? JSON.stringify([card.kind, card.title, card.identity]);
  const changed = activeSelection !== key;
  const oldDetails = new Set(changed ? [] : [...selection.querySelectorAll('details[open]')].map(node => node.id));
  if (changed) {
    calculationCache = undefined;
    assemblyCache = undefined;
  }
  activeSelection = key;
  const article = element('article', undefined, 'card');
  const top = element('div', undefined, 'card-top');
  const title = element('h1', card.title);
  const price = card.price;
  top.append(title);
  const beginner = view.mode === 'beginner';
  if (card.detail) top.append(element('p', beginner && card.kind === 'net' ? `连着 ${card.endpoints.length} 个引脚` : card.detail, 'sub'));
  article.append(top);
  const data=view.pinData;
  const signature=data?JSON.stringify([data.key,data.pin,data.components,data.nets]):'';
  if(!data||changed||data.revision!==pins?.revision||signature!==pins?.signature)clearPins();
  if(data){
    if(!pins||pins.mode!==view.mode){
      const state:PinState=pins?.state??{stack:[]};
      const ix=pins?.ix??new CircuitIndex(data.components,data.nets);
      const node=desk?element('div'):pinWidget(ix,data.key,{state,pin:data.pin,
        expert:view.mode==='engineer',review:point=>requestReview(true,point),models:reviewPanel.reviewModels});
      pins={node,state,mode:view.mode,revision:data.revision,ix,signature};
    }
    card=enrichCard(pins.ix,data.key,card);
  }
  if(!desk){
  designWarning(article,card.assembly);
  article.append(roleLine(card),reviewActions(requestReview));
  if(data&&pins)article.append(pins.node);
  for (const reading of readings) {
    if (view.mode !== 'both' && view.mode !== reading.mode) continue;
    const section = element('div', undefined, 'reading');
    section.dataset.mode = reading.mode;
    section.append(element('h2', reading.title), element('p', card[reading.mode]));
    if(reading.mode==='beginner')explainTerms(section,card.beginner);
    article.append(section);
  }
  if(card.lesson)article.append(lessonWidget(card.lesson,requestGuide,view.mode));
  if (card.kind==='component' && view.impact) {
    const detail=pathWidget(view.impact);
    detail.open=oldDetails.has(detail.id);
    article.append(detail);
  }
  }
  const sources = desk?element('div',undefined,'jr-sources'):reviewPanel.mount(article, JSON.stringify([view.mode, view.analysis?.selected, card.title]),card);
  const pricing=desk?element('div'):article;
  const marketKey=JSON.stringify([card.identity, card.handbook,card.title]);
  if (marketCard?.key!==marketKey) marketCard={key:marketKey,sections:catalog.render(card)};
  sources.append(marketCard.sections.manuals);
  pricing.append(marketCard.sections.price);
  const review = view.assemblyReview;
  if (review && card.assembly) {
    const options = JSON.stringify(review.options);
    if (!assemblyCache || assemblyCache.token !== review.token || assemblyCache.options !== options || assemblyCache.intent !== JSON.stringify(review.intent)) {
      const widget = assemblyWidget(card.assembly, review.intent, intent => {
        if (assemblyCache?.token !== review.token) return;
        assemblyCache.intent = JSON.stringify(intent);
        send({ action: 'assembly', token: review.token, intent });
      }, review.ref ? { ref: review.ref,options:review.options, remove: (scope,chosen) => send({ action: 'remove', token: review.token, scope,chosen }) } : undefined);
      assemblyCache = { token: review.token, intent: JSON.stringify(review.intent), options, widget };
    }
    if(!desk)article.append(assemblyCache.widget);
  } else assemblyCache = undefined;

  const keyEndpoints = card.mainEndpoints?.length ? card.mainEndpoints : card.endpoints.slice(0, 6);
  if (view.mode !== 'beginner' && card.calculation) {
    const key = JSON.stringify([card.calculation, view.analysis?.selected]);
    if (calculationCache?.key !== key) calculationCache = { key, widget: calculationWidget(card.calculation) };
    sources.prepend(calculationCache.widget);
  }
  if (card.kind === 'net' && keyEndpoints.length) {
    const section = element('div');
    section.append(element('h2', beginner ? '这根线接到哪些脚' : '关键端点'), list(keyEndpoints, 'endpoints'));
    sources.append(section);
  }

  for (const group of [
    { id: 'evidence', title: beginner ? '对照图上的接线' : '连接依据', items: card.evidence },
    { id: 'endpoints', title: `${beginner ? '查看全部接线' : '完整端点'}（${card.endpoints.length}）`, items: card.endpoints },
  ]) {
    if (!group.items.length || (group.id === 'endpoints' && card.kind === 'net' && keyEndpoints.length === card.endpoints.length)) continue;
    const details = element('details');
    details.id = group.id;
    details.open = oldDetails.has(group.id);
    details.append(element('summary', group.title), list(group.items, group.id === 'endpoints' ? 'endpoints' : undefined));
    sources.append(details);
  }

  if (price?.quote) {
    const details = element('details');
    details.id = 'price';
    details.open = oldDetails.has('price');
    details.append(element('summary', '商城报价详情'));
    const quote = price.quote;
    const facts: string[] = [`立创编号 ${price.code}`];
    if (quote) {
      const time = quote.quotedAt.includes('T') ? new Date(quote.quotedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : quote.quotedAt;
      facts.push(`商品型号 ${quote.model}`, `报价时间 ${time}`, `来源 ${quote.source}`, `状态 ${priceStatus[price.status]}`);
      for (const tier of quote.tiers) facts.push(`${tier.kind === 'order' ? '报价数量' : '数量档'} ${tier.quantity} 颗 · ¥${tier.unitPrice}/颗`);
      if (price.reason === 'offline') facts.push('当前离线');
    }
    details.append(list(facts));
    if (price.url) {
      const link = element('a', '在立创商城查看', 'product');
      link.href = price.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (typeof eda !== 'undefined') link.addEventListener('click', event => {
        event.preventDefault();
        send({ action: 'open-product' });
      });
      details.append(link);
    }
    pricing.append(details);
  }
  if(desk){
    desk.render({ix:pins?.ix,view,key,card,assembly:assemblyCache?.widget,facts:sources,price:pricing});
    return;
  }
  selection.replaceChildren(article);
  // Start a new selection at the explanation. Keep the reading position for price and mode updates.
  if (changed) window.scrollTo(0, 0);
}

for (const button of modeButtons) button.addEventListener('click', () => send({ action: 'mode', mode: readMode(button.dataset.mode) }));

form.addEventListener('submit', async event => {
  event.preventDefault();
  const data = new FormData(form);
  const file = data.get('sheet');
  const date = data.get('quotedAt');
  const report=(msg:string)=>{
    if(desk?.priceNote(msg))return;
    notice.textContent=msg;notice.hidden=false;
  };
  if (!(file instanceof File) || !file.size) return report('报价文件为空，请选择有内容的 CSV 或 TSV。');
  if(typeof date !== 'string' || !date)return report('请填写报价日期。');
  try {
    if (file.size > 5_000_000) throw new Error('请选择 5 MB 以内的报价单。');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
    report('正在核对报价单…');
    send({ action: 'import', text, quotedAt: date, filename: file.name });
  } catch (error) {
    report(error instanceof TypeError ? '请将报价单另存为 UTF-8 CSV 或 TSV 后再导入。' : String(error));
  }
});

async function preview(): Promise<void> {
  const response = await fetch('/sample.json');
  if (!response.ok) throw new Error('样板预览数据无法读取。');
  const fixture: { components: Component[]; nets: Net[] } = await response.json();
  const index = new CircuitIndex(fixture.components, fixture.nets);
  const board = makeAnalysisContext(index, 'board');
  const pages = boardPages(index, board);
  const boardManuals = boardHandbooks(index);
  const area = document.querySelector<HTMLElement>('#sample')!;
  const name = element('h2', 'STM32 最小系统板 · 浏览器预览');
  const label = element('label', '样板对象');
  const picker = element('select');
  const components = element('optgroup');
  const nets = element('optgroup');
  components.label = '器件';
  nets.label = '网络';
  for (const component of fixture.components) components.append(new Option(`${component.ref} ${component.value || component.model}`, `component:${component.id}`));
  for (const net of fixture.nets) nets.append(new Option(netTitle(index, net), `net:${net.id}`));
  picker.append(components, nets);
  label.append(picker);
  area.append(name, label);
  area.hidden = false;

  const prices = new PriceBook({
    async read() { return JSON.parse(localStorage.getItem('reader-preview-quotes') ?? '[]'); },
    async write(quotes) { localStorage.setItem('reader-preview-quotes', JSON.stringify(quotes)); },
  });
  let view: View = { mode: readMode(localStorage.getItem(MODE_KEY)) };
  const previewIntents = new Map<string, AssemblyIntent>();
  let generation = 0;
  async function update() {
    const ticket = ++generation;
    const [kind, ...parts] = picker.value.split(':');
    view.selectionKey = picker.value;
    view.pinData={...fixture,key:picker.value,revision:ticket};
    const id = parts.join(':');
    const component = index.components.get(id);
    const net = index.nets.get(id);
    view.card = kind === 'component' && component ? componentCard(index, component) : net ? netCard(index, net) : undefined;
    const plan = view.card?.assembly;
    view.assemblyReview = plan ? { token: plan.signature, intent: readIntent(previewIntents.get(plan.signature)) } : undefined;
    view.analysis = { board, panelPaths:boardPaths(index), pages, boardManuals, selectedManuals: view.card?.handbook?.materials,
      selected: makeAnalysisContext(index, kind === 'component' ? 'component' : 'net', id, { followConnectedDevices: true }) };
    render(view);
    if (kind === 'component' && component) {
      const price = await prices.resolve(product(component), { online: navigator.onLine });
      if (ticket === generation && view.card) {
        view.card.price = price;
        render(view);
      }
    }
  }
  send = request => {
    if(request.action==='pair'){
      notice.hidden=true;
      openReview(index,{mode:view.mode,title:'离线预览',key:picker.value,page:'教学图',point:request.point,details:request.details,reviewModels:reviewPanel.reviewModels});return;
    }
    if(request.action==='guide'){openGuide(index,view.mode,request.key,undefined,reviewPanel.boardAction(index));return;}
    if (request.action === 'plan-scan') {
      const plan=new BoardPlan(index);
      for(const f of plan.features)f.intent=readIntent(previewIntents.get(f.plan.signature));
      openBoard({...fixture,token:'',label:'预览样板',entries:plan.saved(),catalog:catalogSnapshot.rows,quotes:[]},{
        lookup:catalog.lookup,apply:next=>{
          for(const f of next.features)previewIntents.set(f.plan.signature,f.intent);
          view.notice='当前预览已应用整板方案。';void update();
        }
      });
    } else if (request.action === 'mode') {
      view.mode = request.mode;
      localStorage.setItem(MODE_KEY, request.mode);
      render(view);
    } else if (request.action === 'assembly' && view.assemblyReview?.token === request.token) {
      const intent = readIntent(request.intent);
      previewIntents.set(request.token, intent);
      view.assemblyReview.intent = intent;
      render(view);
    } else if (request.action === 'import') {
      void prices.importSheet(request.text, { quotedAt: request.quotedAt, source: `立创商城报价单 · ${request.filename}` })
        .then(count => { view.notice = `已读取 ${count} 种商品的报价。`; return update(); })
        .catch(error => { view.notice = error.message; render(view); });
    }
  };
  picker.addEventListener('change', () => void update());
  window.addEventListener('online', () => void update());
  window.addEventListener('offline', () => void update());
  await update();
}

if (document.body.dataset.preview === 'true') {
  void preview().catch(error => selection.replaceChildren(element('p', error.message, 'empty')));
} else if (typeof eda !== 'undefined') {
  enableReaderDrag(READER_FRAME_ID);
  send = request => eda.sys_MessageBus.publish(REQUEST_TOPIC, { ...request, online: navigator.onLine });
  const subscription = eda.sys_MessageBus.subscribe(VIEW_TOPIC, render);
  window.addEventListener('pagehide', () => subscription.cancel(), { once: true });
  window.addEventListener('online', () => send({ action: 'ready' }));
  window.addEventListener('offline', () => send({ action: 'ready' }));
  send({ action: 'ready' });
} else {
  selection.replaceChildren(element('p', '无法连接 EDA 扩展接口。请关闭窗口后重新开启点读。', 'empty'));
}
