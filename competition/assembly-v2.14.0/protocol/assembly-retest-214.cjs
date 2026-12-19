'use strict';
// Local evaluation only. Never discard a failed first attempt or mix retries into the first record.
const fs=require('node:fs'),a=require('node:assert/strict'),cp=require('node:child_process');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const dir='competition/assembly-v2.14.0/', read=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
const hash=f=>sha(read(f)),seal={rules:hash(__filename),answers:hash(dir+'labels.json'),freeze:hash(dir+'freeze.json')};
const lock=dir+'protocol.json',result=dir+'retest-v2.14.1.json';
const save=(f,x)=>fs.writeFileSync(f,JSON.stringify(x,null,2)+'\n',{flag:'wx'});
a.equal(JSON.parse(read('extension.json')).version,'2.14.1');
a.deepEqual(JSON.parse(read(lock)),{...seal,rules:hash('scripts/assembly-first-214.cjs')});
const saved=read('scripts/assembly-first-214.cjs');
a.equal(read(__filename).split(' const rows=inputs.map').at(-1).split(' if(process.argv')[0],saved.split(' const rows=inputs.map')[1].split(' if(process.argv')[0]);
const inputs=JSON.parse(cp.execFileSync('python',['-B','-c',`import json,runpy
load=runpy.run_path('scripts/unseen-260.py')['load']
print(json.dumps(list(map(load,json.load(open('competition/assembly-v2.14.0/boards.json'))))))`],{maxBuffer:50000000,windowsHide:true}));
const labels=JSON.parse(read(dir+'labels.json'));
const full={goal:'omit',noDebug:true,noAcceptance:true,portIndependent:true,portAccessible:true,externalPullup:true,busMeasured:true};
async function run(){
 const {archivedModule}=require('./evaluate-history.cjs');
 const api=await archivedModule(read,[
   "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
   "export {BoardPlan,eligible,decision} from './src/board-plan';",
   "export {assemblyPlan,assemblyVerdict,validAssembly,savedAssembly} from './src/assembly';",
   "export {makeRevision,compareRevisions} from './src/revision';",
   "export {componentCard} from './src/reader';"
 ].join('\n'));
 const parse=b=>api.parse(JSON.stringify(b));
 a.equal(inputs.length,labels.length);
 const rows=inputs.map((b,i)=>{
   const item=labels[i];a.equal(b.source.sha256,item.sha256);
   const ix=parse(b),plan=new api.BoardPlan(ix);
   const required=item.required.map(({ref,role,target})=>{
     const c=ix.componentFor('',ref),card=api.componentCard(ix,c),p=card.assembly;
     const f=plan.features.find(x=>x.members.includes(c.id));
     const suggestion=api.assemblyVerdict(p,full).status==='省装候选'||!!f&&api.eligible(f)&&api.decision({...f,intent:full}).status==='省装候选';
     const explanation=[card.beginner,card.engineer,p.feature,p.loss,p.removalBlock].filter(Boolean).join(' ');
     return {ref,target,suggestion,explained:new RegExp(role,'i').test(explanation),guard:!!p.removalBlock,explanation};
   });
   const lamps=item.lamps.map(({ref,pin,old,new:to})=>{
     const c=ix.componentFor('',ref),before=api.assemblyPlan(ix,c);
     const base=api.savedAssembly(before,c.id,full),chosen=new api.BoardPlan(ix,base?[base]:[]);
     const candidate=chosen.selected().some(f=>f.members.includes(c.id));
     const moved=structuredClone(b),pad=moved.components[ref].pinInfoMap[pin];
     a.equal(pad.net,old);a.ok([...ix.nets.values()].some(n=>n.name===to&&n.endpoints.length>=2));
     pad.net=to;
     const after=parse(moved),p=api.assemblyPlan(after,after.componentFor('',ref));
     const report=api.compareRevisions(api.makeRevision(ix,'A',chosen),api.makeRevision(after,'B'));
     const found=report.opportunities.find(o=>o.refs.includes(ref)&&o.recorded);
     const kept=new api.BoardPlan(after,chosen.saved()).selected().some(f=>f.members.includes(c.id));
     return {ref,pin,old,to,candidate,after:api.assemblyVerdict(p,full).status,review:found?.status??null,
       stale:candidate?(kept||!!api.validAssembly(p,base)||!found||found.status==='stable'):null,
       reason:found?.reason||before.verify};
   });
   return {repo:item.org+'/'+item.repo,sha256:item.sha256,required,lamps};
 });
 if(process.argv[2]==='--retest')save(result,rows);
 a.deepEqual(JSON.parse(read(result)),rows);
 const req=rows.flatMap(r=>r.required), lamps=rows.flatMap(r=>r.lamps);
 console.log('required',req.length,'wrong',req.filter(r=>r.suggestion).length,'miss',req.filter(r=>!r.explained).length,'guard',req.filter(r=>r.guard).length);
 console.log(lamps.map(({ref,candidate,after,review,stale})=>[ref,candidate,after,review,stale]));
}
run().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,600));process.exitCode=1;});
