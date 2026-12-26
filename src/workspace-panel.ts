import type { PanelState } from './workspace';
import { refreshReview } from '../pcb/src/review-panel';
import { createHealthPanel } from './health-panel';

const bus='jianwei-workspace:';
const bar=document.getElementById('jw-workspace')!;
const status=document.getElementById('jw-status')!;
const schematic=document.querySelector<HTMLElement>('main.reader')!;
const board=document.getElementById('jw-pcb')!;
const buttons=[...bar.querySelectorAll<HTMLButtonElement>('button[data-side]')];
let health:ReturnType<typeof createHealthPanel>|undefined;
let current:PanelState|undefined;
let dismiss:ReturnType<typeof setTimeout>|undefined;

function display(state:PanelState){
  const changed=current&&(current.side!==state.side||current.document!==state.document);
  if(changed){
    if(current?.side==='sch')document.dispatchEvent(new Event('jw-leave-schematic'));
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(dialog=>dialog.close());
    if(current?.side==='pcb')refreshReview();
    window.scrollTo(0,0);
  }
  current=state;
  document.dispatchEvent(new CustomEvent('jw-document',{detail:state}));
  const reviewing=health?.update(state);
  bar.hidden=false;
  schematic.hidden=state.side!=='sch';
  board.hidden=state.side!=='pcb';
  const guide=document.getElementById('guide-open');
  if(guide)guide.hidden=state.side!=='sch'||!!reviewing;
  const menu=document.querySelector<HTMLButtonElement>('#jr-tools');
  if(menu){menu.disabled=state.busy||!state.side;menu.hidden=!!reviewing;}
  schematic.inert=board.inert=state.busy;
  for(const button of buttons){
    const active=!reviewing&&state.side===button.dataset.side;
    button.setAttribute('aria-pressed',String(active));
    button.disabled=!state.side||state.busy||active;
  }
  status.textContent=state.message||(!state.side?'打开原理图页或 PCB，见微会继续跟随。':'');
  if(state.message&&state.side==='sch')document.getElementById('notice')!.hidden=true;
  status.hidden=!status.textContent;
  clearTimeout(dismiss);
  if(state.side&&state.message)dismiss=setTimeout(()=>{status.hidden=true;},7000);
  bar.setAttribute('aria-busy',String(state.busy));
}

if(typeof eda!=='undefined'){
  health=createHealthPanel(()=>{if(current)display(current);});
  const ai=document.createElement('button');
  ai.id='jw-ai-open';
  ai.type='button';
  ai.textContent='AI 设置';
  ai.title='AI 点读设置';
  document.querySelector('.jw-tools-main')!.append(ai);
  for(const button of buttons)button.onclick=()=>{
    health?.close();
    if(button.dataset.side===current?.side)return;
    eda.sys_MessageBus.publish(bus+'request',{action:'switch',side:button.dataset.side});
  };
  const sub=eda.sys_MessageBus.subscribe(bus+'view',display);
  window.addEventListener('pagehide',()=>sub.cancel(),{once:true});
}
