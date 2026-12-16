'use strict';
// Independent holdout. Continue the same queue and replay every older score
// with its own snapshot. The new sample is never used for feature selection.
const fs=require('node:fs'),assert=require('node:assert/strict'),JSZip=require('jszip');
const {execFileSync}=require('node:child_process');
const prev=require('./round-270.cjs'),first=require('./confirm-281.cjs'),earlier=require('./blind-280.cjs');
const {read,json,hash,digest,canonical,write}=prev;
const {archivedModule}=require('./evaluate-history.cjs');
const {inspect}=require('./bench-260.cjs');
const {makeTasks}=require('./online-270.cjs');
const dir='examples/validation-282/',archive=dir+'src.zip',lock=dir+'frozen.sha256',protocol=dir+'protocol.sha256';
const local='competition/blind-v2.8.2-first.json',retest='competition/blind-v2.8.1-retest.json';
const meta=()=>json(dir+'boards.json');
const checksum=files=>files.map(f=>hash(f.endsWith('.zip')?fs.readFileSync(f):read(f))+'  '+f).join('\n')+'\n';
async function freeze(create=false,current=false){
  await first.seal();
  const files=fs.readdirSync('src').filter(n=>n.endsWith('.ts')).sort().map(n=>'src/'+n);
  if(create){
    assert(!fs.existsSync(dir+'boards.json')&&!fs.existsSync(dir+'labels.json'));
    const z=new JSZip();
    for(const path of files)z.file(path,read(path),{date:new Date('2026-01-01T00:00:00Z'),createFolders:false});
    write(archive,await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  }
  const content=checksum([archive,first.dir+'protocol.sha256',first.local,'scripts/new-282.py','scripts/holdout-282.cjs','scripts/recheck-282.cjs']);
  if(create)write(lock,content);
  assert.equal(hash(read(lock)),hash(content));
  if(create||current){
    const z=await JSZip.loadAsync(fs.readFileSync(archive),{checkCRC32:true});
    assert.deepEqual(Object.keys(z.files).sort(),files);
    for(const path of files)assert.equal(hash(read(path)),hash(await z.file(path).async('string')),path);
  }
  return hash(content);
}
function verifyDraw(){
  const pool=json(prev.dir+'pool.json'),log=json(dir+'draw.json'),batch=meta();
  const offset=[prev.dir,prev.dir+'confirmation/',earlier.dir,first.dir].reduce((s,d)=>s+json(d+'draw.json').length,0);
  assert.equal(batch.length,50);
  assert(log.every(x=>['selected','ineligible','duplicate'].includes(x)));assert.equal(log.at(-1),'selected');
  assert.deepEqual(pool.slice(offset,offset+log.length).filter((x,i)=>log[i]==='selected').map(([name])=>name),batch.map(m=>m.org+'/'+m.repo));
  const old=['order','transfer'].flatMap(k=>json('examples/validation-'+k+'/manifest.json').cases)
    .concat(...['boards','holdout'].map(k=>json('examples/validation-260/'+k+'.json')),prev.boards(),require('./confirm-270.cjs').meta(),earlier.meta(),first.meta());
  for(const k of ['repo','sha256']){
    const seen=new Set(old.map(r=>r[k].toLowerCase()));
    for(const row of batch){const value=row[k].toLowerCase();assert(!seen.has(value));seen.add(value);}
  }
}
function rules(){
  const vocab=earlier.terms(),key=json(dir+'labels.json');
  for(const t of [json(earlier.dir+'labels.json'),json(first.dir+'labels.json'),key])for(const [k,v] of Object.entries(t.terms||{})){
    assert(!vocab[k]&&typeof v==='string'&&v.length>=2&&!v.includes('.*'));vocab[k]=v;
  }
  assert.equal(key.targets.length,50);
  return key.targets.map(role=>{assert(vocab[role],role);return {role,rule:new RegExp(vocab[role],'i')};});
}
async function seal(create=false){
  await freeze(false,create);verifyDraw();rules();
  const text=checksum([lock,...['boards','draw','nonxml','labels'].map(n=>dir+n+'.json')]);
  if(create)write(protocol,text);
  assert.equal(hash(read(protocol)),hash(text));return hash(text);
}
async function engine(){
  const z=await JSZip.loadAsync(fs.readFileSync(archive),{checkCRC32:true});
  const deps=new Map();
  const api=await archivedModule(f=>z.file(f).async('string'),[
    "export {CircuitIndex} from './src/circuit';",
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan,eligible} from './src/board-plan';",
    "export {componentCard,netCard} from './src/reader';",
    "export {makeAnalysisContext} from './src/analysis';",
    "export {pathImpact} from './src/path-impact';",
    "export {groundedCardSummary} from './src/card-summary';",
    "export {observedPins,capabilities} from './src/chip-facts';",
    "export {decideChip,validChipSummary,reviewChip} from './src/cross-review';"
  ].join('\n'),deps);
  return {...api,sourceDigest:digest([...deps].sort())};
}
function raw(){
  const cases=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/new-282.py',...(process.argv.includes('--download')?['--download']:[])],
    {windowsHide:true,maxBuffer:134217728}));
  const batch=meta();assert.equal(cases.length,50);
  cases.forEach((b,i)=>assert.equal(b.source.sha256,batch[i].sha256));return cases;
}
function permute(api,ix,seed){
  const shuffle=values=>{
    const a=[...values];
    for(let k=a.length-1;k>0;k--){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const j=seed%(k+1);[a[k],a[j]]=[a[j],a[k]];
    }
    return a;
  };
  return new api.CircuitIndex(shuffle(ix.components.values()),shuffle(ix.nets.values()).map(n=>({...n,endpoints:shuffle(n.endpoints)})));
}
async function evaluate(protocol,create){
  const api=await engine(),previous=await first.engine(),old=await prev.loadApi('final');
  for(const fresh of [true,false]){
    const group=fresh?{meta,raw,rules}:first,boards=group.meta(),cases=group.raw(),key=group.rules();
    const tasks=makeTasks(api,cases,boards);
    const rows=tasks.map(({id,ix,p,ref},i)=>{
      const {role,rule}=key[i],{repo,sha256}=boards[i];
      const run=a=>inspect(a,a.parse(JSON.stringify(cases[i])),ref,rule);
      const baseline=run(old),before=run(previous),now=inspect(api,ix,ref,rule);
      const consistent=[1,2,3,4,5,6].map(seed=>inspect(api,permute(api,ix,seed),ref,rule).witness===now.witness);
      return {id,repo,sha256,ref,role,model:p.model,parts:ix.components.size,baseline:baseline.pass,before,now,chip:api.componentCard(ix,p).chip,consistent};
    });
    if(!fresh)assert.equal(digest(rows.map(r=>r.before)),digest(json(first.local).rows.map(r=>r.now)));
    const sum=f=>rows.reduce((n,r)=>n+Number(f(r)),0);
    const summary={total:rows.length,parts:sum(r=>r.parts),v270:sum(r=>r.baseline),previous:sum(r=>r.before.pass),offline:sum(r=>r.now.pass),
      recovered:sum(r=>r.now.pass&&!r.before.pass),lost:sum(r=>!r.now.pass&&r.before.pass),grounded:sum(r=>r.now.grounded>=2),
      consistent:sum(r=>r.consistent.filter(Boolean).length),permutations:rows.length*6,
      selected:sum(r=>r.now.active),candidateChanges:sum(r=>digest(r.before.candidates)!==digest(r.now.candidates))};
    const body=canonical({protocol,source:api.sourceDigest,baseline:previous.sourceDigest,summary,rows});
    const out=fresh?local:retest;
    if(create)write(out,body);
    assert.equal(hash(read(out)),hash(body));console.log(out,summary);
    assert.equal(summary.consistent,summary.permutations);assert.equal(summary.candidateChanges,0);assert.equal(summary.selected,0);
  }
}
module.exports={dir,meta,rules,seal,engine,local,retest,raw,verifyDraw};
if(require.main===module)(async()=>{
  const mode=process.argv[2];assert(['--freeze','--first','--check','--current'].includes(mode));
  if(mode==='--freeze'||mode==='--current')return console.log('Source checksum',await freeze(mode==='--freeze',true));
  await evaluate(await seal(mode==='--first'),mode==='--first');
})().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,430));process.exitCode=1;});
