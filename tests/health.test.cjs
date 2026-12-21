'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {inspect,sampling,compare,formatReport}=require('../build/test/src/health');
const {witness}=require('../build/test/pcb/src/live');
const {matchPin}=require('../build/test/pcb/src/pair');
const {paired}=require('../scripts/pair-fixtures.cjs');

test('同一网络标识的名称冲突不能被静默合并后计入匹配',()=>{
  const {asDrawing}=require('../build/test/pcb/src/pair');
  assert.throws(()=>asDrawing({components:{r:{props:{Designator:'R1'},pinInfoMap:{
    1:{netId:'same',net:'VBAT'},2:{netId:'same',net:'GND'}
  }}}}),/不同网名/);
});

function part(ref,x,nets,value='',model=''){
  return {id:ref,uid:ref,ref,model,x,y:0,footprint:'',value,layer:1,angle:0,locked:false,
    pads:nets.map((net,i)=>({id:ref+'.'+(i+1),net,num:String(i+1),x,y:i*24,w:16,h:16,rect:true,angle:0,drill:0}))};
}
function sample(){
  const parts=[part('U2',180,['VBAT','GND'],'','AT32F421G8U7'),
    part('R3',210,['VBAT','V_BAT'],'10k'),part('R4',260,['VBAT','GND'],'1k'),
    part('J1',300,['V_BAT','GND']),part('C1',320,['V_BAT','GND'],'1uF'),
    part('U3',100,['VS_A','VB_A','HO_A'],'','FD6288Q'),
    part('C2',160,['VS_A','VB_A'],'100nF'),part('R14',620,['HO_A','HO_A_P'],'10R'),
    part('Q1',680,['V_BAT','HO_A_P','VS_A']),part('Q2',800,['VS_A','GND'])];
  const board={name:'test',key:'pcb',parts,tracks:[],vias:[],layers:[1,2,15,16],
    outline:{left:0,right:1400,bottom:-500,top:500,radius:0,polygon:[],exact:true},
    keepouts:[],pours:[],pairs:[],widths:[],warnings:[]};
  const nets=new Map();
  for(const p of parts)for(const a of p.pads){
    if(!nets.has(a.net))nets.set(a.net,{id:a.net,name:a.net,endpoints:[]});
    nets.get(a.net).endpoints.push({componentId:p.uid,pin:a.num});
  }
  const drawing={components:parts.map(({uid,ref,value})=>({id:uid,ref,value})),nets:[...nets.values()]};
  const key={project:'prj',sch:'sch',pcb:'pcb'};
  return {drawing,joint:{source:key,target:{...key},title:'测试',board,revision:witness(drawing,board),origin:'live',time:Date.now()}};
}
test('联合体检逐端点匹配，区分 V_BAT 供电和 VBAT 分压，串起实际栅极支路',()=>{
  const pair=sample(),before=structuredClone(pair),report=inspect(pair);
  assert.deepEqual(pair,before);
  assert.equal(report.matched,10);assert.equal(report.checked,report.pins);assert.equal(report.paired,report.nets);
  const adc=report.items.find(i=>i.divider);
  assert.deepEqual(adc.divider,{hi:10000,lo:1000,high:'R3',low:'R4'});
  assert.match(adc.detail,/V_BAT.*U2\.1.*9\.09%/);
  const gate=report.items.find(i=>i.id==='gate:R14');
  assert.deepEqual(gate.pins.map(p=>p.name),['R14.2','Q1.2','U3.3','R14.1']);
  assert.match(gate.detail,/路径待核/);
  assert.match(formatReport(report),/R14\.2 \(HO_A_P\)/);
  assert(!report.items.some(i=>i.title.includes('C1 到 R3')));
  for(const i of report.items)for(const p of i.pins)assert(matchPin(pair.drawing,pair.joint,p).pad);
});
test('阻值差、DNP 和地未同步分别停止分压估算',()=>{
  for(const fix of [p=>p.drawing.components[1].value='100k',p=>p.drawing.components[1].excluded='dnp',
    p=>p.joint.board.parts[2].pads[1].net='V_BAT']){
    const data=sample();fix(data);
    const r=inspect(data);
    assert(!r.items.some(x=>x.divider));
    assert(r.items.some(x=>x.level==='gap'||x.level==='diff'));
  }
});
test('引脚与板侧任一对端变化时整网失配，不生成错误跳转',()=>{
  const pair=sample(),j=pair.joint;
  j.board.parts[2].pads[0].net='V_BAT';
  const r=inspect(pair);
  assert.equal(r.checked,r.pins-1);assert.equal(r.paired,r.nets-2);
  assert(r.items.some(i=>i.level==='diff'&&i.title.startsWith('R4.1')));
  assert(!r.items.some(i=>i.pins.some(p=>/V_?BAT/.test(p.net))));
  assert(!r.items.some(i=>i.divider));
});
test('同网共用焊盘只计一次，不选重复脚号，异网共用不放行',()=>{
  const pair=sample(),p=pair.joint.board.parts[3];
  p.pads.push({...p.pads[1],id:'padExtra'});
  const r=inspect(pair);
  assert.equal(r.checked,r.pins);assert.equal(r.paired,r.nets);
  assert(r.items.some(i=>i.group==='共用脚号'&&!i.pins.length));
  assert(!r.items.some(i=>i.pins.some(a=>a.name==='J1.2')));
  p.pads.at(-1).net='VBAT';
  assert.equal(inspect(pair).paired,r.nets-2);
});
test('跨项目、重复位号、同名异域网络和缺失封装不猜配对',()=>{
  const pair=sample();
  pair.joint.target.project='else';
  assert.throws(()=>inspect(pair),/板组/);
  for(const fix of [p=>p.drawing.components[0].ref='R3',p=>p.joint.board.parts.shift(),
    p=>p.drawing.nets.push({name:'VBAT',id:'other',endpoints:[]})]){
    const data=sample();fix(data);
    const r=inspect(data);assert(!r.items.some(i=>i.divider));assert(r.paired<r.nets);
  }
});
test('分压按上臂偏小、下臂偏大计算，非法输入不出结论',()=>{
  const c={hi:10000,lo:1000};
  const r=sampling(c,24,3.3,1);
  assert.equal(r.nominal,24/11);assert.equal(r.worst,24*1010/10910);assert(r.margin>0);
  assert(sampling(c,36,3.3,1).margin<0);
  for(const t of [-1,100,NaN,Infinity])assert.equal(sampling(c,24,3.3,t),undefined);
  assert.equal(sampling(c,0,3.3,0),undefined);
  assert.equal(sampling({...c,hi:0},12,3.3,1),undefined);
});
test('复查只比较同板组，区分新增、变化和未再出现',()=>{
  const r=inspect(sample());
  assert.deepEqual(compare(r,inspect(sample())),{added:0,changed:0,absent:0});
  assert.equal(compare(r,{...r,key:'else'}),undefined);
  const next=structuredClone(r);next.items[0].detail='已变';next.items[1].id='new';
  assert.deepEqual(compare(r,next),{added:1,changed:1,absent:1});
});
test('改值、改位置与封装换层会使旧报告失效，纯重排不影响',()=>{
  const {joint:j,drawing:d}=sample(),b=j.board;
  b.parts.reverse();assert.equal(witness(d,b),j.revision);
  for(const change of [{value:'new'},{layer:2},{x:0},{assembly:'dnp'}]){
    const c=structuredClone(b);Object.assign(c.parts[1],change);assert.notEqual(witness(d,c),j.revision);
  }
});
test('现有 STM32 样板体检中提供的定位均可通过同网核验',()=>{
  const {j,d}=paired('stm32'),r=inspect({drawing:d,joint:j});
  assert(r.matched>20&&r.paired>30);
  const targets=r.items.flatMap(i=>i.pins);
  assert(targets.length);
  for(const target of targets)assert(matchPin(d,j,target).pad,target.name);
});
