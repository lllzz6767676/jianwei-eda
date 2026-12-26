import { connectBoard, refreshBoard, stopBoard,type ReturnedPin,type ReturnFocus } from '../pcb/src/host';
import { identity, openDoc } from '../pcb/src/live';
import { identical } from '../pcb/src/pair';
import { topic as pcbTopic } from '../pcb/src/protocol';
import { READER_FRAME_ID as frame, type Mode } from './reader';
import {inspectPair,type HealthRequest,type HealthReply} from './health-host';
import type {Joint} from '../pcb/src/pair';
import {readWithin} from '../pcb/src/read-timeout';

const bus = 'jianwei-workspace:';
const tabs = 'jianwei-workspace-tabs';
const title = '见微';
type Side = 'sch' | 'pcb';
type Command = 'show' | 'close' | 'export';
type Part = {uid:string;ref:string};
type Document = {side?:Side; uuid:string; project:string; tab?:string};
export type PanelState = {side?:Side; busy:boolean; message?:string; document:string};
type Request = {action:'ready'|'switch';side?:Side} | {action:Command;id:string} | HealthRequest;
type Schematic = {
  connect:()=>void;
  stop:()=>void;
  refresh:(pin?:ReturnedPin)=>Promise<void>;
  exportHtml:()=>Promise<void>;
  mode:()=>Mode;
  setMode:(mode:Mode)=>Promise<void>;
  part:()=>Part|undefined;
};

function errorText(e:unknown) {
  return e instanceof Error ? e.message : '未能读取当前文档，请重新打开点读。';
}
function same(a:Document|undefined,b:Document){
  return a?.side===b.side && a?.uuid===b.uuid && a.project===b.project && a.tab===b.tab;
}

