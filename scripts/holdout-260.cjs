const fs=require('node:fs');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {engine,inspect}=require('./bench-260.cjs');
const dir='examples/validation-260/';
const read=p=>fs.readFileSync(p,'utf8').replaceAll('\r\n','\n');
const sha=s=>createHash('sha256').update(s).digest('hex');
const json=p=>JSON.parse(read(dir+p+'.json'));
const labels=json('holdout-roles'),terms={...json('roles').terms,...labels.terms};
const inputs=json('holdout'),first=json('boards');
const seal=[dir+'inputs.sha256',dir+'holdout.sha256',dir+'holdout-roles.json',dir+'roles.json',
  'scripts/bench-260.cjs','scripts/holdout-260.cjs','scripts/unseen-260.py','scripts/holdout-260.py','scripts/field-boards.py'];
const protocol=seal.map(f=>sha(read(f))+'  '+f).join('\n')+'\n';
const dest='competition/holdout-v2.6.0-first.json';
const lock=dir+'holdout-protocol.sha256';
const freeze=process.argv.includes('--freeze');
const current=process.argv.includes('--current');
async function main() {
  assert(!freeze||!current);
  if(freeze){
    assert(!fs.existsSync(dest));
    if(!fs.existsSync(lock))fs.writeFileSync(lock,protocol,{flag:'wx'});
  }
  assert.equal(read(lock),protocol);
  for(const name of ['inputs','holdout']) for(const row of read(dir+name+'.sha256').trim().split('\n')){
    const [hash,file]=row.split('  ');
    assert.equal(sha(file.endsWith('.zip')?fs.readFileSync(dir+file):read(dir+file)),hash);
  }
  assert.equal(labels.targets.length,50); assert.equal(inputs.length,50);
  const used=['order','transfer'].flatMap(k=>require('../examples/validation-'+k+'/manifest.json').cases).concat(first);
  for(const prop of ['repo','sha256']){
    const occupied=new Set(used.map(r=>r[prop]));
    for(const r of inputs){
      assert(!occupied.has(r[prop]));occupied.add(r[prop]);
    }
  }
  const raw=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/holdout-260.py',...(process.argv.includes('--download')?['--download']:[])],
    {windowsHide:true,maxBuffer:64*1024*1024}));
  assert.equal(raw.length,50);
  const a=await engine('v252'),b=await engine('v260-first'),c=await engine(current?'current':'v260-second');
  const rows=raw.map((data,k)=>{
    const {ref,repo,sha256}=inputs[k],role=labels.targets[k];
    assert.equal(data.source.sha256,sha256);assert(terms[role]);
    const rule=new RegExp(terms[role],'i');
    const run=api=>inspect(api,api.parse(JSON.stringify(data)),ref,rule);
    const base=run(a),intermediate=run(b),now=run(c);
    const ix=c.parse(JSON.stringify(data)),parts=[...ix.components.values()],nets=[...ix.nets.values()];
    const permutations=[];
    for(let seed of [1,2,3,4,5,6]){
      const flip=input=>{
        const copy=input.slice();
        for(let n=copy.length-1;n>0;n--){
          seed=(Math.imul(1664525,seed)+1013904223)>>>0;
          const k=seed%(n+1);[copy[n],copy[k]]=[copy[k],copy[n]];
        }
        return copy;
      };
      const other=new c.CircuitIndex(flip(parts),flip(nets).map(n=>({...n,endpoints:flip(n.endpoints)})));
      permutations.push(inspect(c,other,ref,rule).witness===now.witness);
    }
    return {id:k+1,repo,source:data.source.schematic,sha256,ref,role,parts:ix.components.size,base,intermediate,now,permutations};
  });
  const sum=f=>rows.reduce((s,r)=>s+Number(f(r)),0);
  const summary={boards:rows.length,parts:sum(x=>x.parts),previous:sum(x=>x.base.pass),intermediate:sum(x=>x.intermediate.pass),
    matches:sum(x=>x.now.pass),named:sum(x=>x.now.role),grounded:sum(x=>x.now.grounded>=2),pendingBefore:sum(x=>x.base.pending),
    pendingAfter:sum(x=>x.now.pending),consistent:sum(x=>x.permutations.filter(Boolean).length),permutations:sum(x=>x.permutations.length),
    changedCandidates:sum(x=>JSON.stringify(x.base.candidates)!==JSON.stringify(x.now.candidates)),selected:sum(x=>x.now.active)};
  const report={protocol:sha(protocol),baseline:a.sourceDigest,intermediate:b.sourceDigest,source:c.sourceDigest,summary,rows};
  const body=JSON.stringify(report,null,2)+'\n';
  if(freeze) fs.writeFileSync(dest,body,{flag:'wx'});
  else {
    if(current)assert.deepEqual(rows,JSON.parse(read(dest)).rows);
    else assert.equal(sha(body),sha(read(dest)));
  }
  console.log(dest,summary);
  assert.equal(summary.consistent,300);assert.equal(summary.changedCandidates,0);assert.equal(summary.selected,0);
}
main().catch(e=>{console.error((e.stack||e.message).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,460));process.exitCode=1});
