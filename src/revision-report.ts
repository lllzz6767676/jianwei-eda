import type { Change, Opportunity, RevisionReview } from './revision';

const statuses={blocked:'暂停省装',changed:'重新确认',added:'新增可评估',stable:'条件未见变化'};
const kinds={pin:'接线变化',label:'网名或作用域',neighbor:'同名网端点变化',part:'物料或引脚',added:'新增位号',removed:'不再出现'};
const escape=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const code=(s:string)=>'<code>'+escape(s)+'</code>';
const dot=(label:string)=>'<span class="rv-chip">'+escape(label)+'</span>';
const tag=(s:string)=>'<span class="rv-tag">'+escape(s)+'</span>';
const list=(items:string[])=>items.map(code).join('<i>→</i>');
function route(label:string,items?:string[],other?:string[]){
  if(!items)return '';
  return '<div class="rv-route"><span>'+label+'</span><div>'+items.map((s,i)=>{
    const value=code(s);
    return other&&other[i]!==s?'<mark>'+value+'</mark>':value;
  }).join('<i>→</i>')+'</div></div>';
}
export function changeText(c:Change) {
  return '<div class="rv-change"><div>'+tag(kinds[c.kind])+'<b>'+escape(c.kind==='part'?c.ref+' · '+c.field:c.kind==='added'||c.kind==='removed'?c.ref:c.field)+'</b></div>'+
    '<div class="rv-values">'+list([c.before||'未标注',c.after||'未标注'])+'</div>'+
    (c.peers?.length?'<small>本版同网端点'+(c.peers.length>=6?'（节选）':'')+'　'+c.peers.map(code).join(' · ')+'</small>':'')+'</div>';
}

function featureText(f:Opportunity,index:number,jump:false|'pair'|'group'){
  const same=JSON.stringify(f.before)===JSON.stringify(f.after);
  return '<article class="rv-card" data-kind="'+f.status+'">'+
    '<div class="rv-head">'+dot(statuses[f.status])+'<strong>'+escape(f.refs.join('、'))+'</strong>'+
      (f.recorded?tag('上版已选'):'')+'</div>'+
    '<p class="rv-summary">'+escape(f.reason)+'</p>'+
    (same?route('两版',f.after):route('上版',f.before,f.after)+route('本版',f.after,f.before))+
    '<p class="rv-loss">'+escape(f.loss)+'</p>'+
    (jump?'<div class="rv-jump">'+
      (f.before&&jump==='pair'?'<button type="button" data-focus-before="'+index+'">查看原图</button>':'')+
      (f.after?'<button type="button" data-focus-after="'+index+'">'+(jump==='pair'?'查看改后':'核对本版功能')+'</button>':'')+'</div>':'')+
    '</article>';
}

export function reviewContent(r:RevisionReview,jump:false|'pair'|'group'=false){
  const blocked=r.opportunities.filter(f=>f.status==='blocked');
  const same=r.opportunities.filter(f=>f.status==='stable');
  const changed=r.opportunities.filter(f=>f.status!=='stable');
  const pins=r.changes.filter(c=>c.kind==='pin').length;
  const selected=changed.filter(f=>f.recorded);
  const headline=blocked.length?blocked.length+' 项需要暂停省装':changed.length?changed.length+' 项需重新确认':
    r.changes.length?'发现设计变化':'未发现接线或物料变化';
  const metric=(name:string,n:string)=>'<div><small>'+name+'</small><b>'+n+'</b></div>';
  const indices=new Map(r.opportunities.map((f,i)=>[f,i]));
  const cards=(rows:Opportunity[])=>rows.map(f=>featureText(f,indices.get(f)!,jump)).join('');
  const tail=r.changes.slice(8);
  return '<section class="rv-body"><div class="rv-banner"><div class="rv-head"><strong>'+headline+'</strong>'+
    '<small>对齐 '+r.matched+' 个位号</small></div>'+
    '<div class="rv-versions">'+escape(r.before)+' <i>→</i> '+escape(r.after)+'</div>'+
    '<div class="rv-metrics">'+metric('引脚改接',pins+' 处')+metric('其他差异',String(r.changes.length-pins)+' 处')+
      metric('可评估功能',r.wasEligible+' → '+r.nowEligible)+'</div></div>'+
    (r.caution?'<p class="rv-alert">'+escape(r.caution)+'</p>':'')+
    (selected.length?'<p class="rv-alert">上版已列入省装候选的 '+escape(selected.map(f=>f.refs.join('、')).join('、'))+' 的条件已变，请按本版重新确认。</p>':'')+
    (r.changes.length?'<h3>改了哪里</h3><div class="rv-changes">'+r.changes.slice(0,8).map(changeText).join('')+
      (tail.length?'<details><summary>其余 '+tail.length+' 处差异</summary>'+tail.map(changeText).join('')+'</details>':'')+'</div>':'')+
    (changed.length?'<h3>影响哪些功能</h3>'+cards(changed):'')+
    (same.length?'<details class="rv-more"><summary>已核条件未见变化 · '+same.length+' 项　'+escape(same.slice(0,5).map(f=>f.refs.join('、')).join('、'))+(same.length>5?'…':'')+'</summary>'+cards(same)+'</details>':'')+
    '<p class="rv-note">按位号与已连接的脚号对照。上版 '+r.beforeCount+' 个位号，本版 '+r.afterCount+' 个。只读复核，不沿用上版的装配许可。未列出连接的引脚、外设和固件仍需人工核对。</p></section>';
}

