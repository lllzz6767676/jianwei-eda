// Render actual recorded card texts. Do not edit answers or query a model.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {version}=require('../extension.json');
const old=require('../competition/locked-v2.4.0.json');
const updated=require('../competition/locked-v'+version+'.json');
assert.equal(version,updated.version);assert.equal(old.sourceCommit,updated.sourceCommit);
const order=[3,2,1,0,5,4,6];
const labels=['外接采样电阻','内置采样电阻','三路电流检测','继电器驱动','摇杆与按压','接近与环境光','称重电桥'];
const rows=order.map(i=>{
  const x=updated.checks[i],prior=old.checks[i];
  assert.equal(x.sha256,prior.sha256);assert.equal(x.response.subject,prior.response.subject);
  assert(x.revision.previous!==x.revision.next);
  assert(x.source.startsWith('https://github.com/'));
  return {...x,prior:prior.response,label:labels[i]};
});
const count=key=>rows.reduce((s,r)=>s+r[key].length,0);
const payload=JSON.stringify(rows).replaceAll('<','\\u003c');
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>见微 · 七张原理图的点读与改线复核</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f6fb;color:#1c304e;font:15px/1.75 "Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
header{background:#5786ff;color:white}header div,main{max-width:1130px;margin:auto;padding:0 24px}header div{height:54px;display:flex;align-items:center;gap:14px}
header strong{font-size:21px;letter-spacing:3px}header small{margin-left:auto;color:white}
main{padding-bottom:40px}h1,h2,h3,p{margin:0}h1{font-size:26px;line-height:1.4;margin:24px 0 6px}h2{font-size:22px}h3{font-size:15px;color:#0075de;margin-bottom:5px}
.intro,small,footer,.muted{color:#536884;font-size:14px}.grid{display:grid;grid-template-columns:218px minmax(0,1fr);gap:16px;margin:22px 0 16px;align-items:start}
nav,article{border:1px solid #d9e3f1;border-radius:10px;background:white}nav{padding:9px}article{padding:19px 23px}
button{cursor:pointer;background:#fff;color:#2a4567;border:1px solid #d2dfea;border-radius:6px;font:inherit;padding:6px 12px}
button:hover{background:#eff7ff}button:focus-visible,a:focus-visible{outline:3px solid #3094ff;outline-offset:2px}
button[aria-pressed=true]{background:#1890ff;border-color:#1890ff;color:white}
nav button{border-color:transparent;display:flex;text-align:left;width:100%;align-items:center;margin:3px 0;padding:10px 9px;gap:8px}
nav b{font-size:13px;min-width:33px}article .top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}
#mode{display:flex;gap:6px}.facts{font-size:14px;margin:14px 0;color:#465f7c}
.box{border-radius:7px;padding:14px 16px;margin:12px 0;background:#f4f7fb}.box p{white-space:pre-wrap}
.now{background:#edf6ff;border-left:3px solid #1890ff}.now p{font-size:16px}.before h3{color:#5e728b}
.change{background:#fff9ed;border:1px solid #ffe5b8}.change h3{color:#985009}
#wire{margin-bottom:8px;font-size:14px}details{padding-top:10px;border-top:1px solid #dde7f2}
summary{cursor:pointer;color:#126dc7}a{color:#116ac6}details p{margin:6px 0}footer{padding:2px 2px 16px}
@media(max-width:760px){header div,main{padding-left:13px;padding-right:13px}h1{font-size:22px}h2{font-size:19px}.grid{grid-template-columns:1fr;gap:10px;margin-top:12px}
nav{display:grid;grid-template-columns:1fr 1fr;gap:3px;padding:5px}nav button{font-size:13px;line-height:1.4;margin:0;padding:7px 5px;gap:3px}nav b{min-width:25px}article{padding:13px}.box{padding:12px}.top button{padding:4px 13px}header div{gap:7px}header small{font-size:12px}}
</style>
<header><div><strong>见微</strong>原理图点读<small>离线记录 · v${version}</small></div></header>
<main><h1>换一根线，原来的解释还成立吗？</h1>
<p class="intro">7 张公开图，每张选一个器件。对照同一份网表的两版讲解，再把一只脚改接到独立的新网络，检查原判断是否撤回。</p>
<div class="grid"><nav aria-label="选择原理图"></nav><article aria-live="polite">
<div class="top"><h2 id="title"></h2><div id="mode"><button data-mode="beginner">入门</button><button data-mode="engineer">工程师</button></div></div>
<p class="facts" id="facts"></p>
<div class="box before"><h3>v2.4.0 · 原接线</h3><p id="old"></p></div>
<div class="box now"><h3>v${version} · 原接线</h3><p id="new"></p></div>
<div class="box change"><h3>v${version} · 改动一个引脚</h3><p id="wire"></p><p id="after"></p></div>
<details><summary>查看原始文件、装配范围与校验值</summary><p><a id="origin" target="_blank" rel="noreferrer"></a>（联网查看）</p><p id="check"></p><p id="candidate"></p><small id="sha"></small></details>
</article></div>
<footer>讲解来自本机规则，原文按测试记录显示。两版都未把预先指定的 ${count('protect')} 个位置列为省装候选。本轮原图已用于修正规则，仅反映这些案例。新网络 JW_SINGLE_WIRE_CHANGE 只用于构造反例。此页不会修改原图或调用模型。</footer></main>
<script type="application/json" id="records">${payload}</script>
<script>
const by=id=>document.getElementById(id),entries=JSON.parse(by('records').textContent);
let selected=0,mode='beginner';
const set=(id,value)=>by(id).textContent=value;
entries.forEach((r,i)=>{
  const b=document.createElement('button'),ref=document.createElement('b');ref.textContent=r.response.subject;
  b.append(ref,document.createTextNode(r.label));b.onclick=()=>{selected=i;paint()};document.querySelector('nav').append(b);
});
const modes=[...document.querySelectorAll('#mode button')];
for(const b of modes)b.onclick=()=>{mode=b.dataset.mode;paint()};
function paint(){
  const r=entries[selected],v=r.revision;
  document.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)));
  for(const b of modes)b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
  set('title',r.response.subject+' · '+r.label);set('facts',r.evidence);
  set('old',r.prior[mode]);set('new',r.response[mode]);
  set('wire',v.subject+'.'+v.pin+(v.pin===v.terminal?'':'（'+v.terminal+'）')+' 从 '+v.from+' 改接到独立网络。原判断「'+v.previous+'」已撤回。');
  set('after',mode==='beginner'?v.afterBeginner:v.afterEngineer);
  by('origin').href=r.source;set('origin',r.name.split('/').pop());
  set('check','重点保留 · '+r.protect.join('、'));
  set('candidate','需确认条件后才可评估 · '+([...r.matched,...r.extra].join('、')||'无'));
  set('sha','原图 SHA-256 · '+r.sha256);
}
paint();
</script></html>`;
const file='build/dist/v'+version+'/jianwei-cases.html';
if(process.argv.includes('--save'))fs.writeFileSync(file,html+'\n');
else assert.equal(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n'),html+'\n');
console.log('7 张图，14 对讲解与改线结果。');
