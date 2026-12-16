'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {componentCard}=require('../build/test/src/reader');
const {boardGuide}=require('../build/test/src/board-guide');
const {parseNativeJlcNetlist}=require('../build/test/src/native-netlist');
const {fraction}=require('../build/test/src/circuit-lesson');
const demo=()=>parseNativeJlcNetlist(JSON.stringify(require('../examples/learn.netlist.json')));
function edit(fn){
  const ix=demo();
  fn(ix.components,ix.nets);
  return new CircuitIndex([...ix.components.values()],[...ix.nets.values()]);
}
const card=(ix,id)=>componentCard(ix,ix.components.get(id));
const add=(ix,id,componentId,pin,pinName=pin)=>ix.get(id).endpoints.push({componentId,pin,pinName});
test('反馈上臂、下臂与芯片从同一组端点解释，区分比例和实际输出',()=>{
  const i=demo(),a=card(i,'r2'),b=card(i,'r3'),u=card(i,'u1');
  assert.match(a.beginner,/R2.*上臂.*R3.*U1.FB.*15\.75%.*变低/);
  assert.match(b.beginner,/R3.*下臂.*R2.*U1.FB.*15\.75%.*变高/);
  assert.match(u.beginner,/12V.*\+5V.*R2.*R3.*U1.FB/);
  assert.deepEqual(a.lesson.divider,b.lesson.divider);
  assert.deepEqual(a.lesson.divider,u.lesson.divider);
  assert.equal(fraction(100000,18700),'15.75%');
  assert(a.evidence.some(line=>line.includes('R2.2')&&line.includes('R3.1')&&line.includes('U1.1')));
  assert(!a.needsModelSummary&&!b.needsModelSummary);
});
test('改阻值、交换电阻相对位置、改变位号与引脚顺序后重新推导',()=>{
  const ix=edit((c,n)=>{
    c.get('r2').value='4K7';c.get('r2').ref='R932';
    c.get('r3').value='4K7';c.get('r3').ref='R14';
    const a=n.get('+5V').endpoints.find(e=>e.componentId==='r2');
    const b=n.get('GND').endpoints.find(e=>e.componentId==='r3');
    [a.componentId,b.componentId]=[b.componentId,a.componentId];
    [a.pin,b.pin]=[b.pin,a.pin];n.get('FB').endpoints.reverse();
  });
  assert.match(card(ix,'r2').beginner,/R932.*下臂.*R14.*50\.00%/);
  assert.match(card(ix,'r3').beginner,/R14.*上臂.*R932/);
});
test('反馈同名但接错、负载分叉、DNP、短路和缺值时均不许算简单比例',()=>{
  for(const mutate of [
    (_,n)=>n.get('FB').endpoints.find(p=>p.componentId==='u1').pinName='EN',
    (_,n)=>n.get('+5V').endpoints.find(p=>p.componentId==='u1').pinName='NC',
    (_,n)=>add(n,'FB','u2','81','GPIO5'),
    (c)=>c.get('r2').excluded='dnp',
    (c)=>c.get('r3').value='0R',
    (c)=>c.get('r3').value='待定',
    (_,n)=>add(n,'FB','u1','9','FB'),
    (c,n)=>{c.set('z',{ref:'R90',id:'z',value:'10K',model:'Resistor'});add(n,'FB','z','1');add(n,'GND','z','2');},
    (_,n)=>{n.get('FB').endpoints=n.get('FB').endpoints.filter(e=>e.componentId!=='u1');}
  ]){
    const ix=edit(mutate);
    for(const part of ['r2','r3','u1'])assert.equal(card(ix,part).lesson?.divider,undefined,String(mutate));
    assert(!boardGuide(ix).flatMap(s=>s.routes).some(r=>r.title.includes('反馈分压')));
  }
});
test('跨上臂的电容单独说明瞬态作用，移到别的网络就保留疑问',()=>{
  function board(dest){return edit((c,n)=>{
    c.set('cx',{ref:'C22',id:'cx',value:'1nF',model:'电容'});
    add(n,'FB','cx','1');add(n,dest,'cx','2');
  });}
  const yes=board('+5V');
  assert.match(card(yes,'cx').beginner,/C22.*R2.*变化.*R3/);
  assert.equal(card(yes,'r2').lesson.divider.rBottom,18700);
  assert(!card(board('RUN'),'cx').lesson?.divider);
});
test('同一张图里的 10k 按连接区分复位上拉和模拟输入 RC，也能沿按键找到主控',()=>{
  const i=demo();
  assert.match(card(i,'r6').lesson.title,/上拉.*复位/);
  assert.match(card(i,'r7').lesson.title,/低通/);
  assert.match(card(i,'c1').engineer,/100 µs/);
  assert.match(card(i,'sw1').lesson.title,/按键/);
  assert(card(i,'sw1').lesson.path.some(p=>p.key==='component:u2'));
  const j=edit((_,n)=>n.get('AIN').endpoints.find(p=>p.componentId==='u2').pinName='PWM');
  assert(!card(j,'r7').lesson?.title.includes('低通'));
});
test('LED 限流要求真实回路，反向标错、只有一端或普通二极管不得套用',()=>{
  assert.match(card(demo(),'r1').lesson.title,/串联限流/);
  for(const fn of [
    (_,n)=>n.get('GND').endpoints.find(e=>e.componentId==='d1').pinName='A',
    (_,n)=>{n.get('GND').endpoints=n.get('GND').endpoints.filter(e=>e.componentId!=='d1');},
    c=>Object.assign(c.get('d1'),{value:'1N4148',model:'Diode'})
  ])assert(!card(edit(fn),'r1').lesson?.title.includes('限流'));
});
test('整图按实际网络 ID 找 I²C 对端，断开一根线或同名跨页都不会补出假连接',()=>{
  const i=demo(),bus=boardGuide(i)[2].routes.find(r=>r.title.includes('I²C'));
  assert.match(bus.summary,/U3/);
  const j=edit((c,n)=>{
    const line=n.get('SDA'),moved=line.endpoints.find(e=>e.componentId==='u3');
    line.endpoints=line.endpoints.filter(e=>e!==moved);
    n.set('other',{id:'other',name:'SDA',scope:'private',endpoints:[moved]});
  });
  const b=boardGuide(j)[2].routes.find(r=>r.title.includes('I²C'));
  assert(!b.steps.some(p=>p.key==='component:u3'));
  assert.match(b.summary,/还没找到/);
});
test('整图供电有起点和负载，导读不修改网表，也不把 DNP 当负载',()=>{
  const i=edit(c=>c.get('u3').excluded='dnp');
  const before=JSON.stringify([...i.nets.values()]);
  const route=boardGuide(i)[0].routes[0];
  assert.match(route.title,/12V.*U1.*\+5V/);
  assert.match(route.summary,/J1.*U2/);
  assert(!route.steps.some(p=>p.key==='component:u3'));
  assert.equal(JSON.stringify([...i.nets.values()]),before);
  assert(boardGuide(new CircuitIndex([],[])).every(s=>!s.routes.length));
});
test('触摸检测需匹配采样电容、外接触摸端和输出，型号相同也不跳过接线核对',()=>{
  const part={id:'ic',ref:'U41',model:'AT42QT1010'};
  const extra=[{id:'cap',ref:'C4',model:'电容',value:'1nF'},{id:'r',ref:'R11',model:'电阻',value:'1k'},{id:'j',ref:'J4',model:'header'}];
  function board(move){
    const nets=['VDD','VSS','OUT','SNS','SNSK','PAD'].map((pinName,i)=>({name:i===1?'GND':pinName,id:pinName,
      endpoints:i===5?[]:[{componentId:'ic',pin:String(i+1),pinName}]}));
    for(const [i,componentId,pin] of [[0,'j','1'],[1,'j','2'],[2,'j','3'],[3,'cap','1'],[move?0:4,'cap','2'],[4,'r','1'],[5,'r','2'],[5,'j','4']])
      nets[i].endpoints.push({componentId,pin});
    return new CircuitIndex([part,...extra],nets);
  }
  assert.match(card(board(false),'ic').beginner,/手指.*PAD.*R11.*C4/);
  assert(!card(board(true),'ic').lesson);
});

