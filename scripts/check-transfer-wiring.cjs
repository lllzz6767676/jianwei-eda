// Supplemental robustness checks. No rescoring and no API access.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {createHash}=require('node:crypto');
const {load,engine}=require('./check-transfer.cjs');
const spec=require('../examples/validation-transfer/manifest.json');
const reference=require('../competition/transfer-v2.5.2.json');
const digest=obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex');

async function main(){
  const {api,sourceDigest}=await engine(false);
  assert.equal(sourceDigest,reference.sourceDigest);
  const parse=raw=>api.parse(JSON.stringify(raw));
  function snapshot(ix,ref){
    const plan=new api.BoardPlan(ix);
    return digest([
      [...ix.components.values()].map(c=>api.componentCard(ix,c)),
      [...ix.nets.values()].map(n=>api.netCard(ix,n)),
      plan.features.map(f=>[f.id,f.blocked,api.eligible(f),api.decision(f)]),
      api.makeAnalysisContext(ix,'board'),
      api.makeAnalysisContext(ix,'component',ix.componentFor('',ref).id,{followConnectedDevices:true})
    ]);
  }
  function* reorder(raw,ix){
    yield parse({...raw,components:Object.fromEntries(Object.entries(raw.components).reverse())});
    const pins=structuredClone(raw);
    for(const p of Object.values(pins.components))p.pinInfoMap=Object.values(p.pinInfoMap).reverse();
    yield parse(pins);
    const c=[...ix.components.values()],n=[...ix.nets.values()];
    yield new api.CircuitIndex(c,[...n].reverse());
    yield new api.CircuitIndex(c,n.map(row=>({...row,endpoints:[...row.endpoints].reverse()})));
    for(let seed of [17,8675309]){
      const permute=items=>{
        const list=[...items];
        for(let k=list.length-1;k>0;--k){
          seed=(Math.imul(seed,1664525)+1013904223)>>>0;
          const j=seed%(k+1);
          [list[k],list[j]]=[list[j],list[k]];
        }
        return list;
      };
      yield new api.CircuitIndex(permute(c),permute(n).map(row=>({...row,endpoints:permute(row.endpoints)})));
    }
  }
  const results=load('transfer').map((raw,i)=>{
    const {repo,ref,sha256}=spec.cases[i];
    assert.equal(raw.source.sha256,sha256);
    const ix=parse(raw),signature=snapshot(ix,ref),changes=[];
    let permutations=0;
    for(const alternative of reorder(raw,ix)){
      assert.equal(snapshot(alternative,ref),signature,repo);
      permutations++;
    }
    const plan=index=>api.componentCard(index,index.componentFor('',ref)).assembly;
    const before=plan(ix);
    assert(!ix.nets.has('ISOLATED_TEST_PAD'));
    for(const [pad,pin] of Object.entries(raw.components[ref].pinInfoMap)){
      if(!pin.net)continue;
      const changed=structuredClone(raw);
      changed.components[ref].pinInfoMap[pad].net='ISOLATED_TEST_PAD';
      const next=plan(parse(changed));
      assert.notEqual(next.signature,before.signature,repo+' '+ref+'.'+pad);
      changes.push({pad,from:pin.net,feature:next.feature,signature:digest(next.signature)});
    }
    assert(changes.length>0);
    return {repo,ref,sha256,parts:ix.components.size,nets:ix.nets.size,permutations,signature,feature:before.feature,changes};
  });
  const sum=fn=>results.reduce((s,r)=>s+fn(r),0);
  const total={boards:results.length,parts:sum(r=>r.parts),nets:sum(r=>r.nets),permutations:sum(r=>r.permutations),
    isolated:sum(r=>r.changes.length),changedFeature:sum(r=>r.changes.filter(c=>c.feature!==r.feature).length)};
  const file='competition/transfer-wiring-v2.5.2.json';
  const text=JSON.stringify({sourceDigest,total,results},null,2)+'\n';
  if(process.argv.includes('--save')) fs.writeFileSync(file,text,{flag:'wx'});
  else assert.equal(digest(text),digest(fs.readFileSync(file,'utf8').replaceAll('\r\n','\n')));
  console.log(total);
}
main().catch(e=>{console.error(e.message.slice(0,280));process.exitCode=1;});
