'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const JSZip=require('jszip');
const {execFileSync}=require('node:child_process');
const {archivedModule}=require('./evaluate-history.cjs');
const {inspect}=require('./bench-260.cjs');
const dir='examples/validation-270/',data='competition/',responses=data+'cross-v2.7.0/';
const read=f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const json=f=>JSON.parse(read(f));
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const digest=x=>hash(JSON.stringify(x));
const archive=dir+'v270-src.zip',rawLock=dir+'inputs.sha256',protocol=dir+'protocol.sha256';
const old='examples/validation-260/';
const toHash=[...['boards.json','pool.json','draw.json','v260-src.zip','v270-src.zip'].map(f=>dir+f),
  ...['roles.json','holdout-roles.json','boards.json','holdout.json'].map(f=>old+f),
  ...['scripts/bench-260.cjs','scripts/unseen-260.py','scripts/field-boards.py','scripts/evaluate-history.cjs',
     'scripts/draw-270.py','scripts/unseen-270.py','scripts/round-270.cjs','scripts/online-270.cjs','scripts/check-reasoning.cjs',
     'model/providers.cjs','scripts/score-270.cjs']];
const write=(f,s)=>fs.writeFileSync(f,s,{flag:'wx'});
const canonical=d=>JSON.stringify(d,null,2)+'\n';
const checksum=files=>files.map(f=>hash(f.endsWith('.zip')?fs.readFileSync(f):read(f))+'  '+f).join('\n')+'\n';
const boards=()=>json(dir+'boards.json');
function verifyDraw(){
  const pool=json(dir+'pool.json'),log=json(dir+'draw.json'),meta=boards();
  const rank=([name])=>hash('jianwei-v270/'+name);
  for(let i=1;i<pool.length;i++)assert(rank(pool[i])>rank(pool[i-1]));
  assert.deepEqual(pool.slice(0,log.length).filter((p,i)=>log[i]==='selected').map(p=>p[0]),meta.map(m=>m.org+'/'+m.repo));
  assert.equal(meta.length,50);
  const previous=['order','transfer'].flatMap(k=>json('examples/validation-'+k+'/manifest.json').cases)
    .concat(json(old+'boards.json'),json(old+'holdout.json'));
  for(const key of ['repo','sha256']){
    const prior=new Set(previous.map(x=>x[key].toLowerCase()));
    for(const row of meta){
      const k=row[key].toLowerCase();
      assert(!prior.has(k));prior.add(k);
    }
  }
}
async function freeze() {
  verifyDraw();
  const zip=new JSZip();
  for(const name of fs.readdirSync('src').filter(s=>s.endsWith('.ts')).sort()){
    assert(/^[\w-]+\.ts$/.test(name));
    zip.file('src/'+name,read('src/'+name),{createFolders:false,date:new Date('2026-01-01T00:00:00Z')});
  }
  write(archive,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
  write(rawLock,checksum(toHash));
  console.log('Code and inputs sealed',hash(read(rawLock)));
}
function check(seal=false) {
  verifyDraw();
  assert.equal(hash(read(rawLock)),hash(checksum(toHash)),'Input or source changed');
  const text=checksum([rawLock,dir+'labels.json']);
  if(seal)write(protocol,text);
  assert.equal(hash(read(protocol)),hash(text));
  return hash(text);
}
async function loadApi(edition){
  const zip=edition==='current'?null:await JSZip.loadAsync(fs.readFileSync(dir+edition+'-src.zip'),{checkCRC32:true});
  const deps=new Map();
  const api=await archivedModule(f=>zip?zip.file(f).async('string'):read(f),[
    "export {CircuitIndex} from './src/circuit';",
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan,eligible} from './src/board-plan';",
    "export {componentCard,netCard} from './src/reader';",
    "export {makeAnalysisContext} from './src/analysis';",
    "export {pathImpact} from './src/path-impact';",
    "export {groundedCardSummary} from './src/card-summary';",
    edition==='v260'?'':"export {observedPins,capabilities} from './src/chip-facts'; export {decideChip,validChipSummary} from './src/cross-review';"
  ].join('\n'),deps);
  return {...api,sourceDigest:digest([...deps].sort())};
}
function fetchCases(){
  const raw=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/unseen-270.py',...(process.argv.includes('--download')?['--download']:[])],
    {windowsHide:true,maxBuffer:134217728}));
  const meta=boards();assert.equal(raw.length,50);
  for(const [i,b] of raw.entries())assert.equal(b.source.sha256,meta[i].sha256);
  return raw;
}
function rules(){
  const keys=json(dir+'labels.json'),prior={...json(old+'roles.json').terms,...json(old+'holdout-roles.json').terms};
  for (const k of Object.keys(keys.terms)) assert(!Object.hasOwn(prior,k),'Overwriting known term');
  const terms={...prior,...keys.terms};
  assert.equal(keys.targets.length,50);
  return keys.targets.map(role=>{assert(terms[role],role);return {role,rule:new RegExp(terms[role],'i')};});
}
function variants(api,ix,ref,rule,witness){
  const parts=[...ix.components.values()],nets=[...ix.nets.values()];
  return [1,2,3,4,5,6].map(seed=>{
    function flip(list){
      const a=list.slice();
      for(let n=a.length-1;n>0;n--){
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        const j=seed%(n+1);[a[n],a[j]]=[a[j],a[n]];
      }return a;
    }
    const other=new api.CircuitIndex(flip(parts),flip(nets).map(n=>({...n,endpoints:flip(n.endpoints)})));
    return inspect(api,other,ref,rule).witness===witness;
  });
}
async function local(first,current){
  assert(!(first&&current));const tasks=rules(),seal=check(first);
  const path=data+'blind-v2.7.0-first.json';
  if(first)assert(!fs.existsSync(path));
  const api=await loadApi(current?'current':'v270'),base=await loadApi('v260');
  const meta=boards(),raw=fetchCases();
  const rows=raw.map((b,i)=>{
    const {ref,repo,sha256}=meta[i],{role,rule}=tasks[i];
    const ix=api.parse(JSON.stringify(b)),part=ix.componentFor('',ref);
    const before=inspect(base,base.parse(JSON.stringify(b)),ref,rule),now=inspect(api,ix,ref,rule);
    const chip=api.componentCard(ix,part).chip;
    return {id:i+1,repo,sha256,ref,role,model:part.model,parts:ix.components.size,before,now,chip,
      permutations:variants(api,ix,ref,rule,now.witness)};
  });
  const sum=fn=>rows.reduce((n,x)=>n+Number(fn(x)),0);
  const summary={boards:rows.length,parts:sum(x=>x.parts),previous:sum(x=>x.before.pass),matches:sum(x=>x.now.pass),
    named:sum(x=>x.now.role),grounded:sum(x=>x.now.grounded>=2),pendingBefore:sum(x=>x.before.pending),pendingAfter:sum(x=>x.now.pending),
    consistent:sum(x=>x.permutations.filter(Boolean).length),permutations:sum(x=>x.permutations.length),
    changedCandidates:sum(x=>digest(x.before.candidates)!==digest(x.now.candidates)),selected:sum(x=>x.now.active)};
  const result={seal,baseline:base.sourceDigest,source:api.sourceDigest,summary,rows};
  if(first)write(path,canonical(result));
  else if(current)assert.equal(digest(result.rows),digest(json(path).rows),'current rows changed');
  else assert.equal(hash(canonical(result)),hash(read(path)));
  console.log(current?'current':'sealed',summary);
  assert.equal(summary.consistent,300);assert.equal(summary.changedCandidates,0);assert.equal(summary.selected,0);
}
module.exports={dir,data,read,json,write,hash,digest,canonical,boards,check,rules,loadApi,fetchCases,responses};
if(require.main===module)(async()=>{
  assert(['--freeze','--first','--current','--check'].includes(process.argv[2]));
  if(process.argv[2]==='--freeze')return freeze();
  return local(process.argv[2]==='--first',process.argv[2]==='--current');
})().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,400));process.exitCode=1;});
