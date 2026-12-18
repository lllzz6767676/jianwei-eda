'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {read,level}=require('../scripts/stage-examples.cjs');
const {CircuitIndex}=require('../build/test/src/circuit');
const {componentCard}=require('../build/test/src/reader');
const {boardGuide}=require('../build/test/src/board-guide');
const {experiment,networkMetric}=require('../build/test/src/network-lessons');
const {stageChange}=require('../build/test/src/stage-analysis');
const ix=d=>new CircuitIndex(d.components,d.nets);
const cc=(d,id)=>{const x=ix(d);return componentCard(x,x.components.get(id));};
const stage=(d,id)=>cc(d,id).lesson?.stage;
const by=(d,id)=>d.components.find(c=>c.id===id);
const wire=(d,id)=>d.nets.find(n=>n.id===id);
function move(d,id,from,to){
  const z=wire(d,from),j=z.endpoints.findIndex(p=>p.componentId===id);assert(j>=0);
  const [e]=z.endpoints.splice(j,1);if(to)wire(d,to).endpoints.push(e);
}
test('I²C 两条线各有两侧上拉，器件、作用、改动及证据相互对应',()=>{
  const d=level();
  for(const id of ['r1','r2','q1','r3','r4','q2']){
    const c=cc(d,id),s=c.lesson.stage;
    assert.equal(s.network.type,'shift');assert.match(c.engineer,new RegExp('若不装 '+id.toUpperCase()));
    assert.match(c.beginner,/时钟.*数据|数据.*时钟/);
    assert.match(c.evidence.join(' '),/3V3/);assert.match(c.evidence.join(' '),/5V/);
    assert.equal(s.network.line,['r1','r2','q1'].includes(id)?'SCL':'SDA');
    assert(s.routes.every(r=>r.steps.every(x=>[...d.components,...d.nets].some(p=>x.key.endsWith(':'+p.id)))));
    assert.deepEqual(s,stage({components:d.components.slice().reverse(),nets:d.nets.slice().reverse().map(n=>({...n,endpoints:n.endpoints.slice().reverse()}))},id));
  }
  assert.equal(boardGuide(ix(d))[2].routes.filter(r=>r.title.includes('电平转换')).length,2);
  const s=stage(d,'q1'),demo=experiment(s.network);
  assert.match(demo.states[0].run(),/关断/);assert.match(demo.states[2].run(),/体二极管/);
  by(d,'r1').value='10k';assert.match(stageChange(s,stage(d,'q1')),/4700.*10000/);
  by(d,'r1').excluded='dnp';assert.match(stageChange(s,stage(d,'q1')),/停用/);
});
test('同名异网、时钟与数据混接、反接、另一通道缺失和歧义均不宣称双向转换',()=>{
  for(const fn of [
    d=>{by(d,'q1').model='P-MOSFET';},d=>{by(d,'q2').excluded='dnp';},
    d=>move(d,'q1','+3V3','+5V'),d=>move(d,'r1','+3V3','GND'),d=>move(d,'u1','SCL_L'),
    d=>{wire(d,'SCL_H').name='SDA_H';},d=>{wire(d,'+5V').name='+1V8';},
    d=>{wire(d,'SCL_H').endpoints.find(e=>e.componentId==='q1').pinName='S';},
    d=>{d.nets.push({id:'copy',name:'+3V3',endpoints:[]});move(d,'r1','+3V3','copy');},
    d=>{by(d,'r1').value='0';},d=>{wire(d,'SDA_L').endpoints[0].pinName='SCL';},
    d=>{for(const n of d.nets)for(const p of n.endpoints)if(p.componentId==='q1')p.pin='1';}
  ]){
    const d=level();fn(d);for(const id of ['q1','r1','r2','q2'])assert.notEqual(stage(d,id)?.network?.type,'shift',String(fn));
  }
});
const direct=()=>read({U1:'MCU',U2:'SENSOR',R1:'10k',R2:'10k',R3:'10k'},{
  '+3V3':'u1.1.VDD u2.1.VDD r1.1 r2.1 r3.1',GND:'u1.2.GND u2.2.GND',
  SCL:'u1.3.SCL u2.3.SCL r1.2 r3.2',SDA:'u1.4.SDA u2.4.SDA r2.2'});
