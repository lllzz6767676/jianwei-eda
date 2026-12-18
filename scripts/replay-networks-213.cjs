'use strict';
// Old public sheets only. This diagnostic does not touch first-run records.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {parseNativeJlcNetlist:parse}=require('../build/test/src/native-netlist');
const {boardGuide}=require('../build/test/src/board-guide');
const {componentCard}=require('../build/test/src/reader');
const rows=[];
let t12;
for(const name of ['blind-280','confirm-281','holdout-282']){
  const batch=require('./'+name+'.cjs').raw();
  for(const [i,raw] of batch.entries()){
    const ix=parse(JSON.stringify(raw)),cards=Array.from(ix.components.values(),c=>({ref:c.ref,card:componentCard(ix,c)}));
    const stages=cards.flatMap(({ref,card})=>card.lesson?.stage?[{ref,role:card.lesson.stage.role,family:card.lesson.stage.network?.type||'other'}]:[]);
    const b=boardGuide(ix);
    rows.push({source:name,n:i+1,sha256:raw.source.sha256,parts:cards.length,signals:b[2].routes.length,lessons:cards.filter(x=>x.card.lesson).length,
      pending:cards.filter(x=>x.card.needsModelSummary).length,stages});
    if(name==='holdout-282'&&i===11){
      assert.equal(raw.source.sha256,'2a5a3d332f0d47c32dbdbd201fb9f0290eacc644398c96c42255131fe6296a5c');
      t12=cards.filter(x=>/^(?:Q[12]|R[4567])$/.test(x.ref)).map(({ref,card:c})=>({ref,role:c.lesson.stage.role,beginner:c.beginner,engineer:c.engineer,loss:c.lesson.stage.loss}));
      assert.equal(t12.length,6);
      assert.match(t12.find(x=>x.ref==='Q1').beginner,/时钟线做双向电平转换/);
      assert.match(t12.find(x=>x.ref==='Q2').beginner,/数据线做双向电平转换/);
    }
  }
}
const ids=new Set(rows.map(r=>r.sha256));assert.equal(ids.size,150);
const sum=f=>rows.reduce((a,r)=>a+Number(f(r)),0);
const summary={sheets:rows.length,cards:sum(r=>r.parts),pending:sum(r=>r.pending),signals:sum(r=>!!r.signals),lessonSheets:sum(r=>!!r.lessons),
  stageSheets:sum(r=>!!r.stages.length),stageCards:sum(r=>r.stages.length),
  groups:Object.fromEntries(['shift','pull','reset','xtal','supply'].map(k=>[k,{sheets:sum(r=>r.stages.some(s=>s.family===k)),cards:sum(r=>r.stages.filter(s=>s.family===k).length)}]))};
const dest='competition/stages-v2.13.2/legacy.json',data=JSON.stringify({summary,t12,rows},null,2)+'\n';
fs.mkdirSync('competition/stages-v2.13.2',{recursive:true});
if(process.argv.includes('--record'))fs.writeFileSync(dest,data,{flag:'wx'});
else assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(dest,'utf8').replace(/\r\n/g,'\n')).digest('hex'),require('node:crypto').createHash('sha256').update(data).digest('hex'));
console.log(summary);
