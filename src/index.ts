import {boardPaths} from './device-path';
import {firstRoutes} from './board-guide';
import {capturePair} from '../pcb/src/live';
import {readWithin} from '../pcb/src/read-timeout';
import { CircuitIndex, type Net } from './circuit';
import { PriceBook } from './pricing';
import { pathImpact } from './path-impact';
import { componentCard, MODE_KEY, netCard, product, readMode, REQUEST_TOPIC, VIEW_TOPIC } from './reader';
import { createWorkspace } from './workspace';
import type { Request, View } from './reader';
import type { ProductIdentity } from './pricing';
import { readSelection } from './selection';
import type { Selection } from './selection';
import { makeAnalysisContext } from './analysis';
import { captureProject, readSchematicNetlist } from './capture-project';
import { projectHtml } from './project-data';
import { AssemblyStore, assemblyScope } from './assembly-store';
import { readIntent } from './assembly';
import { removalPreview } from './removal';
import { BoardPlan, boardWitness } from './board-plan';
import { guardedPage, pageIdentity, recoverPage, recoveryFor, removeFromPage } from './host-edits';
import type { PageIdentity } from './page-backup';
import type { SavedAssembly } from './assembly';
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
let session = 0;
let selectedPart: {uid:string;ref:string}|undefined;
let revision = 0;
let readingPair=false;
let pendingReview=false;
let selectedProduct: ProductIdentity | undefined;
let priceOptions: { online?: boolean } = {};

export function activate(): void {
  let saved:unknown;
  try{saved=eda.sys_Storage.getExtensionUserConfig(MODE_KEY);}catch{/* Preferences are optional. */}
  view = { mode: readMode(saved ?? 'beginner'), hint: instruction };
}

