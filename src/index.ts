import { CircuitIndex, type Net } from './circuit';
import { PriceBook } from './pricing';
import { componentCard, MODE_KEY, netCard, product, readMode, READER_FRAME_ID as frameId, REQUEST_TOPIC, VIEW_TOPIC } from './reader';
import type { Request, View } from './reader';
import type { ProductIdentity } from './pricing';
import { readSelection } from './selection';
import type { Selection } from './selection';
import { makeAnalysisContext } from './analysis';
import { captureProject, readSchematicNetlist } from './capture-project';
import { projectHtml } from './project-data';
import { AssemblyStore, assemblyScope } from './assembly-store';
import { readIntent } from './assembly';
import { confirmRemoval, removalPreview, removalSnapshot, type RemovalScope } from './removal';
import { boardContact } from './mounting';
import { sameProduct, type CatalogItem } from './catalog';
import { itemUrl } from './pricing';
import { boardHandbooks, handbookFor } from './handbook';
import { boardPages } from './board-pages';
const catalogRecords=new Map<string,CatalogItem>();

const selectionListener = 'reader-selection';
const changeListener = 'reader-schematic-change';
const quoteKey = 'szlcsc-quotes-v1';
const assemblyChoices = new AssemblyStore({
  read: key => eda.sys_Storage.getExtensionUserConfig(key),
  write: (key, value) => eda.sys_Storage.setExtensionUserConfig(key, value),
});
let assemblySelection: { scope: string; id: string; token: string; page: string } | undefined;
let confirmingRemoval = false;
const prices = new PriceBook({
  async read() { return eda.sys_Storage.getExtensionUserConfig(quoteKey); },
  async write(quotes) {
    if (!await eda.sys_Storage.setExtensionUserConfig(quoteKey, quotes)) throw new Error('无法写入扩展报价缓存。');
  },
});

const instruction = '单击原理图上的元件、位号或网络标签。';
let view: View = { mode: 'both', hint: instruction };
let messages: ISYS_MessageBusTask | undefined;
let active = false;
let opening = false;
let revision = 0;
let selectedProduct: ProductIdentity | undefined;
let priceOptions: { online?: boolean } = {};

export function activate(): void {
  view = { mode: readMode(eda.sys_Storage.getExtensionUserConfig(MODE_KEY)), hint: instruction };
}

function publish(update: Partial<View> = {}): void {
  view = { ...view, ...update };
  eda.sys_MessageBus.publish(VIEW_TOPIC, view);
}

async function refreshPrice(ticket: number, identity: ProductIdentity): Promise<void> {
  let price;
  try {
    price = await prices.resolve(identity, priceOptions);
  } catch {
    if (active && ticket === revision && selectedProduct === identity)
      publish({ notice: '暂时无法读取价格，仍可查看元件讲解和接线。' });
    return;
  }
  if (active && ticket === revision && selectedProduct === identity && view.card?.kind === 'component') {
    publish({ card: { ...view.card, price } });
  }
}

async function matchNet(index: CircuitIndex, choice: Extract<Selection, { kind: 'net' }>): Promise<Net | undefined> {
  if (typeof eda.sch_Net?.getAllNets === 'function') {
    try {
      const rows = await eda.sch_Net.getAllNets();
      const matches = rows.filter(net => net.wires.some(wire => wire.id === choice.primitiveId &&
        (!choice.label.sheetId || !wire.pageUuid || wire.pageUuid === choice.label.sheetId)));
      if (matches.length === 1) {
        const result = index.netFor({ ...choice.label, name: matches[0].net, id: matches[0].net });
        if (result && result.name !== choice.label.name) return { ...result, name: choice.label.name };
        if (result) return result;
      }
      if (matches.length > 1) return undefined;
    } catch {
      // Versions below 4.2 resolve named nets with the export's electrical identity.
    }
  }
  return index.netFor(choice.label);
}

