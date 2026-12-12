import { CircuitIndex } from './circuit';
import { makeRevision } from './revision';
import { benchTab } from './bench-widget';
import { bomTab } from './bom-widget';
import { revisionTab } from './revision-widget';
import { BoardPlan, decision, eligible, isCandidate, type BoardInput, type Feature, type ChoiceInput } from './board-plan';
import { costCsv, money, validBatch, type CostComparison } from './board-cost';
import { readIntent, type AssemblyIntent } from './assembly';
import { itemUrl, parseQuoteSheet, type ProductIdentity } from './pricing';
import type { CatalogItem } from './catalog';

interface Actions {
  bomExamples?:import('./project-data').SchematicData['bomExamples'];
  apply:(plan:BoardPlan,boards:number,changes:ChoiceInput[])=>void;
  remove?:(changes:ChoiceInput[])=>void;
  lookup?:(product:ProductIdentity)=>Promise<CatalogItem>;
}
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
function btn(label:string,run:()=>void,cls=''){
  const b=el('button',label,cls);
  b.type='button'; b.onclick=run;
  return b;
}
function csv(name:string,data:string){
  const file=new Blob([data],{type:'text/csv;charset=utf-8'});
  if(typeof eda!=='undefined'&&eda.sys_FileSystem?.saveFile){
    void Promise.resolve(eda.sys_FileSystem.saveFile(file,name+'.csv')).catch(()=>window.alert('保存失败，请重新选择文件位置。'));
    return;
  }
  const link=el('a');
  link.download=name+'.csv';
  link.href=URL.createObjectURL(file);
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
export function openBoard(input:BoardInput,actions:Actions) {
  if(document.querySelector('.jw-board'))return;
  const index=new CircuitIndex(input.components,input.nets);
  const plan=new BoardPlan(index,input.entries);
  const original=new Map(plan.features.map(f=>[f,JSON.stringify(f.intent)]));
  const changes=()=>plan.features.filter(f=>original.get(f)!==JSON.stringify(f.intent)).map(f=>({id:f.id,intent:f.intent}));
  const catalog=[...input.catalog],editable=new Set(input.editable);
  let quotes=input.quotes, result:CostComparison|undefined,stopped=false;
  const panel=el('dialog','','jw-board');
  panel.setAttribute('aria-labelledby','jw-board-title');
  panel.addEventListener('close',()=>{stopped=true;panel.remove();},{once:true});
  const heading=el('div'),title=el('h2','整板取舍');
  title.id='jw-board-title';
  heading.append(title,el('small',input.label+' · '+plan.parts.length+' 个装配位'+(plan.excluded.length?' · 另列 '+plan.excluded.length+' 个位置':'')));
  const head=el('div','','jw-line');
  head.append(heading,btn('关闭',()=>panel.close(),'jw-close'));
  const tabs=el('div','','jw-tabs'),body=el('div','','jw-scroll');
  const features=el('section'),costs=el('section');
  function focusRef(ref:string){
    filter.value=ref;
    range.value='all';
    tab('features');renderList();
    const row=[...list.querySelectorAll<HTMLElement>('.jw-feature')].find(n=>n.dataset.refs?.split('、').includes(ref));
    if(row){
      row.classList.add('rv-target');
      const facts=row.querySelector('details');
      if(facts)facts.open=true;
      row.scrollIntoView({block:'nearest'});
    }
  }
  const revisions=revisionTab(()=>makeRevision(index,input.label,plan),focusRef);
  const bom=bomTab(plan,focusRef,csv,actions.bomExamples);
  const tabA=btn('功能清单',()=>tab('features')),tabB=btn('采购对比',()=>tab('costs')),tabC=btn('改版复核',()=>tab('revision'),'rv-open');
  const tabD=btn('发单核对',()=>tab('bom'),'bom-open');
  tabB.classList.add('jw-cost-open');
  const tabE=btn('实板验收',()=>tab('bench'),'bt-open');
  const bench=benchTab(index,plan,input.label,()=>quantity.valueAsNumber,csv,()=>tab('features'));
  tabs.append(tabA,tabC,tabB,tabD,tabE);
  function tab(view:'features'|'costs'|'revision'|'bom'|'bench'){
    const review=view==='revision';
    tabA.setAttribute('aria-pressed',String(view==='features'));tabB.setAttribute('aria-pressed',String(view==='costs'));
    tabC.setAttribute('aria-pressed',String(review));
    features.hidden=view!=='features';costs.hidden=view!=='costs';revisions.hidden=!review;
    tabD.setAttribute('aria-pressed',String(view==='bom'));
    bom.panel.hidden=view!=='bom';
    if(!bom.panel.hidden)bom.render();
    tabE.setAttribute('aria-pressed',String(view==='bench'));
    bench.panel.hidden=view!=='bench';
    if(!bench.panel.hidden)bench.render();
    controls.hidden=summary.hidden=bottom.hidden=review||view==='bom'||view==='bench';
    panel.classList.toggle('rv-active',review);
    body.scrollTop=0;
    if(!costs.hidden)renderCosts();
  }
  const summary=el('div','','jw-summary');
  summary.setAttribute('role','status');
  const selection=el('p','','jw-selection');
  const foot=el('div','','jw-foot');
  const quantity=el('input');
  quantity.type='number';quantity.min='1';quantity.step='1';quantity.max='1000000';
  quantity.value=String(input.batch&&validBatch(input.batch)?input.batch:1);
  quantity.setAttribute('aria-label','生产板数');
  const qty=el('label','做 ');qty.append(quantity,' 块板');
  const controls=el('div','','jw-tools');
  controls.append(qty,...[1,10,100,1000].map(n=>btn(n+' 块',()=>{quantity.value=String(n);refresh();})));
  quantity.oninput=()=>refresh();
  const apply=btn('应用方案',()=>{if(result){actions.apply(plan,result.boards,changes());panel.close();}},'jw-primary');
  const remove=btn('备份并删除候选…',()=>{actions.remove?.(changes());panel.close();},'jw-danger');
  const download=btn('导出 BOM 对比',()=>{if(result)csv('见微-'+result.boards+'块板-采购对比',costCsv(result));});
  const exports=btn('导出取舍清单',()=>csv('见微-功能取舍',plan.decisionsCsv()));
  foot.append(exports,download,apply);
  if(actions.remove)foot.append(remove);
  function refresh(){
    result=undefined;
    const selected=plan.selected(),ids=selected.flatMap(f=>f.members);
    const other=!!actions.remove&&ids.some(id=>!editable.has(id));
    selection.textContent=selected.length?'候选 '+selected.length+' 项 · '+selected.map(f=>f.refs).join('、')+(other?'。涉及其他图页或无法定位，只可保存。':''):
      '尚未选择省装项。应用方案只保存选择，不修改图纸。';
    summary.replaceChildren();
    try {
      result=plan.compare(quantity.valueAsNumber,catalog,quotes);
      const r=result,partial=r.quoted!==r.rows.length;
      const metric=(name:string,value:string)=>{const item=el('div');item.append(el('small',name),el('strong',value));return item;};
      const amount=(n:number)=>r.quoted?money(n):'待核价';
      summary.append(metric(partial?'原可比小计':'原采购金额',amount(r.before)),metric(partial?'方案可比小计':'方案采购金额',amount(r.after)),
        metric(r.unresolved?'已核差额':r.saving<0?'预计多付':'预计节省',r.unresolved===r.changed&&r.changed?'待核价':amount(r.unresolved?r.saving:Math.abs(r.saving))));
      const why=r.changed&&!r.unresolved&&!r.saving?' · 已减用料，采购总额不变':'';
      summary.append(el('small','每板少装 '+r.removed+' 个位置 · 已核 '+r.quoted+'/'+r.rows.length+' 个料项'+
        (partial?'，其余未计入':'')+(r.unresolved?' · '+r.unresolved+' 项变化缺价，节省待核':why)));
    }catch(e){summary.append(el('p',e instanceof Error?e.message:'核价失败。'));}
    apply.disabled=download.disabled=!result;
    remove.disabled=!selected.length||other||!result;
    if(!costs.hidden)renderCosts();
  }
  const filter=el('input'),range=el('select'),search=el('div','','jw-search'),list=el('div','','jw-list');
  filter.type='search';filter.placeholder='搜索位号、功能或网名';filter.setAttribute('aria-label',filter.placeholder);
  range.setAttribute('aria-label','筛选功能');
  for(const [id,label] of [['all','全部功能'],['eligible','可选功能'],['selected','省装候选'],['review','需核对']]){
    const option=el('option',label);option.value=id;range.append(option);
  }
  search.append(filter,range);
  features.append(search,list);
  function card(f:Feature){
    const row=el('div','','jw-feature'),p=f.plan;
    row.dataset.refs=f.refs;
    const header=el('div','','jw-line'),state=el('span','','jw-status');
    header.append(el('strong',f.refs+' · '+p.feature),state);
    const facts=el('details'),loss=el('p',p.loss),reason=el('p','','jw-reason'),picks=el('div','','jw-tools');
    facts.append(el('summary','接线与复核'));
    for(const line of [...p.evidence,p.short,p.verify])if(line)facts.append(el('p',line));
    row.append(header);
    if(p.branch)row.append(el('div',p.branch.labels.join(' → '),'jw-path'));
    if(p.designIssue)row.append(el('p',p.designIssue,'jw-caution'));
    const allowed=eligible(f);
    if(allowed)row.append(loss,picks);
    else facts.append(loss);
    const checks=el('div','','jw-checks');
    const update=()=>{
      const v=decision(f);
      row.classList.toggle('jw-chosen',isCandidate(f));
      state.textContent=v.status;
      reason.textContent=f.blocked||p.omissionReview||(allowed?v.reason:(p.advice||p.verify||v.reason));
      checks.hidden=f.intent.goal!=='omit';
      picks.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.goal===f.intent.goal)));
    };
    if(allowed){
      const bus=p.role==='bus-pullup';
      const pick=(goal:AssemblyIntent['goal'],label:string)=>{
        const b=btn(label,()=>{
          if(f.intent.goal===goal)return;
          f.intent=readIntent({goal});checks.querySelectorAll('input').forEach(i=>i.checked=false);
          update();refresh();
        });
        b.dataset.goal=goal;return b;
      };
      picks.append(pick('keep','需要保留'),pick('omit',bus?'改用外部上拉':p.keepPort?'仅保留 '+p.keepPort:'接受失去'),pick('undecided','重置'));
      function condition(key:'portAccessible'|'portIndependent'|'noDebug'|'noAcceptance'|'busMeasured'|'externalPullup',label:string){
        const box=el('input'),item=el('label');
        box.type='checkbox';box.checked=!!f.intent[key];box.name=key;
        box.onchange=()=>{f.intent=readIntent({...f.intent,[key]:box.checked});update();refresh();};
        item.append(box,label);checks.append(item);
      }
      if(p.keepPort){
        condition('portAccessible',p.keepPort+' 可接主机，供电路径已核对');
        condition('portIndependent','不用此口级联或接入电源');
      }
      if(bus){condition('externalPullup','已有同电压的外部上拉');condition('busMeasured','不装时已实测电平和上升时间合格');}
      else {condition('noDebug','调试用不到');condition('noAcceptance','生产验收用不到');}
      row.append(checks);
    }
    row.append(reason,facts);update();return row;
  }
  function renderList(){
    const query=filter.value.trim().toUpperCase();
    const matching=plan.features.filter(f=>{
      if(range.value==='eligible'&&!eligible(f)||range.value==='selected'&&!isCandidate(f)||range.value==='review'&&decision(f).status!=='待确认')return false;
      return !query||[f.refs,f.plan.feature,...f.plan.evidence].join(' ').toUpperCase().includes(query);
    });
    const extra=range.value==='all'?plan.excluded.filter(x=>(x.ref+x.reason).toUpperCase().includes(query)):[];
    list.replaceChildren();
    let shown=0;
    function more(){
      const chunk=matching.slice(shown,shown+40);
      list.append(...chunk.map(card));shown+=chunk.length;
      if(shown<matching.length){const next=btn('继续显示，剩余 '+(matching.length-shown)+' 项',()=>{next.remove();more();});list.append(next);}
      else if(extra.length)list.append(el('p','未计入采购 · '+extra.map(x=>x.ref+'（'+x.reason+'）').join('、')));
    }
    more();
    if(!matching.length&&!extra.length)list.append(el('p','当前没有符合条件的功能。'));
  }
  filter.oninput=range.onchange=renderList;
  const guide=el('details','','jw-quote'),date=el('input'),file=el('input'),msg=el('p'),lines=el('div','','jw-list');
  guide.append(el('summary','更新报价或导入 CSV'),el('p','按立创编号和型号合并用量，再按起购量、购买倍数和阶梯价分别计价。仅估算元件采购，不含贴片、运费和损耗。'));
  msg.setAttribute('role','status');
  if(actions.lookup){
    const update=btn('查商城阶梯价',async()=>{
      if(!result||!actions.lookup)return;
      if(!navigator.onLine){msg.textContent='当前离线，可使用随图报价或导入 CSV。';return;}
      const jobs=result.rows.filter(r=>/^C[1-9]\d*$/.test(r.code)&&r.model&&!r.reason?.includes('多个型号'));
      let loaded=0,done=0;
      stopped=false;update.disabled=true;cancel.hidden=false;
      for(const r of jobs){
        if(stopped||!panel.open)break;
        msg.textContent='正在核价 '+(done+1)+' / '+jobs.length+' · '+r.code;
        const url=itemUrl(plan.parts.find(p=>p.partNumber===r.code&&p.model===r.model)?.productUrl);
        try {catalog.push(await actions.lookup({code:r.code,model:r.model,...(url?{url}:{})}));loaded++;}
        catch { /* Keep any dated, previously verified tier. */ }
        done++;
        if(!stopped&&panel.open)await new Promise(resolve=>setTimeout(resolve,200));
      }
      update.disabled=false;cancel.hidden=true;
      msg.textContent=jobs.length?'已更新 '+loaded+'/'+jobs.length+' 个料项，未更新项沿用已有报价。':'当前没有编号和型号齐全的料项。';
      if(panel.open)refresh();
    });
    const cancel=btn('停止查询',()=>{stopped=true;});
    cancel.hidden=true;
    guide.append(el('p','点击后逐项查询，使用商品编号与型号。未更新的价格请看标注日期。'),update,cancel);
  }
  date.type='date';date.setAttribute('aria-label','报价日期');
  file.type='file';file.accept='.csv,.tsv';file.setAttribute('aria-label','报价文件');
  const imp=btn('读取报价',async()=>{
    try {
      const f=file.files?.[0];
      if(!f||f.size>5242880)throw Error('请选择不超过 5 MB 的 CSV 或 TSV。');
      const rows=parseQuoteSheet(await f.text(),{quotedAt:date.value,source:'手动导入'});
      const byCode=new Map(quotes.map(q=>[q.code,q]));
      rows.forEach(r=>byCode.set(r.code,r));quotes=[...byCode.values()];refresh();
      msg.textContent='已读取 '+rows.length+' 个料号，仅本窗口优先使用。';
    }catch(e){msg.textContent=e instanceof Error?e.message:'无法读取报价。';}
  });
  guide.append(el('p','UTF-8 表头可用「商品编号、型号、阶梯数量、单价、起购数量、购买倍数」。选择报价日期和文件。'),date,file,imp);
  const only=el('input'),onlyLabel=el('label');
  only.type='checkbox';only.onchange=()=>renderCosts();onlyLabel.append(only,'只看用量变化');
  costs.append(guide,msg,onlyLabel,lines);
  function renderCosts(){
    lines.replaceChildren();
    if(!result)return;
    const rows=result.rows.filter(r=>!only.checked||r.omitted.length);
    if(!rows.length)lines.append(el('p','暂无符合条件的料项。'));
    for(const r of rows) {
      const line=el('div','','jw-feature'),top=el('div','','jw-line');
      const delta=r.saving;
      top.append(el('strong',(r.code||'无编号')+' · '+(r.model||r.refs[0])),
        el('span',r.reason||(delta===undefined?'未核价':delta===0?'金额不变':(delta>0?'省 ':'多付 ')+money(Math.abs(delta))),r.reason?'jw-caution':'jw-status'));
      line.append(top,el('p',r.refs.join('、')+(r.omitted.length?' · 拟省 '+r.omitted.join('、'):'')));
      const detail=(o:typeof r.oldOrder)=>o?o.count+' 件 / '+money(o.cents):'待核';
      line.append(el('div','需求 '+r.before+' → '+r.after+' 件','jw-path'),
        el('p','采购 '+detail(r.oldOrder)+' → '+detail(r.newOrder)));
      if(r.date)line.append(el('small',[r.source?.startsWith('https://')?'立创商城':r.source,r.date.slice(0,10),
        r.minimum?'最少买 '+r.minimum+' 件，按 '+r.increment+' 件递增':''].filter(Boolean).join(' · ')));
      lines.append(line);
    }
  }
  body.append(features,revisions,costs,bom.panel,bench.panel);
  const top=el('div','','jw-top');top.append(head,controls,summary,tabs);
  const bottom=el('div','','jw-bottom');bottom.append(selection,foot);
  panel.append(top,body,bottom);document.body.append(panel);
  tab('features');renderList();refresh();panel.showModal();
}
