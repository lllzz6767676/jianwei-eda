// Build an offline page entirely from recorded public benchmarks. No model calls.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {compare}=require('./score-reasoning.cjs');
const {prepare}=require('./check-reasoning.cjs');
const read=f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const data=name=>JSON.parse(read('competition/'+name+'.json'));
const sha=text=>createHash('sha256').update(text).digest('hex');
const output='build/dist/v2.5.2/jianwei-model-review.html';
const roles={environment:'环境检测',flash:'闪存',dac:'数模转换',radio:'无线收发',audio:'音频功放',charge:'充电',io:'输入输出扩展'};

async function dataset(partial){
  const result=await compare(partial);
  if(!partial)assert.deepEqual(result,data('reasoning-v2.5.2'));
  const at=(rows,t)=>rows.find(r=>r.sha256===t.source);
  const original=key=>['first','holdout'].flatMap(g=>data('order-'+g+'-'+key).results);
  const old=original('first'),now=original('after');
  const t0=data('transfer-first'),t1=data('transfer-v2.5.2-first'),t2=data('transfer-v2.5.2');
  const brief=r=>({beginner:r.beginner,engineer:r.engineer,hit:r.match});
  const {tasks}=await prepare(['order','transfer']);
  const problems=result.tasks.map(t=>{
    const prep=t.id.startsWith('A');
    const row=prep?at(now,t):at(t2.results,t);
    const find=group=>at(group,t).targets.find(r=>r.ref===t.ref);
    const first=prep?find(old):at(t0.results,t);
    const current=prep?find(now):row;
    return {id:t.id,ref:t.ref,role:roles[t.role]||t.role,repo:row.repo||row.name,
      inputs:tasks.find(row=>row.id===t.id).payload.nets,feature:current.feature,prior:brief(first),initial:prep?null:brief(at(t1.results,t)),now:brief(current),proof:current.evidence};
  });
  const models=[];
  for(const v of result.summaries){
    const responses={};
    for(const call of v.calls){
      const r=data('reasoning-v2.5.2/'+call.file.slice(0,-5));
      for(const grade of r.grades){
        const items=r.items.filter(a=>a.id===grade.id);
        responses[grade.id]={answer:items.length===1?items[0]:null,keyword:grade.keyword,strict:grade.evidence,
          evidence:grade.evidence||v.acceptedNamedPins.includes(grade.id),thinking:r.thinkingSeen,reasoning:call.reportedReasoning};
      }
    }
    models.push({name:v.model.split('/').at(-1),responses});
  }
  return {problems,models,partial};
}

