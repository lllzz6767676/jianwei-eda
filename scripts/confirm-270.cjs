'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'), JSZip=require('jszip');
const {dir,data,read,json,write,hash,digest,canonical,loadApi,fetchCases,boards,check,rules}=require('./round-270.cjs');
const {inspect}=require('./bench-260.cjs');
const {makeTasks}=require('./online-270.cjs');
const root=dir+'confirmation/',archive=dir+'final-src.zip',lock=root+'inputs.sha256',key=root+'protocol.sha256';
const path=data+'confirmation-v2.7.0-first.json',after=data+'blind-v2.7.0-retest.json';
const meta=()=>json(root+'boards.json');
function publicInputs(){
  const pool=json(dir+'pool.json'),offset=json(dir+'draw.json').length,log=json(root+'draw.json');
  const batch=meta();
  assert.equal(batch.length,50);
  assert.deepEqual(pool.slice(offset,offset+log.length).filter((entry,k)=>log[k]==='selected').map(([n])=>n),batch.map(r=>r.org+'/'+r.repo));
  const prior=['order','transfer'].flatMap(k=>json('examples/validation-'+k+'/manifest.json').cases)
    .concat(...['boards','holdout'].map(k=>json('examples/validation-260/'+k+'.json')),boards());
  for(const field of ['repo','sha256']){
    const unique=new Set(prior.map(r=>r[field].toLowerCase()));
    for(const row of batch){assert(!unique.has(row[field].toLowerCase()));unique.add(row[field].toLowerCase());}
  }
  return batch;
}
function checksum(list){return list.map(f=>hash(f.endsWith('.zip')?fs.readFileSync(f):read(f))+'  '+f).join('\n')+'\n';}
async function seal(freeze=false,first=false){
  check();publicInputs();
  if(freeze){
    const z=new JSZip();
    for (const s of fs.readdirSync('src').filter(s=>s.endsWith('.ts')).sort()){
      assert(/^[\w-]+\.ts$/.test(s));
      z.file('src/'+s,read('src/'+s),{date:new Date('2026-01-01T00:00:00Z'),createFolders:false});
    }
    write(archive,await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  }
  const manifest=checksum([dir+'protocol.sha256',root+'boards.json',root+'draw.json',archive,'scripts/chip-library.py',
    'scripts/confirmation-270.py','scripts/confirm-270.cjs','scripts/consult-270.cjs']);
  if(freeze){write(lock,manifest);console.log(hash(manifest));return;}
  assert.equal(hash(read(lock)),hash(manifest));
  const full=checksum([lock,root+'labels.json']);
  if(first)write(key,full);
  assert.equal(hash(read(key)),hash(full));return hash(full);
}
function raw(){
  const batch=publicInputs();
  const cases=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/confirmation-270.py',...(process.argv.includes('--download')?['--download']:[])],
    {windowsHide:true,maxBuffer:134217728}));
  assert.equal(cases.length,50);
  cases.forEach((b,i)=>assert.equal(b.source.sha256,batch[i].sha256));
  return cases;
}
function labels(){
  const keys=json(root+'labels.json'),prior={...json('examples/validation-260/roles.json').terms,...json('examples/validation-260/holdout-roles.json').terms,...json(dir+'labels.json').terms};
  for(const k in keys.terms)assert(!Object.hasOwn(prior,k));
  const terms={...prior,...keys.terms};
  assert.equal(keys.targets.length,50);
  return keys.targets.map(role=>{assert(terms[role],role);return {role,rule:new RegExp(terms[role],'i')};});
}
// Routing never sees expected roles, past scores, difficulty or any model's answer.
function needsConsult(api,t){
  const card=api.componentCard(t.ix,t.p);
  return !!card.needsModelSummary||!card.chip||card.chip.basis==='引脚组合推测';
}
function permute(api,ix,ref,rule,witness){
  return [1,2,3,4,5,6].map(seed=>{
    function shuffle(list){
      const copy=[...list];
      for(let i=copy.length-1;i>0;i--){
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        const k=seed%(i+1);[copy[i],copy[k]]=[copy[k],copy[i]];
      }
      return copy;
    }
    const trial=new api.CircuitIndex(shuffle(ix.components.values()),shuffle(ix.nets.values()).map(n=>({...n,endpoints:shuffle(n.endpoints)})));
    return inspect(api,trial,ref,rule).witness===witness;
  });
}
async function run(first,current){
  const protocol=await seal(false,first);
  const api=await loadApi(current?'current':'final'),previous=await loadApi('v260'),mid=await loadApi('v270');
  for(const confirmed of [true,false]){
    const cases=confirmed?raw():fetchCases(),metaFor=confirmed?meta():boards(),terms=confirmed?labels():rules();
    const tasks=makeTasks(api,cases,metaFor);
    const rows=tasks.map((t,i)=>{
      const {ref,ix,p}=t,{role,rule}=terms[i],{repo,sha256}=metaFor[i];
      const inspectOld=a=>inspect(a,a.parse(JSON.stringify(cases[i])),ref,rule);
      const before=inspectOld(previous),intermediate=inspectOld(mid),now=inspect(api,ix,ref,rule);
      const card=api.componentCard(ix,p);
      return {id:i+1,repo,sha256,ref,role,model:p.model,parts:ix.components.size,before,intermediate,now,chip:card.chip,
        consult:needsConsult(api,t),permutations:permute(api,ix,ref,rule,now.witness)};
    });
    if(!confirmed)assert.deepEqual(rows.map(x=>x.intermediate),json(data+'blind-v2.7.0-first.json').rows.map(x=>x.now));
    const sum=fn=>rows.reduce((v,x)=>v+Number(fn(x)),0);
    const summary={boards:rows.length,parts:sum(x=>x.parts),previous:sum(x=>x.before.pass),intermediate:sum(x=>x.intermediate.pass),
      matches:sum(x=>x.now.pass),named:sum(x=>x.now.role),grounded:sum(x=>x.now.grounded>=2),
      pendingBefore:sum(x=>x.before.pending),pendingAfter:sum(x=>x.now.pending),toConsult:sum(x=>x.consult),
      consistent:sum(x=>x.permutations.filter(Boolean).length),permutations:sum(x=>x.permutations.length),
      changedCandidates:sum(x=>digest(x.before.candidates)!==digest(x.now.candidates)),selected:sum(x=>x.now.active)};
    const file=confirmed?path:after,body=canonical({protocol,baseline:previous.sourceDigest,mid:mid.sourceDigest,source:api.sourceDigest,summary,rows});
    if(first)write(file,body);
    else if(current)assert.equal(digest(rows),digest(json(file).rows),'current v2.7 results changed');
    else assert.equal(hash(body),hash(read(file)));
    console.log(file,summary);
    assert.equal(summary.selected,0);assert.equal(summary.consistent,300);assert.equal(summary.changedCandidates,0);
  }
}
module.exports={seal,raw,meta,labels,needsConsult,path};
if(require.main===module)(async()=>{
  const mode=process.argv[2];assert(['--freeze','--first','--check','--current'].includes(mode));
  if(mode==='--freeze')return seal(true);
  return run(mode==='--first',mode==='--current');
})().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,480));process.exitCode=1;});
