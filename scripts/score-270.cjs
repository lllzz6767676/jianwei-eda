'use strict';
// Do not use the answer key in validation, choice of model or fallback.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {data,read,check,boards,rules,write,json,canonical,fetchCases,loadApi,hash,digest}=require('./round-270.cjs');
const {models,makeTasks,calls,verify}=require('./online-270.cjs');
const {inspect}=require('./bench-260.cjs');

function validate(api,t,reply){
  const hits=reply.items.filter(x=>x.id===t.id);
  if(hits.length!==1||reply.finish!=='stop')return {error:'缺答、重复题号或输出被截断'};
  const answer=hits[0];
  if(!api.capabilities.includes(answer.capability)||!answer.beginner.includes(answer.capability)||!answer.engineer.includes(answer.capability))
    return {error:'类别不明确或两段说明不一致'};
  if(!Array.isArray(answer.pins)||new Set(answer.pins.map(p=>p.net)).size<2||
    new Set(answer.pins.map(p=>p.pin)).size<2)return {error:'缺少两个独立引脚与网络'};
  const evidence=[];
  for(const row of answer.pins){
    const found=t.payload.contacts.find(([id,pin])=>row.net===id&&row.pin===pin);
    if(!found)return {error:'脚号与本机网络不匹配'};
    const [id,pin,label,name,peer]=found;
    evidence.push(t.ref+'.'+pin+' 接 '+name+'，同网端点 '+peer+'。');
  }
  const ctx={scope:'component',target:t.ref,components:[t.ref+' '+t.p.model],traces:[],anchors:[],
    nets:t.payload.contacts.map(([id,pin,label,name,peer])=>({id,line:name+' = '+t.ref+'.'+pin+', '+peer}))};
  // The two evidence lines are rendered only for exact pairs chosen by the
  // model. Nothing is appended to the two text fields for keyword grading.
  const check=api.groundedCardSummary({...answer,engineer:answer.engineer+'。'+evidence.join('')},ctx,answer.pins.map(p=>p.net));
  if (!check)return {error:'文本或接线复核未通过'};
  const summary={...check,engineer:answer.engineer};
  if(!api.validChipSummary(summary))
    return {error:'存在否定或不确定判断'};
  return {summary,evidence};
}

function select(api,t,replies){
  const card=api.componentCard(t.ix,t.p);
  const checked=replies.map(r=>({model:r.reportedModel,...validate(api,t,r)}));
  const decision=api.decideChip(checked,card.chip?.title);
  const winner=decision.status==='agree'?checked.find(r=>decision.members.includes(r.model)):undefined;
  // Keep a complete on-device explanation as in the interactive reader.
  const source=winner&&card.needsModelSummary?winner.model:'本机';
  return {checked,decision,winner,source};
}
async function main(){
  const seal=check(),api=await loadApi('v270'),local=json(data+'blind-v2.7.0-first.json');
  assert.equal(local.seal,seal);assert.equal(local.source,api.sourceDigest);
  const tasks=makeTasks(api,fetchCases(),boards()),jobs=calls(tasks);
  const records=jobs.map(job=>({job,result:verify(api,job,seal)}));
  const choices=tasks.map(t=>{
    const group=records.filter(r=>r.job.batch.includes(t));
    assert.deepEqual(group.map(r=>r.job.vendor),models);
    return select(api,t,group.map(r=>r.result));
  });
  const labels=rules();
  const rows=tasks.map((t,i)=>{
    const {role,rule}=labels[i],{checked,decision,winner,source}=choices[i];
    const grade=r=>{
      if(!r.summary)return {model:r.model,pass:false,error:r.error};
      const proxy={...api,componentCard(ix,p){
        const c=api.componentCard(ix,p);
        if(p.id!==t.p.id)return c;
        return {...c,beginner:r.summary.beginner,engineer:r.summary.engineer,evidence:r.evidence,needsModelSummary:undefined};
      }};
      const {pass,grounded,role:keyword}=inspect(proxy,t.ix,t.ref,rule);
      return {model:r.model,pass,keyword,grounded,capability:r.summary.capability,evidence:r.evidence};
    };
    const individual=checked.map(grade);
    const verified=!!winner&&decision.members.filter(m=>individual.some(r=>r.model===m&&r.pass)).length>=2;
    const before=local.rows[i].now.pass;
    return {id:t.id,ref:t.ref,role,model:t.p.model,before,decision,individual,verified,source,
      assisted:source==='本机'?before:individual.find(r=>r.model===source).pass};
  });
  const sum=f=>rows.reduce((n,r)=>n+Number(f(r)),0);
  const perModel=models.map((vendor,i)=>{
    const group=records.filter(r=>r.job.vendor===vendor);
    const tokens=key=>group.reduce((n,r)=>n+(r.result.usage?.[key]??0),0);
    return {vendor,model:group[0].result.reportedModel,calls:group.length,
      answered:group.reduce((n,r)=>n+r.result.items.length,0),thinking:group.filter(r=>r.result.thinking).length,
      prompt:tokens('prompt_tokens'),completion:tokens('completion_tokens'),tokens:tokens('total_tokens'),
      reasoning:group.reduce((n,r)=>n+(r.result.usage?.completion_tokens_details?.reasoning_tokens??0),0),
      valid:sum(r=>!r.individual[i].error),matches:sum(r=>r.individual[i].pass)};
  });
  const summary={total:rows.length,local:sum(r=>r.before),...Object.fromEntries(['agree','insufficient','disagree','conflict'].map(k=>[k,sum(r=>r.decision.status===k)])),
    verified:sum(r=>r.verified),assisted:sum(r=>r.assisted),replaced:sum(r=>r.source!=='本机'),rescued:sum(r=>r.assisted&&!r.before),lost:sum(r=>!r.assisted&&r.before)};
  const hashes=records.map(r=>[r.job.file,hash(read(r.job.file))]);
  const body=canonical({seal,hashes,perModel,summary,rows});
  const path=data+'cross-v2.7.0-first.json';
  if(process.argv.includes('--record'))write(path,body);
  else assert.equal(hash(body),hash(read(path)));
  console.log(perModel,summary);
}
module.exports={validate,select};
if(require.main===module)main().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,360));process.exitCode=1;});
