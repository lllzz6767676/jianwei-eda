import {component,backToSch} from './live';
import {readWithin} from './read-timeout';
import { parseBoard, Board, Part } from './model';
import { Study } from './study';
import { docs, report } from './coach';
import { RouteIndex, SnapCursor, dimmedSilk, type Hit } from './follow';
import { topic, type FromPanel, type Target, type ToPanel } from './protocol';

const frame='jianwei-pcb-coach', mouse=frame+'-mouse', changes=frame+'-edit', netEvents=frame+'-net';
const tabEvent=frame+'-tab';
const modeKey='pcb-expert';
let active=false, opening=false, expert=false, epoch=0, tick=0, selectTick=0;
let timer:ReturnType<typeof setTimeout>|undefined,watch:ReturnType<typeof setTimeout>|undefined;
let subscription:{cancel():void}|undefined;
export type ReturnedPin=Awaited<ReturnType<typeof backToSch>>;
export type ReturnFocus={notice:string;point:ReturnedPin};
interface Workspace {
  expert:boolean;
  setMode:(expert:boolean)=>Promise<void>;
  navigate:(task:(valid:()=>boolean)=>Promise<ReturnFocus>)=>Promise<void>;
  part?:{uid:string;ref:string};
}
let workspace:Workspace|undefined;
type Snapshot={board:Board;token:string;project:string;routes:RouteIndex;cursor:SnapCursor};
let current:Snapshot|undefined, baseline:Board|undefined;
let added:Hit[]=[],lastSnap:string|undefined;
const illuminated=new Set<string>();
const publish=(state:ToPanel)=>{if(active)eda.sys_MessageBus.publish(topic+'view',state);};
const reason=(e:unknown)=>e instanceof Error?e.message:'无法读取 PCB，请在 PCB 编辑器内重试。';
const notify=(text:string)=>publish({type:'message',text});
async function page(){
  const info=await eda.dmt_Pcb.getCurrentPcbInfo();
  if(!info?.uuid)throw Error('请先打开 PCB 编辑页，再重新分析。');
  return info;
}
async function checkPage(snap:Snapshot){
  const info=await page();
  if(!active||info.uuid!==snap.board.key||info.parentProjectUuid!==snap.project)throw Error('板图已切换，需重新分析。');
}
async function capture(round:number):Promise<Snapshot>{
  const info=await page();
  const [source,all]=await Promise.all([eda.sys_FileManager.getDocumentSource(),eda.pcb_PrimitiveComponent.getAll()]);
  if(!source)throw Error('未读到板图，请切到 PCB 编辑页。');
  const parts:Part[]=[];
  for(let i=0;i<all.length;i+=12){
    if(!active||round!==epoch)throw Error('点读已关闭。');
    parts.push(...await Promise.all(all.slice(i,i+12).map(component)));
  }
  const board=parseBoard(source,info.name,parts,info.uuid);
  const routes=new RouteIndex(board);
  const snap:Snapshot={board,project:info.parentProjectUuid,token:Date.now().toString(36)+'-'+(++tick),routes,
    cursor:new SnapCursor(routes,()=>checkAlignment(snap))};
  await checkPage(snap);
  return snap;
}
function sync(s:Snapshot,first:boolean){
  if(first){baseline=s.board;illuminated.clear();cancelFollow();}
  const net=s.routes.committed(added,lastSnap);
  added=[];
  current=s;
  publish({type:'sync',token:s.token,board:s.board,expert,first});
  if(net)publish({type:'focus',token:s.token,target:{net}});
  scheduleCursor(s);
}
let reading=false,again=false,selectionPending=false;
export async function refreshPcb(){
  if(!active)return openPcb();
  return refreshBoard();
}
export async function refreshBoard(followSelection=false){
  if(!active)return;
  if(followSelection)selectionPending=true;
  if(reading){again=true;return;}
  clearTimeout(timer);
  reading=true;
  const round=epoch;
  try{
    do{
      again=false;
      publish({type:'busy',text:'正在核对板框、焊盘与整板网络…'});
      let s:Snapshot;
      try{
        s=await readWithin(capture(round),30000,'读取 PCB 超时，请检查图页后点「重新分析」。');
      }catch(e){
        // A newer refresh may already be queued while the old tab is closing.
        // Let it run before exposing an error belonging to the previous read.
        if(active&&round===epoch&&again)continue;
        throw e;
      }
      if(active&&round===epoch&&!again){
        const first=!current||current.board.key!==s.board.key||current.project!==s.project;
        sync(s,first);
        if(first||selectionPending){
          const from=selectionPending?undefined:workspace?.part;
          selectionPending=false;
          if(workspace)workspace.part=undefined;
          // A plain tab switch never moves the viewport or changes the editor selection.
          const candidates=from?s.board.parts.filter(p=>p.uid===from.uid||p.ref===from.ref):[];
          if(from&&candidates.length===1&&candidates[0].uid===from.uid&&candidates[0].ref===from.ref){
            await focusTarget(s,{id:candidates[0].id});
          }else await readSelection(s);
        }
      }
    }while(active&&round===epoch&&again);
  }catch(e){
    if(round===epoch){
      current=undefined;clearTimeout(watch);cancelFollow();
      publish({type:'stale',text:reason(e)});
    }
  }finally{
    if(round===epoch){
      reading=false;
      if(active&&again)debounce();
    }
  }
}
function debounce(){
  if(!active)return;
  if(reading){again=true;return;}
  clearTimeout(timer);timer=setTimeout(()=>void refreshBoard(),280);
}
function cancelFollow(keepCursor=false){
  selectTick++;added=[];lastSnap=undefined;
  if(!keepCursor)current?.cursor.reset();
}
let lastCheck=0;
// Only disambiguate a possible change of net on an aligned/grid point.
// Use the current PCB tab's rendered area locally, never store or send it.
async function checkAlignment(s:Snapshot){
  if(current!==s||Date.now()-lastCheck<400||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap!=='function')return;
  lastCheck=Date.now();
  try{
    const tab=await eda.dmt_SelectControl.getCurrentDocumentInfo();
    if(!tab?.tabId||tab.uuid!==s.board.key||tab.parentProjectUuid!==s.project||current!==s)return;
    const silks=(await eda.pcb_Layer.getAllLayers()).filter(l=>l.type==='SILKSCREEN');
    if(!silks.length||current!==s)return;
    const blob=await eda.dmt_EditorControl.getCurrentRenderedAreaImage(tab.tabId);
    if(!blob||current!==s)return;
    const image=await createImageBitmap(blob);
    try{
      const ctx=new OffscreenCanvas(220,150).getContext('2d');
      if(!ctx)return;
      ctx.imageSmoothingEnabled=false;ctx.drawImage(image,0,0,220,150);
      const rgb=ctx.getImageData(0,0,220,150).data;
      for(const layer of silks){
        const dim=dimmedSilk(rgb,layer.color);
        if(dim!==undefined)return dim;
      }
    }finally{image.close();}
  }catch{/* Optional hint only. */}
}
function scheduleCursor(s:Snapshot,delay=65){
  clearTimeout(watch);
  if(typeof eda.pcb_SelectControl?.getCurrentMousePosition!=='function'||typeof eda.pcb_Document?.getPrimitiveAtPoint!=='function')return;
  watch=setTimeout(()=>void followCursor(s),delay);
}
async function followCursor(s:Snapshot){
  if(!active||current!==s)return;
  const seq=selectTick;
  let delay=65;
  try{
    const pos=await eda.pcb_SelectControl.getCurrentMousePosition();
    if(!active||current!==s||seq!==selectTick)return;
    if(!pos)delay=180;
    const net=await s.cursor.sample(pos,async p=>{
      const hit=await eda.pcb_Document.getPrimitiveAtPoint(p.x,p.y);
      if(!hit)return;
      const net='getState_Net' in hit&&typeof hit.getState_Net==='function'?hit.getState_Net():undefined;
      return {primitiveId:hit.getState_PrimitiveId(),net};
    },Date.now());
    if(net&&active&&current===s&&seq===selectTick)await focusTarget(s,{net,pad:s.cursor.originPad,snap:true});
  }catch{/* Older clients may lack live hit testing. Clicks and edits still work. */delay=600;}
  finally{if(active&&current===s)scheduleCursor(s,delay);}
}
function edited(event:string,items?:Hit[]){
  if(!active)return;
  if(event==='add'&&current&&items?.length)added=added.concat(items);
  debounce();
}
let reversing=false;
function tabChanged(){
  if(reversing)return;
  if(!active)return;
  cancelFollow();current=undefined;clearTimeout(watch);
  publish({type:'stale',text:'正在切换板图…'});
  debounce();
}
async function readSelection(snap:Snapshot){
  const seq=selectTick;
  try{
    const control=eda.pcb_SelectControl;
    const ids=await control.getAllSelectedPrimitives_PrimitiveId?.()??
      (await control.getAllSelectedPrimitives()).map(p=>p.getState_PrimitiveId());
    if(current!==snap||selectTick!==seq||ids.length!==1)return;
    await select({primitiveId:ids[0]});
  }catch{/* Some editor versions only expose selection through events. */}
}
async function focusTarget(snap:Snapshot,target:Target){
  if(!active||snap!==current)return;
  cancelFollow(target.snap);
  const seq=selectTick;
  try{await checkPage(snap);}catch{debounce();return;}
  if(snap!==current||seq!==selectTick)return;
  if(target.snap)lastSnap=target.net;
  publish({type:'focus',token:snap.token,target});
}
async function select(hit:Hit,mouseClick=false){
  if(reversing)return;
  const snap=current,target=snap?.routes.selected(hit);
  if(snap&&target){
    let pad=snap.routes.padOf(hit);
    // Resolve a pad under a selected track only for an actual mouse event.
    // The cursor may be unrelated to the selection when reopening the panel.
    if(mouseClick&&!pad&&(target.id||snap.routes.isTrack(hit))&&eda.pcb_SelectControl?.getCurrentMousePosition){
      const seq=++selectTick;
      try{
        const pos=await eda.pcb_SelectControl.getCurrentMousePosition();
        if(pos&&target.id){
          const at=await eda.pcb_Document?.getPrimitiveAtPoint?.(pos.x,pos.y);
          if(at)pad=snap.routes.padOf({primitiveId:at.getState_PrimitiveId(),parentComponentPrimitiveId:target.id});
        }else if(pos)pad=snap.routes.padAtTrack(hit,pos);
      }catch{/* Keep the original component or net selection. */}
      if(seq!==selectTick||current!==snap)return;
    }
    const pin=pad&&snap.routes.selected({primitiveId:pad});
    await focusTarget(snap,pin?{...pin,pad}:target);
  }
}
async function clearLight(){
  const previous=[...illuminated];
  illuminated.clear();
  for(const n of previous){try{await eda.pcb_Net.unhighlightNet(n);}catch{/* Page closed. */}}
}
async function locate(snap:Snapshot,target:Target,light:boolean){
  await checkPage(snap);
  if(current!==snap)return;
  if(target.pad){
    const p=snap.board.parts.find(item=>item.id===target.id);
    const pin=p?.pads.find(a=>a.id===target.pad);
    if(!pin||pin.net!==(target.net||'')){notify('焊盘已变更，请重新分析。');return;}
    await eda.pcb_SelectControl.clearSelected();
    await checkPage(snap);
    if(current!==snap)return;
    if(!await eda.pcb_SelectControl.doSelectPrimitives([pin.id])){notify('未能选中焊盘，请检查选择过滤器。');return;}
    for(const delay of [0,50,100,200,300]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      await checkPage(snap);
      if(current!==snap)return;
      const ids=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId();
      if(ids.length===1&&ids[0]===pin.id){
        if(current===snap)await eda.pcb_Document.navigateToCoordinates(pin.x,pin.y);
        return;
      }
    }
    notify('没有确认唯一焊盘，请在 PCB 页核对选区。');
    return;
  }
  const p=snap.board.parts.find(item=>item.id===target.id);
  if(p){
    await eda.pcb_SelectControl.clearSelected();
    await checkPage(snap);
    if(current!==snap)return;
    await eda.pcb_SelectControl.doSelectPrimitives(p.id);
    await checkPage(snap);
    if(current!==snap)return;
    await eda.pcb_Document.navigateToCoordinates(p.x,p.y);
    return;
  }
  const net=target.net;
  if(net&&new Study(snap.board).nets.has(net)){
    const already=illuminated.has(net);
    await clearLight();
    if(current!==snap)return;
    if(!already||!light){
      if(await eda.pcb_Net.highlightNet(net))illuminated.add(net);
      else notify('编辑器未高亮该网，面板内仍可查看。');
    }
  }
}
// The desktop can dismiss the floating window without calling its close
// callback. Don't acknowledge a show request for a destroyed window.
async function showExisting(){
  const ui=eda.sys_IFrame;
  if(await ui.showIFrame(frame)!==false)return true;
  if(ui.isIFrameAlreadyExist&&await ui.isIFrameAlreadyExist(frame))return true;
  stop();
  return false;
}
async function request(m:FromPanel){
  if(!active||!m)return;
  if(m.type==='menu')return;
  // The editor can finish capturing before the iframe has subscribed.
  // Replay the snapshot *and* the selection, not a second board-only refresh.
  if(m.type==='ready'&&workspace){
    const snap=current;
    if(snap){
      publish({type:'sync',token:snap.token,board:snap.board,expert,first:true});
      await readSelection(snap);
    }else if(!reading)await refreshBoard();
    return;
  }
  if(m.type==='ready'||m.type==='refresh'){await refreshBoard();return;}
  if(m.type==='manual'){cancelFollow();return;}
  if(m.type==='mode'){
    expert=!!m.expert;
    if(workspace)await workspace.setMode(expert);
    else await eda.sys_Storage.setExtensionUserConfig(modeKey,expert);
    return;
  }
  if(m.type==='doc'){
    if(Object.values(docs).some(row=>row[1]===m.url))eda.sys_Window.open(m.url);
    return;
  }
  const s=current;
  if(!s||!('token' in m)||m.token!==s.token){notify('板图已更新，请重新选择。');return;}
  if(m.type==='reverse'&&!reversing){
    reversing=true;
    cancelFollow();clearTimeout(watch);
    const seq=selectTick,round=epoch;
    try{
      const reverse=async(running=()=>true)=>{
        const r=await backToSch(s.board,m.pad,s.project,()=>running()&&active&&current===s&&seq===selectTick);
        return {point:r,notice:r.page+' · '+r.ref+'.'+r.pin+' → '+r.net+'。已选中元件。'};
      };
      if(workspace)await workspace.navigate(reverse);
      else notify('原理图 '+(await reverse()).notice+'在原理图开启见微查看支路。');
    }catch(e){if(current===s)notify(reason(e));}
    finally{
      if(round===epoch){
        reversing=false;
        if(active&&current===s)scheduleCursor(s);
      }
    }
    return;
  }
  if(m.type==='locate'||m.type==='highlight')await locate(s,m.target,m.type==='highlight');
  if(m.type==='save'){
    await checkPage(s);
    const content=report(new Study(s.board),baseline?new Study(baseline):undefined);
    await eda.sys_FileSystem.saveFile(new Blob(['\uFEFF',content],{type:'text/plain;charset=utf-8'}),'见微-PCB复核.txt');
  }
}
export function stopBoard(){
  active=false;epoch++;cancelFollow();clearTimeout(timer);clearTimeout(watch);again=false;
  workspace=undefined;reading=false;reversing=false;selectionPending=false;
  current=undefined;baseline=undefined;
  try{subscription?.cancel();}catch{/* Editor exiting. */}
  subscription=undefined;
  for(const id of [mouse,changes,netEvents]){
    try{if(eda.pcb_Event.isEventListenerAlreadyExist(id))eda.pcb_Event.removeEventListener(id);}catch{/* Host is closing. */}
  }
  try{if(eda.dmt_Event?.isEventListenerAlreadyExist(tabEvent))eda.dmt_Event.removeEventListener(tabEvent);}catch{/* Optional on older editors. */}
  void clearLight();
}
const stop=stopBoard;
export function connectBoard(shared?:Workspace,menu?:(m:Extract<FromPanel,{type:'menu'}>)=>Promise<void>){
  workspace=shared;
  active=true;epoch++;
  if(shared)expert=shared.expert;
  else activate();
  const round=epoch;
  subscription=eda.sys_MessageBus.subscribe(topic+'request',(m:FromPanel)=>{
    if(round!==epoch)return;
    const pending=m?.type==='menu'?menu?.(m):request(m);
    void pending?.catch(e=>{if(round===epoch)notify(reason(e));});
  });
  eda.pcb_Event.addMouseEventListener(mouse,'all',(event,items)=>{
    if(round===epoch&&event==='selected'&&items?.length===1)void select(items[0],true);
  });
  try{eda.pcb_Event.addPrimitiveEventListener(changes,'all',(event,items)=>{
    if(round===epoch)edited(event,items);
  });}catch{/* Manual refresh remains available. */}
  try{eda.pcb_Event.addNetEventListener(netEvents,'all',(event,items)=>{
    if(round!==epoch)return;
    if(event==='selected'){
      if(current&&items?.length===1&&items[0].net)void focusTarget(current,{net:items[0].net});
    }else debounce();
  });}catch{/* Not all clients report net events. */}
  if(!shared){
    try{eda.dmt_Event?.addEditorTabEventListener(tabEvent,'all',event=>{if(event==='toggle')tabChanged();});}catch{/* Also verify the page on focus. */}
  }
}
export function activate(){
  try{expert=eda.sys_Storage.getExtensionUserConfig(modeKey)===true;}catch{expert=false;}
}
// A new menu invocation can have its own module variables in EDA 4.1.
// Contact the controller that owns the active editor selection.
function forward(action:'show'|'close'){
  const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  return new Promise<boolean>(resolve=>{
    const bus=eda.sys_MessageBus;
    const reply=bus.subscribe(topic+'ack',seen=>{
      if(seen===id){clearTimeout(timeout);reply.cancel();resolve(true);}
    });
    const timeout=setTimeout(()=>{reply.cancel();resolve(false);},220);
    bus.publish(topic+'request',{type:'menu',action,id});
  });
}
export async function openPcb():Promise<void>{
  if(opening)return;
  opening=true;
  try{
    if(active&&await showExisting()){
      await refreshPcb();
      return;
    }
    if(await forward('show'))return;
    // Only this PCB extension's private bus. A previous frame may have been
    // destroyed by the host without invoking the close-button callback.
    stop();
    eda.sys_MessageBus.removePrivateMessageBus?.();
    connectBoard(undefined,async m=>{
      if(m.action==='show'&&!await showExisting())return;
      eda.sys_MessageBus.publish(topic+'ack',m.id);
      if(m.action==='close')await closePcb();
      else await refreshBoard();
    });
    let opened=false;
    try{
      opened=await eda.sys_IFrame.openIFrameToPanel(frame,'/iframe/index.html',ESYS_PanelPosition.RIGHT,ESYS_PanelTab.PCB_ATTR,
        {title:'见微 · PCB 点读',closeButton:true,buttonCallbackFn:stop});
    }catch{/* Floating editor on older clients. */}
    if(!opened){
      const size=eda.sys_Window?.getViewportSize?.();
      const width=Math.min(396,Math.max(300,(size?.width||1500)-32));
      const height=Math.max(350,Math.min(722,(size?.height||860)-132));
      opened=await eda.sys_IFrame.openIFrame('/iframe/index.html',width,height,frame,
        {title:'见微 · PCB 点读',x:size?Math.max(0,size.width-width-18):undefined,y:72,
          grayscaleMask:false,minimizeButton:true,buttonCallbackFn:b=>{if(b==='close')stop();}});
    }
    if(!opened)throw Error('无法打开 PCB 面板。');
    if(active&&!current&&!reading)await refreshPcb();
  }catch(e){stop();eda.sys_Dialog.showInformationMessage(reason(e),'见微 · PCB 点读');}
  finally{opening=false;}
}
export async function closePcb(){
  if(!active&&await forward('close'))return;
  await clearLight();
  stop();await eda.sys_IFrame.closeIFrame(frame);
}