function publish(update: Partial<View> = {}): void {
  if ('card' in update) view.retryRead=undefined;
  if ('card' in update && !update.overview) view.overview=undefined;
  if ('card' in update && !update.card) view.selectionKey=view.pinData=undefined;
  if ('card' in update && update.card?.kind!=='component') view.impact=undefined;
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

const storageWarning='未能核对装配记录，已暂停装配操作。请检查扩展配置后重新点选。';
const readTimeout='读取原理图超时，请重新点选。';

async function refreshSelection(coalesce=false,returned?:import('../pcb/src/host').ReturnedPin): Promise<void> {
  if(!active)return;
  const ticket = ++revision;
  selectedPart=undefined;
  if(pendingReview){
    pendingReview=false;
    eda.sys_MessageBus.publish(VIEW_TOPIC,{mode:view.mode,invalidateReview:true});
  }
  selectedProduct = undefined;
  assemblySelection = undefined;
  view.assemblyReview = undefined;
  view.recovery = undefined;
  if(view.notice===storageWarning)view.notice=undefined;
  // Invalidate old actions immediately. Only the last event in a short burst
  // needs a netlist export and board-wide analysis.
  if(coalesce){
    await new Promise(resolve=>setTimeout(resolve,45));
    if(ticket!==revision||!active)return;
  }
  try {
    await readWithin(loadSelection(ticket,returned),20000,readTimeout);
  } catch (error) {
    if (active && ticket === revision) {
      ++revision;
      selectedPart=selectedProduct=assemblySelection=view.assemblyReview=undefined;
      publish({card:undefined,analysis:undefined,retryRead:true,hint:error instanceof Error&&error.message===readTimeout?
        readTimeout:'读取原理图失败。请确认图页已加载，再重试。'});
    }
  }
}

async function loadSelection(ticket:number,returned?:import('../pcb/src/host').ReturnedPin) {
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
    parts:()=>eda.sch_PrimitiveComponent.getAll(),
    current:()=>active&&ticket===revision,
  }, page.uuid);
  if (!active || ticket !== revision) return;
  const index = await readSchematicNetlist();
  if (!active || ticket !== revision) return;
  const net = choice?.kind === 'net' ? await matchNet(index, choice) : undefined;
  const [current, schematic] = await Promise.all([eda.dmt_Schematic.getCurrentSchematicPageInfo(),
    eda.dmt_Schematic.getCurrentSchematicInfo?.()]);
  if (!active || ticket !== revision) return;
  if (page.uuid !== current?.uuid||current.parentSchematicUuid!==page.parentSchematicUuid) {
    publish({ card: undefined, analysis: undefined, hint: '图页已切换，请在当前图页点选元件或导线。' });
    return;
  }
  if (schematic?.parentProjectUuid && schematic.uuid === page.parentSchematicUuid)
    view.recovery=recoveryFor({scope:assemblyScope(schematic.parentProjectUuid,schematic.uuid),page:page.uuid});
  const board = makeAnalysisContext(index, 'board');
  const boardManuals = boardHandbooks(index);
  const panelPaths=boardPaths(index);
  const pages=boardPages(index,board);
  if (!choice) {
    publish({ card: undefined, overview:firstRoutes(index), analysis: { board, panelPaths, boardManuals,pages }, hint: instruction });
    return;
  }
  const pinData={components:[...index.components.values()],nets:[...index.nets.values()],revision:ticket};
  if (choice.kind === 'net') {
    view.selectionKey = net && JSON.stringify([page.uuid, 'net', net.id]);
    publish(net ? { pinData:{...pinData,key:'net:'+net.id},card: netCard(index, net), analysis: { selected: makeAnalysisContext(index, 'net', net.id), board, panelPaths, boardManuals,pages,selectedManuals:handbookFor(index,{net}).materials }, hint: undefined }
      : { card: undefined, analysis: { board, panelPaths, boardManuals,pages }, hint: `当前网表无法唯一定位「${choice.label.name}」的端点。` });
    return;
  }
  const component = index.componentFor(choice.id, choice.ref, page.uuid);
  if (!component) {
    publish({ card: undefined, analysis: { board, panelPaths, boardManuals, pages }, hint: `当前网表未找到${choice.ref ? `「${choice.ref}」` : '选中器件'}。` });
    return;
  }
  const identity = product(component);
  if(returned&&!choice.pin&&returned.uid===component.id&&returned.ref===component.ref&&
     page.uuid===returned.pageId&&schematic?.parentProjectUuid===returned.project){
    const hits=index.netsFor(component.id).filter(n=>n.endpoints.some(e=>e.componentId===component.id&&e.pin===returned.pin));
    if(hits.length===1&&hits[0].name===returned.net)choice.pin=returned.pin;
  }
  if(component.id&&component.ref&&!component.excluded)selectedPart={uid:component.id,ref:component.ref};
  const card = componentCard(index, component);
  if (card.assembly && schematic?.parentProjectUuid && schematic.uuid === page.parentSchematicUuid) {
    const scope = assemblyScope(schematic.parentProjectUuid, schematic.uuid);
    try{
      card.assembly.recheck=assemblyChoices.block(scope,card.assembly);
      const token = JSON.stringify([scope, page.uuid, component.id, card.assembly.signature, card.assembly.wiring,card.assembly.recheck]);
      view.assemblyReview = { token, ref: component.ref, intent: readIntent(assemblyChoices.read(scope, card.assembly)),
        options:[...index.components.values()].filter(c=>!boardContact(index,c) && (!c.sheetId || c.sheetId===page.uuid)).map(c=>({id:c.id,ref:c.ref})) };
      assemblySelection = { scope, id: component.id, token, page: page.uuid };
    }catch{
      card.assembly.recheck=view.notice=storageWarning;
    }
  }
  selectedProduct = identity;
  publish({ card, pinData:{...pinData,key:'component:'+component.id,pin:choice.pin},impact: pathImpact(index,new Set([component.id])), selectionKey: JSON.stringify([page.uuid, 'component', component.id,...(choice.pin?[choice.pin]:[])]),
    analysis: { selected: makeAnalysisContext(index, 'component', component.id, { followConnectedDevices: true }),
    board, panelPaths, boardManuals, pages, selectedManuals: card.handbook?.materials }, hint: undefined });
  await refreshPrice(ticket, identity);
}