async function refreshSelection(): Promise<void> {
  const ticket = ++revision;
  selectedProduct = undefined;
  assemblySelection = undefined;
  view.assemblyReview = undefined;
  try {
    const page = await eda.dmt_Schematic.getCurrentSchematicPageInfo();
    if (!active || ticket !== revision) return;
    if (!page) {
      publish({ card: undefined, analysis: undefined, hint: '请先打开原理图图页。' });
      return;
    }
    const choice = await readSelection({
      selected: async () => {
        if (typeof eda.sch_SelectControl.getAllSelectedPrimitives === 'function') {
          try { return await eda.sch_SelectControl.getAllSelectedPrimitives(); } catch { /* Try the ID API. */ }
        }
        const ids = typeof eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId === 'function'
          ? await eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId()
          : await eda.sch_SelectControl.getSelectedPrimitives_PrimitiveId();
        const found = await Promise.all(ids.map(id => eda.sch_Primitive.getPrimitiveByPrimitiveId(id)));
        return found.filter((item): item is ISCH_Primitive => Boolean(item));
      },
      get: id => eda.sch_Primitive.getPrimitiveByPrimitiveId(id),
      attribute: async id => {
        try {
          const direct = await eda.sch_PrimitiveAttribute.get(id);
          if (direct) return direct;
        } catch { /* Text and attribute representations vary between host versions. */ }
        return (await eda.sch_PrimitiveAttribute.getAll()).find(item => item.getState_PrimitiveId() === id);
      },
      component: async id => (await eda.sch_PrimitiveComponent.getAll()).find(item => item.getState_PrimitiveId() === id),
    }, page.uuid);
    if (!active || ticket !== revision) return;
    const index = await readSchematicNetlist();
    const net = choice?.kind === 'net' ? await matchNet(index, choice) : undefined;
    const [current, schematic] = await Promise.all([eda.dmt_Schematic.getCurrentSchematicPageInfo(),
      choice?.kind === 'component' ? eda.dmt_Schematic.getCurrentSchematicInfo?.() : undefined]);
    if (!active || ticket !== revision) return;
    if (page.uuid !== current?.uuid) {
      publish({ card: undefined, analysis: undefined, hint: '图页已切换，请在当前图页点选元件或导线。' });
      return;
    }
    const board = makeAnalysisContext(index, 'board');
    const boardManuals = boardHandbooks(index);
    const pages=boardPages(index,board);
    if (!choice) {
      publish({ card: undefined, analysis: { board, boardManuals,pages }, hint: instruction });
      return;
    }
    if (choice.kind === 'net') {
      view.selectionKey = net && JSON.stringify([page.uuid, 'net', net.id]);
      publish(net ? { card: netCard(index, net), analysis: { selected: makeAnalysisContext(index, 'net', net.id), board, boardManuals,pages,selectedManuals:handbookFor(index,{net}).materials }, hint: undefined }
        : { card: undefined, analysis: { board, boardManuals,pages }, hint: `当前网表无法唯一定位「${choice.label.name}」的端点。` });
      return;
    }
    const component = index.componentFor(choice.id, choice.ref, page.uuid);
    if (!component) {
      publish({ card: undefined, analysis: { board, boardManuals, pages }, hint: `当前网表未找到${choice.ref ? `「${choice.ref}」` : '选中器件'}。` });
      return;
    }
    const identity = product(component);
    const card = componentCard(index, component);
    if (card.assembly && schematic?.uuid === page.parentSchematicUuid && schematic.parentProjectUuid) {
      const scope = assemblyScope(schematic.parentProjectUuid, schematic.uuid);
      const token = JSON.stringify([scope, page.uuid, component.id, card.assembly.signature, card.assembly.wiring]);
      assemblySelection = { scope, id: component.id, token, page: page.uuid };
      view.assemblyReview = { token, ref: component.ref, intent: readIntent(assemblyChoices.read(scope, card.assembly)),
        options:[...index.components.values()].filter(c=>!boardContact(index,c) && (!c.sheetId || c.sheetId===page.uuid)).map(c=>({id:c.id,ref:c.ref})) };
    }
    selectedProduct = identity;
    publish({ card, selectionKey: JSON.stringify([page.uuid, 'component', component.id]),
      analysis: { selected: makeAnalysisContext(index, 'component', component.id, { followConnectedDevices: true }),
      board, boardManuals, pages, selectedManuals: card.handbook?.materials }, hint: undefined });
    await refreshPrice(ticket, identity);
  } catch (error) {
    if (active && ticket === revision) {
      console.warn('[原理图点读] 读取选择失败', error);
      publish({ card: undefined, analysis: undefined, hint: '读取原理图失败。请重新打开图页后再点选。' });
    }
  }
}

