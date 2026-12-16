'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {data,dir,read,json,hash,boards,responses}=require('./round-270.cjs');
const consult=json(data+'consult-v2.7.0-first.json'),hold=json(data+'confirmation-v2.7.0-first.json');
assert.equal(hold.protocol,consult.protocol);
const initial=json(data+'blind-v2.7.0-first.json'),retest=json(data+'blind-v2.7.0-retest.json');
const preview=process.argv.includes('--preview');
const attempts=json(preview?'build/host/qa-270/attempts.json':data+'attempts-v2.7.0.json');
const mid=attempts?.first;
if(attempts)assert.equal(initial.seal,attempts.seal);
const links=meta=>'https://github.com/'+meta.org+'/'+meta.repo+'/blob/'+meta.commit+'/'+meta.schematic.split('/').map(encodeURIComponent).join('/');
function card(c){
  return {beginner:c.beginner,engineer:c.engineer,evidence:c.evidence,pass:c.pass,grounded:c.grounded};
}
function group(second){
  const cases=second?json(dir+'confirmation/boards.json'):boards(),table=second?hold:initial;
  const sets=second?consult.files:attempts.journal.filter(e=>e.received).map(e=>({file:responses+e.vendor+'-'+e.start+'.json',sha256:e.sha256,retry:e.retried}));
  const records=sets.map(({file,sha256,retry})=>{
    assert.equal(hash(read(file)),sha256);
    return {...json(file),retry};
  });
  const items=table.rows.map((r,i)=>{
    const {id,ref,model,parts,role,repo,sha256}=r;
    assert.equal(sha256,cases[i].sha256);
    const row=second?consult.result[i]:mid.rows[i],after=second?row:attempts.recovered.rows[i];
    assert.equal(row.id,'T'+String(id).padStart(2,'0'));
    const votes=(after.individual||[]).map(a=>{
      const response=records.find(x=>x.reportedModel===a.model&&x.items.some(it=>it.id===row.id));
      const answer=response?.items.find(it=>it.id===row.id);
      return {...a,answer,retry:response?.retry};
    });
    return {id,rowId:row.id,ref,model,parts,role,repo,sha256,url:links(cases[i]),local:card(r.now),old:card(r.before),newer:second?null:card(retest.rows[i].now),
      chip:r.chip,pass:row.assisted,changed:second?row.replaced:row.source!=='本机',checked:!!row.decision,decision:row.decision,
      recovery:votes.some(x=>x.retry)?after.decision:null,votes};
  });
  return {second,summary:second?consult.summary:mid.summary,previous:table.summary.previous,retest:second?null:retest.summary.matches,
    models:second?null:mid.perModel,items};
}
const output=JSON.stringify([group(true),group(false)]).replaceAll('<','\\u003c');
const html=read('scripts/review-270.html').replace('REVIEW_270_DATA',()=>output);
const file=preview?'build/host/qa-270/review-sample.html':'build/dist/v2.7.0/jianwei-review.html';
if(process.argv.includes('--check'))assert.equal(hash(html),hash(read(file)));
else fs.writeFileSync(file,html);
console.log(file,Buffer.byteLength(html));
