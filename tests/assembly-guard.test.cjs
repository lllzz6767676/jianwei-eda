const test=require('node:test'),a=require('node:assert/strict');
const root='../build/test/src/';
const {parseJlcNetlist}=require(root+'circuit');
const {assemblyPlan,assemblyVerdict,savedAssembly,validAssembly}=require(root+'assembly');
const {AssemblyStore}=require(root+'assembly-store');
const {BoardPlan}=require(root+'board-plan');
const {removalPreview,confirmRemoval}=require(root+'removal');
const {makeRevision,compareRevisions}=require(root+'revision');
const data=require('../examples/uno-rev3/original.netlist.json');
const parse=x=>parseJlcNetlist(JSON.stringify(x)),board=parse(data);
const at=(b,ref)=>assemblyPlan(b,b.componentFor('',ref));
const live=b=>[...b.components.values()].map(p=>({ref:p.ref,id:'real-'+p.id,unique:p.id}));
const omit={goal:'omit',noDebug:true,noAcceptance:true};
function pre(b,ref,chosen,check){
 const p=at(b,ref);
 return removalPreview(b,'uno','board',ref,p.signature,chosen?'custom':'part',live(b),chosen,p.wiring,check);
}
test('双路器件按实际引脚保护，控制网变化后不引用旧开关',()=>{
 const p=at(board,'U5');
 a.match(p.removalBlock,/电源开关/);a.match(p.packageLinks.join(' '),/U5.1.*GATE_CMD.*T1.3.*U5.7.*RN2A/);
 const q=structuredClone(data);q.components.U5.pinInfoMap[1].net='NC';
 a.doesNotMatch(at(parse(q),'U5').packageLinks.join(' '),/T1.3/);
});
test('整颗排阻、双路器件及自选组必须在确认和备份前拦截，单独留空 ON 仍能预览',async()=>{
 const fail=()=>a.fail('不能弹确认、备份或写入');
 for(const p of [pre(board,'U5'),pre(board,'RN4'),pre(board,'ON',['ON','RN4']),pre(board,'ON',['U5','ON'])])
   a.match(await confirmRemoval(async()=>p,fail,fail,fail,fail),/拦截.*封装/);
 a.equal(pre(board,'ON').blocked,undefined);
});
test('同封装另一通道改脚，旧决定撤回，整板和版本对照同步提示',()=>{
 const p=at(board,'ON'),saved=savedAssembly(p,'ON',omit);
 const q=structuredClone(data);q.components.RN4.pinInfoMap[7].net='ALT';
 const b=parse(q),changed=at(b,'ON');
 a.equal(validAssembly(changed,saved),undefined);
 const old=new BoardPlan(board,[saved]);
 a.equal(old.selected().length,1);a.equal(new BoardPlan(b,[saved]).selected().length,0);
 const opportunity=compareRevisions(makeRevision(board,'old',old),makeRevision(b,'new')).opportunities.find(o=>o.refs.includes('ON'));
 a.equal(opportunity.recorded,true);a.equal(opportunity.status,'changed');a.match(opportunity.reason,/共封装/);
 const store=new AssemblyStore({read:()=>saved});
 a.match(store.block('x',changed),/暂停/);
});
test('改到共享串口后拦截，篡改自选组不能绕过；保留项确认期间变化也中止',async()=>{
 const b=parse(require('../examples/uno-rev3/rewired.netlist.json'));
 a.match(pre(b,'ON').blocked,/共用|同.*线/);
 a.notEqual(assemblyVerdict(at(b,'ON'),omit).status,'省装候选');
 const store=new AssemblyStore({read:()=>savedAssembly(at(board,'ON'),'ON',{goal:'keep'})});
 const check=p=>store.block('x',p);
 a.match(pre(board,'ON',['ON'],check).blocked,/保留/);
 let count=0;
 a.match(await confirmRemoval(async()=>pre(board,'ON',undefined,count++?check:undefined),async()=>true,()=>a.fail(),()=>a.fail(),()=>a.fail()),/拦截/);
});
test('不相关改线不清除原选择，重新排列网表不触发共封装告警',()=>{
 const q=structuredClone(data);q.components.U5.pinInfoMap[1].net='ALT';
 q.components=Object.fromEntries(Object.entries(q.components).reverse());
 const s=savedAssembly(at(board,'ON'),'ON',omit);
 a.ok(validAssembly(at(parse(q),'ON'),s));
});

test('陌生多脚器件和排容的实装保护不依赖板名；不对排容臆测内部通道',()=>{
 for(const DeviceName of ['CAP_4PACK','UNKNOWN4']){
  const b=parse({components:{p:{props:{Designator:'C88',DeviceName},pinInfoMap:{1:{net:'MIC+'},2:{net:'GND'},3:{net:'MIC-'},4:{net:'OUT'}}}}});
  const p=at(b,'C88');
  a.ok(p.removalBlock);
  if (DeviceName==='CAP_4PACK'){a.match(p.feature,/电容阵列/);a.match(p.verify,/不推断/);a.equal(p.packageLinks.length,4);}
  else a.doesNotMatch(p.feature,/电容阵列/);
 }
});
