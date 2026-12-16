'use strict';
// Account for a dropped stream as ten unanswered questions on the initial
// attempt. A separate view can include the first complete response on retry.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {data,dir,read,json,hash,digest,write,canonical,check,boards,fetchCases,loadApi,rules,responses}=require('./round-270.cjs');
const {makeTasks,calls,models,prompt,verify}=require('./online-270.cjs');
const {vendors}=require('./check-reasoning.cjs');
const {select}=require('./score-270.cjs');
const {inspect}=require('./bench-260.cjs');
async function compute(){
  const seal=check(),api=await loadApi('v270'),tasks=makeTasks(api,fetchCases(),boards()),local=json(data+'blind-v2.7.0-first.json');
  assert.equal(local.seal,seal);
  const jobs=calls(tasks),journal=json(process.argv.includes('--preview')?'build/host/qa-270/transport.json':dir+'transport.json');
  assert.equal(journal.length,15);
  const records=jobs.map(job=>{
    const model=vendors[job.vendor];
    const {signature}=prompt(api,job.batch);
    const entry=journal.find(e=>e.vendor===job.vendor&&e.start===job.batch[0].id);
    assert(entry);
    const {interrupted,retried,received}=entry;
    assert.equal(received,fs.existsSync(job.file));
    assert(received||interrupted);
    assert(!retried||interrupted);
    assert(!interrupted||!received||retried);
    const trace=responses+'interrupted-'+job.vendor+'-'+entry.start+'.json';
    if(retried){
      const proof=json(trace);
      assert.equal(proof.signature,signature);assert.equal(proof.seal,seal);assert.equal(proof.model,model);
    }
    const result=received?verify(api,job,seal):undefined;
    if(result)assert.equal(result.transportErrors.includes('interrupted initial stream'),retried);
    return {job,entry,result,model,signature,sha256:received?hash(read(job.file)):null};
  });
  const labels=rules();
  function evaluate(withRetries){
    const rows=tasks.map((task,i)=>{
      const group=records.filter(r=>r.job.batch.includes(task));
      assert.deepEqual(group.map(r=>r.job.vendor),models);
      // An empty ballot preserves the original three-vendor threshold.
      const replies=group.map(r=>r.result&&(withRetries||!r.entry.interrupted)?r.result:{reportedModel:r.model,items:[],finish:'unavailable'});
      const {checked,winner,decision,source}=select(api,task,replies),{rule,role}=labels[i];
      const individual=checked.map((r,j)=>{
        if(!r.summary)return {model:r.model,error:replies[j].finish==='unavailable'?'传输中断，未获完整回包':r.error,pass:false};
        const {pass,role:keyword,grounded}=inspect({...api,componentCard(ix,p){
          const c=api.componentCard(ix,p);
          return p.id===task.p.id?{...c,beginner:r.summary.beginner,engineer:r.summary.engineer,evidence:r.evidence,needsModelSummary:undefined}:c;
        }},task.ix,task.ref,rule);
        return {model:r.model,pass,keyword,grounded,capability:r.summary.capability,evidence:r.evidence};
      });
      const before=local.rows[i].now.pass;
      const verified=!!winner&&decision.members.filter(m=>individual.some(r=>r.model===m&&r.pass)).length>=2;
      return {id:task.id,ref:task.ref,role,model:task.p.model,before,decision,individual,verified,source,
        assisted:source==='本机'?before:individual.find(r=>r.model===source).pass};
    });
    const sum=f=>rows.reduce((n,r)=>n+Number(f(r)),0);
    const summary={total:rows.length,local:sum(r=>r.before),...Object.fromEntries(['agree','insufficient','disagree','conflict'].map(k=>[k,sum(r=>r.decision.status===k)])),
      verified:sum(r=>r.verified),assisted:sum(r=>r.assisted),replaced:sum(r=>r.source!=='本机'),rescued:sum(r=>r.assisted&&!r.before),lost:sum(r=>!r.assisted&&r.before)};
    const perModel=models.map((vendor,k)=>{
      const group=records.filter(r=>r.job.vendor===vendor);
      const complete=group.filter(r=>r.result&&(withRetries||!r.entry.interrupted));
      const answered=complete.reduce((n,r)=>n+r.result.items.length,0);
      return {model:vendors[vendor],received:complete.length,answered,passed:sum(r=>r.individual[k].pass),
        valid:sum(r=>!r.individual[k].error),thinking:complete.filter(r=>r.result.thinking).length,
        tokens:complete.reduce((n,r)=>n+(r.result.usage?.total_tokens||0),0)};
    });
    return {summary,perModel,rows};
  }
  const first=evaluate(false),recovered=evaluate(true);
  const official=data+'cross-v2.7.0-first.json';
  if(records.every(r=>r.result)&&fs.existsSync(official)){
    assert.deepEqual(recovered.summary,json(official).summary);
    assert.deepEqual(recovered.rows,json(official).rows);
  }
  return {seal,journal:records.map(r=>({...r.entry,sha256:r.sha256,signature:r.signature})),first,recovered};
}
if(require.main===module)(async()=>{
  const report=await compute(),file=data+'attempts-v2.7.0.json';
  if(process.argv.includes('--preview'))fs.writeFileSync('build/host/qa-270/attempts.json',canonical(report));
  else if(process.argv.includes('--record'))write(file,canonical(report));
  else assert.equal(hash(read(file)),hash(canonical(report)));
  for(const k of ['first','recovered'])console.log(k,report[k].summary,report[k].perModel);
})().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,380));process.exitCode=1;});
