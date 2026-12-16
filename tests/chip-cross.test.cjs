const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {chipInsight,observedPins,identifyChip,documentation,capabilities}=require('../build/test/src/chip-facts');
const {decideChip}=require('../build/test/src/cross-review');
const {groundedCardSummary}=require('../build/test/src/card-summary');
const {componentCard}=require('../build/test/src/reader');
const {BoardPlan}=require('../build/test/src/board-plan');
const part={id:'a',ref:'U2',model:'CAP1188'},other={id:'b',ref:'J3',model:'header'};
const nets=['SDA','SCL','3V3','GND'].map((name,i)=>({id:'n'+i,name,endpoints:[{componentId:'a',pin:String(i+1),pinName:name},{componentId:'b',pin:String(i+1)}]}));
const index=(p=part,ns=nets,b=other)=>new CircuitIndex([b,p],ns);
test('原厂链接只匹配独立型号，不能从描述、模糊后缀和冲突料号推导',()=>{
  assert.equal(identifyChip(part).title,'电容触摸检测');
  assert(identifyChip(part).doc.url.endsWith('/CAP1188'));
  for(const model of ['XCAP1188','CAP11881','CAP1188A',''])assert(!documentation({...part,model,description:'CAP1188'}));
  assert(!identifyChip({...part,value:'MAX31865'}));
  assert(!identifyChip({...part,description:'Thermocouple amplifier'}));
  assert(!identifyChip({...part,model:'',description:'Compatible with CAP1188 cap touch controller'}));
  assert(!identifyChip({...part,ref:'C5'}));
  assert.equal(new Set(capabilities).size,capabilities.length);
});
test('区分芯片能力和实接网络，复排不改结果，不能引入省装项',()=>{
  const i=index(),f=chipInsight(i,part);
  assert.equal(f.lines.length,4);
  assert.deepEqual(f,chipInsight(index(part,nets.slice().reverse()),part));
  assert.match(f.lines[0],/U2\.1 .*SDA.*J3\.1/);
  assert.deepEqual(new BoardPlan(i).selected(),[]);
  assert.equal(componentCard(i,part).chip.doc.name,'CAP1188');
  const mystery={...part,model:'XUnknown'};
  assert(!chipInsight(index(mystery),mystery).info);
  assert(!chipInsight(index(part,nets.slice(0,2)),part).info);
  const desc={...mystery,description:'Digital temperature sensor'};
  assert.equal(chipInsight(index(desc),desc).info.basis,'元件库描述');
  assert(!chipInsight(index(desc),desc).info.doc);
});
test('排除同名网络冲突、悬空、重复引脚和不装配器件',()=>{
  assert.deepEqual(observedPins(index(part,[...nets,{...nets[0],id:'x'}]),part),[]);
  assert.deepEqual(observedPins(index(part,nets.map(n=>({...n,name:'BUS'}))),part),[]);
  assert.deepEqual(observedPins(index(part,nets,{...other,excluded:'dnp'}),part),[]);
  assert.deepEqual(observedPins(index(),{...part,excluded:'no-bom'}),[]);
  assert.deepEqual(observedPins(index(part,nets.map(n=>({...n,endpoints:n.endpoints.slice(0,1)}))),part),[]);
});
const title='电容触摸检测';
const ctx={scope:'component',target:'U2',components:['U2 CAP1188','J3 HEADER'],traces:[],anchors:[],nets:[{id:'N1',line:'SDA = U2.1(SDA), J3.1'},{id:'N2',line:'SCL = U2.2(SCL), J3.2'}]};
const s={capability:title,beginner:'电容触摸检测用于感知手指靠近电极。',engineer:'电容触摸检测，U2.1 接 SDA，U2.2 接 SCL。',pins:[{pin:'1',net:'N1'},{pin:'2',net:'N2'}]};
const v=(model,summary=s)=>({model,summary});
test('双模型先逐脚验真，再核对用途；拒绝错脚、同网络和重复来源',()=>{
  const a=groundedCardSummary(s,ctx,['N1','N2']);
  assert.deepEqual(a,s);
  const bad=groundedCardSummary({...s,pins:[{pin:'1',net:'N2'},s.pins[1]]},ctx,['N1','N2']);
  assert.equal(bad,undefined);
  for(const row of [{model:'B',summary:bad},v('A'),v('B',{...s,pins:[s.pins[0],s.pins[0]]}),v('B',{...s,engineer:'不是'+s.engineer}),v('B',{...s,capability:'伪造'})]){
    assert.equal(decideChip([v('A',a),row],title).status,'insufficient');
  }
  assert.equal(decideChip([v('A'),v('B')],title).status,'agree');
  assert.equal(decideChip([v('A'),v('B')],'其他器件').status,'conflict');
});
test('双模型分歧不替换本机讲解，三模型按多数且不越过本机冲突',()=>{
  const different=v('C',JSON.parse(JSON.stringify(s).replaceAll(title,'热电偶测温')));
  assert.equal(decideChip([v('A'),different]).status,'disagree');
  assert.equal(decideChip([different,v('B'),v('A')]).title,title);
  assert.equal(decideChip([different,v('B'),v('A')],'热电偶测温').status,'conflict');
});
