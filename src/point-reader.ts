import type {ReviewModels} from './rewire-ai';
import {pointPacket,answerIssue,type Focus} from './point-answer';
import {el,button} from './proof-widget';

type View={host:HTMLElement;local:HTMLElement[];focus?:Focus};
export function pointReader(models:ReviewModels){
 let main:View|undefined,pin:View|undefined,paused=false,busy=false;
 let active:View|undefined,pending:AbortController|undefined,key='',project='',scope='';
 let failure='',disconnected='';
 const cache=new Map<string,string>();
 const off=(v?:View)=>{
  if(!v)return;
  v.host.hidden=true;v.host.replaceChildren();
  for(const e of v.local)e.hidden=false;
 };
 const show=(v:View,source:string,text='',retry=false)=>{
  off(v);
  const label=el('small',source,'jr-by');
  if(retry)label.append(button('重试',()=>{if(active===v){stop();refresh();}},'jr-again'));
  v.host.hidden=false;
  v.host.append(label);
  if(text){
   for(const e of v.local)e.hidden=true;
   v.host.append(el('p',text));
  }
 };
 function stop(){
  pending?.abort();pending=undefined;key='';failure='';
  off(active);active=undefined;
 }
 function refresh(){
  const view=pin||main,model=models()[0];
  if(!view||busy||paused||!view.host.isConnected){stop();return;}
  if(!model){
   stop();
   if(disconnected){active=view;show(view,'本机讲解 · '+disconnected);}
   return;
  }
  const x=view.focus,p=x&&pointPacket(x);
  if(!x||!p){
   stop();active=view;show(view,'本机讲解 · 当前接线不足或存在歧义，未发送');return;
  }
  const next=JSON.stringify([scope,x.key,p.context,p.question,model.label]);
  const label=model.label.split(' · ')[0];
  if(next!==key)stop();
  else if(active!==view)off(active);
  active=view;key=next;
  const existing=cache.get(key);
  if(existing){show(view,label,existing);return;}
  if(failure){show(view,'本机讲解 · AI '+failure,'',true);return;}
  show(view,'本机讲解 · '+label+' 正在点读…');
  if(pending)return;
  const task=pending=new AbortController(),signal=task.signal;
  const current=()=>task===pending&&key===next&&!!active?.host.isConnected&&!signal.aborted&&models()[0]?.label===model.label;
  const fail=(reason:string)=>{
   if(current()){
    failure=reason;
    show(active!,'本机讲解 · AI '+reason,'',true);
    task.abort();
   }
  };
  const timer=setTimeout(async()=>{
   if(!current())return;
   const limit=setTimeout(()=>fail('响应超时'),60000);
   signal.addEventListener('abort',()=>clearTimeout(limit),{once:true});
   try{
    const result=await model.ask(p.context,p.question,signal);
    if(!current())return;
    const issue=answerIssue(p,result);
    if(issue){fail(issue);return;}
    cache.set(key,result.answer.trim());
    if(cache.size>24)cache.delete(cache.keys().next().value!);
    show(active!,label,result.answer.trim());
   }catch{fail('暂时不可用');}
   finally{clearTimeout(limit);}
  },550);
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
 }
 // Re-evaluate after the synchronous DOM replacement, so a directly selected
 // pin never triggers a second request for its parent part.
 const schedule=()=>queueMicrotask(refresh);
 const reset=()=>{stop();cache.clear();};
 document.addEventListener('jw-model-change',e=>{
  disconnected=(e as CustomEvent<string>).detail||'';
  reset();schedule();
 });
 document.addEventListener('jw-document',e=>{
  const state=(e as CustomEvent<{document:string;busy:boolean;side?:string}>).detail;
  busy=state.busy||!state.side;
  if(scope!==state.document){
   reset();main=pin=undefined;
   const next=JSON.parse(state.document)[0]||'';
   if(scope&&(project!==next||!next))document.dispatchEvent(new Event('jw-end-connection'));
   scope=state.document;project=next;
  }
  schedule();
 });
 window.addEventListener('pagehide',reset);
 return {
  set(view?:View){main=view;schedule();},
  pin(view?:View){pin=view;schedule();},
  pause(value:boolean){if(paused!==value){paused=value;schedule();}},
  clear(){main=pin=undefined;reset();}
 };
}
