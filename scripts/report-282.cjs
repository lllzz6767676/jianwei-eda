'use strict';
// Read-only regrading and offline export. No transport or API key is needed.
const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process');
const {hash,read,json,canonical,write}=require('./round-270.cjs');
const {rounds,plan,results}=require('./recheck-282.cjs');
const {inspect}=require('./bench-260.cjs');
const {choose}=require('./cross-280.cjs');
const {validate}=require('./score-270.cjs');
const sets=rounds.map(r=>r.group);
const normalize=s=>String(s||'').trim().toUpperCase();
const page='build/dist/v2.8.2/jianwei-review.html',checks='competition/audit-v2.8.2.json';
const compact=({pass,beginner,engineer,evidence})=>({pass,beginner,engineer,evidence});
const link=m=>'https://github.com/'+m.org+'/'+m.repo+'/blob/'+m.commit+'/'+m.schematic.split('/').map(encodeURIComponent).join('/');
async function known(){
  const api=await sets[0].engine(),seen=new Set();
  for(const [spec,script] of [['boards','unseen'],['holdout','holdout']]){
    const meta=json('examples/validation-260/'+spec+'.json');
    const data=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/'+script+'-260.py'],{windowsHide:true,maxBuffer:134217728}));
    for(const [i,b] of data.entries())seen.add(normalize(api.parse(JSON.stringify(b)).componentFor('',meta[i].ref).model));
  }
  for(const p of ['blind','confirmation']){
    for(const row of json('competition/'+p+'-v2.7.0-first.json').rows)seen.add(normalize(row.model));
  }
  return seen;
}
// Report raw citations even when the answer was rejected earlier for its wording.
// These diagnostics never feed inspect(), validate() or the choice of model.
function citePins(t,answer){
  return (answer?.pins||[]).map(({net,pin})=>{
    const entry=t.payload.contacts.find(([id])=>id===net);
    const actual=entry?t.ref+'.'+entry[1]+' 接 '+entry[3]+'，同网端点 '+entry[4]:'题目中无该编号';
    return {net,pin,match:!!entry&&entry[1]===pin,actual};
  });
}
function rejectCorruption(api,t,r){
  const answer=r.items.find(x=>x.id===t.id);
  if(!validate(api,t,r).summary)return 0;
  const reject=(pins,reason)=>{
    const bad=validate(api,t,{finish:'stop',items:[{...answer,pins}]});
    assert.equal(bad.error,reason,t.id+' '+r.model);
  };
  // Swap two real nets while keeping the same distinct pin and net counts.
  // This case must reach the pair check, not fail the cardinality check.
  const [one,...rest]=answer.pins;
  const other=rest.find(p=>p.net!==one.net&&p.pin!==one.pin);
  assert(other,t.id);
  const wrongPair='脚号与本机网络不匹配';
  reject(answer.pins.map(p=>p===one?{...p,net:other.net}:p===other?{...p,net:one.net}:p),wrongPair);
  reject([{pin:'PAD-NOT-IN-CIRCUIT',net:one.net},...rest],wrongPair);
  reject([one,one],'缺少两个独立引脚与网络');
  return 3;
}

