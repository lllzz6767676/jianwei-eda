'use strict';
// Freeze executable sources, selection order, scorer, transport and review
// policy before continuing the public draw. Do not use the labels at run time.
const fs=require('node:fs'),assert=require('node:assert/strict'),JSZip=require('jszip');
const {execFileSync}=require('node:child_process');
const prev=require('./round-270.cjs'),last=require('./confirm-270.cjs');
const {read,json,hash,digest,canonical,write}=prev;
const {archivedModule}=require('./evaluate-history.cjs');
const {inspect}=require('./bench-260.cjs');
const {makeTasks}=require('./online-270.cjs');
const dir='examples/validation-280/',archive=dir+'src.zip',lock=dir+'frozen.sha256',protocol=dir+'protocol.sha256';
const local='competition/blind-v2.8.0-first.json',meta=()=>json(dir+'boards.json');
const labelsFiles=['examples/validation-260/roles.json','examples/validation-260/holdout-roles.json',
  prev.dir+'labels.json',prev.dir+'confirmation/labels.json',dir+'extra-roles.json'];
const terms=()=>{
  const merged=Object.create(null);
  for(const f of labelsFiles){
    const t=json(f);
    for(const [k,v] of Object.entries(t.terms||t)){
      assert(!merged[k],k);new RegExp(v,'i');merged[k]=v;
    }
  }
  return merged;
};
const checksum=files=>files.map(f=>hash(f.endsWith('.zip')?fs.readFileSync(f):read(f))+'  '+f).join('\n')+'\n';
const sources=()=>fs.readdirSync('src').filter(s=>s.endsWith('.ts')).sort().map(s=>'src/'+s);
async function frozen(first=false,liveSource=false){
  await last.seal();
  terms();
  if(first){
    assert(!fs.existsSync(dir+'boards.json')&&!fs.existsSync(dir+'labels.json'));
    const zip=new JSZip();
    for(const file of sources())zip.file(file,read(file),{date:new Date('2026-01-01T00:00:00Z'),createFolders:false});
    write(archive,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  }
  const list=checksum([archive,prev.dir+'confirmation/protocol.sha256',...labelsFiles,'scripts/new-280.py',
    'scripts/blind-280.cjs','scripts/cross-280.cjs','scripts/evaluate-history.cjs','scripts/bench-260.cjs',
    'scripts/check-reasoning.cjs','scripts/online-270.cjs','scripts/score-270.cjs','model/providers.cjs',
    'examples/validation-order/manifest.json','examples/validation-transfer/manifest.json']);
  if(first)write(lock,list);
  assert.equal(hash(read(lock)),hash(list),'The frozen rules have changed');
  if(liveSource){
    const zip=await JSZip.loadAsync(fs.readFileSync(archive),{checkCRC32:true});
    assert.deepEqual(Object.keys(zip.files).sort(),sources());
    for(const f of sources())assert.equal(hash(await zip.file(f).async('string')),hash(read(f)),f);
  }
  return hash(list);
}
function prior(){
  return ['order','transfer'].flatMap(k=>json('examples/validation-'+k+'/manifest.json').cases)
    .concat(...['boards','holdout'].map(k=>json('examples/validation-260/'+k+'.json')),prev.boards(),last.meta());
}
function verifyDraw(){
  const drawn=meta(),log=json(dir+'draw.json'),pool=json(prev.dir+'pool.json');
  const offset=json(prev.dir+'draw.json').length+json(prev.dir+'confirmation/draw.json').length;
  assert(log.every(v=>['ineligible','duplicate','selected'].includes(v)));
  assert.equal(drawn.length,50);assert.equal(log.at(-1),'selected');
  assert.deepEqual(pool.slice(offset,offset+log.length).filter((n,i)=>log[i]==='selected').map(([name])=>name),drawn.map(m=>m.org+'/'+m.repo));
  for(const field of ['repo','sha256']){
    const seen=new Set(prior().map(x=>x[field].toLowerCase()));
    for(const row of drawn){const k=row[field].toLowerCase();assert(!seen.has(k));seen.add(k);}
  }
}
function rules(){
  const labels=json(dir+'labels.json'),vocab=terms();
  assert.equal(labels.targets.length,50);
  for(const [k,rule] of Object.entries(labels.terms||{})){
    assert(!vocab[k]&&typeof rule==='string'&&rule.length>=2&&!rule.includes('.*'));vocab[k]=rule;
  }
  return labels.targets.map(role=>{assert(vocab[role],role);return {role,rule:new RegExp(vocab[role],'i')};});
}
async function seal(first=false){
  await frozen(false,first);verifyDraw();rules();
  const lines=checksum([lock,dir+'boards.json',dir+'draw.json',dir+'labels.json']);
  if(first)write(protocol,lines);
  assert.equal(hash(lines),hash(read(protocol)));
  return hash(lines);
}
function raw(){
  const args=['-B','scripts/new-280.py'];
  if(process.argv.includes('--download'))args.push('--download');
  const cases=JSON.parse(execFileSync(process.env.PYTHON||'python',args,{windowsHide:true,maxBuffer:134217728}));
  const batch=meta();assert.equal(cases.length,batch.length);
  cases.forEach((b,i)=>assert.equal(b.source.sha256,batch[i].sha256));
  return cases;
}
async function engine(){
  const zip=await JSZip.loadAsync(fs.readFileSync(archive),{checkCRC32:true});
  const deps=new Map(),api=await archivedModule(f=>zip.file(f).async('string'),[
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
function reorder(api,ix,seed){
  function flip(values){
    const pool=[...values];
    for(let i=pool.length-1;i>0;i--){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const j=seed%(i+1);[pool[i],pool[j]]=[pool[j],pool[i]];
    }
    return pool;
  }
  return new api.CircuitIndex(flip(ix.components.values()),flip(ix.nets.values()).map(n=>({...n,endpoints:flip(n.endpoints)})));
}
async function evaluate(protocol,first){
  const old=await prev.loadApi('final'),api=await engine(),batch=meta(),cases=raw();
  const tasks=makeTasks(api,cases,batch),key=rules();
  const rows=tasks.map(({id,p,ix,ref},i)=>{
    const {rule,role}=key[i],{sha256,repo}=batch[i];
    const before=inspect(old,old.parse(JSON.stringify(cases[i])),ref,rule),now=inspect(api,ix,ref,rule);
    const card=api.componentCard(ix,p);
    const consistent=[1,2,3,4,5,6].map(seed=>inspect(api,reorder(api,ix,seed),ref,rule).witness===now.witness);
    return {id,repo,sha256,ref,role,model:p.model,parts:ix.components.size,before,now,chip:card.chip,consistent};
  });
  const sum=f=>rows.reduce((a,r)=>a+Number(f(r)),0);
  const summary={total:rows.length,parts:sum(r=>r.parts),previous:sum(r=>r.before.pass),offline:sum(r=>r.now.pass),
    recovered:sum(r=>r.now.pass&&!r.before.pass),lost:sum(r=>!r.now.pass&&r.before.pass),
    grounded:sum(r=>r.now.grounded>=2),consistent:sum(r=>r.consistent.filter(Boolean).length),permutations:rows.length*6,
    candidateChanges:sum(r=>digest(r.before.candidates)!==digest(r.now.candidates)),selected:sum(r=>r.now.active)};
  const body=canonical({protocol,baseline:old.sourceDigest,source:api.sourceDigest,summary,rows});
  if(first)write(local,body);
  assert.equal(hash(read(local)),hash(body));
  console.log(summary);
  assert.equal(summary.consistent,summary.permutations);assert.equal(summary.candidateChanges,0);assert.equal(summary.selected,0);
}
module.exports={dir,local,seal,frozen,raw,meta,rules,engine,terms,verifyDraw};
if(require.main===module)(async()=>{
  const mode=process.argv[2];assert(['--freeze','--first','--check','--current'].includes(mode));
  if(mode==='--freeze'||mode==='--current')return console.log('Sources',await frozen(mode==='--freeze',true));
  await evaluate(await seal(mode==='--first'),mode==='--first');
})().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,440));process.exitCode=1;});
