import './workspace-panel';
import {setPinView} from '../pcb/src/panel';
import {boardPinView,boardPins} from './pin-board';
import {desk} from './panel';
import {installLab,pinExplanations} from './pin-widget';
import {labView} from './lab-view';
import {boardGate} from './lab-contacts';
import {panelRoot} from '../pcb/src/panel-root';

import {proofWidget} from './proof-widget';
import {guideUI} from './function-view';
installLab(labView,boardGate,proofWidget,guideUI);
// Both canvases use the same connection and the current selection only.
const pcbAI=panelRoot.getElementById('aiPanel');
if(pcbAI){pcbAI.hidden=true;pcbAI.inert=true;pcbAI.style.display='none';}
const boards=new WeakMap<Parameters<typeof boardPins>[0],ReturnType<typeof boardPins>>();
setPinView((b,t,go,expert)=>{
 const pad=t.pad?boardPinView(b,t,go,expert):undefined;
 if(!desk)return pad;
 const wrap=document.createElement('div'),host=document.createElement('div');
 host.className='jr-answer';host.hidden=true;
 host.setAttribute('aria-live','polite');
 wrap.append(host);
 if(pad)wrap.append(pad);
 const local=[...panelRoot.querySelectorAll<HTMLElement>('#info>.jw-local-role'),...pad?pinExplanations(pad):[]];
 try{
  const data=boards.get(b)??boardPins(b);
  boards.set(b,data);
  const pin=t.pad?data.unique.get(t.pad):undefined;
  if(t.pad&&(!pin||!pad||!pad.querySelector('.jp-main')||pad.querySelector('.fm-stop')||pin.net!==t.net||pin.id!==t.id||data.pad(pin)!==t.pad))desk.ai.set({host,local});
  else{
   const key=t.id?'component:'+t.id:'net:'+t.net;
   desk.ai.set({host,local,focus:{ix:data.ix,key,expert,pin:pin||undefined,pcb:true}});
  }
 }catch{desk.ai.set({host,local});}
 return wrap;
});
// Signal readiness only after both view subscriptions are installed.
if(typeof eda!=='undefined')eda.sys_MessageBus.publish('jianwei-workspace:request',{action:'ready'});
