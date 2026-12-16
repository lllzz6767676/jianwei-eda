'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {data,read,write,json,hash,canonical,loadApi,boards,fetchCases,check}=require('./round-270.cjs');
const {makeTasks,calls,verify}=require('./online-270.cjs');
const {validate}=require('./score-270.cjs');
const confirmation=require('./confirm-270.cjs');

async function main(){
  const api=await loadApi('v270'),updated=await loadApi('final');
  const clean=s=>String(s||'').trim().toUpperCase();
  const seen=new Set();
  for(const name of ['unseen','holdout']){
    const meta=json('examples/validation-260/'+(name==='unseen'?'boards':'holdout')+'.json');
    const raw=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/'+name+'-260.py'],{windowsHide:true,maxBuffer:134217728}));
    for(const [i,b] of raw.entries()){
      const p=api.parse(JSON.stringify(b)).componentFor('',meta[i].ref);
      if(clean(p.model))seen.add(clean(p.model));
    }
  }
  const results=[];
  for(const second of [false,true]){
    const engine=second?updated:api;
    const meta=second?confirmation.meta():boards(),raw=second?confirmation.raw():fetchCases();
    const original=json(second?confirmation.path:data+'blind-v2.7.0-first.json');
    const report=json(second?data+'consult-v2.7.0-first.json':data+'attempts-v2.7.0.json');
    const actual=second?report.result:report.first.rows;
    const seed=second?await confirmation.seal():check();
    const tasks=makeTasks(engine,raw,meta);
    const files=second?report.files.map(x=>{
      assert.equal(x.sha256,hash(read(x.file)));return json(x.file);
    }):calls(tasks).filter(job=>fs.existsSync(job.file)).map(job=>verify(api,job,seed));
    const models=new Set(),rows=[];
    for(const [i,t] of tasks.entries()){
      const matches=files.filter(r=>r.items.some(x=>x.id===t.id)),model=clean(t.p.model);
      const firstOccurrence=!!model&&!models.has(model)&&!seen.has(model);
      models.add(model);
      const verified=[];
      for(const r of matches){
        const result=validate(engine,t,r);
        if(!result.summary)continue;
        const invalid=[];
        for(const mode of ['wrongNet','nonexistentPin','sameNet']){
          const bad=structuredClone(r.items.find(x=>x.id===t.id));
          const first=bad.pins[0];
          if(mode==='wrongNet')first.net=bad.pins.find(p=>p.net!==first.net).net;
          if(mode==='nonexistentPin')first.pin='ABSENT-PAD-270';
          if(mode==='sameNet')bad.pins=[first,first];
          const checked=validate(engine,t,{finish:'stop',items:[bad]});
          assert(!checked.summary,t.id+' '+mode);
          invalid.push(mode);
        }
        verified.push({model:r.model,rejections:invalid});
      }
      rows.push({id:t.id,repo:meta[i].repo,model,firstOccurrence,offline:original.rows[i].now.pass,assisted:actual[i].assisted,verified});
    }
    for(const model of models)seen.add(model);
    const fresh=rows.filter(r=>r.firstOccurrence);
    const summary={second,organizations:Object.fromEntries([...new Set(meta.map(x=>x.org))].map(org=>[org,meta.filter(x=>x.org===org).length])),
      uniqueModels:models.size,distinctNewModels:fresh.length,offline:fresh.filter(r=>r.offline).length,assisted:fresh.filter(r=>r.assisted).length,
      qualified:rows.flatMap(r=>r.verified).length,rejected:rows.flatMap(r=>r.verified.flatMap(v=>v.rejections)).length};
    console.log(summary);
    results.push({summary,rows});
  }
  const file=data+'audit-v2.7.0.json';
  if(process.argv.includes('--record'))write(file,canonical(results));
  else assert.equal(hash(read(file)),hash(canonical(results)));
}
main().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,375));process.exitCode=1;});
