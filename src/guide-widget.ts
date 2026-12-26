import { explainTerms } from './reading-terms';
import {roleLine,stageWidget,chainWidget} from './stage-widget';
import type {CircuitIndex} from './circuit';
import {boardGuide} from './board-guide';
import {projectBrief} from './project-brief';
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
export function lessonWidget(l:Lesson,open:Open,mode:Mode){
  if(l.stage)return stageWidget(l.stage,l.check,mode,rows=>trail(rows,open));
  const box=el('div','','jw-lesson');
  box.append(el('strong',l.title),el('small','点元件或网络查看接线'),trail(l.path,open));
  if(l.divider)box.append(experiment(l.divider));
  box.append(el('p','怎么验证　'+l.check));
  return box;
}

export function openGuide(ix:CircuitIndex,initial:Mode,key?:string,locate?:Open,showAnalysis?:()=>void){
  document.querySelector<HTMLDialogElement>('dialog.jw-guide')?.close();
  const dialog=el('dialog','','jw-guide');
  dialog.setAttribute('aria-label','整图导读');
  dialog.onclose=()=>dialog.remove();
  const roles=new Map<string,string>();
  const data=boardGuide(ix,roles),sections=data.filter(s=>s.routes.length);
  const brief=projectBrief(ix);
  if(!sections.length&&brief.chips.length)sections.push({title:'器件',question:'先核对主要器件连接到哪些信号。',routes:brief.chips.map(s=>({title:s.label,focus:s.key,steps:[s],summary:'点网名核对接线。'}))});
  const bar=el('div','','jw-gbar'),tabs=el('div','','jw-tabs'),caption=el('div');
  caption.append(el('b','整图导读'),el('small',ix.components.size+' 个元件 · '+ix.nets.size+' 条网络 · 本地只读快照'));
  if(showAnalysis)caption.append(button('查看整图模型分析',()=>{dialog.close();showAnalysis();},'jw-open-report'));
  const mode=el('select');
  mode.setAttribute('aria-label','导读讲解深度');
  const native=document.body.classList.contains('jr-native');
  mode.append(new Option('入门','beginner'),new Option('工程师','engineer'));
  if(!native)mode.append(new Option('双版','both'));
  mode.value=native&&initial==='both'?'beginner':initial;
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
  search.type='search';search.placeholder='查位号、引脚、网名或功能，如 U1.2';search.setAttribute('aria-label',search.placeholder);
  const list=el('div','','jw-list');
  const status=el('small','','jw-matches');status.setAttribute('role','status');
  side.append(search,status,list);content.append(side,detail);
  const all=sections.flatMap((s,group)=>s.routes.map((r,i)=>({r,i,group})));
  let screen=0,focus='',history:string[]=[];
  let expanded=window.innerWidth>700;
  const match=(target:string)=>{
    const direct=all.findIndex(({r})=>r.focus===target);
    if(direct!==-1)return direct;
    const local=all.findIndex(({r,group})=>sections[group]===data[3]&&r.steps.some(s=>s.key===target));
    return local>=0?local:all.findIndex(({r})=>r.steps.some(s=>s.key===target));
  };
  const matches=key?match(key):-1;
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
  let briefOpen=!native&&mode.value!=='beginner';
  function drawBrief(){
    if(mode.value==='beginner'||!brief.chips.length)return;
    const box=el('details','','jw-brief');
    box.open=briefOpen;
    box.ontoggle=()=>{if(box.isConnected)briefOpen=box.open;};
    box.append(el('summary','项目速览 · 主要器件、供电和接口'));
    const jump=(k:string)=>{
      briefOpen=false;
      if(k===focus){box.open=false;return;}
      browse(k);
    };
    box.append(el('small','按已接引脚列出重点。点位号查器件，点网名查两端。这里的排列顺序不代表信号方向。'));
    box.append(trail(brief.chips,jump,focus));
    for(const row of [...brief.rails,...brief.controls,...brief.signals]){
      const line=el('div','','jw-brief-line');
      line.append(el('b',row.label),trail(row.items,jump,focus));
      box.append(line);
    }
    box.append(el('small','接手时先查供电和使能，再核对接口。跳线是否焊通、固件配置及实测电压需另查。'));
    detail.append(box);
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
    route.append(el('b',r.title),el('p',mode.value==='beginner'&&r.plain?r.plain:r.summary),trail(r.steps,browse,focus));
    if(r.chain)route.append(chainWidget(r.chain,mode.value as Mode));
    detail.replaceChildren();
    drawBrief();
    if(target===r.focus||r.steps.some(s=>s.key===target)){drawTree();detail.append(route);}
    else detail.append(el('small','正在单独查看接线。用上方路径菜单回到导读。'));
    if(!card){detail.append(el('p','这条接线已变化，请重新点选。'));return;}
    const hero=el('div','','jw-object');
    if(history.length)hero.append(button('返回上一处',()=>inspect(history.pop()!)));
    hero.append(el('b',card.title));
    if(locate)hero.append(button('定位到图纸',()=>{dialog.close();locate(target);},'jw-locate'));
    detail.append(hero,roleLine(card));
    if(card.assembly?.designIssue)detail.append(el('p',card.assembly.feature+'。'+card.assembly.omissionReview,'jw-warn'));
    if(card.needsModelSummary)detail.append(el('small','当前只能确认部分连接，具体用途待核对。','jw-warn'));
    if(mode.value!=='engineer'){
      detail.append(el('h3','在这里做什么'),el('p',card.beginner));
      explainTerms(detail,card.beginner);
    }
    if(mode.value!=='beginner')detail.append(el('h3','接线与判断'),el('p',card.engineer));
    if(card.lesson)detail.append(lessonWidget(card.lesson,browse,mode.value as Mode));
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
    side.classList.toggle('has-query',!!q);
    status.hidden=!q;
    let hits=0;
    function result(name:string,action:()=>void,exact=false){
      if(++hits>50)return;
      const hit=button(name,()=>{
        search.value='';action();detail.tabIndex=-1;detail.focus({preventScroll:true});
      });
      if(exact)hit.dataset.exact='true';
      list.append(hit);
    }
    if(q){
      const jump=(target:string)=>{
        briefOpen=false;
        const i=match(target);
        show(i<0?screen:i,target);
      };
      const lower=(s:string)=>s.toLowerCase();
      const parts=[...ix.components.values()];
      for(const c of parts){
        const prefix=lower(c.ref)+'.';
        if(!q.startsWith(prefix))continue;
        for(const n of ix.netsFor(c.id)){
          for(const e of n.endpoints){
            if(e.componentId!==c.id||![e.pin,e.pinName].some(x=>x&&lower(x)===q.slice(prefix.length)))continue;
            const pin=e.pinName&&e.pinName!==e.pin?' ('+e.pinName+')':'';
            result(c.ref+'.'+e.pin+pin+'　→　'+(n.name||n.id)+(c.sheetId?' · '+c.sheetId:''),()=>jump('net:'+n.id),true);
          }
        }
      }
      const objects=[...parts.map(c=>({key:'component:'+c.id,title:c.ref,extra:[roles.get(c.id),c.value,c.model,c.sheetId].filter(Boolean).join('　')})),
        ...[...ix.nets.values()].map(n=>({key:'net:'+n.id,title:n.name||n.id,extra:'网络 · '+n.endpoints.length+' 脚'}))];
      for(const exact of [true,false])for(const item of objects){
        if((lower(item.title)===q)!==exact||!lower(item.title+' '+item.extra).includes(q))continue;
        result(item.title+'　'+item.extra,()=>jump(item.key),exact);
      }
    }
    for(const [idx,{r,group,i}] of all.entries()){
      if(q?![r.title,...r.steps.map(s=>s.label),r.summary].join(' ').toLowerCase().includes(q):group!==all[screen].group)continue;
      if(q){result(sections[group].title+' · '+r.title,()=>show(idx));continue;}
      const b=button(String(i+1).padStart(2,'0')+'　'+r.title,()=>show(idx));
      b.setAttribute('aria-pressed',String(idx===screen));
      list.append(b);
    }
    status.textContent=q?hits+' 个匹配项'+(hits>50?'，显示前 50 项，请细化关键词':''):'';
    list.scrollTop=0;
    if(!list.childElementCount)list.append(el('p','没有匹配路径，换个位号或网名试试。'));
  }
  function show(idx:number,into?:string){
    if(idx<0||idx>=all.length)return;
    screen=idx;search.value="";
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
  search.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'&&search.value.trim()){
      const exact=list.querySelectorAll<HTMLButtonElement>('button[data-exact]');
      const hits=exact.length?exact:list.querySelectorAll('button');
      if(hits.length===1){e.preventDefault();hits[0].click();}
    }
    if(e.key==='Escape'&&search.value){e.preventDefault();search.value='';routes();}
  };
  dialog.onkeydown=e=>{
    if(e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.target===search)return;
    if(e.key==='/'&&!(e.target instanceof HTMLInputElement)){
      e.preventDefault();search.focus();search.select();
    }
  };
  search.title='按 / 搜索，回车打开唯一匹配，Esc 清空搜索';
  mode.onchange=()=>{briefOpen=!native&&mode.value!=='beginner';inspect(focus);};
  choice.onchange=()=>show(Number(choice.value));
  document.body.append(dialog);dialog.showModal();
  const known=key&&(key.startsWith('component:')?ix.components.has(key.substring(10)):key.startsWith('net:')&&ix.nets.has(key.substring(4)));
  show(matches<0?0:matches,known?key:undefined);
}