export const reviewStyle = '.rv-body{font:14px/1.65 "Microsoft YaHei",system-ui,sans-serif;color:#193856;overflow-wrap:anywhere;text-align:left}'+
  '.rv-body *{box-sizing:border-box}.rv-body i{font-style:normal;margin:0 5px;color:#5193d1}.rv-body .rv-head{display:flex;gap:8px;align-items:center;flex-wrap:wrap}'+
  '.rv-body .rv-head strong{font-size:16px}.rv-body .rv-head small{margin-left:auto}.rv-body h3{font-size:14px;color:#274966;margin:14px 0 6px}'+
  '.rv-body .rv-banner{padding:13px 16px;background:#ecf6ff;border:1px solid #c7e5ff;border-radius:9px}.rv-body .rv-banner strong{font-size:19px;color:#0866bb}'+
  '.rv-body .rv-versions,.rv-body .rv-note,.rv-body small{font-size:12px;color:#536d85;margin:4px 0}.rv-body .rv-note{margin:12px 1px}'+
  '.rv-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-top:11px}.rv-metrics small{display:block;margin:0}.rv-metrics b{font-size:18px;font-variant-numeric:tabular-nums}'+
  '.rv-card,.rv-changes{padding:12px 14px;border:1px solid #d7e4f0;border-radius:8px;background:white;margin:6px 0;break-inside:avoid}'+
  '.rv-body .rv-card[data-kind=blocked]{border-left:3px solid #faad14}.rv-chip,.rv-tag{display:inline-block;vertical-align:middle;color:#1268b3;background:#e6f4ff;border-radius:4px;padding:2px 7px;font-size:12px;font-weight:600}'+
  '.rv-body [data-kind=blocked] .rv-chip,.rv-body .rv-alert{color:#994407;background:#fff4df}.rv-body .rv-alert{padding:9px 12px;border-radius:7px}.rv-tag{margin-right:8px}'+
  '.rv-body .rv-change+.rv-change{border-top:1px solid #eff2f7;padding-top:9px;margin-top:8px}.rv-change small{display:block}.rv-body .rv-values{font-size:16px;font-weight:600;margin:5px 0}.rv-body .rv-values code:last-child{color:#076cc5}'+
  '.rv-body code{font-family:Consolas,"Microsoft YaHei",monospace;color:inherit;background:none;padding:0}.rv-body .rv-summary{margin:7px 0;color:#274765;font-size:14px}.rv-body .rv-loss{margin:8px 0 0;font-size:13px;color:#52687f}'+
  '.rv-body .rv-route{display:grid;grid-template-columns:38px 1fr;font-size:13px;align-items:baseline;margin:4px 0}.rv-route>span{color:#627c96}.rv-route>div{background:#f4f8fc;border-radius:5px;padding:5px 8px;min-width:0}'+
  '.rv-body mark{background:#d8edff;color:#075eb1;font-weight:bold;padding:1px 4px;border-radius:3px}.rv-body .rv-jump{display:flex;gap:7px;margin-top:10px}.rv-body .rv-jump button{font-size:13px;padding:4px 12px}'+
  '.rv-body summary{cursor:pointer;color:#116cc1;font-size:13px;padding:6px 0}.rv-body .rv-more{margin:10px 0;padding:0 10px;background:#fff;border:1px solid #d7e4f0;border-radius:6px}'+
  '@media(max-width:520px){.rv-body .rv-banner,.rv-card,.rv-changes{padding:9px 10px}.rv-body .rv-banner strong{font-size:16px}.rv-body .rv-route{grid-template-columns:32px 1fr}.rv-body i{margin:0 3px}}';

export function reviewHtml(review:RevisionReview){
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>见微 · 改版复核</title><style>body{background:#f4f8fc;margin:0 auto;padding:16px;max-width:790px}h1{font:600 21px "Microsoft YaHei",system-ui;color:#183853}h1 span{color:#1890ff}'+
    reviewStyle+'</style></head><body><h1><span>见微</span>　原理图改版复核</h1>'+reviewContent(review)+'</body></html>';
}
