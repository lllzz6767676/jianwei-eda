const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {parseJlcNetlist,CircuitIndex}=require('../build/test/src/circuit');
const {componentCard}=require('../build/test/src/reader');
const {assemblyPlan,assemblyVerdict,savedAssembly,validAssembly,canOmit}=require('../build/test/src/assembly');
const {removalPreview,removalSnapshot,confirmRemoval}=require('../build/test/src/removal');
const {makeAnalysisContext,reviewAnalysis,readAnalysis}=require('../build/test/src/analysis');
const {wiringConflicts}=require('../build/test/src/wiring-review');
const {assemblyReading}=require('../build/test/src/assembly-reading');
const {config}=require('../model/providers.cjs');
const {analyze}=require('../scripts/model.cjs');
const {applyConnectionChange}=require('../scripts/evaluate.cjs');
const host=require('./fixtures/host-netlist.json'), uno=require('../examples/uno-rev3/original.netlist.json');
const changed=require('../examples/uno-rev3/rewired.netlist.json');
const parse=data=>parseJlcNetlist(JSON.stringify(data));
const at=(b,r)=>componentCard(b,b.componentFor('',r));
const omit={goal:'omit',noDebug:true,noAcceptance:true};
const live=b=>[...b.components.values()].map(p=>({id:'host-'+p.id,unique:p.id,ref:p.ref}));
const before=parse(uno);
function preview(b=before,scope='part',chosen) {
  const plan=at(b,'ON').assembly;
  return removalPreview(b,'uno','test','ON',plan.signature,scope,live(b),chosen,plan.wiring);
}
const done=data=>removalSnapshot(data,live(data));
const without=(...refs)=>{
  const raw=structuredClone(uno);
  for(const ref of refs)delete raw.components[ref];
  return parse(raw);
};
const removeWith=read=>confirmRemoval(async()=>preview(),async()=>true,async ids=>{
  assert.deepEqual(ids,['host-ON']);
  return true;
},read);

test('控制脚、USB、晶体、调试端口按真实引脚解释，不增加可直接省装的类别',()=>{
  const b=parse(host);
  for(const [ref,role] of Object.entries({R12:'enable-bias',R9:'usb-cc',R10:'usb-cc',R11:'usb-detect',LDO1:'regulation',
    R16:'boot-select',C11:'crystal-load',X1:'oscillator',H5:'debug-port',C2:'supply-cap',U1:'processor'})){
    const c=at(b,ref);
    assert.equal(c.assembly.role,role,ref);
    assert.ok(c.assembly.evidence.some(s=>s.includes(ref+'.')),ref);
    assert.notEqual(assemblyVerdict(c.assembly,omit).status,'省装候选',ref);
    assert.equal(assemblyVerdict(c.assembly,{goal:'keep'}).status,'应保留',ref);
  }
  const enable=at(b,'R12');
  assert.match(enable.beginner,/LDO1/);
  assert.match(assemblyVerdict(enable.assembly).reason,/LDO1/);
  const moved=structuredClone(host);
  moved.components[b.componentFor('','R12').id].pinInfoMap[2].net='moved-to-another-net';
  const now=at(parse(moved),'R12');
  assert.notEqual(now.assembly.role,'enable-bias');
  assert.doesNotMatch(now.beginner,/LDO1/);
});

test('手册冲突同时约束灯和电阻，改一脚后清除旧提示和旧省装条件',()=>{
  const b=parse(host), moved=structuredClone(host);
  moved.components[b.componentFor('','R14').id].pinInfoMap[2].net='3V3';
  for(const ref of ['R14','LED1']){
    const c=at(b,ref), plan=c.assembly;
    assert.match(c.beginner,/R14.*LED1.*PC13.*手册/);
    assert.equal(assemblyVerdict(plan,{goal:'keep'}).status,'待确认');
    const saved=savedAssembly(plan,b.componentFor('',ref).id,omit);
    assert.equal(validAssembly(plan,{...saved,wiring:undefined}),undefined);
    const next=at(parse(moved),ref);
    assert.equal(next.assembly.designIssue,undefined);
    assert.doesNotMatch(next.beginner,/PC13/);
    assert.equal(validAssembly(next.assembly,saved),undefined);
  }
});