test('同一条 I²C 线的并联上拉按电导累加，电容是假设，弱证据不试算',()=>{
  const d=direct(),s=stage(d,'r1');
  assert.equal(s.network.ohms,5000);assert.match(s.loss,/其余上拉/);
  const ns=Number(/([\d.]+) ns/.exec(experiment(s.network).states[1].run())[1]);
  assert(Math.abs(ns-423.65)<.051);
  move(d,'r3','+3V3','GND');assert(!stage(d,'r1')?.network);
  const e=direct();wire(e,'SCL').name='SDA';assert(!stage(e,'r1')?.network);
});
const reset=()=>read({U1:'MCU',R1:'10k',C1:'100nF'},{
  '+3V3':'u1.1.VDD r1.1',GND:'u1.2.GND c1.1',RST:'u1.3.!RESET r1.2 c1.2'});
test('复位 RC 区分时间常数和假设门限，强驱动或地不同即撤回',()=>{
  const d=reset(),s=stage(d,'r1');
  assert.equal(s.key,stage(d,'c1').key);assert.match(networkMetric(s.network),/1 ms/);
  assert.match(experiment(s.network).states[0].run(),/0.6931 ms/);
  wire(d,'RST').endpoints.push({componentId:'u1',pin:'4',pinName:'OUT'});assert(!stage(d,'c1')?.network);
  const e=reset();e.nets.push({id:'other',name:'GND',endpoints:[]});move(e,'c1','GND','other');assert(!stage(e,'r1')?.network);
});
const supply=()=>read({U1:'MCU',U2:'MCU',C1:'100nF',C2:'10uF'},{
  '+3V3':'u1.1.VCC u2.1.VDD c1.1 c2.1',GND:'u1.2.GND u2.2.VSS c1.2 c2.2'});
test('去耦必须核对芯片的供电和回流，不用网表猜物理距离',()=>{
  const d=supply(),s=stage(d,'c1');
  assert.equal(s.network.type,'supply');
  assert.match(cc(d,'c1').beginner,/U1、U2.*取电.*共用/);assert.match(s.loss,/C2/);
  assert.match(experiment(s.network).states[2].run(),/10 mV/);
  assert.match(cc(d,'c1').evidence.join(' '),/C1\.1/);
  assert(!stage(d,'c2')?.network);
  d.nets.push({id:'other',name:'GND',endpoints:[]});move(d,'c1','GND','other');
  assert(!stage(d,'c1')?.network);
  const e=supply();by(e,'u1').excluded='dnp';by(e,'u2').excluded='dnp';
  assert(!stage(e,'c1')?.network);
});
const xtal=()=>read({U1:'MCU',Y1:'CRYSTAL',C1:'12pF',C2:'24pF',R1:'1M'},{
  GND:'u1.1.GND c1.1 c2.1',A:'u1.2.XIN y1.1 c1.2 r1.1',B:'u1.3.XOUT y1.2 c2.2 r1.2'});
test('晶体跨同一芯片的配对振荡脚，跨接电阻与两颗负载电容的作用不同',()=>{
  const d=xtal(),s=stage(d,'y1');
  assert.match(networkMetric(s.network),/8 pF/);assert.match(stage(d,'r1').role,/跨接/);
  assert.match(experiment(s.network).states[1].run(),/12 pF/);
  wire(d,'A').endpoints[0].pinName='GPIO';assert(!stage(d,'y1')?.network);
  const e=xtal();by(e,'c2').excluded='dnp';assert(!stage(e,'c1')?.network);
});

test('只有晶体连线时只讲可核实的基准，不捏造负载和起振状态',()=>{
  const data=read({Y1:'CRYSTAL',U1:'MCU'},{X1:'u1.1.XI y1.1',X2:'u1.2.XO y1.2'});
  const c=cc(data,'y1');
  assert(!c.lesson?.stage);assert.match(c.beginner,/晶体时钟基准/);
  assert.match(c.needsCheck,/不估算负载/);
  wire(data,'X1').endpoints[0].pinName='GPIO';assert.doesNotMatch(cc(data,'y1').beginner,/晶体时钟基准/);
});
test('复位脚还有其他驱动时保留线路解释，撤回定时试算',()=>{
  const data=reset();
  data.components.push({ref:'Q4',id:'q4',model:'NPN'});
  wire(data,'RST').endpoints.push({componentId:'q4',pin:'1',pinName:'C'});
  const c=cc(data,'c1');assert(!c.lesson?.stage);
  assert.match(c.needsCheck,/不给出确定的复位时间/);assert.match(c.engineer,/Q4/);
});
test('未证实另一侧上拉时，只保留可能的作用，不显示通断试验',()=>{
  const d=level();move(d,'r2','SCL_H');
  const c=cc(d,'q1');assert(!c.lesson?.stage);
  assert.match(c.needsCheck,/不能断言低电平/);assert.match(c.beginner,/可能/);
});
