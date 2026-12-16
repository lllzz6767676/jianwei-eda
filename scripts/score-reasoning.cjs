// Re-grade exactly the same responses. Never ask a model for a replacement.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {vendors,prepare,batches,grade,summarize}=require('./check-reasoning.cjs');
const dir='competition/reasoning-v2.5.2';
const read=f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const hash=s=>createHash('sha256').update(s).digest('hex');

async function compare(partial=false) {
  const {api,tasks}=await prepare(['order','transfer']);
  const prompts=new Map();
  const summaries=[];
  assert.equal(tasks.length,31);
  for (const [vendor,model] of Object.entries(vendors)){
    const calls=[],before=[],after=[];
    for(const set of batches(tasks)){
      const start=set[0].id,file=vendor+'-'+start+'.json';
      if(partial&&!fs.existsSync(dir+'/'+file))continue;
      const body=read(dir+'/'+file),r=JSON.parse(body);
      assert.equal(model,r.model);
      assert.equal(r.reportedModel,model);
      assert.equal(r.options.enable_thinking,true);
      assert.equal(r.options.thinking_budget,32768);
      if(['deepseek','glm'].includes(vendor))assert.equal(r.options.reasoning_effort,'max');
      if(!prompts.has(start))prompts.set(start,r.promptSha256);
      assert.equal(prompts.get(start),r.promptSha256);
      const old=grade(api,set,r.items,false),current=grade(api,set,r.items,true);
      assert.deepEqual(old,r.grades,file);
      for(const [i,row] of old.entries()){
        assert.equal(row.keyword,current[i].keyword);
        if(row.evidence)assert(current[i].evidence);
      }
      const reasoning=r.usage?.completion_tokens_details?.reasoning_tokens;
      calls.push({file,sha256:hash(body),finish:r.finish,thinkingSeen:r.thinkingSeen,reportedReasoning:reasoning??null,
        prompt:r.usage?.prompt_tokens??null,completion:r.usage?.completion_tokens??null,durationMs:r.durationMs,
        validIds:set.filter(t=>r.items.filter(answer=>answer.id===t.id).length===1).length});
      before.push(...old);after.push(...current);
    }
    const byPrefix=prefix=>summarize(after.filter(a=>a.id.startsWith(prefix)));
    const sum=k=>calls.every(c=>Number.isSafeInteger(c[k]))?calls.reduce((s,c)=>s+c[k],0):null;
    const summary={vendor,model,calls,raw:summarize(before),compatible:summarize(after),
      order:byPrefix('A'),transfer:byPrefix('B'),tokens:{input:sum('prompt'),output:sum('completion'),reasoning:sum('reportedReasoning')},
      acceptedNamedPins:after.filter((r,n)=>r.evidence&&!before[n].evidence).map(r=>r.id),
      missingKeywords:after.filter(r=>!r.keyword).map(r=>r.id),invalidEvidence:after.filter(r=>!r.evidence).map(r=>r.id)};
    summaries.push(summary);
    console.log(vendor,[before.length,summary.raw.keyword,summary.raw.evidence,summary.raw.match,
      summary.compatible.evidence,summary.compatible.match,summary.order.match,summary.transfer.match,
      calls.filter(c=>c.thinkingSeen).length,summary.tokens.reasoning??'n/a',sum('validIds')].join(' '));
  }
  return {tasks:tasks.map(({id,ref,role,source})=>({id,ref,role,source})),summaries};
}
async function main(){
  const arg=process.argv[2];
  assert([undefined,'--save','--partial'].includes(arg));
  console.log('model n keywords rawEvidence rawMatch evidence match order transfer reasoningBatches reasoningTokens uniqueIds');
  const out=await compare(arg==='--partial');
  if(arg==='--partial')return;
  const key='competition/reasoning-v2.5.2.json',bytes=JSON.stringify(out,null,2)+'\n';
  if(arg==='--save')fs.writeFileSync(key,bytes,{flag:'wx'});
  else assert.equal(hash(read(key)),hash(bytes));
}
if(require.main===module)main().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1;});
module.exports={compare};
