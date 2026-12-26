import {compare,formatReport,inspect,levels,sampling,scope,type Item,type Level,type Report} from './health';
import type {HealthReply,HealthRequest,Side} from './health-host';
import type {PanelState} from './workspace';

const bus='jianwei-workspace:';
const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
function node<T extends keyof HTMLElementTagNameMap>(tag:T,text='',cls=''){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  if(cls)el.className=cls;
  return el;
}
function calc(c:NonNullable<Item['divider']>){
  const box=node('div','','jh-calc'),row=node('div','','jh-inputs');
  const ohms=(r:number)=>r>=1000?r/1000+' kΩ':r+' Ω';
  box.append(node('b','分压估算'),node('div',c.high+' 上臂 '+ohms(c.hi)+'　'+c.low+' 下臂 '+ohms(c.lo),'jh-sub'),row);
  const output=node('output');
  const fields=['输入上限 V','采样上限 V','容差 ±%'].map((title,i)=>{
    const label=node('label',title),input=node('input');
    input.type='number';input.step='any';input.min='0';input.inputMode='decimal';
    if(i===2)input.value='1';
    else input.placeholder='请输入';
    label.append(input);row.append(label);return input;
  });
  row.oninput=()=>{
    const [v,limit,t]=fields.map(i=>i.valueAsNumber);
    const value=sampling(c,v,limit,t);
    output.className='';
    if(!value){
      output.textContent=fields.some(i=>!i.value)?'请填全三项。':'电压应大于零，容差在 0 到 100% 之间且小于 100%。';
      return;
    }
    const {margin,nominal,worst}=value;
    output.className=margin<0?'jh-over':'';
    output.textContent='标称 '+nominal.toFixed(3)+' V，最高 '+worst.toFixed(3)+' V，'+
      (margin<0?'超出 ':'余量 ')+Math.abs(margin).toFixed(3)+' V';
  };
  box.append(output,node('div','理想空载，按上臂偏小、下臂偏大估算。容差可改，不计钳位。','jh-sub'));
  return box;
}

