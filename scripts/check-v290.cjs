'use strict';
// Development replay only. Frozen first-attempt inputs, scores and the
// previous engine are all read-only. No model calls and no user study.
const fs=require('node:fs'),assert=require('node:assert/strict');
const sample=require('./holdout-282.cjs');
const {inspect}=require('./bench-260.cjs');
const {digest}=require('./round-270.cjs');
const api=Object.assign({},...['reader','circuit','board-plan','analysis','path-impact','native-netlist','board-guide'].map(f=>require('../build/test/src/'+f)));
const {rows:prior}=require('../competition/blind-v2.8.2-first.json');
// Keep release-specific development snapshots. New lessons legitimately change
// the trace, while the frozen v2.8.2 answers and all invariants remain fixed.
const dest='competition/learning-v'+require('../extension.json').version+'-replay.json';
function permute(ix,seed){
  function order(items){
    const copy=Array.from(items);
    for(let n=copy.length-1;n>0;n--){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const pos=seed%(n+1);
      [copy[n],copy[pos]]=[copy[pos],copy[n]];
    }
    return copy;
  }
  return new api.CircuitIndex(order(ix.components.values()),order(ix.nets.values()).map(n=>({...n,endpoints:order(n.endpoints)})));
}
async function main(){
  const protocol=await sample.seal(),raw=sample.raw(),rules=sample.rules();
  const rows=raw.map((data,idx)=>{
    const ix=api.parseNativeJlcNetlist(JSON.stringify(data));
    const {id,ref,repo,now:baseline,sha256}=prior[idx];
    assert.equal(data.source.sha256,sha256);
    const check=ix=>inspect(api,ix,ref,rules[idx].rule),now=check(ix),guide=api.boardGuide(ix);
    const valid=k=>k.startsWith('net:')?ix.nets.has(k.slice(4)):k.startsWith('component:')&&ix.components.has(k.slice(10));
    const lessons=[];
    for(const c of ix.components.values()){
      const card=api.componentCard(ix,c);
      if(!card.lesson)continue;
      assert(!c.excluded&&!card.assembly?.designIssue);
      assert(card.lesson.path.every(p=>valid(p.key)),id+' broken lesson '+c.ref);
      lessons.push([c.ref,card.lesson.title]);
    }
    const routes=guide.map(group=>group.routes.length);
    for(const row of guide[0].tree){
      assert(valid(row.rail.key)&&valid(row.focus)&&(!row.via||valid(row.via.key))&&row.loads.every(p=>valid(p.key)));
    }
    for(const r of guide.flatMap(s=>s.routes)){
      assert(valid(r.focus)&&r.steps.every(p=>valid(p.key)),id+' broken guide '+r.title);
    }
    let stable=0;
    for(let seed=1;seed<=6;seed++){
      const other=permute(ix,seed);
      if(digest(api.boardGuide(other))===digest(guide)&&check(other).witness===now.witness)stable++;
    }
    return {id,repo,ref,parts:ix.components.size,previous:baseline.pending,pending:now.pending,previousTarget:baseline.pass,
      target:now.pass,grounded:now.grounded,stable,candidateChange:digest(baseline.candidates)!==digest(now.candidates),active:now.active,routes,lessons};
  });
  const sum=f=>rows.reduce((n,r)=>n+Number(f(r)),0);
  const summary={boards:rows.length,parts:sum(r=>r.parts),previousPending:sum(r=>r.previous),pending:sum(r=>r.pending),
    lessons:sum(r=>r.lessons.length),boardsWithLessons:sum(r=>r.lessons.length>0),
    previousTargets:sum(r=>r.previousTarget),targets:sum(r=>r.target),lostTargets:sum(r=>r.previousTarget&&!r.target),
    stable:sum(r=>r.stable),permutations:rows.length*6,candidateChanges:sum(r=>r.candidateChange),active:sum(r=>r.active),
    boardsWithSection:[0,1,2,3].map(k=>sum(r=>r.routes[k]>0))};
  const body=JSON.stringify({description:'v2.8.2 既有样本开发复测。仅统计本地待补充标记及旧规则匹配情况，无新盲测或真人评价。',protocol,
    sections:['供电路径','功能模块','信号路径','关键支路'],summary,rows},null,2)+'\n';
  console.log(summary);
  assert.equal(summary.stable,summary.permutations);
  assert.equal(summary.candidateChanges,0);assert.equal(summary.active,0);
  assert(summary.pending<summary.previousPending);assert.equal(summary.lostTargets,0);
  if(process.argv.includes('--record'))fs.writeFileSync(dest,body,{flag:'wx'});
  else assert.equal(digest(fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n')),digest(body),'开发复测与留档不一致');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
