// Independently check route witnesses against net memberships. Exclude endpoint-only
// disappearances from the counts for interrupted and parallel component paths.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {engine}=require('./bench-260.cjs');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function audit(api,board,focus){
  const ix=api.parse(JSON.stringify(board));
  const identity=()=>digest([[...ix.components],[...ix.nets]]);
  const before=identity();
  const total={tested:0,withPaths:0,limited:0,lost:0,parallel:0,removed:0,unknown:0};
  const examples=[];
  for(const part of ix.components.values()){
    const r=api.pathImpact(ix,new Set([part.id]));
    assert.deepEqual(r.refs,[part.ref]);
    total.tested++;total.withPaths+=Number(!!r.changes.length);total.limited+=Number(r.limited);
    // Materialize the post-removal pin sets separately from the solver.
    const omit=route=>new Map(route.nets.map(key=>[key,new Set(ix.nets.get(key).endpoints.filter(p=>p.componentId!==part.id).map(p=>p.componentId))]));
    for(const c of r.changes){
      assert(c.before.parts.includes(part.id));
      assert.equal(c.state==='parallel',!!c.after);
      total[c.state]++;
      if (c.state==='parallel'&&examples.length<2)examples.push({ref:part.ref,flow:c.flow,before:c.before.text,after:c.after.text});
      for (const route of [c.before,c.after].filter(Boolean)) {
        assert.equal(route.nets.length,route.parts.length-(c.flow==='bias'?0:1));
        assert.equal(new Set(route.nets).size,route.nets.length);
        const rebuilt=route===c.after?omit(route):null;
        for (const [k,key] of route.nets.entries()){
          const pins=rebuilt?.get(key)??new Set(ix.nets.get(key).endpoints.map(e=>e.componentId));
          const dest=k+(c.flow==='bias'?0:1);
          assert(pins.has(route.parts[dest]));
          if(dest>0)assert(pins.has(route.parts[dest-1]));
        }
        assert(route.parts.every(id=>ix.components.has(id)&&!ix.components.get(id).excluded));
        if(rebuilt)assert(!route.parts.includes(part.id));
      }
    }
  }
  assert.equal(identity(),before);
  // Keep names, package, pin labels and net labels identical; disconnect the
  // target through new per-pad electrical IDs (not renaming the old wires).
  const target=ix.componentFor('',focus);
  const split=[];
  const rest=[...ix.nets.values()].map(n=>{
    for(const e of n.endpoints.filter(p=>p.componentId===target.id)){
      const id='test-pad-'+split.length;
      assert(!ix.nets.has(id));
      split.push({...n,id,endpoints:[e]});
    }
    return {...n,endpoints:n.endpoints.filter(e=>e.componentId!==target.id)};
  });
  const changed=new api.CircuitIndex([...ix.components.values()],[...rest,...split]);
  const isolated=api.pathImpact(changed,new Set([target.id]));
  assert(!isolated.changes.length);
  const card=api.componentCard(ix,target),later=api.componentCard(changed,target);
  return {repo:board.source.name,sha256:board.source.sha256,focus,total,examples,isolatedPads:split.length,
    originalPaths:api.pathImpact(ix,new Set([target.id])).changes.length,remainingPaths:isolated.changes.length,
    originalFeature:card.assembly.feature,isolatedFeature:later.assembly.feature};
}
async function main(){
  const api=await engine('current');
  const reports=[];
  for(const [set,name] of [['boards','unseen'],['holdout','holdout']]){
    const meta=require('../examples/validation-260/'+set+'.json');
    const data=JSON.parse(execFileSync(process.env.PYTHON||'python',['-B','scripts/'+name+'-260.py'],{windowsHide:true,maxBuffer:67108864}));
    assert.equal(data.length,50);
    for (const [n,b] of data.entries()){
      assert.equal(meta[n].sha256,b.source.sha256);
      reports.push(audit(api,b,meta[n].ref));
    }
  }
  const sum=fn=>reports.reduce((s,r)=>s+Number(fn(r)),0);
  const total={boards:reports.length,...Object.fromEntries(Object.keys(reports[0].total).map(k=>[k,sum(r=>r.total[k])])),
    isolatedPads:sum(r=>r.isolatedPads),withPriorPaths:sum(r=>r.originalPaths>0),
    originalPaths:sum(r=>r.originalPaths),isolatedPaths:sum(r=>r.remainingPaths)};
  const out='competition/impact-v2.6.0.json';
  const result={source:api.sourceDigest,total,reports};
  if(process.argv.includes('--save'))fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  else assert.equal(digest(result),digest(JSON.parse(fs.readFileSync(out,'utf8'))));
  console.log(total);
}
main().catch(e=>{console.error(e.stack.replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,410));process.exitCode=1});
