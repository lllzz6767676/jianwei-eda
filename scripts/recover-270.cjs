'use strict';
// A transport retry only. Pin prompts and settings to the sealed public task.
// Keep the interrupted attempts, never resubmit a completion or a previous retry.
const fs=require('node:fs'),assert=require('node:assert/strict'),https=require('node:https');
const {read,hash,loadApi,check,boards,fetchCases,responses,canonical,write}=require('./round-270.cjs');
const {prompt,calls,makeTasks,verify,extract}=require('./online-270.cjs');
const {streamResult,vendors}=require('./check-reasoning.cjs');
const {config,infer,requestFor}=require('../model/providers.cjs');
async function retry(api,job,seal){
  const id=job.batch[0].id,vendor=job.vendor,model=vendors[vendor],file=job.file;
  const log=read('build/host/qa-270/online-first.log');
  assert(log.split('\n').includes('no completion '+vendor+' '+id+' transport'));
  const marker=responses+'interrupted-'+vendor+'-'+id+'.json';
  assert(!fs.existsSync(file)&&!fs.existsSync(marker),'already attempted');
  const system=read('scripts/online-270.cjs').match(/^const system='([^']+)';$/m)[1];
  const {query,signature}=prompt(api,job.batch);
  assert.equal(hash(JSON.stringify([system,query])),signature);
  const cfg=config({provider:'siliconflow',base:'https://api.siliconflow.cn/v1',protocol:'chat',model,siliconFlowMode:'deep',timeout:540000},
    {SILICONFLOW_API_KEY:process.env.SILICONFLOW_API_KEY});
  assert(cfg.key);cfg.timeout=1500000;
  const {messages,...options}=requestFor(cfg,system,query).body;
  options.stream=true;options.stream_options={include_usage:true};
  write(marker,canonical({seal,model,signature,first:id,ids:job.batch.map(t=>t.id),status:'transport interrupted; no complete response',retryLimit:1}));
  const start=Date.now();
  let thinking=false;
  async function transport(url,init){
    assert.equal(url,'https://api.siliconflow.cn/v1/chat/completions');
    const body=JSON.stringify({...options,messages});
    const res=await new Promise((resolve,reject)=>{
      const req=https.request(url,{method:'POST',headers:{...init.headers,'Content-Length':String(Buffer.byteLength(body))},signal:init.signal},resolve);
      req.on('error',reject);req.end(body);
    });
    if(res.statusCode!==200){res.resume();throw Error('HTTP '+res.statusCode);}
    const result=await streamResult({body:res},n=>console.log(vendor,id,'stream',n));
    thinking=result.thinking;
    return {ok:true,json:async()=>result.data};
  }
  console.log('retry',vendor,id);
  const reply=await infer(cfg,system,query,transport);
  const out=canonical({seal,model,reportedModel:reply.reportedModel,signature,answerSha256:hash(reply.text),options,
    finish:reply.finishReason,thinking,usage:reply.usage,durationMs:Date.now()-start,transportErrors:['interrupted initial stream'],items:extract(reply.text)});
  assert(!out.includes(cfg.key));write(file,out);
  const r=verify(api,job,seal);
  console.log(vendor,id,r.finish,r.thinking,r.items.length,r.usage?.total_tokens);
}
(async()=>{
  const [mode,...ids]=process.argv.slice(2);
  assert(mode==='--live'&&ids.length>0&&ids.length<=2&&new Set(ids).size===ids.length);
  const seal=check(),api=await loadApi('v270');
  const jobs=calls(makeTasks(api,fetchCases(),boards())).filter(job=>job.vendor==='qwen'&&ids.includes(job.batch[0].id));
  assert.equal(jobs.length,ids.length);
  const result=await Promise.allSettled(jobs.map(job=>retry(api,job,seal)));
  for(const [i,r] of result.entries())if(r.status==='rejected'){
    console.log('no completion',jobs[i].batch[0].id,r.reason.code||r.reason.name);
    process.exitCode=1;
  }
})().catch(e=>{console.error(e.code||e.name);process.exitCode=1;});
