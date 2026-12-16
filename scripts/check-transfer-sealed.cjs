// Replay the intermediate (8/11) build with its exact pre-alias rules.
// Keep this separate from the frozen test code used to calculate the protocol hash.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const JSZip=require('jszip');
const {load,rules}=require('./check-transfer.cjs');
const {archivedModule,fileReader}=require('./evaluate-history.cjs');
const spec=require('../examples/validation-transfer/manifest.json');
const initial=require('../competition/transfer-v2.5.2-first.json');
const digest=obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex');

async function replay(){
  const dir='examples/validation-transfer/';
  for(const line of fs.readFileSync(dir+'snapshots.sha256','utf8').trim().split(/\r?\n/)){
    const [hash,file]=line.split('  ');
    assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'),hash,file);
  }
  const git=await fileReader(spec.commit,'v2.5.2 留出组首次复核');
  const zip=async file=>JSZip.loadAsync(fs.readFileSync(dir+file),{checkCRC32:true});
  const previous=await zip('v251-sources.zip'), before=await zip('v252-first-sources.zip');
  const read=path=>{
    const file=before.file(path)||previous.file(path);
    return file?file.async('string'):git(path);
  };
  const deps=new Map();
  const api=await archivedModule(read,[
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan,eligible} from './src/board-plan';",
    "export {componentCard,netCard} from './src/reader';",
    "export {makeAnalysisContext} from './src/analysis';"
  ].join('\n'),deps);
  assert.equal(digest([...deps].sort()),initial.sourceDigest);
  const boards=load('transfer');
  let hits=0;
  for(const [i,b] of boards.entries()){
    const {ref,role,sha256}=spec.cases[i],expected=initial.results[i];
    assert.equal(b.source.sha256,sha256);
    const ix=api.parse(JSON.stringify(b)),plan=new api.BoardPlan(ix),part=ix.componentFor('',ref);
    const card=api.componentCard(ix,part);
    const signature=digest({
      cards:[...ix.components.values()].map(p=>api.componentCard(ix,p)),
      networks:[...ix.nets.values()].map(n=>api.netCard(ix,n)),
      candidates:plan.features.filter(api.eligible).map(f=>f.refs).sort(),selected:plan.selected().length,
      context:api.makeAnalysisContext(ix,'component',part.id,{followConnectedDevices:true})
    });
    assert.equal(signature,expected.signature,expected.repo);
    assert.equal(card.beginner,expected.beginner);
    assert.equal(card.engineer,expected.engineer);
    const hit=!!(rules[role].test(card.beginner)&&rules[role].test(card.engineer)&&card.evidence.length&&!card.needsModelSummary);
    assert.equal(hit,expected.match);
    hits+=Number(hit);
  }
  assert.equal(hits,initial.total.matches);
  console.log('留出组首次成绩复现',hits+'/'+boards.length);
}
replay().catch(e=>{console.error(e.message.slice(0,200));process.exitCode=1;});
