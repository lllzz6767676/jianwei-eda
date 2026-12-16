// First run and development reruns have separate destinations. All inputs are public.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const JSZip=require('jszip');
const {archivedModule}=require('./evaluate-history.cjs');
const {load}=require('./check-transfer.cjs');
const folder='examples/validation-260/';
const read=f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const sha=s=>createHash('sha256').update(s).digest('hex');
const digest=x=>sha(JSON.stringify(x));
const labels=JSON.parse(read(folder+'roles.json'));
const boards=JSON.parse(read(folder+'boards.json'));
const mode=process.argv[2]??'check';
const key='competition/bench-v2.6.0';
const decode=path=>path.endsWith('.zip')?fs.readFileSync(path):read(path);
const seal=['scripts/bench-260.cjs','scripts/unseen-260.py','scripts/field-boards.py',folder+'roles.json',folder+'inputs.sha256'];
const protocol=()=>seal.map(f=>sha(read(f))+'  '+f).join('\n')+'\n';
async function engine(version) {
  const archive=version==='current'?null:await JSZip.loadAsync(fs.readFileSync(folder+version+'-src.zip'),{checkCRC32:true});
  const deps=new Map();
  const api=await archivedModule(file=>archive?archive.file(file).async('string'):read(file),[
    "export {CircuitIndex} from './src/circuit';",
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan,eligible} from './src/board-plan';",
    "export {componentCard,netCard} from './src/reader';",
    "export {makeAnalysisContext} from './src/analysis';",
    version==='v252'?'':"export {pathImpact} from './src/path-impact';"
  ].join('\n'),deps);
  return {...api,sourceDigest:digest([...deps].sort())};
}