test('电源树按级连接并列负载，遇到回路时标记同网并停止展开',()=>{
  const ix=edit((c,n)=>{
    c.set('reg',{id:'reg',ref:'U20',model:'AP2112'});
    c.set('sensor',{id:'sensor',ref:'U50',model:'Sensor'});
    n.set('low',{id:'low',name:'+3V3',endpoints:[]});
    add(n,'+5V','reg','1','IN');add(n,'GND','reg','2','GND');add(n,'low','reg','5','OUT');
    add(n,'low','sensor','2','VDD');add(n,'GND','sensor','1','GND');
  });
  const root=boardGuide(ix)[0].tree;
  assert.deepEqual(root.map(p=>[p.depth,p.rail.label,p.via?.label]),[[0,'12V',undefined],[1,'+5V','U1'],[2,'+3V3','U20']]);
  assert.deepEqual(root[1].loads.map(p=>p.label),['U2.VDD','U3.VDD']);
  assert.equal(root[2].loads[0].label,'U50.VDD');
  const cycle=edit((c,n)=>{
    c.set('reg',{id:'reg',ref:'U20',model:'AP2112'});
    add(n,'+5V','reg','1','IN');add(n,'GND','reg','2','GND');add(n,'12V','reg','5','OUT');
  });
  const loops=boardGuide(cycle)[0].tree;
  assert.equal(loops.length,3);assert(loops.at(-1).shared);
});