test('改到串口或单侧接地的支路，不能仅凭用户保留或放弃功能就建议装拆',()=>{
  const lamp=at(parse(changed),'ON').assembly;
  assert.equal(canOmit(lamp),false);
  assert.equal(assemblyVerdict(lamp,omit).status,'待确认');
  const suite=require('../model/field-cases.json'), row=suite.cases.find(r=>r.id==='pca-ground-shunt');
  const v=applyConnectionChange(readFileSync(suite.boards[row.board].netlist,'utf8'),row.change);
  const plan=at(parseJlcNetlist(v),'R2').assembly;
  assert.equal(plan.role,'single-shunt');
  assert.equal(assemblyVerdict(plan,{goal:'keep'}).status,'待确认');
});

test('无独立物料的测试位、焊桥不自动计入省装，功能组删除也不能绕过',()=>{
  const j=parse(require('../examples/field-boards/qwiic-tmp117/original.netlist.json'));
  const jumper=[...j.components.values()].find(c=>assemblyPlan(j,c).role==='solder-link');
  assert.ok(jumper);
  for(const [b,p] of [[before,before.components.get('TP_ONL')],[j,jumper]]){
    const plan=assemblyPlan(b,p);
    assert.equal(assemblyVerdict(plan,omit).status,'待确认');
    assert.throws(()=>removalPreview(b,p.sheetId||'page','test',p.id,plan.signature,'part',live(b)),/焊桥|测试/);
  }
  assert.throws(()=>preview(before,'custom',['ON','TP_ONL']),/测试/);
});

test('计划外缺件、改接及同名网络分裂都不能报成功，重排和内部编号变化不误报',async()=>{
  const ok=without('ON');
  assert.match(await removeWith(async()=>done(without('ON','RN4'))),/计划外缺少 RN4/);
  const swapped=without('ON');
  swapped.components.get('RN4').value='47K';
  assert.match(await removeWith(async()=>done(swapped)),/规格或图页发生变化 RN4/);
  const raw=structuredClone(uno);delete raw.components.ON;
  raw.components.RN4.pinInfoMap[7].net='IO0';
  assert.match(await removeWith(async()=>done(parse(raw))),/保留引脚接线变化/);
  const nets=[...ok.nets.values()].reverse().map((n,i)=>({...n,id:String(i),endpoints:n.endpoints.slice().reverse()}));
  const copy=()=>new CircuitIndex([...ok.components.values()].reverse(),nets);
  assert.match(await removeWith(async()=>done(copy())),/未发现计划外变化/);
  const io=nets.find(n=>n.name==='IO0');
  nets.push({...io,id:'split',endpoints:[io.endpoints.pop()]});
  assert.match(await removeWith(async()=>done(copy())),/同网端点变化/);
});

test('网表比画布晚刷新时只重读不重删，读失败时不能报成功',async()=>{
  let reads=0,writes=0;
  const after=without('ON');
  const notice=await confirmRemoval(async()=>preview(),async()=>true,async()=>{writes++;return true;},async()=>{
    if (++reads===1) return removalSnapshot(before,live(after));
    return done(after);
  });
  assert.match(notice,/未发现计划外变化/);
  assert.equal(reads,2);
  assert.equal(writes,1);
  assert.match(await removeWith(async()=>{throw Error('切换图页');}),/未能复查/);
  assert.match(await removeWith(async()=>live(after).map(p=>p.id)),/尚未核对/);
  assert.match(await removeWith(async()=>removalSnapshot(before,live(after))),/网表仍包含待删器件/);
});

test('确认期间其他网络变化也会中止，未授权的写入次数为零',async()=>{
  const raw=structuredClone(uno);
  raw.components.RN4.pinInfoMap[7].net='IO0';
  let reads=0;
  await assert.rejects(confirmRemoval(async()=>preview(reads++?parse(raw):before),async()=>true,
    ()=>assert.fail('不应写入'),()=>assert.fail('不应复查')),/变化/);
});