function inspect(api,ix,ref,pattern) {
  const focus=ix.componentFor('',ref),plan=new api.BoardPlan(ix);
  const cards=[...ix.components.values()].map(p=>api.componentCard(ix,p));
  const card=api.componentCard(ix,focus);
  // Both reading modes must name the function. At least two distinct nets
  // must have a target pin and the original net together on an evidence line.
  const has=(line,key)=>{
    let at=-1;
    while ((at=line.indexOf(key,at+1))!==-1) if (!/[\w$]/.test(line[at-1]??'')&&!/[\w$]/.test(line[at+key.length]??'')) return true;
    return false;
  };
  const grounded=ix.netsFor(focus.id).filter(net=>net.endpoints.some(p=>p.componentId!==focus.id&&
    ix.components.has(p.componentId)&&!ix.components.get(p.componentId).excluded)&&net.endpoints.some(p=>p.componentId===focus.id&&
    card.evidence.some(line=>has(line,net.name||net.id)&&has(line,ref+'.'+p.pin))));
  const role=pattern.test(card.beginner)&&pattern.test(card.engineer);
  const pass=!!(role&&grounded.length>=2&&!card.needsModelSummary);
  const candidates=plan.features.filter(api.eligible).map(f=>f.refs).sort();
  const active=plan.selected().length;
  const impact=api.pathImpact?.(ix,new Set([focus.id]));
  const witness=digest([cards,[...ix.nets.values()].map(n=>api.netCard(ix,n)),candidates,active,
    api.makeAnalysisContext(ix,'component',focus.id,{followConnectedDevices:true}),impact]);
  return {pass,role,grounded:grounded.length,pending:cards.filter(c=>c.needsModelSummary).length,feature:card.assembly.feature,
    candidates,active,witness,beginner:card.beginner,engineer:card.engineer,evidence:card.evidence};
}
function* permute(api,ix,raw) {
  const parts=[...ix.components.values()],nets=[...ix.nets.values()];
  yield api.parse(JSON.stringify({...raw,components:Object.fromEntries(Object.entries(raw.components).reverse())}));
  const flip=structuredClone(raw);
  for(const part of Object.values(flip.components))part.pinInfoMap=Object.values(part.pinInfoMap).reverse();
  yield api.parse(JSON.stringify(flip));
  yield new api.CircuitIndex(parts,nets.slice().reverse());
  yield new api.CircuitIndex(parts,nets.map(n=>({...n,endpoints:n.endpoints.slice().reverse()})));
  for(let seed of [17,8675309]) {
    function shuffle(arr) {
      const items=arr.slice();
      for(let end=arr.length-1;end>0;end--){
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        const at=seed%(end+1);
        [items[at],items[end]]=[items[end],items[at]];
      }
      return items;
    }
    yield new api.CircuitIndex(shuffle(parts),shuffle(nets).map(n=>({...n,endpoints:shuffle(n.endpoints)})));
  }
}
function knownBoards(api,old) {
  const cases=['order','transfer'].flatMap(load);
  let total=0,before=0,after=0,stable=0;
  const changes=[];
  for(const raw of cases){
    function evaluate(a){
      const ix=a.parse(JSON.stringify(raw)),plan=new a.BoardPlan(ix);
      const unresolved=[...ix.components.values()].filter(p=>a.componentCard(ix,p).needsModelSummary).map(p=>p.ref);
      return {parts:ix.components.size,pending:unresolved,candidates:plan.features.filter(a.eligible).map(f=>f.refs).sort(),selected:plan.selected().length};
    }
    const base=evaluate(old),now=evaluate(api);
    total+=now.parts;before+=base.pending.length;after+=now.pending.length;
    if(digest(base.candidates)===digest(now.candidates)&&now.selected===0)stable++;
    changes.push({name:raw.source.name,base,now});
  }
  return {total,before,after,stable,changes};
}
async function main(){
  assert(['freeze','first','record','check'].includes(mode));
  const first=['freeze','first'].includes(mode),save=['freeze','record'].includes(mode);
  const dest=key+(first?'-first':'')+'.json';
  assert.equal(boards.length,50);assert.equal(labels.targets.length,50);
  assert.equal(new Set(boards.map(s=>s.sha256)).size,50);
  assert.equal(new Set(boards.map(s=>s.repo)).size,50);
  const seen=new Set(['order','transfer'].flatMap(k=>require('../examples/validation-'+k+'/manifest.json').cases.map(s=>s.sha256)));
  assert(!boards.some(x=>seen.has(x.sha256)));
  for(const row of read(folder+'inputs.sha256').trim().split('\n')){
    const [hash,f]=row.split('  ');assert.equal(sha(decode(folder+f)),hash,f);
  }
  const lock=folder+'protocol.sha256';
  if(mode==='freeze'&&!fs.existsSync(lock))fs.writeFileSync(lock,protocol(),{flag:'wx'});
  assert.equal(read(lock),protocol(),'Protocol changed');
  if(save)assert(!fs.existsSync(dest),'Already recorded '+dest);
  const data=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/unseen-260.py',...(process.argv.includes('--download')?['--download']:[])],
    {windowsHide:true,maxBuffer:64*1024*1024}));
  assert.equal(data.length,boards.length);
  const old=await engine('v252'),api=await engine(first?'v260-first':'current');
  const rows=[];
  for(const [n,raw] of data.entries()){
    const {sha256,repo,ref}=boards[n],role=labels.targets[n];
    assert.equal(raw.source.sha256,sha256);
    const pattern=new RegExp(labels.terms[role],'i');
    assert(labels.terms[role]);
    const i=api.parse(JSON.stringify(raw));
    const base=inspect(old,old.parse(JSON.stringify(raw)),ref,pattern);
    const now=inspect(api,i,ref,pattern);
    const permutations=[...permute(api,i,raw)].map(other=>inspect(api,other,ref,pattern).witness===now.witness);
    rows.push({id:n+1,repo,source:raw.source.schematic,sha256,ref,role,parts:i.components.size,base,now,permutations});
  }
  const sum=f=>rows.reduce((s,r)=>s+Number(f(r)),0);
  const summary={boards:rows.length,parts:sum(x=>x.parts),previous:sum(x=>x.base.pass),matches:sum(x=>x.now.pass),
    named:sum(x=>x.now.role),grounded:sum(x=>x.now.grounded>=2),pendingBefore:sum(x=>x.base.pending),pendingAfter:sum(x=>x.now.pending),
    consistent:sum(x=>x.permutations.filter(Boolean).length),permutations:sum(x=>x.permutations.length),
    changedCandidates:sum(x=>digest(x.base.candidates)!==digest(x.now.candidates)),selected:sum(x=>x.now.active)};
  const known=knownBoards(api,old);
  const body=JSON.stringify({protocol:sha(protocol()),baseline:old.sourceDigest,source:api.sourceDigest,summary,known,rows},null,2)+'\n';
  if(save)fs.writeFileSync(dest,body,{flag:'wx'});
  else assert.equal(sha(read(dest)),sha(body),dest);
  console.log(dest,summary,known.total,known.before,known.after,known.stable);
  if (summary.consistent!==summary.permutations||summary.changedCandidates||summary.selected||known.stable!==21)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error((e.stack||e.message).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,550));process.exitCode=1;});
module.exports={engine,inspect};
