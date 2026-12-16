const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {CircuitIndex,parseJlcNetlist}=require('../build/test/src/circuit');
const {pathImpact}=require('../build/test/src/path-impact');
const {componentCard}=require('../build/test/src/reader');
const {BoardPlan}=require('../build/test/src/board-plan');
const {previewTrim}=require('../build/test/src/trim-preview');
const {readAnalysis}=require('../build/test/src/analysis');
const {netReference}=require('../build/test/src/card-summary');
const part=(ref,model,pins,extra={})=>({id:ref,Designator:ref,DeviceName:model,...extra,
  pins:Object.entries(pins).map(([name,net],i)=>({number:String(i+1),name,net}))});
const circuit=(...parts)=>parseJlcNetlist(JSON.stringify({components:parts}));
const check=(i,...ids)=>pathImpact(i,new Set(ids));
const jumper=(ref,a,b,value='0R',extra={})=>part(ref,'resistor',{1:a,2:b},{Value:value,...extra});
const port=part('J1','USB connector',{VBUS:'VBUS',GND:'GND'});
const fuse=part('F1','fuse',{1:'x',2:'VBUS'});
const reg=part('U1','LDO',{VIN:'x',GND:'GND',VOUT:'3V3'});
const load=part('U2','MCU',{VDD:'3V3',GND:'GND',GPIO1:'x1',GPIO2:'x2'});
const far=part('J2','pin header',{data:'y',ground:'GND'});

test('电源以真实入口为起点，保险丝与稳压器按方向级联，保留目标优先，预演完全只读',()=>{
  const i=circuit(port,fuse,reg,load),p=new BoardPlan(i);
  const signature=()=>JSON.stringify([[...i.components],[...i.nets],p.saved()]);
  const before=signature(),r=previewTrim(i,p,'F1','U2');
  assert.equal(r.impact.changes.length,1);
  const c=r.impact.changes[0];
  assert.equal(c.state,'lost');assert(c.protected);
  assert.equal(c.flow,'power');
  assert.deepEqual(c.before.parts,['J1','F1','U1','U2']);
  assert.deepEqual(c.before.nets,['VBUS','x','3V3']);
  assert.equal(signature(),before);
  assert.equal(check(i,'U1').changes[0].state,'lost');
  assert.equal(check(i,'U2').changes[0].state,'removed');
  assert.equal(check(circuit(port,fuse,load,part('U1','LDO',{VIN:'3V3',GND:'GND',VOUT:'x'})),'F1').changes.length,0);
  assert.equal(check(circuit(port,fuse,load,part('U1','LDO',{VIN:'x',GND:'drift',VOUT:'3V3'})),'F1').changes.length,0);
});

test('有并联路径、同时断开、已标不装、断开的焊桥、电容和共用芯片均能区分',()=>{
  const run=(bypass,...ids)=>check(circuit(port,fuse,reg,load,bypass),'F1',...ids).changes[0];
  const bypass=jumper('R1','VBUS','x');
  assert.deepEqual(run(bypass).after.parts,['J1','R1','U1','U2']);
  assert.equal(run(bypass,'R1').state,'lost');
  for (const p of [jumper('R1','VBUS','x','0R',{DNP:true}),jumper('R1','VBUS','x','10k'),
    part('C1','capacitor',{1:'x',2:'VBUS'}),part('SJ1','SOLDER BRIDGE',{1:'x',2:'VBUS'}),
    part('U8','custom',{PA2:'x',PB1:'VBUS'}),part('U9','MCU',{VDD:'x',VCC:'VBUS'})])
    assert.equal(run(p).state,'lost',p.id);
  const second=part('J4','connector',{VIN:'x',GND:'GND'});
  assert.deepEqual(run(second).after.parts,['J4','U1','U2']);
});

test('同一颗芯片的不同脚不会互通，同名独立网络和不同参考电压不能当作替代通路',()=>{
  const r=jumper('R1','x1','y','330'),peer=jumper('R2','x2','y','330');
  const i=circuit(load,r,peer,far);
  assert.equal(check(i,'R1').changes.find(c=>c.from==='U2.3'&&c.to==='J2.1').state,'lost');
  const j=circuit(load,far,jumper('R1','x1',{name:'y',id:'other',scope:'sheet:other'}));
  assert.equal(check(j,'R1').changes.length,0);
  const pull=jumper('R1','3V3','x1','10k'), other=jumper('R2','5V','x1','4k7');
  assert.equal(check(circuit(load,pull,other),'R1').changes[0].state,'lost');
  const more=jumper('R3','3V3','x1','4k7');
  assert.equal(check(circuit(load,pull,other,more),'R1').changes[0].state,'parallel');
  assert.equal(check(circuit(load,pull,other,more),'R3','R1').changes[0].state,'lost');
});