test('模型不能用正确的引用掩盖正文或短讲解中错配的脚号和网名',()=>{
  const ctx=makeAnalysisContext(parse(host),'component','R12');
  const n=net=>ctx.nets.find(n=>n.line.startsWith(net+' =')).id;
  const x=n('+5V'),y=n('$1N1175'),citations=[x,y];
  const good='R12.1 接 +5V，R12.2 接 $1N1175，为稳压器提供使能电平。';
  const bad='R12.1 接 $1N1175，R12.2 接 +5V，为稳压器提供使能电平。';
  const get=(answer,engineer,beginner='这颗电阻给稳压器的开关脚提供电压。')=>readAnalysis(JSON.stringify({
    answer,citations,cardSummary:{beginner,engineer,pins:[{pin:'1',net:x},{pin:'2',net:y}]}}),ctx,true);
  assert.ok(get(good,good).cardSummary);
  assert.equal(get(bad,good).cardSummary,undefined);
  assert.equal(get(good,bad).cardSummary,undefined);
  assert.equal(get(good,good,bad).cardSummary,undefined);
  assert.equal(reviewAnalysis(ctx,bad,citations).length,2);
  assert.equal(assemblyReading(ctx,{answer:bad}).warnings.length,2);
  assert.ok(wiringConflicts(ctx,'R12.1 接 '+x+'（GND）').length);
  assert.deepEqual(wiringConflicts(ctx,'如果 R12.1 接地，后果需要另查。R12.2 经 R12 接 +5V。并非 R12.2 接 +5V。'),[]);
});

test('改线后不接受旧灯脚接地说法，能分辨同封装的通道与整颗排阻',()=>{
  const now=makeAnalysisContext(parse(changed),'component','ON');
  const prior=makeAnalysisContext(before,'component','ON');
  assert.deepEqual(wiringConflicts(prior,'ON.C(K) 接 GND，+5V 经电阻给灯供电。'),[]);
  for(const claim of ['ON.C(K) 接 GND','ON.C 接地','ON.K 连到 GND','ON 的负极接 N1 的 GND','ON.C 接 RN4.1','ON.C 接 N1（GND）',
    '可以单独省掉 RN4C 和 RN4D','RN4 的 C、D 通道可以单独不装','RN4.2 是 IO0 的上拉电阻','可少焊整颗 ON、TP_ONL']){
    assert.ok(wiringConflicts(now,claim).length,claim);
  }
  for(const claim of ['ON.C(K) 接 N1（IO0）','ON.C 连接到 RN4.2','不能单独省掉 RN4C','RN4 的 C、D 通道不能单独不装',
    'RN4 的 A、B 通道是串联电阻，不是串口上拉。','ON.A→ON.C→IO0','如果 ON.C 接地，灯的亮灭会不同。','ON.C 接节选之外的 U3.3']){
    assert.deepEqual(wiringConflicts(now,claim),[],claim);
  }
});

test('同一模拟服务最多复核一次，仍然矛盾时只保留有警告的原文',async()=>{
  const ctx=makeAnalysisContext(parse(host),'component','R12');
  const wrong='R12.1 接 GND，为稳压器使能脚提供下拉。';
  const good='R12.1 接 +5V，为稳压器使能脚提供上拉。';
  for(const last of [wrong,good]){
    let calls=0;
    const response=await analyze(config({},{}),ctx,'接哪一路？',async(_,o)=>{
      if (++calls===2) assert.match(o.body,/R12\.1 实际接/);
      return Response.json({message:{content:JSON.stringify({answer:calls===1?wrong:last,citations:['N1','N2']})}});
    });
    assert.equal(calls,2);
    assert.equal(response.attempts[0].answer,wrong);
    assert.equal(response.groundStatus,last===good?'linked':'unverified');
    assert.equal(response.warnings.length>0,last===wrong);
  }
});