const mode=process.argv[2],preview=mode==='--preview';
const dest='competition/supplement-v2.8.2/';
function verify(file,text){
  if(preview)return;
  if(mode==='--save'&&!fs.existsSync(file))write(file,text);
  assert.equal(hash(read(file)),hash(text),file);
}
function grade(api,t,rule,summary,evidence){
  if(!summary)return {pass:false,grounded:0,role:false};
  const {pass,grounded,role}=inspect({...api,componentCard(ix,p){
    const card=api.componentCard(ix,p);
    return p.id!==t.p.id?card:{...card,beginner:summary.beginner,engineer:summary.engineer,needsModelSummary:undefined,evidence};
  }},t.ix,t.ref,rule);
  return {pass,grounded,role};
}
async function group(k,seen){
  const run=rounds[k],b=run.group,meta=b.meta(),key=b.rules();
  const state=await plan(run);
  const {api,tasks,local:offline,jobs}=state;
  const original=run.prior&&json(run.prior);
  const retest=k<2?json(sets[k+1].retest):null;
  const release='2.8.'+k,prior=k?'2.8.'+(k-1):'2.7.0';
  const complete=jobs.every(j=>j.saved);
  if(!preview&&complete){
    assert.equal(hash(results(state)),hash(read(dest+run.name+'-supplement.json')));
  }
  const interruptions=fs.existsSync(dest+'interruptions.jsonl')?
    read(dest+'interruptions.jsonl').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)).filter(r=>r.file.startsWith(dest+run.name+'-')):[];
  for(const event of interruptions){
    assert(jobs.some(j=>j.file===event.file&&event.signature===j.signature));
  }
  if(!preview&&!complete){
    // Preserve the interrupted development run. A missing file in the final
    // holdout or an incomplete, unaccounted-for result must still fail closed.
    assert(original&&interruptions.some(e=>e.issue==='HTTP 402'));
    assert(!fs.existsSync(dest+run.name+'-supplement.json'));
    const files=jobs.map(j=>({file:j.file,sha256:j.saved?hash(read(j.saved)):null,signature:j.signature}));
    verify(dest+run.name+'-partial.json',canonical({protocol:offline.protocol,complete,files,interruptions}));
  }
  const usage={completedBatches:0,thinkingBatches:0,answers:0,recoveryBatches:0,interrupted:0,refused:0,total:0,reasoning:0};
  for(const rec of [...(original?.files||[]).map(x=>json(x.file)),...interruptions]){
    if(rec.issue==='interrupted'||rec.error==='interrupted')usage.interrupted++;
    else if(rec.issue||rec.error)usage.refused++;
  }
  const records=jobs.map(j=>{
    if(!j.record)return {model:j.model,finish:'missing',items:[]};
    const r=j.record;
    assert.equal(r.finish,'stop');
    assert.deepEqual(r.items.map(a=>a.id).sort(),j.batch.map(t=>t.id).sort(),j.saved);
    usage.completedBatches++;
    if(r.thinking)usage.thinkingBatches++;
    if(original&&j.file===j.saved)usage.recoveryBatches++;
    usage.answers+=r.items.length;
    usage.total+=r.usage?.total_tokens||0;usage.reasoning+=r.usage?.completion_tokens_details?.reasoning_tokens||0;
    return r;
  });
  const checks=[],items=offline.rows.map((r,i)=>{
    const {id:rowId,model,role,ref,repo,parts,sha256,chip}=r;
    const t=tasks[i],j=2*Math.floor(i/10);
    assert.equal(t.id,rowId);assert.equal(meta[i].sha256,sha256);
    const replies=[records[j],records[j+1]],choice=choose(api,t,replies);
    const name=normalize(model),fresh=!!name&&!seen.has(name);seen.add(name);
    const votes=choice.checked.map((v,h)=>{
      const file=replies[h],job=jobs[j+h];
      const answer=file.items.find(x=>x.id===r.id);
      const rejected=rejectCorruption(api,t,file);
      const retry=!!answer&&((!!original&&job.saved===job.file)||interruptions.some(row=>row.file===job.file));
      return {model:v.model,answer,retry,error:v.error,evidence:v.evidence,citations:citePins(t,answer),rejected,...grade(api,t,key[i].rule,v.summary,v.evidence)};
    });
    const changed=!!choice.summary;
    const pass=changed?grade(api,t,key[i].rule,choice.summary,choice.evidence).pass:r.now.pass;
    const final=changed?{...choice.summary,evidence:choice.evidence,pass}:compact(r.now);
    const rejected=votes.reduce((n,v)=>n+v.rejected,0);
    const paired=votes.every(v=>!!v.answer);
    const initial=original?original.rows[i].assisted:votes.some(v=>v.retry)?r.now.pass:pass;
    checks.push({id:r.id,repo,model,fresh,offline:r.now.pass,initial,assisted:paired?pass:null,paired,rejected,
      grades:votes.map(({model,answer,pass,role,grounded,retry,error,citations})=>({model,answered:!!answer,
        pass:answer?pass:null,role,grounded,retry,error,cited:citations.length,unmatched:citations.filter(c=>!c.match).length})),decision:choice.decision.status,source:choice.model||'本机'});
    return {id:i+1,rowId,ref,model,role,parts,repo,sha256,chip,fresh,paired,url:link(meta[i]),changed,decision:choice.decision,pass,initial,
      local:compact(r.now),old:compact(r.before),newer:retest?compact(retest.rows[i].now):null,final,votes};
  });
  const fresh=checks.filter(r=>r.fresh);
  const posthoc={distinctNew:fresh.length,offline:fresh.filter(r=>r.offline).length,assisted:complete?fresh.filter(r=>r.assisted).length:null};
  const n=fn=>checks.filter(fn).length;
  const summary={total:checks.length,complete,offline:n(r=>r.offline),assisted:complete?n(r=>r.assisted):null,initial:n(r=>r.initial),
    answered:[0,1].map(i=>n(r=>r.grades[i].answered)),pairedPass:n(r=>r.assisted),
    originalPairs:items.filter(r=>r.votes.every(v=>v.answer&&!v.retry)).length,paired:n(r=>r.paired),
    deepseek:n(r=>r.grades[0].pass),glm:n(r=>r.grades[1].pass),agree:n(r=>r.decision==='agree'),
    bothPass:n(r=>r.grades.every(v=>v.pass)),verified:n(r=>r.decision==='agree'&&r.grades.every(v=>v.pass)),
    changed:n(r=>r.source!=='本机'),
    rescued:n(r=>r.assisted&&!r.offline),lost:n(r=>r.paired&&!r.assisted&&r.offline)};
  if(original)assert.equal(summary.initial,original.summary.assisted);
  // Local fallback with no valid pair is not an online score.
  if(!summary.originalPairs)summary.initial=null;
  if(!preview&&complete)assert.equal(summary.assisted,json(dest+run.name+'-supplement.json').assisted);
  const refs=items.flatMap(r=>r.votes.flatMap(v=>v.citations));
  const citations={total:refs.length,unmatched:refs.filter(c=>!c.match).length,
    affected:items.filter(r=>r.votes.some(v=>v.citations.some(c=>!c.match))).length};
  const stats={release,prior,protocol:offline.protocol,organizations:{},usage,posthoc,summary,citations,
    rejected:checks.reduce((n,x)=>n+x.rejected,0),distinct:new Set(items.map(r=>normalize(r.model))).size};
  for(const r of meta)stats.organizations[r.org]=(stats.organizations[r.org]||0)+1;
  return {audit:{...stats,checks},page:{summary,previous:offline.summary.previous,stats,retest:retest?.summary.offline,items}};
}
async function main(){
  assert(['--preview','--check','--save'].includes(mode));
  const seen=await known(),reports=[];
  for(let i=0;i<sets.length;i++){
    const r=await group(i,seen);reports.push(r);
    const {checks:rows,...stats}=r.audit;
    console.log(JSON.stringify(stats));
  }
  const audit=canonical(reports.map(x=>x.audit));
  const data=JSON.stringify(reports.map(x=>x.page).reverse()).replaceAll('<','\\u003c');
  const html=read('scripts/review-282.html').replace('REVIEW_282_DATA',()=>data);
  if(preview){fs.writeFileSync('build/host/qa-282/review-sample.html',html);return;}
  // A later completion gets its own audit. Retain the earlier cut on disk.
  const restored=reports.every(r=>r.audit.summary.complete)&&fs.existsSync(dest+'281-partial.json');
  verify(restored?checks.replace('.json','-recovered.json'):checks,audit);
  if(mode==='--save'){
    fs.mkdirSync('build/dist/v2.8.2',{recursive:true});fs.writeFileSync(page,html);
  }
  assert.equal(hash(read(page)),hash(html));
}
main().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,470));process.exitCode=1;});
