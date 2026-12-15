const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {parseNativeJlcNetlist:parse}=require('../build/test/src/native-netlist');
const {BoardPlan,eligible}=require('../build/test/src/board-plan');
const {componentCard}=require('../build/test/src/reader');
const {previewTrim}=require('../build/test/src/trim-preview');
const fresh=n=>parse(fs.readFileSync('examples/validation-v240/'+n+'/original.netlist.json','utf8'));
const sensor=()=>fresh('Temperature_Sensor_TMP102_Qwiic');
const logger=()=>fresh('OpenLog_Artemis');
const card=(i,r)=>componentCard(i,i.componentFor('',r));
function move(i,r,pinName,net){
  const from=i.netsFor(r).find(n=>n.endpoints.some(e=>e.componentId===r&&e.pinName===pinName));
  assert(from&&from.name!==net);
  const pos=from.endpoints.findIndex(e=>e.componentId===r&&e.pinName===pinName);
  i.nets.get(net).endpoints.push(...from.endpoints.splice(pos,1));
}

test('功能预演按整组显示，保留冲突、重名与未识别需求不能给出可评估结论，不修改原计划',()=>{
  const i=sensor(),p=new BoardPlan(i),before=JSON.stringify([...p.saved()]);
  const preview=(a,b)=>previewTrim(i,p,a,b);
  const a=preview('R6、D1、电源指示灯','测温');
  assert.equal(a.totalParts,2);assert.equal(a.items.length,1);assert.equal(a.items[0].status,'possible');
  assert.deepEqual(a.required,['U1']);
  assert.equal(preview('r6','Ｄ１').items[0].status,'keep');
  assert.equal(preview('R6','不存在').items[0].status,'review');
  assert.equal(preview('第二个接口','J2').items[0].status,'keep');
  assert.throws(()=>preview(' '),/先填写/);
  assert.throws(()=>preview('Z'.repeat(241)),/240/);
  assert.throws(()=>preview(Array.from({length:33},(_,k)=>'R'+k).join('、')),/32/);
  assert.equal(JSON.stringify([...p.saved()]),before);assert.equal(p.selected().length,0);
  const j=p.features.find(f=>f.refs==='J2');
  p.update([{id:j.id,intent:{goal:'keep'}}]);
  assert.equal(preview('J2').items[0].status,'keep');
  const dup=sensor();dup.componentFor('','C1').ref='J2';
  assert.deepEqual(previewTrim(dup,new BoardPlan(dup),'J2').ambiguous,['J2']);
});

test('接线预演保留主控、显示共用时钟，不沿电源扩散。明确排除已标不装和跨页的假孤点',()=>{
  const i=logger(),p=new BoardPlan(i);
  const out=previewTrim(i,p,'存储卡','主控');
  assert.deepEqual(out.required,['U8']);assert.equal(out.items.length,1);
  const j=out.items[0];assert.equal(j.refs,'J6');assert.equal(j.status,'review');
  assert.match(j.check,/日志/);assert.match(j.loss,/插卡/);
  assert(j.shared.some(c=>c.ref==='U8'&&c.kept));
  assert(!j.shared.some(c=>c.net==='GND'));
  const ck=j.edges.find(e=>e.name==='SCK');
  assert(ck.remaining.some(x=>x.startsWith('Q1.')));
  assert(ck.removed.every(x=>x.startsWith('J6.')));
  assert(out.remainingSingle.length>0);
  i.nets.get(out.remainingSingle[0].id).scope='cross-page';
  i.componentFor('','Q1').excluded='dnp';
  const check=previewTrim(i,new BoardPlan(i),'J6','U8');
  assert(!check.remainingSingle.some(e=>e.id===out.remainingSingle[0].id));
  assert(!check.items[0].edges.find(e=>e.name==='SCK').remaining.some(x=>x.startsWith('Q1.')));
  assert.equal(i.componentFor('','J6').ref,'J6');
});

test('同一个器件封装的其余功能会保留提示，六张图上的外设都有图内证据，不能点击直接通过省装',()=>{
  for(const [id,cases] of Object.entries({
    OpenLog_Artemis:{U8:/串口/,J6:/时钟线/,U10:/USB/,R40:/高电压/,Q1:/电压拉低/,U1:/电压变化/},
    Qwiic_Button:{S1:/只想关灯也要保留按键/},Qwiic_Twist:{SW1:/旋转方向/},
    SparkFun_Qwiic_Buzzer:{LS1:/提示音/,Q3:/蜂鸣器/},Qwiic_Micro_OLED:{C2:/充电、放电/,OLED1:/数据显示/}
  })){
    const i=fresh(id),plan=new BoardPlan(i);
    for(const [ref,match] of Object.entries(cases)){
      const b=card(i,ref);assert.match(b.beginner,match);assert(b.engineer.includes(ref));
      assert(b.evidence.length>=2);
      assert(!eligible(plan.features.find(f=>f.members.includes(ref))),ref);
    }
  }
});
test('保留器件型号，只改接线，撤回不成立的串口、时钟和跨电压解释',()=>{
  for(const [ref,pin,net,feature] of [['J6','CLK/SCK','GND','存储卡接口'],['Q1','G','GND','跨电压信号通路'],
      ['U10','UD+','GND','USB 转串口'],['U10','RXI','ARTEMIS_RX0','USB 转串口']]){
    const i=logger();
    assert.equal(card(i,ref).assembly.feature,feature);
    move(i,ref,pin,net);
    assert.notEqual(card(i,ref).assembly.feature,feature,ref);
  }
});
test('上拉的常开焊桥、单侧默认连通、未说明的焊桥均不得作为有效上拉，也不沿用测试记录',()=>{
  const i=sensor(),plan=new BoardPlan(i);
  const r=plan.features.find(f=>f.refs==='R1');
  plan.update([{id:r.id,intent:{goal:'omit',externalPullup:true,busMeasured:true}}]);
  assert.equal(plan.selected().length,1);
  for(const model of ['JUMPER-SMT_3_NO','JUMPER-SMT_3_1-NC_TRACE','SOLDER-JUMPER']){
    const next=sensor();next.componentFor('','JP3').model=model;
    const b=card(next,'R1');
    assert.equal(b.assembly.busReview,'conflict');assert.equal(b.calculation.bus.blocked,true);
    assert.match(b.engineer,/默认连通/);
    assert.equal(new BoardPlan(next,plan.saved()).selected().length,0);
  }
});
