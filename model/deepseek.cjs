'use strict';
const {createHash}=require('node:crypto');

const {official,controls,prompt}=require('./deepseek-http.cjs');

const count=v=>Number.isSafeInteger(v)&&v>=0;
function counters(usage={}){
  const input=usage?.prompt_tokens,output=usage?.completion_tokens;
  const hit=usage?.prompt_cache_hit_tokens??usage?.prompt_tokens_details?.cached_tokens;
  const miss=usage?.prompt_cache_miss_tokens??(count(input)&&count(hit)?input-hit:undefined);
  const reasoning=usage?.completion_tokens_details?.reasoning_tokens;
  const paired=count(hit)&&count(miss)&&count(hit+miss)&&(input===undefined||input===hit+miss);
  return {
    input:count(input)?input:paired?hit+miss:null,
    output:count(output)?output:null,
    hit:paired?hit:null,miss:paired?miss:null,
    reasoning:count(reasoning)&&count(output)&&reasoning<=output?reasoning:null
  };
}

function localReply(value){
  // Reusing a checked result has no new API response, tokens or attempts.
  const {usage,responseId,responseCreated,systemFingerprint,attempts,...rest}=value;
  return {...rest,attempts:[],durationMs:0,localReuse:true};
}

function session(now=Date.now){
  const entries=new Map();
  const stats={requests:0,retries:0,reused:0,joined:0,truncated:0,
    input:0,output:0,hit:0,miss:0,reasoning:0,cacheReports:0,inputReports:0,outputReports:0,reasoningReports:0};
  function record(usage,attempt,reason){
    const v=counters(usage);
    stats.requests++;
    if(attempt>1)stats.retries++;
    if(reason==='length')stats.truncated++;
    for(const key of ['input','output','hit','miss','reasoning']){
      if(v[key]!==null)stats[key]+=v[key];
    }
    if(v.input!==null)stats.inputReports++;
    if(v.output!==null)stats.outputReports++;
    if(v.hit!==null)stats.cacheReports++;
    if(v.reasoning!==null)stats.reasoningReports++;
  }
  function summary(){
    const total=stats.hit+stats.miss;
    return {...stats,hitRate:total>0?Math.round(1000*stats.hit/total)/10:null};
  }
  // Single-connection, bounded, in-memory reuse. Include the full electrical
  // context and actual manual passages, not just the designator or URL.
  async function answer(cfg,context,question,materials,used,wantCardSummary,run){
    const key=createHash('sha256').update(JSON.stringify([cfg.profile,cfg.base,cfg.protocol,cfg.model,
      cfg.key,cfg.deepSeekMode,context,question,materials,used,wantCardSummary])).digest('hex');
    for(const [k,item] of entries)if(item.until<=now())entries.delete(k);
    const prior=entries.get(key);
    if(prior){
      stats.reused++;
      entries.delete(key);entries.set(key,prior);
      return localReply(prior.value);
    }
    const value=await run(record);
    if(value.answer?.trim() && !value.error && !value.warnings?.length && value.groundStatus==='linked' &&
        !value.manualFailures?.length && (!wantCardSummary || value.cardSummary) &&
        (!value.finishReason || value.finishReason==='stop')){
      if(entries.size>=24)entries.delete(entries.keys().next().value);
      entries.set(key,{until:now()+10*60*1000,value});
    }
    return value;
  }
  return {summary,answer,join(value){stats.joined++;return localReply(value);}};
}
module.exports={official,controls,prompt,counters,session};
