import type {CircuitIndex} from './circuit';
import {boardGuide} from './board-guide';
import {componentCard,netCard,type Mode,type Card} from './reader';
import {fraction,type Lesson,type Step,type Divider} from './circuit-lesson';

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const n=document.createElement(tag);
  if(text)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function button(text:string,click:()=>void,cls=''){
  const n=el('button',text,cls);
  n.type='button';n.onclick=click;
  return n;
}
type Open=(key:string)=>void;
function trail(steps:Step[],open:Open,key?:string){
  const box=el('div','','jw-trail');
  for(const s of steps){
    const b=button(s.label,()=>open(s.key));
    b.dataset.target=s.key;
    b.setAttribute('aria-pressed',String(key===s.key));
    box.append(b);
  }
  return box;
}
function experiment(d:Divider){
  const box=el('div','','jw-math'),read=el('output'),line=el('p');
  const field=(name:string,nominal:number)=>{
    const row=el('label'),tag=el('span'),range=el('input');
    range.type='range';range.min='50';range.max='200';range.step='5';range.value='100';
    range.setAttribute('aria-label','改变 '+name+' 阻值');
    row.append(tag,range);box.append(row);
    return {range,get(){
      const value=nominal*Number(range.value)/100;
      tag.textContent=name+'  '+Number(value.toPrecision(5))+' Ω';
      range.setAttribute('aria-valuetext',tag.textContent);
      return value;
    }};
  };
  box.append(el('strong','试一试 · 固定分压器两端电压'),read);
  const a=field(d.top,d.rTop),b=field(d.bottom,d.rBottom);
  function update(){
    const x=a.get(),y=b.get();
    read.value='取样比例  '+fraction(x,y);
    line.textContent='取样点对地电压 = 分压器两端电压 × '+d.bottom+' / ('+d.top+' + '+d.bottom+')。忽略输入电流，只演示比例。';
  }
  a.range.oninput=b.range.oninput=update;
  box.append(line,button('恢复图中阻值',()=>{a.range.value=b.range.value='100';update();}));
  update();
  return box;
}
export function lessonWidget(l:Lesson,open:Open){
  const box=el('div','','jw-lesson');
  box.append(el('strong',l.title),el('small','点元件或网络查看接线'),trail(l.path,open));
  if(l.divider)box.append(experiment(l.divider));
  box.append(el('p','怎么验证　'+l.check));
  return box;
}