async function onRequest(message: Request & { online?: boolean }): Promise<void> {
  if (!active || !message || typeof message !== 'object') return;
  if (message.action === 'ready') {
    priceOptions = { online: message.online };
    publish();
    if (selectedProduct) await refreshPrice(revision, selectedProduct);
  } else if (message.action === 'mode') {
    const mode = readMode(message.mode);
    publish({ mode });
    if (!await eda.sys_Storage.setExtensionUserConfig(MODE_KEY, mode)) publish({ notice: '当前模式已切换。保存偏好失败。' });
  } else if (message.action === 'open-product') {
    const url = view.card?.price?.url;
    if (url) eda.sys_Window.open(url);
  } else if (message.action === 'assembly') {
    const current = assemblySelection, plan = view.card?.assembly;
    if (!current || !plan || current.token !== message.token) return;
    const intent = readIntent(message.intent);
    const writing = assemblyChoices.put(current.scope, plan, current.id, intent);
    publish({ assemblyReview: { ...view.assemblyReview, token: current.token, intent } });
    if (!await writing && active && current.token === assemblySelection?.token) publish({ notice: '方案已在本次会话中保留。写入扩展配置失败，可导出 HTML 保存。' });
  } else if (message.action === 'catalog-record') {
    const row=message.record;
    if (selectedProduct && row && sameProduct(selectedProduct,row) && itemUrl(row.url) && Number.isFinite(Date.parse(row.checkedAt))) catalogRecords.set(row.code,row);
  } else if (message.action === 'remove') {
    if (['part','feature','custom'].includes(message.scope)) await requestRemoval(message.token, message.scope,message.chosen);
  } else if (message.action === 'import') {
    try {
      const count = await prices.importSheet(message.text, {
        quotedAt: message.quotedAt,
        source: `立创商城报价单 · ${message.filename}`,
      });
      if (!active) return;
      publish({ notice: `已读取 ${count} 种商品的报价。` });
      if (selectedProduct) await refreshPrice(revision, selectedProduct);
    } catch (error) {
      if (active) publish({ notice: error instanceof Error ? error.message : '报价单读取失败。' });
    }
  }
}

async function requestRemoval(token: string, scope: RemovalScope, chosen?:string[]): Promise<void> {
  const binding = assemblySelection, signature = view.card?.assembly?.signature, wiring = view.card?.assembly?.wiring;
  if (confirmingRemoval || !binding || binding.token !== token || !signature) return;
  confirmingRemoval = true;
  const checkPage = async () => {
    const page = await eda.dmt_Schematic.getCurrentSchematicPageInfo();
    const sch = await eda.dmt_Schematic.getCurrentSchematicInfo();
    if (!active || page?.uuid !== binding.page || !sch || assemblyScope(sch.parentProjectUuid, sch.uuid) !== binding.scope) {
      throw new Error('当前工程或图页已切换，请回到目标元件重新操作。');
    }
  };
  const capture = async () => {
    await checkPage();
    const [index, parts] = await Promise.all([readSchematicNetlist(), eda.sch_PrimitiveComponent.getAll()]);
    await checkPage();
    return {index, parts: parts.map(p => ({
      id: p.getState_PrimitiveId(), unique: p.getState_UniqueId() || '', ref: p.getState_Designator() || '',
    }))};
  };
  const read = async () => {
    const {index,parts} = await capture();
    if (assemblySelection?.token !== token) throw new Error('选中对象已变化，请重新选择要删除的元件。');
    return removalPreview(index, binding.page, binding.scope, binding.id, signature, scope, parts, chosen, wiring);
  };
  try {
    const notice = await confirmRemoval(read, preview => new Promise(resolve => {
      const refs = preview.targets.map(p => p.ref).join('、');
      eda.sys_Dialog.showConfirmationMessage('将从当前原理图删除 ' + refs + '。\n' + preview.feature + '。\n' +
        preview.loss + '\n本次仅移除列出的器件，保留导线、网络和 PCB。', '确认删除' + (scope === 'part' ? '元件' : '功能'),
        '确认删除 ' + refs, '取消', confirmed => resolve(confirmed === true));
    }), ids => eda.sch_PrimitiveComponent.delete(ids), async () => {
      const {index, parts} = await capture();
      return removalSnapshot(index, parts);
    });
    if (active) { publish({ notice }); await refreshSelection(); }
  } catch (error) {
    if (active) publish({ notice: error instanceof Error ? error.message : '当前无法核对删除结果，请检查图页。' });
  } finally { confirmingRemoval = false; }
}

