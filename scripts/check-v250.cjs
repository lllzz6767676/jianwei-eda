const assert=require('node:assert/strict');
const fs=require('node:fs');
const {version}=require('../extension.json');
const file='build/dist/v'+version+'/jianwei-branches.html';
const read=key=>JSON.parse(fs.readFileSync('competition/'+key+'-v'+version+'.json','utf8'));
function records(){
  const w=read('wiring'),x=read('external');
  const initial=[...w.boards,...w.additional,...x.boards];
  const old=initial.flatMap(b=>b.resolved.map(r=>({...r,name:b.id??b.name})));
  const checks=[],added=[];
  let components=0,protectedCount=0;
  for(const group of ['complex','unseen']){
    const frozen=require('../competition/'+group+'-frozen-v2.5.0.json'),updated=read(group);
    assert.equal(updated.version,version);
    assert.equal(updated.sourceCommit,frozen.sourceCommit);
    for(const [n,b] of updated.results.entries()){
      const f=frozen.results[n],name=b.name.replace(/^Hardware\//,'').replace(/\.sch$/,'');
      assert.equal(f.sha256,b.sha256);
      assert.deepEqual(f.protect,b.protect);
      assert.deepEqual(b.recovered.map(r=>r.ref),f.pending);
      assert(!b.pending.length&&!b.forbidden.length&&!f.forbidden.length);
      assert.deepEqual(b.candidates,f.candidates);
      components+=b.components;
      protectedCount+=b.protect.length;
      added.push(...b.recovered.map(r=>({name,...r})));
      for(const [i,a] of b.checks.entries()){
        const before=f.checks[i];
        for(const key of ['ref','from','pad','role'])assert.equal(a[key],before[key]);
        assert(a.changed&&a.matched);
        checks.push({...a,name,feature:a.detected,before});
      }
    }
  }
  assert.deepEqual([old.length,old.reduce((s,r)=>s+r.changes.length,0),components,protectedCount,checks.length,added.length],[112,335,584,85,42,191]);
  return [old,checks,added];
}
const html=rows=>String.raw`<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>见微 · 原理图接线复核</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f4f7fb;color:#203048;font:15px/1.7 "Microsoft YaHei",system-ui,sans-serif}header{background:#168bff;color:white}header div,main{max-width:1040px;margin:auto;padding:16px 22px}header div{display:flex;align-items:center;gap:18px}strong{font-size:21px}small{margin-left:auto}nav{display:flex;flex-wrap:wrap;gap:8px}button,select,input{font:inherit;color:inherit;background:white;border:1px solid #cfdaeb;border-radius:6px;padding:7px 13px;min-width:0;max-width:100%}button,summary,select{cursor:pointer}button[aria-pressed=true]{background:#168bff;color:#fff;border-color:#168bff}button:hover{border-color:#168bff}input:focus-visible,button:focus-visible,select:focus-visible{outline:2px solid #006bd1;outline-offset:2px}.tools{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}input{flex:1;min-width:120px}select{flex:2}.card{border:1px solid #dae2ed;border-radius:10px;background:white;overflow:hidden}section{padding:18px 24px}section+section,details{border-top:1px solid #e3e9f0}h1{font-size:24px;margin:3px 0 10px}h2{font-size:16px;color:#086abf;margin:0}p{margin:7px 0}label,#meta,#hint,footer{color:#53667d;font-size:14px}#mode{float:right}#intro{font-size:17px;line-height:1.88}#diff{background:#f4f9ff}details{padding:12px 24px}summary{font-weight:600}#wire{font-weight:600}article,li,main{overflow-wrap:anywhere}ul{padding-left:20px}footer{margin:18px 0}#count{align-self:center;color:#526683;font-variant-numeric:tabular-nums}#hint{min-height:25px;margin-top:10px}
@media(max-width:640px){main,header div{padding:12px}header div{gap:10px}small{font-size:11px}section,details{padding:13px}#mode{float:none;margin-bottom:12px}select,input{flex-basis:100%}h1{font-size:21px}button{padding:6px 9px;font-size:14px}#intro{font-size:16px}}
</style></head><body>
<header><div><strong>见微</strong> 原理图接线复核 <small>离线 · v${version}</small></div></header>
<main><nav aria-label="案例分组"><button data-tab="0">原清单 112</button><button data-tab="1">改线对照 42</button><button data-tab="2">新图补充 191</button></nav>
<div id="hint"></div><div class="tools"><input id="search" type="search" aria-label="搜索" placeholder="搜位号、用途或网名"><select id="item" aria-label="案例"></select><button id="prev">上一个</button><span id="count"></span><button id="next">下一个</button></div>
<article class="card" aria-live="polite"><section><nav id="mode" aria-label="讲解方式"><button data-mode="beginner">入门</button><button data-mode="engineer">工程师</button></nav><div id="meta"></div><h1 id="feature"></h1><p id="intro"></p><p id="verify"></p></section>
<section id="diff"><h2>只改一个引脚</h2><p id="wire"></p><p id="after"></p></section>
<details><summary>原图接线依据</summary><ul id="evidence"></ul></details>
<details id="older"><summary>首次测试时的原文</summary><p id="before"></p></details>
<details id="changes"><summary>逐脚改线记录</summary><ul id="mutations"></ul></details>
</article><footer>这些记录来自公开原理图的网表。模拟改线只在副本上进行。用途说明和省装资格分别核对，不能用文字覆盖率代替实测。新图的改线对照与补充记录有重叠。</footer></main>
<script type="application/json" id="rows">${JSON.stringify(rows).replaceAll('<','\\u003c')}</script>
<script>
const el=id=>document.getElementById(id),rows=JSON.parse(el('rows').textContent);
let tab=0,mode='beginner',visible=[],pos=0;
const show=(id,v)=>el(id).textContent=v;
const list=(id,items)=>el(id).replaceChildren(...items.map(value=>{const li=document.createElement('li');li.textContent=value;return li}));
function paint(){
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.tab)===tab));
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode));
  const r=visible[pos];el('item').selectedIndex=pos;
  show('count',r?(pos+1)+' / '+visible.length:'无匹配');
  el('prev').disabled=el('next').disabled=visible.length<2;
  document.querySelector('article').hidden=!r;if(!r)return;
  show('meta',r.name+' · '+r.ref+(r.excluded?' · 图上标记不装':''));
  show('feature',r.feature);show('intro',r[mode]);show('verify',r.verify?'建议核对 · '+r.verify:'');
  list('evidence',r.evidence);
  el('diff').hidden=el('older').hidden=!r.after;
  if(r.after){show('wire',r.ref+'.'+r.pad+'　'+r.from+' → 独立网络 JW_ISOLATED_PIN');show('after',r.after[mode]);show('before',r.before[mode])}
  el('changes').hidden=!r.changes;
  if(r.changes)list('mutations',r.changes.map(a=>r.ref+'.'+a[0]+' 从 '+a[1]+' 改接到独立网络后，'+(a[2]===r.feature?'仍能识别原用途，接线证据已更新。':'显示「'+a[2]+'」。')));
}
function filter(){
  const q=el('search').value.trim().toLowerCase();
  show('hint',['v2.4.1 待补充的 112 个位置。展开逐脚记录，查看改线是否影响用途。','从 8 张新图选出 42 个位置。先看原接线，再看一个脚改到独立网络后还能确认什么。','两批新图在首次测试时缺少讲解的 191 个位置。可按位号、用途或网名查找。'][tab]);
  visible=rows[tab].filter(r=>[r.name,r.ref,r.feature,r.beginner,r.engineer,...r.evidence].join(' ').toLowerCase().includes(q));
  el('item').replaceChildren(...visible.map((r,i)=>new Option(r.ref+' · '+r.feature+'　'+r.name,i)));pos=0;paint();
}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=Number(b.dataset.tab);el('search').value='';filter()});
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;paint()});
el('item').onchange=()=>{pos=el('item').selectedIndex;paint()};
el('search').oninput=filter;
el('prev').onclick=()=>{pos=(pos+visible.length-1)%visible.length;paint()};
el('next').onclick=()=>{pos=(pos+1)%visible.length;paint()};
filter();
</script></body></html>
`;
if(require.main===module){
  const groups=records(),content=html(groups);
  if(process.argv.includes('--save'))fs.writeFileSync(file,content);
  else assert.equal(fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n')===content,true,'复核页与数据不符');
  console.log('19 张原图的 112 条讲解、335 次单脚变化，8 张新图的 42 组改线、191 条补充核对通过。');
}
module.exports={file,records};
