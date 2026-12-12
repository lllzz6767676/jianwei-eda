const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {CircuitIndex}=require('../build/test/src/circuit');
const {BoardPlan}=require('../build/test/src/board-plan');
const {readRevision,compareRevisions,makeRevision,exportRevision,revisionSources}=require('../build/test/src/revision');
const {reviewHtml}=require('../build/test/src/revision-report');
const original='examples/uno-rev3/original.netlist.json',edited='examples/uno-rev3/rewired.netlist.json';
const load=file=>readRevision(fs.readFileSync(file,'utf8'),file);
const copy=source=>readRevision(exportRevision(source));
const planFor=(s,ref)=>{
  const plan=new BoardPlan(s.index);
  const f=plan.features.find(f=>f.refs.split('、').includes(ref));
  plan.update([{id:f.id,intent:{goal:'omit',noDebug:true,noAcceptance:true}}]);
  return plan;
};
const renew=s=>makeRevision(new CircuitIndex([...s.index.components.values()],[...s.index.nets.values()]),s.label);
test('UNO 一脚改接只报 ON.C，不牵连地线上其他器件。原候选暂停，RX 与 TX 仍可评估',()=>{
  const a=load(original),b=load(edited),plan=planFor(a,'ON');
  const old=readRevision(exportRevision(makeRevision(a.index,'A',plan)));
  const report=compareRevisions(old,b);
  assert.equal(report.changes.length,1);
  const [m]=report.changes;
  assert.deepEqual([m.ref,m.field,m.before,m.after],['ON','ON.C (K)','GND','IO0']);
  assert.ok(m.peers.some(peer=>peer.includes('ZU4.2')));
  assert.deepEqual(report.opportunities.map(o=>[o.refs.join(),o.status,o.recorded]),[['ON','blocked',true],['RX','stable',false],['TX','stable',false]]);
  assert.equal(new BoardPlan(b.index,plan.saved()).selected().length,0);
  assert.deepEqual(new BoardPlan(b.index).saved(),[]);
  assert.match(report.opportunities[0].reason,/电流.*信号线/);
  const html=reviewHtml(report);
  assert.match(html,/上版已列入省装候选/);
  assert.match(html,/RN4/);
  assert.match(html,/IO0/);
  assert.doesNotMatch(html,/<script|https?:\/\//i);
});
test('反向对比恢复可评估资格，但没有自动选择省装',()=>{
  const r=compareRevisions(load(edited),load(original));
  assert.equal(r.opportunities.find(f=>f.refs.includes('ON')).status,'added');
  assert.equal(r.nowEligible,3);assert.equal(r.wasEligible,2);
  assert.equal(r.opportunities.some(f=>f.recorded),false);
});
test('重排和更换内部 ID 不制造接线差异',()=>{
  const a=load(original),parts=[...a.index.components.values()].reverse().map(p=>({...p,id:'new'+p.id}));
  const nets=[...a.index.nets.values()].reverse().map(n=>({...n,id:'new'+n.id,
    endpoints:[...n.endpoints].reverse().map(e=>({...e,componentId:'new'+e.componentId}))}));
  const r=compareRevisions(a,makeRevision(new CircuitIndex(parts,nets),'B'));
  assert.equal(r.changes.length,0);
  assert.ok(r.opportunities.every(o=>o.status==='stable'));
});
test('只改网名时不等同于端点改接，同名分网合并须单列',()=>{
  const a=load(original),b=copy(a);b.index.nets.get('IO0').name='SERIAL_IN';
  const r=compareRevisions(a,b);
  assert.ok(r.changes.length);assert.ok(r.changes.every(m=>m.kind==='label'));
  const x=load(original),y=load(edited);
  for(const source of [x,y])source.index.nets.get('IO0').name='GND';
  assert.ok(compareRevisions(x,y).changes.some(m=>m.ref==='ON'&&m.kind==='neighbor'));
});
test('阻值、编号、对端实装状态改变后不保留上版许可，未动的接线不报改接',()=>{
  const a=load(original),plan=planFor(a,'ON');
  for(const [ref,field,value] of [['ON','partNumber','C99999'],['RN4','value','390R'],['RN4','excluded','dnp']]){
    const b=copy(a);b.index.componentFor('',ref)[field]=value;
    const r=compareRevisions(a,b);
    assert.equal(r.changes.some(m=>m.kind==='pin'),false);
    assert.ok(r.changes.some(m=>m.ref===ref&&m.kind==='part'));
    assert.notEqual(r.opportunities.find(o=>o.refs.includes('ON')).status,'stable');
    assert.equal(new BoardPlan(b.index,plan.saved()).selected().length,0);
  }
});
test('新增同网负载会触发支路复核，即使灯脚没有改名',()=>{
  const a=load(original),b=copy(a);
  b.index.components.set('test',{id:'test',ref:'R900',model:'R',value:'2k'});
  b.index.nets.get('N$3').endpoints.push({componentId:'test',pin:'1'});
  const r=compareRevisions(a,renew(b));
  assert.equal(r.changes[0].kind,'added');
  assert.notEqual(r.opportunities.find(o=>o.refs.includes('ON')).status,'stable');
});
test('组内成员缺失与不贴装不会误认为仍能按旧支路省装',()=>{
  const a=load('tests/fixtures/host-netlist.json'),b=copy(a);
  const lamp=b.index.componentFor('','LED2');
  lamp.excluded='dnp';
  let r=compareRevisions(a,b);
  assert.match(r.opportunities.find(o=>o.refs.includes('LED2')).reason,/不装配/);
  b.index.components.delete(lamp.id);
  for(const net of b.index.nets.values())net.endpoints=net.endpoints.filter(p=>p.componentId!==lamp.id);
  r=compareRevisions(a,renew(b));
  assert.ok(r.changes.some(m=>m.kind==='removed'&&m.ref==='LED2'));
  assert.equal(r.opportunities.find(o=>o.refs.includes('LED2')).status,'blocked');
});
test('重复位号、无效端点、重复引脚、空数据和不相关图纸不出具正常结论',()=>{
  const a=load(original),text=exportRevision(a),parse=()=>JSON.parse(text);
  const broken=parse();broken.components[1].ref=broken.components[0].ref;
  assert.throws(()=>readRevision(JSON.stringify(broken)),/重复/);
  const bad=parse();bad.nets[0].endpoints[0].componentId='missing-part';
  assert.throws(()=>readRevision(JSON.stringify(bad)),/端点/);
  const repeated=parse();repeated.nets[1].endpoints.push(repeated.nets[0].endpoints[0]);
  assert.throws(()=>readRevision(JSON.stringify(repeated)),/多次/);
  for(const raw of ['{}','{"components":{}}','???','{"format":"jianwei.revision/99"}'])assert.throws(()=>readRevision(raw));
  assert.throws(()=>compareRevisions(a,makeRevision(new CircuitIndex([{id:'x',ref:'UNKNOWN123',model:'X'}],[]),'test')),/共同位号/);
});
test('基准使用白名单，导出报告对用户提供的字段进行转义，导入 HTML 仅解析指定数据块',()=>{
  const a=load(original),b=load(edited);
  const p=a.index.componentFor('','ON');
  p.productUrl='https://example.invalid/product';p.privateField='private-sentinel';a.label='</title><script>bad()</script>';
  const text=exportRevision(a);
  assert.doesNotMatch(text,/example\.invalid|private-sentinel|productUrl/);
  b.index.componentFor('','ON').model='"><img src=x onerror=bad()>';
  const html=reviewHtml(compareRevisions(a,b));
  assert.doesNotMatch(html,/<script|<img|<\/title><script/i);
  const base=JSON.parse(text);
  const old='<script type="application/json" id="project-data">'+JSON.stringify({schematics:[{name:'old',components:base.components,nets:base.nets}]}).replaceAll('<','\\u003c')+'</script>';
  const [restored]=revisionSources('<script>throw Error("not executable")</script>'+old);
  assert.equal(restored.index.components.size,112);
  assert.throws(()=>revisionSources(old+old),/唯一/);
});

test('命令行可拦下失效候选、保留输入摘要，并拒绝覆盖上次的复核单',t=>{
  const path=require('node:path'),{spawnSync}=require('node:child_process');
  const folder=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'jianwei-review-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const dest=path.join(folder,'对比');
  const run=(after,...args)=>spawnSync(process.execPath,['scripts/review-revision.cjs','--before',original,'--after',after,'--fail-on-blocked',...args],{encoding:'utf8'});
  const first=run(edited,'--out',dest);
  assert.equal(first.status,2,first.stderr);
  const report=JSON.parse(fs.readFileSync(path.join(dest,'review.json'),'utf8'));
  assert.deepEqual(report.report.changes.map(c=>c.field),['ON.C (K)']);
  assert.equal(report.inputs.before.sha256,require('node:crypto').createHash('sha256').update(fs.readFileSync(original)).digest('hex'));
  const html=path.join(dest,'review.html'),saved=fs.readFileSync(html,'utf8');
  assert.match(saved,/暂停省装/);
  const duplicate=run(original,'--out',dest);
  assert.equal(duplicate.status,1);
  assert.match(duplicate.stderr,/已存在/);
  assert.equal(fs.readFileSync(html,'utf8'),saved);
  assert.equal(run(original).status,0);
});

test('上版原生 EAGLE 导入网表与 EDA 点读采用同一套通道映射，脚名冲突时不推断排阻',()=>{
  const data=JSON.parse(fs.readFileSync('tests/fixtures/native-uno.json','utf8'));
  const raw=()=>readRevision(JSON.stringify(data),'EDA 原生导出');
  const current=raw(),on=Object.values(data.components).find(c=>c.props.Designator==='ON');
  assert.equal(current.index.componentFor('','RN4').resistorSections.length,4);
  on.pinInfoMap.C.net='IO0';
  const result=compareRevisions(current,raw());
  assert.deepEqual([result.wasEligible,result.nowEligible,result.changes[0].field],[1,0,'ON.C']);
  assert.deepEqual(result.opportunities.map(f=>[f.refs.join('、'),f.status]),[['ON','blocked']]);
  const rn=Object.values(data.components).find(c=>c.props.Designator==='RN4');
  rn.pinInfoMap['8'].name='1';
  assert.equal(raw().index.componentFor('','RN4').resistorSections,undefined);
});