test('固定起止脚，枚举 32 种有环网络，替代路径与独立的传递闭包结果一致',()=>{
  const graph=[['x1','j'],['j','y'],['x1','k'],['k','y'],['j','k']];
  for (let mask=0;mask<32;mask++) {
    const edges=graph.filter((_,i)=>mask&(1<<i));
    const names=['x1','y','j','k'];
    const connected=new Set(['x1']);
    for(let n=0;n<names.length;n++) for (const [a,b] of edges) {
      if (connected.has(a)) connected.add(b);
      if (connected.has(b)) connected.add(a);
    }
    const i=circuit(load,far,jumper('R0','x1','y','33'),...edges.map(([a,b],k)=>jumper('R'+(k+1),a,b,'33')));
    const result=check(i,'R0');
    assert.equal(result.changes.length,1);
    assert.equal(result.changes[0].state,connected.has('y')?'parallel':'lost');
    assert(!result.changes[0].after?.parts.includes('R0'));
    const shuffled=new CircuitIndex([...i.components.values()].reverse(),[...i.nets.values()].reverse().map(n=>({...n,endpoints:n.endpoints.slice().reverse()})));
    assert.deepEqual(check(shuffled,'R0'),result);
  }
});

test('只限十级，超长备用路径保留未知结论，重复位号不出确定断路结论',()=>{
  const long=Array.from({length:12},(_,n)=>jumper('R'+(n+1),n?'j'+n:'x1',n===11?'y':'j'+(n+1),'22'));
  const r=jumper('R0','x1','y','33');
  const limited=check(circuit(load,far,r,...long),'R0');
  assert(limited.limited);assert.equal(limited.changes[0].state,'unknown');
  const dup={...far,id:'J-other',sheetId:'other'};
  assert(check(circuit(load,far,dup,r),'R0').limited);
  assert(!check(circuit(load,far,dup,r),'R0').changes.length);
});

test('真实示例的 F1、R2、R8 在同一图上分别指向电源、灯和接口',()=>{
  const i=parseJlcNetlist(fs.readFileSync('examples/assembly-options.netlist.json','utf8'));
  for(const [id,flow,parts] of [['f1','power',['j1','f1','u1']],['r2','signal',['u1','r2','d1']],['r8','signal',['u1','r8','j2']]]){
    const [r]=check(i,id).changes;
    assert.equal(r.flow,flow);assert.deepEqual(r.before.parts,parts);assert.equal(r.state,'lost');
  }
});

test('库说明必须有独立供电、接地、两根通信线和有效外接端点作证',()=>{
  const make=(alt={},omit=false)=>{
    const u=part('U3','device',{VDD:'3V3',GND:'GND',SDA:'a',SCL:'b',...alt},{Description:'humidity sensor'});
    const j=part('J1','pin header',{supply:'3V3',ret:'GND',data:'a',clock:'b'},{DNP:omit});
    const i=circuit(u,j);return componentCard(i,i.components.get('U3')).assembly.feature;
  };
  assert.match(make(),/湿度/);
  for(const swap of [{VDD:'a'},{GND:'3V3'},{SDA:'b'},{SDA:'open'},{SCL:'open'},{VDDIO:'dead'}])assert.doesNotMatch(make(swap),/湿度/);
  assert.doesNotMatch(make({},true),/湿度/);
});

test('别名归一保留原回答，引脚必须精确命中，错标、重名、带作用域与截断上下文不猜测',()=>{
  const ctx={scope:'component',target:'U6',anchors:[],components:['U6 AMP'],traces:[],truncated:false,
    nets:[{id:'N3',line:'N$1 = U6.6(OUTL+), L1.1'},{id:'N8',line:'N$21 = U6.1(INL+), C5.2'}]};
  const summary={beginner:'功放把声音信号放大，再送给扬声器。',engineer:'U6.1 接 N$21，U6.6 接 N$1，作为音频放大器。',
    pins:[{pin:'1',net:'N$21'},{pin:'6',net:'N$1'}]};
  const read=(s=summary,c=ctx)=>readAnalysis(JSON.stringify({answer:s.engineer,citations:['N8','N3'],cardSummary:s}),c,true);
  assert.deepEqual(read().cardSummary.pins.map(r=>r.net),['N8','N3']);
  assert.equal(summary.pins[0].net,'N$21');
  assert(!read({...summary,pins:[{pin:'6',net:'N$21'},summary.pins[1]]}).cardSummary);
  assert(!read(summary,{...ctx,truncated:true}).cardSummary);
  assert.equal(netReference('N$1',{...ctx,nets:[...ctx.nets,{id:'N7',line:'N$1 [sheet:B] = U5.2'}]}),undefined);
  assert.equal(netReference('N$1',{...ctx,nets:[{id:'N6',line:'N$1 [page] = U6.6'}]}),undefined);
  assert.equal(netReference('N$1 extra',ctx),undefined);
  assert.equal(netReference('N$1',ctx),'N3');
});

test('识别传感器用途后仍展示通信复用和选择脚，不替固件确定模式',()=>{
  const raw=fs.readFileSync('examples/validation-v240/holdout/SparkFun_Qwiic_Pressure_Sensor_BMP384-full/original.netlist.json','utf8');
  const i=require('../build/test/src/native-netlist').parseNativeJlcNetlist(raw);
  const card=componentCard(i,i.componentFor('','U1'));
  assert.match(card.beginner,/压力/);
  assert.match(card.engineer,/I²C 与 SPI.*片选.*固件/);
});