function page(){
  'use strict';
  const {problems,models,partial}=JSON.parse(document.getElementById('records').textContent);
  const $=id=>document.getElementById(id);
  const make=(tag,text='',cls='')=>{const el=document.createElement(tag);el.textContent=text;el.className=cls;return el;};
  let group='B',current='B1',pick=0,mode='engineer';
  const ratio=(x,y)=>x+'/'+y;
  const active=()=>problems.filter(p=>p.id.startsWith(group));
  function badge(ok,yes,no){return make('span',ok?yes:no,ok?'good':'miss');}
  function redraw(){
    const subset=active(),t=subset.find(r=>r.id===current),n=subset.indexOf(t);
    $('setA').setAttribute('aria-pressed',group==='A');
    $('setB').setAttribute('aria-pressed',group==='B');
    $('basic').setAttribute('aria-pressed',mode==='beginner');
    $('tech').setAttribute('aria-pressed',mode==='engineer');
    $('problem').replaceChildren(...subset.map(r=>new Option(r.id+'　'+r.repo.replace(/^Adafruit-|^SparkFun_/,'').replace(/-PCB$/,'')+' · '+r.ref,r.id)));
    $('problem').value=t.id;
    $('prev').disabled=!n;$('next').disabled=n===subset.length-1;
    $('title').textContent=t.ref+'　'+t.feature;
    $('question').textContent=t.id+'　·　'+t.repo+'　·　预设用途为'+t.role;
    const versions=[['旧版',t.prior],...(t.initial?[['首次验证',t.initial]]:[]),['修正后',t.now]];
    $('local').replaceChildren(...versions.map(([name,row])=>{
      const cell=make('article');const header=make('div',name,'cap');
      header.append(badge(row.hit,'命中','未命中'));cell.append(header,make('p',row[mode]));return cell;
    }));
    $('proof').replaceChildren(...t.proof.map(s=>make('li',s)));
    const ranking=models.map((m,i)=>{
      const all=subset.map(q=>m.responses[q.id]).filter(Boolean);
      const count=fn=>all.filter(fn).length;
      return {i,m,k:count(r=>r.keyword),p:count(r=>r.evidence),match:count(r=>r.evidence&&r.keyword),
        strict:count(r=>r.keyword&&r.strict),num:all.length};
    }).sort((a,b)=>b.match-a.match||b.p-a.p||a.i-b.i);
    $('rows').replaceChildren(...ranking.map(x=>{
      const row=make('tr');
      row.classList.toggle('selected',x.i===pick);
      const name=make('td'),button=make('button',x.m.name,'model');button.setAttribute('aria-pressed',x.i===pick);
      name.append(button);row.append(name);
      for(const value of [x.k,x.p,x.strict,x.match])row.append(make('td',x.num?ratio(value,x.num):'—'));
      row.onclick=()=>{pick=x.i;redraw();};
      return row;
    }));
    const selected=models[pick],r=selected.responses[t.id],answer=r?.answer;
    $('modelName').textContent=selected.name;
    $('answer').textContent=answer?.[mode]||'该题没有可对应的结构化回答。';
    $('cites').textContent=answer?.pins?.map(p=>p.pin+' → '+p.net).join('　·　')||'无有效引用';
    const cited=new Set(answer?.pins?.map(p=>p.net.match(/^N\d+/)?.[0]));
    $('wires').replaceChildren(...t.inputs.map(n=>make('li',n.id+'　'+n.line,cited.has(n.id)?'cited':'')));
    $('status').replaceChildren();
    if(r){
      $('status').append(badge(r.keyword,'双模式命中','关键词未命中'),
        badge(r.evidence,r.strict?'脚号通过':'完整标注通过','证据未通过'));
      $('usage').textContent='本批推理用量 '+(r.reasoning==null?'未报告':r.reasoning.toLocaleString('zh-CN')+' tokens')+
        (r.thinking?'，收到推理流。':'，未见非空推理内容。');
    }else $('usage').textContent='未读取该批次。';
    $('totals').textContent=group==='B'?'旧版 1/11　→　首次 8/11　→　修正后 11/11':'旧版 9/20　→　修正后 20/20';
    $('hint').textContent=group==='B'?'11 张新图各选一个目标，首次成绩保留在修正前。':'这 20 题参与过改进，只作为回归测试。';
  }
  $('problem').onchange=e=>{current=e.target.value;redraw();};
  for(const g of ['A','B'])$('set'+g).onclick=()=>{group=g;current=g+'1';redraw();};
  for(const [id,m] of [['tech','engineer'],['basic','beginner']])$(id).onclick=()=>{mode=m;redraw();};
  for(const [id,d] of [['prev',-1],['next',1]])$(id).onclick=()=>{const list=active();current=list[list.findIndex(r=>r.id===current)+d].id;redraw();};
  if(partial)$('banner').textContent='本地预览 · 部分批次待完成';
  redraw();
}
function html(records){
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>见微 · 陌生原理图逐题复核</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f5f4;font:15px/1.66 'Microsoft YaHei',sans-serif;color:#1d3330}main,header>div{width:min(1190px,94%);margin:auto}header{background:#123731;color:white}header>div,.bar,.cap{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}header>div{padding:14px 0}header strong{font-size:20px;letter-spacing:1px}header span{font-size:13px;color:#beeee0}h1{font-size:clamp(22px,3vw,32px);line-height:1.3;margin:20px 0 12px}h2,h3{font-size:17px;line-height:1.4;margin:0}h3{margin:10px 0 8px}button,select{font:inherit;background:white;color:inherit;border:1px solid #c8d7d3;border-radius:7px;cursor:pointer;padding:7px 12px}button:hover,select:hover{border-color:#167963}button[aria-pressed=true]{color:#fff;background:#136b56;border-color:#136b56}button:disabled{opacity:.43;cursor:default}button:focus-visible,select:focus-visible{outline:3px solid #c29733}p{margin:.64em 0}.note,small{color:#526967;font-size:13px}.switch{display:flex;gap:5px;flex-wrap:wrap}.controls{margin:15px 0;display:flex;gap:7px}select{min-width:0;flex:1;text-overflow:ellipsis}#totals{color:#106950;font-size:clamp(15px,2vw,20px);font-weight:bold}section{background:#fff;border:1px solid #dce6e4;border-radius:12px;padding:18px;margin-bottom:14px;min-width:0;overflow-wrap:anywhere}.grid,.local{display:grid;gap:14px}.grid{grid-template-columns:1.16fr 1fr}.local{grid-template-columns:repeat(auto-fit,minmax(min(275px,100%),1fr));margin-top:15px}article{padding:12px;border-radius:8px;background:#f5f7f7}article:last-child{background:#eff9f4}.cap{color:#254a43;font-weight:bold}.good,.miss{font-size:12px;font-weight:500;border-radius:4px;display:inline-block;padding:2px 7px}.good{color:#10634f;background:#dcf3ea}.miss{color:#8b4810;background:#ffedd5}#status{display:flex;gap:5px;flex-wrap:wrap}details{margin-top:14px;font-size:14px}summary{cursor:pointer;color:#135e4e}ul{padding-left:20px}table{margin:12px 0 6px;width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:14px}th,td{padding:7px 5px;text-align:right;border-bottom:1px solid #e4ece9}th{color:#58716b;font-size:12px}td:first-child,th:first-child{text-align:left}td:last-child{font-weight:bold;color:#0d624f}tbody tr{cursor:pointer}tr.selected,tr:hover{background:#e5f4ee}button.model,button.model[aria-pressed=true]{border:0;color:#124d44;background:transparent;padding:3px;text-align:left;max-width:100%;overflow-wrap:anywhere}button.model[aria-pressed=true]{font-weight:bold}#cites{font-family:Consolas,monospace;border-radius:7px;background:#f1f5f4;padding:10px}footer{margin:0 0 26px}#wires{font:13px/1.65 Consolas,monospace;list-style:none;padding-left:0;max-height:320px;overflow-y:auto}#wires li{padding:7px}#wires .cited{background:#dcf3ea;color:#124d44}#answer{font-size:16px;line-height:1.9}@media(max-width:870px){.grid{grid-template-columns:1fr;gap:0}}@media(max-width:570px){section{padding:12px}th,td{padding:6px 2px;font-size:12px}th:first-child{width:37%}button,select{padding:7px;font-size:14px}.controls button{font-size:12px}.local{gap:8px}}
</style></head><body>
<header><div><strong>见微　/　原理图复核</strong><span id="banner">v2.5.2　·　离线存档　·　无模型请求</span></div></header>
<main><h1>陌生原理图，逐题看依据</h1>
<div class="bar"><div class="switch"><button id="setB">新图 11 题</button><button id="setA">原题 20 题</button></div><div id="totals"></div></div>
<p class="note" id="hint"></p><div class="controls"><button id="prev">上一题</button><select id="problem" aria-label="选择原理图和位号"></select><button id="next">下一题</button></div>
<section><div class="bar"><h2 id="title"></h2><div class="switch"><button id="basic">入门</button><button id="tech">工程师</button></div></div><p class="note" id="question"></p><div class="local" id="local"></div><details><summary>展开修正后的接线依据</summary><ul id="proof"></ul></details></section>
<div class="grid"><section><h2>在线实测 · 当前题组</h2><small>点选模型，查看它对本题的回答。</small><table><thead><tr><th>模型</th><th>双模式<br>用途</th><th>引脚<br>通过</th><th>原校验<br>联合</th><th>兼容后<br>联合</th></tr></thead><tbody id="rows"></tbody></table>
<p class="note">联合命中要求两种讲解都含预设用途词，并通过引脚证据核对。兼容后可接受网表中逐字匹配的完整标注。两列复用同一份回答。</p></section>
<section><div class="bar"><h2 id="modelName"></h2><div id="status"></div></div><p id="answer"></p><h3>模型引用</h3><p id="cites"></p><details id="connections"><summary>查看模型收到的网络与原始脚号</summary><small>标绿的是回答列出的网络编号，核对时请同时查看位号和脚号。</small><ul id="wires"></ul></details><p class="note" id="usage"></p><p class="note">模型答案按原文展示。未通过核对时请回到网表查看，不能据此决定省装。</p></section></div>
<footer class="note">所有模型使用硅基流动的公开题组输入。引脚和关键词用于检查讲解覆盖，不能代替电路审查。不同模型的推理用量按批次统计。未收到有效推理回报的批次保留原状。</footer></main>
<script type="application/json" id="records">${JSON.stringify(records).replaceAll('<','\\u003c')}</script><script>(${page.toString()})()</script></body></html>
`;
}
async function main(){
  const preview=process.argv.includes('--preview');
  const body=html(await dataset(preview));
  const file=preview?'build/host/qa-252/review.html':output;
  if(preview||process.argv.includes('--save')){
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body);
  }else assert.equal(sha(read(file)),sha(body));
  console.log(file,sha(body));
}
main().catch(e=>{console.error(e.message.slice(0,260));process.exitCode=1;});
