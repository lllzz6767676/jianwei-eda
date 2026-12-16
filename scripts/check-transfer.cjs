const fs = require('node:fs');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const {fileReader,archivedModule} = require('./evaluate-history.cjs');
const spec = require('../examples/validation-transfer/manifest.json');
const previous = require('../examples/validation-order/manifest.json');
const read = f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const hash = s=>createHash('sha256').update(s).digest('hex');
const digest = value=>hash(JSON.stringify(value));
const rules = {
  environment:/气压|湿度|大气压/,flash:/闪存|掉电保存|断电后内容/,dac:/数模|模拟电压|模拟量|DAC/,
  radio:/射频|无线|收发器/,audio:/功放|音频|扬声器|喇叭/,charge:/充电/,io:/输入输出扩展|I\/O 扩展|扩展.{0,8}(引脚|输入输出)|IO 扩展/,
};
function load(cohort){
  const args=['-B','scripts/transfer-inputs.py',cohort];
  if(process.argv.includes('--download')) args.push('--download');
  return JSON.parse(execFileSync(process.env.PYTHON||'python',args,{windowsHide:true,maxBuffer:16*1024*1024}));
}
async function engine(old){
  let loader=read;
  if(old){
    const archive = await require('jszip').loadAsync(fs.readFileSync('examples/validation-transfer/v251-sources.zip'),{checkCRC32:true});
    const git=await fileReader(spec.commit,'v2.5.1');
    loader=path=>archive.file(path) ? archive.file(path).async('string') : git(path);
  }
  const deps=new Map();
  const api=await archivedModule(loader,[
    "export {CircuitIndex} from './src/circuit';",
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan,eligible,decision} from './src/board-plan';",
    "export {assemblyVerdict} from './src/assembly';",
    "export {componentCard,netCard} from './src/reader';",
    "export {makeAnalysisContext} from './src/analysis';"
  ].join('\n'),deps);
  const sourceDigest=digest([...deps].sort());
  if(old) assert.equal(sourceDigest,require('../competition/order-first-after-v2.5.1.json').sourceDigest);
  return {api,sourceDigest};
}

function checkBoard(api,board,s) {
  assert.equal(board.source.sha256,s.sha256);
  const index=api.parse(JSON.stringify(board));
  const {ref,role}=s;
  const inspect=i=>{
    const features=new api.BoardPlan(i);
    return {
      cards:[...i.components.values()].map(p=>api.componentCard(i,p)),
      networks:[...i.nets.values()].map(n=>api.netCard(i,n)),
      candidates:features.features.filter(api.eligible).map(f=>f.refs).sort(),
      selected:features.selected().length,
      context:api.makeAnalysisContext(i,'component',i.componentFor('',ref).id,{followConnectedDevices:true})
    };
  };
  const base=inspect(index);
  const shuffled=new api.CircuitIndex([...index.components.values()].reverse(),
    [...index.nets.values()].reverse().map(n=>({...n,endpoints:[...n.endpoints].reverse()})));
  assert.equal(digest(base),digest(inspect(shuffled)),s.repo);
  assert.equal(base.selected,0);
  const card=api.componentCard(index,index.componentFor('',ref));
  const pending=base.cards.filter(c=>c.needsModelSummary).length;
  const match=!!(rules[role].test(card.beginner)&&rules[role].test(card.engineer)&&card.evidence.length&&!card.needsModelSummary);
  return {repo:s.repo,source:board.source.schematic,sha256:s.sha256,ref,role,match,parts:base.cards.length,pending,
    candidates:base.candidates,feature:card.assembly.feature,beginner:card.beginner,engineer:card.engineer,
    evidence:card.evidence,signature:digest(base)};
}

async function run(old,save){
  const boards=load('transfer');
  assert.equal(boards.length,spec.cases.length);
  const all=[...spec.cases,...previous.cases];
  assert.equal(new Set(all.map(c=>c.sha256)).size,all.length);
  const {api,sourceDigest}=await engine(old);
  const results=boards.map((b,n)=>checkBoard(api,b,spec.cases[n]));
  const total={boards:results.length,parts:results.reduce((s,b)=>s+b.parts,0),pending:results.reduce((s,b)=>s+b.pending,0),
    matches:results.filter(b=>b.match).length};
  const protocol=digest([spec,read('scripts/check-transfer.cjs'),read('scripts/transfer-inputs.py'),read('scripts/field-boards.py')]);
  const name='competition/transfer-'+(old?'first':'v2.5.2')+'.json';
  const report={sourceDigest,protocol,total,results};
  if(!old){
    const before=JSON.parse(read('competition/transfer-first.json'));
    assert.equal(before.protocol,protocol);
    for(const [n,r] of results.entries()){
      assert.deepEqual(r.candidates,before.results[n].candidates);
      if(before.results[n].match)assert(r.match,r.repo);
    }
  }
  const body=JSON.stringify(report,null,2)+'\n';
  if(save)fs.writeFileSync(name,body,{flag:'wx'});
  else assert.equal(hash(read(name)),hash(body),name);
  console.log(name,old&&save?'sealed':total);
}
module.exports={load,engine,rules};
if(require.main===module){
  const mode=process.argv[2]||'check';
  assert(['freeze','record','check','--download'].includes(mode));
  (async()=>{
    if(mode==='freeze'||mode==='record') await run(mode==='freeze',true);
    else {await run(true,false);await run(false,false);}
  })().catch(e=>{console.error(String(e.message).slice(0,400));process.exitCode=1;});
}