export function createHealthPanel(repaint:()=>void){
  const panel=get('jw-health'),open=get<HTMLButtonElement>('jw-health-open');
  const again=get<HTMLButtonElement>('jh-again'),text=get<HTMLButtonElement>('jh-text'),back=get<HTMLButtonElement>('jh-back');
  const msg=get('jh-msg'),head=get('jh-info'),items=get('jh-items'),stats=get('jh-stats');
  const results=get('jh-results'),query=get<HTMLInputElement>('jh-query'),filters=get('jh-filters');
  const paper=get('jh-paper'),area=paper.querySelector('textarea')!,copied=paper.querySelector('span')!;
  const delta=get('jh-delta');
  let state:PanelState|undefined,pending:HealthRequest|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  let filter:Level|'all'='all',report:Report|undefined,last:Report|undefined;
  let searchText:string[]=[];
  const navigating=()=>!!pending||!!state?.busy;
  const notice=(s='',error=false)=>{msg.classList.toggle('jh-error',error);msg.textContent=s;};
  function reset(){
    clearTimeout(timer);
    pending=undefined;
    panel.hidden=paper.hidden=head.hidden=results.hidden=text.hidden=true;
    document.body.classList.remove('jw-checking');
    open.setAttribute('aria-pressed','false');
    area.value=copied.textContent=query.value='';
    report=undefined;filter='all';items.replaceChildren();searchText=[];
    notice();
  }
  function close(){
    if(panel.hidden)return;
    reset();window.scrollTo(0,0);repaint();
  }
  function update(next:PanelState){
    if(state&&next.document!==state.document){
      if(!panel.hidden)reset();
      last=undefined;
    }
    state=next;
    open.disabled=!next.side||navigating();
    back.disabled=again.disabled=text.disabled=navigating();
    results.inert=navigating();
    return !panel.hidden;
  }
  function fail(reason:string){
    pending=undefined;clearTimeout(timer);
    notice(reason,true);
    if(report){
      items.querySelectorAll<HTMLButtonElement>('.jh-nav button').forEach(b=>{b.disabled=true;});
      paper.hidden=text.hidden=true;
      area.value='';
    }
    repaint();window.scrollTo(0,0);
  }
  function send(req:HealthRequest){
    if(navigating()||!state?.side)return;
    pending=req;
    panel.hidden=false;paper.hidden=true;
    document.body.classList.add('jw-checking');
    open.setAttribute('aria-pressed','true');
    text.textContent='查看报告';copied.textContent='';
    if(req.action==='inspect'){
      report=undefined;head.hidden=results.hidden=text.hidden=true;
      notice('正在读取原理图网表与 PCB，完成后将返回当前页…');
    }else notice('正在重读图板，核对目标引脚…');
    repaint();window.scrollTo(0,0);
    timer=setTimeout(()=>fail('读取超时，请待图页加载完成后重新体检。'),60000);
    try{eda.sys_MessageBus.publish(bus+'request',req);}catch{fail('未能连接 EDA，请关闭后重新开启点读。');}
  }
  const seq=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const scan=()=>send({action:'inspect',seq:seq()});
  function card(i:Item,expanded:boolean){
    const box=node('details'),summary=node('summary');
    summary.append(node('span',levels[i.level],'jh-'+i.level),node('strong',i.title));
    box.append(summary);
    const reveal=()=>{
      if(box.children.length>1)return;
      const body=node('div','','jh-body'),why=node('p','','jh-evidence');
      why.append(node('b',i.group),document.createTextNode(i.detail));
      body.append(why,node('p',i.advice));
      if(i.divider)body.append(calc(i.divider));
      if(i.pins.length){
        const nav=node('div','','jh-nav'),select=node('select');
        select.setAttribute('aria-label','选择定位引脚');
        for(const p of i.pins)select.append(node('option',p.name+' · '+p.net));
        nav.append(select);
        const action=(name:string,side:Side)=>{
          const button=node('button',name);
          button.disabled=msg.classList.contains('jh-error');
          button.onclick=()=>{
            const p=i.pins[select.selectedIndex];
            if(report&&p)send({action:'locate',side,seq:seq(),revision:report.revision,target:{id:p.id,pin:p.pin}});
          };
          nav.append(button);
        };
        action('原理图定位','sch');action('PCB 定位','pcb');
        body.append(nav);
      }
      box.append(body);
    };
    box.ontoggle=()=>{if(box.open)reveal();};
    if(expanded){reveal();box.open=true;}
    return box;
  }
  function list(){
    if(!report)return;
    const word=query.value.trim().toLocaleLowerCase();
    const hits=word?report.items.filter((_,i)=>searchText[i].includes(word)):report.items;
    const shown=hits.filter(i=>filter==='all'||filter===i.level);
    filters.replaceChildren();
    for(const key of ['all','diff','check','gap','info'] as const){
      const count=key==='all'?hits.length:hits.filter(i=>i.level===key).length;
      const button=node('button',(key==='all'?'全部':levels[key])+' '+count);
      button.setAttribute('aria-pressed',String(key===filter));
      button.onclick=()=>{filter=key;list();};
      filters.append(button);
    }
    // Search and export the whole report, but keep the initial DOM small on
    // large boards. Appending a batch preserves any open cards and inputs.
    items.replaceChildren();
    const more=node('button','','jh-more');
    let cursor=0;
    const appendBatch=()=>{
      const end=Math.min(shown.length,cursor+50);
      const fragment=document.createDocumentFragment();
      for(;cursor<end;cursor++)fragment.append(card(shown[cursor],cursor===0));
      more.remove();
      items.append(fragment);
      if(cursor<shown.length){
        more.textContent='继续显示（已显示 '+cursor+' / '+shown.length+'）';
        items.append(more);
      }
    };
    more.onclick=appendBatch;
    appendBatch();
    if(!shown.length)items.append(node('p',word||filter!=='all'?'当前筛选没有结果。切换到全部或清空搜索再试。':'未发现可列出的条目，请继续核对设计约束。','jh-empty'));
  }
  function receive(r:HealthReply){
    if(!pending||r.seq!==pending.seq)return;
    clearTimeout(timer);pending=undefined;
    if(r.located){close();return;}
    if(r.error||!r.data){fail(r.error||'体检未完成，请重试。');return;}
    try{
      const current=inspect(r.data);
      const change=compare(last,current);
      last=report=current;
      searchText=current.items.map(i=>[i.group,i.title,i.detail,i.advice,...i.pins.flatMap(p=>[p.name,p.net])]
        .join(' ').toLocaleLowerCase());
      notice();
      get('jh-meta').textContent=current.title.replace(/^\//,'')+' · '+new Date(current.time).toLocaleTimeString('zh-CN',{hour12:false})+' · 本机只读';
      const counter=(name:string,n:number,total:number)=>{
        const label=node('div');label.append(node('b',n+'/'+total),node('span',name,'jh-sub'));return label;
      };
      stats.replaceChildren(counter('匹配元件',current.matched,current.components),counter('联网引脚',current.checked,current.pins),counter('完整网络',current.paired,current.nets));
      delta.hidden=!change;
      if(change)delta.textContent='比上次新增 '+change.added+' · 变化 '+change.changed+' · 未再出现 '+change.absent;
      head.hidden=results.hidden=text.hidden=false;
      list();repaint();
    }catch(e){fail(e instanceof Error?e.message:'体检数据未读全，请重试。');}
  }
  get('jh-scope').textContent=scope;
  query.oninput=()=>{filter='all';list();};
  text.onclick=()=>{
    if(!report)return;
    paper.hidden=!paper.hidden;
    text.textContent=paper.hidden?'查看报告':'收起报告';
    area.value=paper.hidden?'':formatReport(report);
    copied.textContent='';
  };
  get('jh-copy').onclick=async()=>{
    area.focus();area.select();
    try{await navigator.clipboard.writeText(area.value);copied.textContent='已复制';}
    catch{copied.textContent='已选中，请按 Ctrl+C 复制';}
  };
  open.onclick=()=>panel.hidden?scan():close();
  back.onclick=close;
  again.onclick=scan;
  const sub=eda.sys_MessageBus.subscribe(bus+'health',receive);
  window.addEventListener('pagehide',()=>{clearTimeout(timer);sub.cancel();},{once:true});
  return {update,close};
}