async function onRequest(message: Request & { online?: boolean }): Promise<void> {
  if (!active || !message || typeof message !== 'object') return;
  const round=session;
  const present=()=>active&&round===session;
  if (message.action==='retry-read'){
    if(view.retryRead)await refreshSelection(true);
  } else if (message.action === 'ready') {
    priceOptions = { online: message.online };
    publish();
    if (selectedProduct) await refreshPrice(revision, selectedProduct);
  } else if(message.action==='pair'){
    if(readingPair){publish({notice:'图板读取中，请稍候。'});return;}
    readingPair=true;
    const ticket=revision;
    try{await workspace.navigate(async running=>{
      const valid=()=>running()&&present()&&revision===ticket;
      const page=await eda.dmt_Schematic.getCurrentSchematicPageInfo();
      const sch=await eda.dmt_Schematic.getCurrentSchematicInfo();
      if(!page||!sch||page.parentSchematicUuid!==sch.uuid)throw Error('请先打开原理图。');
      const selected=message.selectionKey&&JSON.parse(message.selectionKey);
      if(selected&&(selected[0]!==page.uuid||message.selectionKey!==view.selectionKey||!view.card))
        throw Error('选区已更新，请重新选中目标。');
      const index=await readSchematicNetlist();
      const key=selected?selected[1]+':'+selected[2]:undefined;
      if(!valid()||(await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid!==page.uuid||
          selected&&!(selected[1]==='net'?index.nets:index.components).has(selected[2]))
        throw Error('图页或对象已变更，请重读。');
      const point=message.point;
      if(point){
        const on=index.netsFor(point.id).flatMap(n=>n.endpoints.filter(p=>p.componentId===point.id&&p.pin===point.pin).map(()=>n.id));
        if(!selected||!point.pin||!index.components.has(point.id)||on.length!==1||on[0]!==point.net)
          throw Error('所选引脚或接线已经变化，请重新点读。');
      }
      const data:NonNullable<View['pairData']>={components:[...index.components.values()],nets:[...index.nets.values()],key,point,
        page:page.name,title:sch.name,details:message.details,
        choices:assemblyChoices.collect(assemblyScope(sch.parentProjectUuid,sch.uuid),index)};
      try{data.joint=await capturePair({components:data.components,nets:data.nets},valid,message.expected);}
      catch(e){
        if(message.expected)throw e;
        data.error=e instanceof Error?e.message:'板图不可用。请核对对应工程。';
      }
      if(!valid())throw Error('操作期间选区变化，已取消旧定位。');
      if(message.expected){
        return '已定位到对应焊盘。';
      }else{
        if((await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid!==page.uuid||!valid())throw Error('图页已切换，请重新打开。');
        pendingReview=!!data.joint;
        eda.sys_MessageBus.publish(VIEW_TOPIC,{mode:view.mode,pairData:data});
      }
    });}finally{if(present())readingPair=false;}
  } else if(message.action==='guide'){
    try{
      const page=await eda.dmt_Schematic.getCurrentSchematicPageInfo();
      if(!page){if(present())publish({notice:'请打开原理图后再查看整图导读。'});return;}
      const index=await readSchematicNetlist();
      const current=await eda.dmt_Schematic.getCurrentSchematicPageInfo();
      if(!present())return;
      if(current?.uuid!==page.uuid||current.parentSchematicUuid!==page.parentSchematicUuid){
        publish({notice:'已切换图纸，请在当前图页重新打开导读。'});return;
      }
      eda.sys_MessageBus.publish(VIEW_TOPIC,{mode:view.mode,guideData:{
        components:[...index.components.values()],nets:[...index.nets.values()],key:message.key
      }});
    }catch{
      if(present())publish({notice:'导读无法读取当前接线，请确认原理图已打开后重试。'});
    }
  } else if (message.action === 'mode') {
    const mode = readMode(message.mode);
    publish({ mode });
    if (!await eda.sys_Storage.setExtensionUserConfig(MODE_KEY, mode)&&present()) publish({ notice: '当前模式已切换。保存偏好失败。' });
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
    if (row && (selectedProduct && sameProduct(selectedProduct,row) || scan?.products.some(p=>sameProduct(p,row))) &&
      itemUrl(row.url) && Number.isFinite(Date.parse(row.checkedAt))) catalogRecords.set(row.code,row);
  } else if (message.action==='remove'||message.action==='restore'||message.action==='backup-file'||
      message.action==='plan-scan'||message.action==='plan-save'||message.action==='plan-delete') {
    if(confirmingRemoval)return;
    confirmingRemoval=true;
    try {
      const notice=await edit(message,present);
      if (present() && notice) {publish({notice});await refreshSelection();}
    } catch(e){
      if(present()){publish({notice:e instanceof Error?e.message:'无法核对当前原理图，请重新打开图页。'});await refreshSelection();}
    } finally {confirmingRemoval=false;}
  } else if (message.action === 'import') {
    try {
      const count = await prices.importSheet(message.text, {
        quotedAt: message.quotedAt,
        source: `立创商城报价单 · ${message.filename}`,
      });
      if (!present()) return;
      publish({ notice: `已读取 ${count} 种商品的报价。` });
      if (selectedProduct) await refreshPrice(revision, selectedProduct);
    } catch (error) {
      if (present()) publish({ notice: error instanceof Error ? error.message : '报价单读取失败。' });
    }
  }
}

let scan:{p:PageIdentity;token:string;witness:string;entries:SavedAssembly[];products:ProductIdentity[]}|undefined;
async function edit(m:Extract<Request,{action:'remove'|'plan-scan'|'plan-save'|'plan-delete'|'restore'|'backup-file'}>,present:()=>boolean){
  if(m.action==='plan-scan'){
    const p=await pageIdentity(), host=guardedPage(p,present);
    const {index,parts}=await host.capture();
    const entries=assemblyChoices.collect(p.scope,index);
    const editable=parts.flatMap(row=>{
      const c=row.ref && index.componentFor(row.unique||row.id,row.ref,p.page);
      return c&&c.ref===row.ref?[c.id]:[];
    });
    const components=[...index.components.values()],codes=new Set(components.flatMap(c=>c.partNumber?[c.partNumber]:[]));
    const quotes=await prices.forCodes(codes);
    await host.check();
    const token=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    scan={p,token,witness:boardWitness(index),entries,products:components.map(product)};
    eda.sys_MessageBus.publish(VIEW_TOPIC,{...view,planning:{token,label:'当前原理图',components,
      nets:[...index.nets.values()],entries,editable,quotes,catalog:[...catalogRecords.values()].filter(r=>codes.has(r.code))}});
    return;
  }
  if(m.action==='remove'){
    const b=assemblySelection, plan=view.card?.assembly;
    if(!b||b.token!==m.token||!plan||!['part','feature','custom'].includes(m.scope))throw Error('请重新点选要操作的元件。');
    return removeFromPage({scope:b.scope,page:b.page},present,()=>assemblySelection?.token===m.token,
      ({index,parts})=>removalPreview(index,b.page,b.scope,b.id,plan.signature,m.scope,parts,m.chosen,plan.wiring,
        candidate=>assemblyChoices.block(b.scope,candidate)),m.scope==='part');
  }
  if(m.action==='restore'||m.action==='backup-file')return recoverPage(m.action,m.token,present);
  if(m.action!=='plan-save'&&m.action!=='plan-delete')return;
  const current=scan;
  if(!current||current.token!==m.token)throw Error('请重新打开整板取舍，核对最新接线。');
  const p=current.p;
  const checked=(index:CircuitIndex)=>{
    if(boardWitness(index)!==current.witness||JSON.stringify(assemblyChoices.collect(p.scope,index))!==JSON.stringify(current.entries))
      throw Error('原理图或装配选择已变化，请重新扫描后再继续。');
    const plan=new BoardPlan(index,current.entries);
    plan.update(m.choices);
    return plan;
  };
  if(m.action==='plan-save'){
    const {index}=await guardedPage(p,()=>present()&&scan===current).capture();
    const plan=checked(index), ids=new Set(m.choices.map(c=>c.id));
    const writes=plan.features.filter(f=>ids.has(f.id)).map(f=>assemblyChoices.put(p.scope,f.plan,f.id,f.intent));
    const ok=(await Promise.all(writes)).every(Boolean);
    scan=undefined;
    return ok?'已保存整板方案。原理图和 PCB 均未改动。':'方案已在本次会话中保留。配置写入失败，可导出 HTML 保存。';
  }
  return removeFromPage(p,present,()=>current===scan,({index,parts})=>{
    const chosen=checked(index).selected();
    if(!chosen.length)throw Error('当前方案没有满足省装条件的功能。');
    const first=chosen[0];
    const row=removalPreview(index,p.page,p.scope,first.id,first.plan.signature,'custom',parts,chosen.flatMap(f=>f.members));
    return {...row,feature:'移除 '+chosen.length+' 项功能',loss:chosen.map(f=>f.refs+' · '+f.plan.loss).join('\n')};
  },false);
}

function stopListening(): void {
  scan=undefined;
  ++session;
  readingPair=pendingReview=false;
  selectedPart=undefined;
  active = false;
  ++revision;
  selectedProduct = undefined;
  assemblySelection = undefined;
  try{messages?.cancel();}catch{/* Editor exiting. */}
  messages = undefined;
  for (const id of [selectionListener, changeListener]) {
    try{if (eda.sch_Event.isEventListenerAlreadyExist(id)) eda.sch_Event.removeEventListener(id);}catch{/* Editor exiting. */}
  }
  view = { mode: view.mode, hint: instruction };
}

function connectSchematic(){
  const round=++session;
  active = true;
  messages = eda.sys_MessageBus.subscribe(REQUEST_TOPIC, request => {
    if(round===session)void onRequest(request).catch(error => console.warn('[原理图点读] 面板操作失败', error));
  });
  const refresh=()=>{if(round===session)return refreshSelection(true);};
  eda.sch_Event.addMouseEventListener(selectionListener, 'all', refresh);
  try { eda.sch_Event.addPrimitiveEventListener(changeListener, 'all', refresh); } catch { /* Each click reads fresh data. */ }
  publish();
}

const workspace=createWorkspace({
  connect:connectSchematic,stop:stopListening,refresh:pin=>refreshSelection(false,pin),exportHtml:saveProjectHtml,
  part:()=>selectedPart,mode:()=>view.mode,
  async setMode(mode){
    view.mode=mode;
    if(!await eda.sys_Storage.setExtensionUserConfig(MODE_KEY,mode))
      throw Error('当前模式已切换。保存偏好失败。');
  },
});
export async function openReader(){if(!active)activate();await workspace.open('sch');}
export async function openPcb(){if(!active)activate();await workspace.open('pcb');}
export async function refreshPcb(){await openPcb();}
export async function closeReader(){await workspace.close();}
export async function closePcb(){await workspace.close();}
export async function exportProjectHtml(){await workspace.exportHtml();}

let exporting = false;
async function saveProjectHtml(): Promise<void> {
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
