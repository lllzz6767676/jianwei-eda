import type {CircuitIndex} from './circuit';
import type {View,Card} from './reader';
import type {ReviewModels} from './rewire-ai';
import {pointReader} from './point-reader';
import {atlas} from './functional-map';
import {componentRoute} from './component-route';
import {omissionUI} from './omit-review';
import {el,button,fold,proofWidget} from './proof-widget';
import {pinWidget} from './pin-widget';
import {starts,readPin,type Point} from './pin-reading';
import {unmatchedPath} from './lab-contacts';
import {study} from './active-reading';
import {labView} from './lab-view';
import {dcPanel} from './dc-panel';
import {pathWidget} from './path-widget';
import {lessonWidget} from './guide-widget';
import {explainTerms} from './reading-terms';
import {netLabel} from './rewire-graph';
import {designWarning} from './assembly-widget';

type Selection={ix?:CircuitIndex;view:View;key:string;card?:Card;assembly?:HTMLElement;facts:HTMLElement;price:HTMLElement};
type Actions={models:ReviewModels;settings:()=>void;board:()=>void;pair:(p?:Point)=>void;guide:()=>void};
const item=(id:string)=>document.getElementById(id)!;
const heading=(s:string)=>el('strong',s,'jr-title');
function sheet(name:string,kind:string){
 const dialog=el('dialog','','jr-sheet jr-'+kind),head=el('header','','jr-head'),body=el('div','','jr-content');
 const exit=button('返回点读',()=>dialog.close(),'jr-back');
 dialog.setAttribute('aria-label',name);
 head.append(heading(name),exit);
 dialog.append(head,body);document.body.append(dialog);
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 dialog.showModal();
 return {dialog,body};
}
export function readingDesk(actions:Actions){
 const ai=pointReader(actions.models);
 const workspace=item('jw-workspace'),main=document.querySelector<HTMLElement>('main.reader')!;
 document.body.classList.add('jr-native');
 const tools=item('jw-health-open'),guide=item('guide-open'),nav=workspace.querySelector('nav')!;
 const bin=el('div');bin.hidden=true;main.append(bin);
 const form=document.querySelector<HTMLDetailsElement>('.reader>.import')!;
 bin.append(item('recovery'),form,tools);
 const modes=main.querySelector<HTMLElement>('.mode')!;
 modes.querySelector('[data-mode=both]')!.remove();
 modes.prepend(modes.querySelector('[data-mode=beginner]')!);
 const bar=main.querySelector<HTMLElement>('.toolbar')!;
 bar.prepend(el('b','点读'));
 let current:Selection|undefined,bound:HTMLDialogElement|undefined;
 let quote:{card:HTMLElement;status:HTMLElement}|undefined;
 const priceNote=(msg:string)=>{
  if(!quote||!bound?.open||!bound.contains(quote.status))return false;
  quote.status.textContent=msg;
  return true;
 };
 let rev='',lastPin='';
 const close=()=>{bound?.close();bound=undefined;};
 const open=(name:string,kind:string)=>{
  if(kind!=='pin')ai.pin();
  close();const pane=sheet(name,kind);bound=pane.dialog;
  return pane;
 };
 const menu=button('工具',()=>launch(),'jr-tools');menu.id='jr-tools';
 nav.append(guide,menu);
 menu.setAttribute('aria-haspopup','dialog');
 guide.onclick=actions.guide;
 const health=()=>tools.click();
 const point=(x:Selection)=>{
  const data=x.view.pinData;
  if(!x.ix||!data?.pin||!data.key.startsWith('component:'))return;
  const matches=starts(x.ix,data.key).filter(p=>p.pin===data.pin);
  return matches.length===1?matches[0]:undefined;
 };
 const openPin=(ix:CircuitIndex,p:Point,expert:boolean)=>{
  const pane=open('引脚点读','pin');
  pane.dialog.addEventListener('close',()=>{if(!bound?.open||bound===pane.dialog)ai.pin();},{once:true});
  const sub=el('div','','jr-pin-mode');
  const body=el('div');
  const state={stack:[] as Point[],point:p};
  let now=expert;
  const render=(e:boolean)=>{
   now=e;
   for(const [i,v] of [...sub.children].entries())v.setAttribute('aria-pressed',String(e===!!i));
   body.replaceChildren(pinWidget(ix,'component:'+p.id,{state,pin:p.pin,expert:e,focused:true,
    answer:(pin,host,local)=>ai.pin(host&&pin?{host,local:local||[],focus:{ix,key:'component:'+pin.id,pin,expert:e}}:{host:el('div'),local:[]}),
    review:target=>{close();actions.pair(target);}}));
  };
  sub.append(button('入门',()=>render(false)),button('工程师',()=>render(true)));
  pane.body.append(sub,body,button('预演这个引脚的改动',()=>edit(ix,state.point,now),'jr-secondary'));
  render(expert);
 };
 function edit(ix:CircuitIndex,initial:Point|undefined,expert:boolean){
  const pane=open('改动预演','edit');
  const box=el('div','','jw-pins'),part=el('select'),pin=el('select'),intro=el('p','在工程副本中试算，不写回原图。');
  part.setAttribute('aria-label','预演器件');pin.setAttribute('aria-label','预演引脚');
  part.add(new Option('选择器件',''));
  for(const c of [...ix.components.values()].sort((a,b)=>a.ref.localeCompare(b.ref,'zh',{numeric:true}))){
   if(!c.excluded)part.add(new Option(c.ref+'  '+(c.partLabel||c.value||c.model||''),c.id));
  }
  const go=(p?:Point)=>{
   box.replaceChildren();
   if(!p)return;
   const r=readPin(ix,p);
   if(!r||r.blocked||unmatchedPath(ix,[p.net]).length){box.append(el('p','脚号或接线待核实，暂停预演。'));return;}
   const dc=(next?:CircuitIndex)=>{
    const nested=sheet('直流求解','dc');
    nested.dialog.querySelector('.jr-back')!.textContent='返回改动预演';
    nested.body.classList.add('jw-trial');
    const stale=()=>!pane.dialog.open||!nested.dialog.open;
    const solve=dcPanel(ix,next,p.id,p.net,new Set(),stale,true);
    nested.body.append(el('p',ix.components.get(p.id)!.ref+'.'+p.pin+' · 以网表装配为准，不叠加其他装配方案。'),solve.box);
    solve.box.open=true;
    const leave=()=>nested.dialog.close();
    pane.dialog.addEventListener('close',leave,{once:true});
    nested.dialog.addEventListener('close',()=>pane.dialog.removeEventListener('close',leave),{once:true});
   };
   box.append(proofWidget(ix,p,{state:{open:true},expert,dc,inspect:t=>openPin(ix,t,expert)}));
   const s=study(atlas(ix).g,ix.components.get(p.id)!,p.pin);
   const local=labView(ix,r,s);
   if(local.childElementCount){const more=fold('条件与工作点');more.append(local);box.append(more);}
  };
  const pick=(id:string,p?:Point)=>{
   part.value=id;pin.replaceChildren();pin.add(new Option('选择要改动的引脚',''));
   const list=starts(ix,'component:'+id);
   for(const [i,x] of list.entries())pin.add(new Option(x.label+' · '+netLabel(ix,ix.nets.get(x.net)!),String(i)));
   pin.disabled=!list.length;
   pin.onchange=()=>go(list[pin.selectedIndex-1]);
   if(p)pin.selectedIndex=1+list.findIndex(x=>x.net===p.net&&x.pin===p.pin);
   go(list[pin.selectedIndex-1]);
  };
  part.onchange=()=>pick(part.value);
  pane.body.append(intro,part,pin,box);
  const k=current?.view.pinData?.key;
  pick(initial?.id||(k?.startsWith('component:')?k.slice(10):''),initial);
 }
 function omit(x:Selection){
  const {card,view,ix}=x,k=view.pinData?.key;
  if(!ix||!card?.assembly||!k?.startsWith('component:'))return;
  const id=k.slice(10),c=ix.components.get(id);
  if(!c)return;
  const pane=open('删减评估 · '+c.ref,'assessment');
  const text=el('div','','jr-effect');
  const loss=card.assembly.loss||card.assembly.verify;
  text.append(el('small','假设整件不装 · 焊盘和铜线保留'),el('p',loss));
  const warning=card.assembly.removalBlock;
  const protection=warning&&loss&&warning.endsWith(loss)?warning.slice(0,-loss.length).trim():warning;
  if(protection)text.append(el('small',protection));
  pane.body.append(text,omissionUI(ix,id,actions.models,actions.settings,pane.dialog));
  if(view.impact)pane.body.append(pathWidget(view.impact));
 }
 function assembly(x:Selection){
  const pane=open('装配取舍','assembly'),name=x.card?.assembly?.parts[0]?.ref;
  if(x.assembly&&x.card?.assembly){
   pane.body.append(button('评估不装 '+(x.view.assemblyReview?.ref||name||'该器件'),()=>omit(x),'jr-primary'),x.assembly);
  }else pane.body.append(el('p','请先点选一颗在装器件，或打开整板清单。'));
  pane.body.append(button('整板清单与采购对比',()=>{close();actions.board();},'jr-secondary'),recovery);
  pane.dialog.addEventListener('close',()=>{if(pane.body.contains(recovery))bin.append(recovery);},{once:true});
 }
 const recovery=item('recovery');
 function launch(){
  const x=current,pcb=main.hidden;
  const pane=open('工具','menu');
  const task=(s:string,sub:string,fn:()=>void)=>{
   const b=button('',()=>{close();fn();},'jr-task');
   b.append(el('span',s),el('small',sub));b.setAttribute('aria-label',s);pane.body.append(b);
  };
  if(!pcb){
   task('改动预演','改阻值、改接线、试算影响',()=>{
    if(x?.ix)edit(x.ix,point(x),x.view.mode==='engineer');
    else open('改动预演','edit').body.append(el('p','请在原理图上点选器件或网络。'));
   });
   task('装配取舍','评估不装的影响、记录装配选择',()=>x?assembly(x):actions.board());
   task('图板复核','对照原理图引脚和 PCB 焊盘',()=>actions.pair(x&&point(x)));
   task('整板与采购','功能清单、改版复核、采购对比',actions.board);
   task('料号与报价','当前器件价格、导入报价单',()=>{
    const q=open('料号与报价','price');
    const card=el('div'),status=el('p','','jr-quote');
    status.setAttribute('role','status');
    quote={card,status};
    if(x)card.append(x.price);
    form.open=!x?.price.querySelector('button,#price');
    q.body.append(card,form,status);
    q.dialog.addEventListener('close',()=>{
     if(quote?.status===status)quote=undefined;
     if(q.body.contains(form))bin.append(form);
    },{once:true});
   });
  }
  task('联合体检','整板接线与布局风险',health);
  task('AI 设置',actions.models().length?'切换模型或断开，恢复本机讲解':'连接后自动跟随选区讲解',actions.settings);
 }
 function clear(){ai.clear();close();current=undefined;lastPin='';rev='';}
 document.addEventListener('jw-leave-schematic',clear);
 new MutationObserver(()=>ai.pause(!!document.querySelector('dialog[open]:not(.jr-pin)')))
  .observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 return {ai,clear,priceNote,render(x:Selection){
  const {view,card,ix}=x,data=view.pinData,host=item('selection');
  const stamp=JSON.stringify([x.key,data?.revision,data?.key,data?.pin,view.assemblyReview?.token]);
  const changed=stamp!==rev;
  if(changed){ai.pin();close();lastPin='';window.scrollTo(0,0);}
  rev=stamp;current=x;
  if(quote&&bound?.open&&bound.contains(quote.card)){
   quote.card.replaceChildren(x.price);
   if(view.notice)priceNote(view.notice);
  }
  if(!card){ai.pin();ai.set();return;}
  const expert=view.mode==='engineer',key=data?.key||'',component=key.startsWith('component:')?ix?.components.get(key.slice(10)):undefined;
  const article=el('article','','card jr-card'),top=el('header','','jr-card-head');
  const route=ix?componentRoute(ix,key,card):undefined;
  const title=component?component.ref:card.title;
  top.append(el('h1',title));
  const label=route?.title||card.lesson?.title||card.chip?.title;
  if(label)top.append(el('span',label,'jr-type'));
  if(component){
   const mark=component.partLabel||component.value||component.model;
   if(mark)top.append(el('small',mark));
  }
  article.append(top);
  designWarning(article,card.assembly);
  const mode=expert?'engineer':'beginner';
  const reading=el('div','','reading jr-reading');reading.dataset.mode=mode;
  const links=ix&&data?starts(ix,key):[];
  const detail=el('p',card[mode]);
  reading.append(detail);
  if(!expert)explainTerms(reading,card.beginner);
  else{
   const sample=links.slice(0,3).map(p=>p.label+' → '+netLabel(ix!,ix!.nets.get(p.net)!));
   const guide=sample.length?sample:card.evidence.slice(0,2);
   if(guide.length&&!route)reading.append(el('small',guide.join('\n'),'jr-facts'));
   else if(card.beginner===card.engineer)reading.append(el('small','当前网表未提供可核对的额外接线。','jr-facts'));
  }
  const answer=el('div','','jr-answer');answer.hidden=true;
  answer.setAttribute('aria-live','polite');
  const local=[...reading.children] as HTMLElement[];
  reading.prepend(answer);
  article.append(reading);
  if(card.needsCheck){
   const note=el('small',card.needsCheck,'jr-note');article.append(note);local.push(note);
  }
  ai.set({host:answer,local,focus:ix&&data&&(!data.pin||point(x))?{ix,key,expert}:undefined});
  const prior=changed?null:host.querySelector<HTMLInputElement>('.jr-contacts input');
  const focus=prior&&prior===document.activeElement?[prior.selectionStart,prior.selectionEnd] as const:null;
  if(ix&&links.length){
   const pins=fold((component?'引脚与网络':'同网端点')+' · '+links.length,links.length<=4);
   pins.className='jr-contacts';
   const list=el('div','','jr-contact-list');
   const filter=el('input');filter.type='search';filter.placeholder='查脚号、名称或网名';filter.setAttribute('aria-label',filter.placeholder);
   const show=()=>{
    const q=filter.value.trim().toLowerCase();list.replaceChildren();
    for(const p of links){
     const n=netLabel(ix,ix.nets.get(p.net)!);
     if(![p.label,n].join(' ').toLowerCase().includes(q))continue;
     const b=button('',()=>openPin(ix,p,expert));
     b.dataset.pin=p.label;b.append(el('b',p.label),el('span',n));list.append(b);
    }
    if(!list.childElementCount)list.append(el('small','没有匹配的引脚。'));
   };
   if(prior&&links.length>8)filter.value=prior.value;
   filter.oninput=show;show();if(links.length>8)pins.append(filter);
   pins.append(list);article.append(pins);
  }
  const sources=fold('接线依据与资料');
  sources.append(x.facts);article.append(sources);
  if(card.lesson&&ix){
   const lower=fold('支路与功能');
   lower.append(lessonWidget(card.lesson,k=>{
    const endpoints=starts(ix,k);
    const pane=open('支路接线','contacts');
    for(const p of endpoints)pane.body.append(button(p.label+' · '+netLabel(ix,ix.nets.get(p.net)!),()=>openPin(ix,p,expert),'jr-secondary'));
   },view.mode));
   article.append(lower);
  }
  if(!changed)for(const f of host.querySelectorAll<HTMLDetailsElement>('.jr-card>details')){
   const t=[...article.querySelectorAll<HTMLDetailsElement>(':scope>details')].find(t=>t.querySelector('summary')?.textContent===f.querySelector('summary')?.textContent);
   if(t)t.open=f.open;
  }
  host.replaceChildren(article);
  if(focus){
   const filter=article.querySelector<HTMLInputElement>('.jr-contacts input');
   filter?.focus({preventScroll:true});filter?.setSelectionRange(...focus);
  }
  if(data?.pin&&ix&&lastPin!==stamp){
   lastPin=stamp;
   const p=point(x);
   if(p)openPin(ix,p,expert);
   else article.prepend(el('p','当前脚号缺失或不唯一，请核对脚表。','jr-note'));
  }
 }};
}