// One frame and one tab listener own both readers. Only the current reader
// subscribes to canvas events. EDA can evaluate a fresh module for a menu click.
export function createWorkspace(sch:Schematic){
  let owner:ISYS_MessageBusTask|undefined, doc:Document|undefined;
  let opening=false, busy=false, serial=0, closes=0, message:string|undefined;
  let debounce:ReturnType<typeof setTimeout>|undefined, poll:ReturnType<typeof setInterval>|undefined;
  let lastPage:Document|undefined, waiting:Document|undefined;
  let health:Joint|undefined;

  async function current(fallback?:Side):Promise<Document>{
    if(!eda.dmt_SelectControl?.getCurrentDocumentInfo)
      return {side:fallback,uuid:'',project:''};
    const item=await readWithin(eda.dmt_SelectControl.getCurrentDocumentInfo(),5000,'读取当前图页超时，请重新选择图页。');
    return {side:item?.documentType===1?'sch':item?.documentType===3?'pcb':undefined,
      uuid:item?.uuid||'',project:item?.parentProjectUuid||'',tab:item?.tabId};
  }
  function display(){
    if(!owner)return;
    const state:PanelState={side:doc?.side,busy,message,document:JSON.stringify([doc?.project,doc?.uuid])};
    eda.sys_MessageBus.publish(bus+'view',state);
  }
  function detach(){
    if(doc?.side==='sch')sch.stop();
    if(doc?.side==='pcb')stopBoard();
    doc=undefined;
  }
  function stop(){
    ++serial;
    clearTimeout(debounce);
    clearInterval(poll);
    waiting=undefined;
    const subscription=owner;
    owner=undefined;
    try{subscription?.cancel();}catch{/* The host may have already closed its bus. */}
    try{if(eda.dmt_Event?.isEventListenerAlreadyExist(tabs))eda.dmt_Event.removeEventListener(tabs);}catch{/* Editor exiting. */}
    detach();
    busy=false;
    lastPage=undefined;
    health=undefined;
    message=undefined;
  }
  async function follow(fallback?:Side,force=false,part?:Part,pin?:ReturnedPin){
    if(!owner||busy)return;
    const ticket=++serial;
    const next=await current(fallback);
    if(!owner||ticket!==serial||busy)return;
    waiting=undefined;
    const changed=!same(doc,next);
    if(!changed&&!force)return;
    if(changed){
      health=undefined;
      detach();
      if(next.side&&next.tab&&typeof eda.dmt_EditorControl?.waitForDocumentReady==='function'){
        waiting=next;
        try{await readWithin(eda.dmt_EditorControl.waitForDocumentReady(next.tab,8000),8500,'图页加载超时。');}catch{/* Reader checks the document again. */}
        if(!owner||ticket!==serial||busy)return;
        waiting=undefined;
        const active=await current(fallback);
        if(!owner||ticket!==serial||busy)return;
        if(!same(next,active)){tabChanged();return;}
      }
      doc=next;
      message=undefined;
      try{
        if(next.side==='sch'){
          lastPage=next;
          sch.connect();
        }else if(next.side==='pcb'){
          connectBoard({expert:sch.mode()!=='beginner',part,navigate,
            setMode:expert=>sch.setMode(expert?'engineer':'beginner')});
          eda.sys_MessageBus.publish(pcbTopic+'view',{type:'stale',text:'正在读取板框、焊盘和网络…'});
        }
      }catch(e){
        detach();
        throw e;
      }
    }
    display();
    if(next.side==='sch')await sch.refresh(pin?.pageId===next.uuid&&pin.project===next.project?pin:undefined);
    if(next.side==='pcb')await refreshBoard();
  }
  function failed(e:unknown){message=errorText(e);display();}
  function tabChanged(){
    if(busy||!owner)return;
    clearTimeout(debounce);
    debounce=setTimeout(()=>void follow(doc?.side).catch(failed),80);
  }

  // EDA 4.1 can skip the last toggle or report the previous active page.
  // Recheck the tab identity only, without restarting a slow board load.
  function watchActiveTab(session:ISYS_MessageBusTask){
    if(typeof eda.dmt_SelectControl?.getCurrentDocumentInfo!=='function')return;
    let reading=false;
    poll=setInterval(async()=>{
      if(owner!==session||busy||reading)return;
      const revision=serial;
      reading=true;
      try{
        const active=await current();
        if(owner===session&&!busy&&revision===serial&&!same(waiting??doc,active))
          await follow(active.side);
      }catch{
        // A closing tab can briefly be unreadable. Retry on the next check.
      }finally{reading=false;}
    },550);
    (poll as unknown as {unref?:()=>void}).unref?.();
  }

  // Pair inspection, reverse lookup and export may open several temporary
  // pages. Reconcile only the final active document, also on errors.
  async function navigate(task:(valid:()=>boolean)=>Promise<string|void|ReturnFocus>,part?:Part,limit=45000){
    if(!owner||busy)return;
    const session=owner;
    busy=true;
    ++serial;
    clearTimeout(debounce);
    message=undefined;
    display();
    let notice:string|void,working=true,pin:ReturnedPin|undefined;
    const valid=()=>working&&owner===session;
    try{
      const work=task(valid);
      const result=await (limit?readWithin(work,limit,'读取图板超时，请检查当前页后重试。'):work);
      if(typeof result==='object'&&result){notice=result.notice;pin=result.point;}
      else notice=result;
    }catch(e){notice=errorText(e);}
    finally{working=false;}
    if(owner!==session)return;
    busy=false;
    try{await follow(doc?.side,false,part,pin);}
    catch(e){if(owner===session&&!busy)failed(e);return;}
    if(owner!==session||busy)return;
    message=notice||undefined;
    display();
  }
  async function switchTo(side:Side){
    const from=doc;
    if(!from?.side||from.side===side||busy)return;
    const source=from.side;
    await navigate(async valid=>{
      const {key,pages}=await identity(source);
      const id=side==='pcb'?key.pcb:
        pages.find(p=>lastPage?.project===key.project&&lastPage.uuid===p.uuid)?.uuid||pages[0]?.uuid;
      if(!id)throw Error('该板组没有可打开的原理图页。');
      if(!same(from,await current(source))||!valid()||from!==doc)throw Error('图页已切换，请重新选择。');
      await openDoc(id);
      if(!identical(key,(await identity(side)).key))throw Error('板组已切换，请核对当前工程。');
    },source==='sch'?sch.part():undefined);
  }
  async function show(){
    const ui=eda.sys_IFrame;
    if(await ui.showIFrame(frame)!==false||await ui.isIFrameAlreadyExist?.(frame))return true;
    stop();
    return false;
  }
  async function command(action:Command,fallback?:Side){
    if(action==='close'){
      stop();
      await eda.sys_IFrame.closeIFrame(frame);
    }else if(action==='export')await navigate(sch.exportHtml,undefined,0);
    else await follow(fallback??doc?.side,true);
  }
  async function receive(m:Request){
    if(!m||!owner)return;
    if(m.action==='ready'){
      display();
      if(doc?.side==='pcb')eda.sys_MessageBus.publish(pcbTopic+'request',{type:'ready'});
    }else if(m.action==='inspect'||m.action==='locate'){
      const session=owner,from=doc;
      const reply:HealthReply={seq:m.seq};
      if(busy||!from?.side)reply.error='正在切换图纸，请稍后重试。';
      else{
        const side=from.side;
        await navigate(async running=>{
          try{
            if(!same(from,await current()))throw Error('已切换文档，请重新体检。');
            const valid=()=>running()&&doc===from;
            if(!valid())return;
            const result=await inspectPair(side,valid,lastPage?.uuid,health,m.action==='locate'?m:undefined);
            if(!valid())return;
            if(typeof result==='string'){
              // A programmatic selection on the current tab does not fire a mouse event.
              if(m.action==='locate'&&side===m.side){
                if(side==='pcb')await refreshBoard(true);
                else await sch.refresh();
              }
              reply.located=result;
              return result;
            }
            reply.data=result;
            health=result.joint;
          }catch(error){if(running()){reply.error=errorText(error);health=undefined;}}
        }).catch(e=>{reply.error=errorText(e);health=undefined;});
        if(owner===session&&!reply.error&&!reply.data&&!reply.located){
          health=undefined;
          reply.error=message||'体检未完成，请重新体检。';
        }
      }
      if(owner===session)eda.sys_MessageBus.publish(bus+'health',reply);
    }else if(m.action==='switch'){
      if(m.side==='sch'||m.side==='pcb')await switchTo(m.side);
    }else if('id' in m){
      if(m.action==='show'&&!await show())return;
      eda.sys_MessageBus.publish(bus+'ack',m.id);
      await command(m.action);
    }
  }
  async function forward(action:Command){
    const id=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    return new Promise<boolean>(resolve=>{
      const reply=eda.sys_MessageBus.subscribe(bus+'ack',seen=>{
        if(seen===id){clearTimeout(timeout);reply.cancel();resolve(true);}
      });
      const timeout=setTimeout(()=>{reply.cancel();resolve(false);},260);
      eda.sys_MessageBus.publish(bus+'request',{action,id});
    });
  }
  async function open(side:Side){
    if(opening)return;
    opening=true;
    const before=closes;
    try{
      if(owner&&await show()){await follow(side,true);return;}
      if(await forward('show')||before!==closes)return;
      owner=eda.sys_MessageBus.subscribe(bus+'request',m=>{void receive(m).catch(failed);});
      const session=owner;
      try{
        eda.dmt_Event.addEditorTabEventListener(tabs,'all',event=>{if(event==='toggle')tabChanged();});
      }catch{/* The active-tab check also supports clients without tab events. */}
      const close=()=>{if(owner===session)stop();};
      const ui=eda.sys_IFrame;
      let opened=false;
      if(typeof ui.openIFrameToPanel==='function'){
        try{
          opened=await ui.openIFrameToPanel(frame,'/iframe/index.html',ESYS_PanelPosition.RIGHT,
            side==='sch'?ESYS_PanelTab.SCH_ATTR:ESYS_PanelTab.PCB_ATTR,{title,closeButton:true,buttonCallbackFn:close});
        }catch{/* EDA 4.1 uses a floating frame. */}
      }
      if(!opened){
        const size=eda.sys_Window?.getViewportSize?.();
        const width=Math.min(396,Math.max(300,(size?.width||1500)-32));
        const height=Math.max(350,Math.min(722,(size?.height||860)-132));
        opened=await ui.openIFrame('/iframe/index.html',width,height,frame,{
          title,x:size?Math.max(0,size.width-width-18):undefined,y:72,grayscaleMask:false,minimizeButton:true,
          buttonCallbackFn:button=>{if(button==='close')close();},
        });
      }
      if(!opened)throw Error('无法打开图板点读面板。');
      if(owner===session){
        watchActiveTab(session);
        await follow(side,true);
      }
      else await ui.closeIFrame(frame);
    }catch(e){
      stop();
      await eda.sys_IFrame.closeIFrame(frame);
      eda.sys_Dialog.showInformationMessage(errorText(e),title);
    }finally{opening=false;}
  }
  async function close(){
    ++closes;
    if(owner)await command('close');
    else if(!await forward('close'))await eda.sys_IFrame.closeIFrame(frame);
  }
  async function exportHtml(){
    if(owner)await command('export');
    else if(!await forward('export'))await sch.exportHtml();
  }
  return {open,close,navigate,exportHtml};
}