function stopListening(): void {
  active = false;
  ++revision;
  selectedProduct = undefined;
  assemblySelection = undefined;
  messages?.cancel();
  messages = undefined;
  for (const id of [selectionListener, changeListener]) {
    if (eda.sch_Event.isEventListenerAlreadyExist(id)) eda.sch_Event.removeEventListener(id);
  }
  view = { mode: view.mode, hint: instruction };
}

export async function openReader(): Promise<void> {
  if (opening) return;
  if (active) {
    await eda.sys_IFrame.showIFrame(frameId);
    return;
  }
  opening = true;
  active = true;
  try {
    activate();
    messages = eda.sys_MessageBus.subscribe(REQUEST_TOPIC, request => {
      void onRequest(request).catch(error => console.warn('[原理图点读] 面板操作失败', error));
    });
    eda.sch_Event.addMouseEventListener(selectionListener, 'all', refreshSelection);
    try { eda.sch_Event.addPrimitiveEventListener(changeListener, 'all', refreshSelection); } catch { /* Each click reads fresh data. */ }

    let opened = false;
    if (typeof eda.sys_IFrame.openIFrameToPanel === 'function') {
      try {
        opened = await eda.sys_IFrame.openIFrameToPanel(frameId, '/iframe/index.html', ESYS_PanelPosition.RIGHT,
          ESYS_PanelTab.SCH_ATTR, { title: '见微 · 原理图点读', closeButton: true, buttonCallbackFn: stopListening });
      } catch { /* Use the nonmodal extension window on older hosts. */ }
    }
    if (!opened) {
      opened = await eda.sys_IFrame.openIFrame('/iframe/index.html', 390, 620, frameId, {
        title: '见微 · 原理图点读', grayscaleMask: false, minimizeButton: true,
        buttonCallbackFn: button => { if (button === 'close') stopListening(); },
      });
    }
    if (!opened) throw new Error('无法打开扩展面板。');
    if (active) await refreshSelection();
    else await eda.sys_IFrame.closeIFrame(frameId);
  } catch (error) {
    stopListening();
    await eda.sys_IFrame.closeIFrame(frameId);
    eda.sys_Dialog.showInformationMessage(error instanceof Error ? error.message : '点读启动失败。', '原理图点读');
  } finally {
    opening = false;
  }
}

export async function closeReader(): Promise<void> {
  stopListening();
  await eda.sys_IFrame.closeIFrame(frameId);
}

let exporting = false;
export async function exportProjectHtml(): Promise<void> {
  if (exporting) return;
  exporting = true;
  try {
    const file = await eda.sys_FileSystem.getExtensionFile('/viewer/project.html');
    if (!file) throw new Error('扩展缺少导出模板，请重新安装扩展。');
    const project = await captureProject();
    project.catalog=[...catalogRecords.values()].filter(row=>project.schematics.some(s=>s.components.some(c=>sameProduct(product(c),row))));
    if (project.id) for (const s of project.schematics) {
      const choices = assemblyChoices.collect(assemblyScope(project.id, s.id), new CircuitIndex(s.components, s.nets));
      if (choices.length) s.assemblyChoices = choices;
    }
    const html = projectHtml(await file.text(), project);
    const safeName = project.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 100) || '工程';
    await eda.sys_FileSystem.saveFile(new Blob([html], { type: 'text/html;charset=utf-8' }), safeName + '-见微点读.html');
  } catch (error) {
    eda.sys_Dialog.showInformationMessage(error instanceof Error ? error.message : '工程导出失败。', '见微 · 工程导出');
  } finally {
    exporting = false;
  }
}