export function openGuide(ix:CircuitIndex,initial:Mode,key?:string,locate?:Open){
  document.querySelector<HTMLDialogElement>('dialog.jw-guide')?.close();
  const dialog=el('dialog','','jw-guide');
  dialog.setAttribute('aria-label','整图导读');
  dialog.onclose=()=>dialog.remove();
  const data=boardGuide(ix),sections=data.filter(s=>s.routes.length);
  const bar=el('div','','jw-gbar'),tabs=el('div','','jw-tabs'),caption=el('div');
  caption.append(el('b','整图导读'),el('small',ix.components.size+' 个元件 · '+ix.nets.size+' 条网络 · 本地只读快照'));
  const mode=el('select');
  mode.setAttribute('aria-label','导读讲解深度');
  mode.append(new Option('入门','beginner'),new Option('工程师','engineer'),new Option('双版','both'));
  mode.value=initial;
  bar.append(caption,mode,button('关闭',()=>dialog.close(),'jw-close'));
  dialog.append(bar);
  if(!sections.length){
    dialog.append(el('p','当前快照没有可追踪的接线。请核对图页和网表。'));
    document.body.append(dialog);dialog.showModal();return;
  }
  const content=el('div','','jw-body'),side=el('div','','jw-side'),detail=el('div','','jw-focus');
  const prompt=el('div','','jw-prompt'),nav=el('div','','jw-nav'),choice=el('select');
  choice.setAttribute('aria-label','选择导读路径');
  const search=el('input','','jw-filter');
  search.type='search';search.placeholder='搜位号、网名或功能';search.setAttribute('aria-label',search.placeholder);
  const list=el('div','','jw-list');
  side.append(search,list);content.append(side,detail);
  const all=sections.flatMap((s,group)=>s.routes.map((r,i)=>({r,i,group})));
  let screen=0,focus='',history:string[]=[];
  let expanded=window.innerWidth>700;
  const matches=key?all.findIndex(({r})=>r.focus===key||r.steps.some(s=>s.key===key)):-1;
  const prev=button('上一步',()=>show(screen-1)),next=button('下一步',()=>show(screen+1));
  nav.append(prev,choice,next);
  const note=el('small','按步骤阅读，点元件或网络继续追线。图上连接无法确认工作状态，缺少证据的路径可能未列出。','jw-foot');
  dialog.append(tabs,prompt,nav,content,note);
  const buttons=sections.map((s,idx)=>button((idx+1)+'　'+s.title+' · '+s.routes.length,()=>show(all.findIndex(x=>x.group===idx))));
  tabs.append(...buttons);
  function browse(target:string){
    if(target===focus)return;
    history.push(focus);inspect(target);
  }
  function drawTree(){
    const rows=sections[all[screen].group].tree;
    if(!rows?.length)return;
    const tree=el('details','','jw-tree');
    tree.open=expanded;
    tree.ontoggle=()=>{if(tree.isConnected)expanded=tree.open;};
    tree.append(el('summary','电源树 · '+rows.filter(p=>p.via).length+' 个转换级'));
    for(const row of rows){
      const line=el('div','','jw-level');
      line.style.setProperty('--level',String(Math.min(6,row.depth)));
      const go=(k:string)=>{
        const idx=all.findIndex(({r})=>r.focus===row.focus);
        if(idx===screen||idx<0)browse(k);else show(idx,k);
      };
      if(row.via)line.append(el('span','└'),trail([row.via],go,focus),el('span','→'));
      line.append(trail([row.rail],go,focus));
      if(row.loads.length)line.append(el('span','供给'),trail(row.loads.slice(0,5),go,focus));
      if(row.loads.length>5)line.append(el('small','等 '+row.loads.length+' 个负载'));
      if(row.shared)line.append(el('small','同网多路或环路，核对供电方向','jw-warn'));
      tree.append(line);
    }
    tree.append(el('small','根据接线列出转换关系。点网名看全部端点，实际电压和开关状态需另查。'));
    detail.append(tree);
  }
  function inspect(target:string){
    focus=target;
    const {r}=all[screen];
    const c=target.startsWith('component:')?ix.components.get(target.substring(10)):undefined;
    const n=target.startsWith('net:')?ix.nets.get(target.substring(4)):undefined;
    const card:Card|undefined=c?componentCard(ix,c):n?netCard(ix,n):undefined;
    const route=el('div','','jw-route');
    route.append(el('b',r.title),el('p',r.summary),trail(r.steps,browse,focus));
    detail.replaceChildren();drawTree();detail.append(route);
    if(!card){detail.append(el('p','这条接线已变化，请重新点选。'));return;}
    const hero=el('div','','jw-object');
    if(history.length)hero.append(button('返回上一处',()=>inspect(history.pop()!)));
    hero.append(el('b',card.title));
    if(locate)hero.append(button('定位到图纸',()=>{dialog.close();locate(target);},'jw-locate'));
    detail.append(hero);
    if(card.assembly?.designIssue)detail.append(el('p',card.assembly.feature+'。'+card.assembly.omissionReview,'jw-warn'));
    if(card.needsModelSummary)detail.append(el('small','当前只能确认部分连接，具体用途待核对。','jw-warn'));
    if(mode.value!=='engineer')detail.append(el('h3','在这里做什么'),el('p',card.beginner));
    if(mode.value!=='beginner')detail.append(el('h3','接线与判断'),el('p',card.engineer));
    if(card.lesson)detail.append(lessonWidget(card.lesson,browse));
    const pins=el('details','','jw-evidence');
    pins.append(el('summary','接线证据 · '+card.endpoints.length+' 个引脚'));
    for(const text of [...new Set([...card.evidence,...card.endpoints])])pins.append(el('p',text));
    pins.open=mode.value==='engineer';
    detail.append(pins);
    if(n){
      const ends=n.endpoints.map(e=>({key:'component:'+e.componentId,label:(ix.components.get(e.componentId)?.ref||e.componentId)+'.'+(e.pinName||e.pin)}));
      detail.append(el('h3','从这条线继续查'),trail(ends,browse));
    }else if(c){
      detail.append(el('h3','相关网络'),trail(ix.netsFor(c.id).map(w=>({key:'net:'+w.id,label:w.name||w.id})),browse));
    }
    detail.scrollTop=0;
    if(dialog.open&&content.scrollTop)content.scrollTop=0;
  }
  function routes(){
    list.replaceChildren();
    const q=search.value.trim().toLowerCase();
    for(const [idx,{r,group,i}] of all.entries()){
      if(q?![r.title,...r.steps.map(s=>s.label),r.summary].join(' ').toLowerCase().includes(q):group!==all[screen].group)continue;
      const b=button((q?sections[group].title+' · ':String(i+1).padStart(2,'0')+'　')+r.title,()=>show(idx));
      b.setAttribute('aria-pressed',String(idx===screen));
      list.append(b);
    }
    if(!list.childElementCount)list.append(el('p','没有匹配路径，换个位号或网名试试。'));
  }
  function show(idx:number,into?:string){
    if(idx<0||idx>=all.length)return;
    screen=idx;
    const {group,i,r}=all[idx],section=sections[group];
    prompt.textContent=section.question;
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(group===j)));
    choice.replaceChildren(...section.routes.map((v,z)=>new Option((z+1)+' / '+section.routes.length+'　'+v.title,String(idx-i+z))));
    choice.value=String(idx);
    prev.disabled=idx===0;next.disabled=idx===all.length-1;
    history=[];
    routes();inspect(into||r.focus);
    const chosen=list.querySelector<HTMLElement>('[aria-pressed=true]');
    if(chosen)list.scrollTop=chosen.offsetTop-36;
  }
  search.oninput=routes;
  mode.onchange=()=>inspect(focus);
  choice.onchange=()=>show(Number(choice.value));
  document.body.append(dialog);dialog.showModal();
  const known=key&&(key.startsWith('component:')?ix.components.has(key.substring(10)):key.startsWith('net:')&&ix.nets.has(key.substring(4)));
  show(matches<0?0:matches,known?key:undefined);
}
