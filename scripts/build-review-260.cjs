// Self-contained offline view, sourced only from the three sealed reports.
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=name=>JSON.parse(fs.readFileSync('competition/'+name+'.json','utf8'));
const dev=read('bench-v2.6.0'),first=read('bench-v2.6.0-first'),blind=read('holdout-v2.6.0-first');
const impact=read('impact-v2.6.0');
assert.equal(impact.source,dev.source);
assert.equal(dev.baseline,blind.baseline);
assert.equal(first.source,blind.intermediate);
assert.equal(dev.protocol,first.protocol);
function compact({role,pass,grounded,pending,beginner,engineer,evidence,feature}){
  return {role,pass,grounded,pending,beginner,engineer,evidence,feature};
}
const data=[blind,dev].map((report,k)=>({
  summary:report.summary,
  rows:report.rows.map((q,i)=>{
    const intermediate=k===0?q.intermediate:first.rows[i].now;
    if(k)assert.equal(first.rows[i].sha256,q.sha256);
    assert.match(q.source,/^https:\/\/github\.com\/(adafruit|sparkfun)\//i);
    const paths=impact.reports.find(r=>r.sha256===q.sha256);
    assert.equal(paths.total.tested,q.parts);
    return {id:q.id,ref:q.ref,repo:q.repo,source:q.source,role:q.role,hash:q.sha256,parts:q.parts,paths,
      stable:q.permutations.filter(Boolean).length,versions:[q.base,intermediate,q.now].map(compact)};
  })
}));
const html=fs.readFileSync('scripts/review-260.html','utf8').replaceAll('\r\n','\n')
  .replace('/*REPORTS*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
const name='build/dist/v2.6.0/jianwei-review.html';
if(process.argv.includes('--check'))assert.equal(fs.readFileSync(name,'utf8').replaceAll('\r\n','\n'),html);
else fs.writeFileSync(name,html);
console.log(name,Buffer.byteLength(html),'bytes');
