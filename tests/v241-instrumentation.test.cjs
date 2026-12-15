const test=require('node:test'),assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {BoardPlan,eligible}=require('../build/test/src/board-plan');
const {componentCard}=require('../build/test/src/reader');
const {previewTrim}=require('../build/test/src/trim-preview');

function fixture(rows){
  const nets=new Map(),parts=[];
  for(const [id,model,pins] of rows){
    parts.push({id,ref:id,model});
    pins.forEach(([pinName,n],pos)=>{
      if(!nets.has(n))nets.set(n,{name:n,id:n,endpoints:[]});
      nets.get(n).endpoints.push({componentId:id,pin:String(pos+1),pinName});
    });
  }
  return new CircuitIndex(parts,[...nets.values()]);
}
const card=(i,ref)=>componentCard(i,i.componentFor('',ref));
const host=['J99','CONNECTOR',[['1','DAT'],['2','CLK'],['3','IN_A'],['4','IN_B'],['5','X'],['6','Y']]];
const bus=[['SCL','CLK'],['SDA','DAT']];
test('多通道电流检测按差分脚配对，不依赖位号或线路名称。跨通道、同网及并联电阻均不能套用',()=>{
  for(const condition of ['valid','crossed','shorted','parallel']){
    const input=condition==='crossed'?'IN_D':condition==='shorted'?'IN_A':'IN_B';
    const rows=[['U77','INA3221AIRGVR',[...bus,['VIN+1','IN_A'],['VIN-1','IN_B'],['VIN+2','IN_C'],['VIN-2','IN_D']]],
      ['R12','0.05ohm',[['1','IN_A'],['2',input]]],host];
    if(condition==='parallel')rows.push(['R13','0.05ohm',[['1','IN_A'],['2','IN_B']]]);
    const i=fixture(rows),r=card(i,'R12');
    if(condition==='valid'){
      assert.match(r.engineer,/第 1 路/);assert.match(card(i,'U77').engineer,/R12 对应/);
      assert.deepEqual(previewTrim(i,new BoardPlan(i),'电流检测').items.map(x=>x.refs).sort(),['R12','U77']);
    }else assert.doesNotMatch(r.engineer,/分流电阻/);
    assert.notEqual(r.calculation?.type,'sense');
  }
});
test('集成采样芯片不使用外接分流器公式，同极性的并联电流端不同网时撤回判断',()=>{
  for(const bad of [false,true]){
    const i=fixture([['IC3','INA260',[...bus,['IN+','IN_A'],['IN+',bad?'X':'IN_A'],['IN-','IN_B'],['GND','GND'],['VS','3V3']]],host]);
    const u=card(i,'IC3');assert.equal(u.engineer.includes('内置分流器'),!bad);
    assert.notEqual(u.calculation?.type,'sense');
  }
});
test('线圈与续流二极管需要核对两个端点和方向。反接、悬空、改用 PNP 均不能沿用原解释',()=>{
  for(const mode of ['ok','reversed','disconnected','pnp']){
    const reverse=mode==='reversed';
    const i=fixture([['Q12',mode==='pnp'?'PNP':'NPN',[['B','X'],['E','GND'],['C','OUT']]],
      ['K13','RELAY',[['A1','5V'],['A2',mode==='disconnected'?'OTHER':'OUT'],['NC','NC_PATH']]],
      ['D18','DIODE',[['A',reverse?'5V':'OUT'],['K',reverse?'OUT':'5V']]],host]);
    assert.equal(card(i,'Q12').engineer.includes('D18 反向并在'),mode==='ok');
    assert.equal(card(i,'D18').assembly.feature==='继电器线圈的续流二极管',mode==='ok');
    if(mode==='ok'){
      const plan=new BoardPlan(i);
      const p=previewTrim(i,plan,'继电器');
      assert.deepEqual(p.items.map(x=>x.refs).sort(),['D18','K13','Q12']);
      assert(!plan.features.some(eligible));
    }
  }
});
test('摇杆滑动端必须独立，按压功能需要独立的接线依据',()=>{
  for(const mode of ['ok','tied','noButton']){
    const i=fixture([['S9','JOYSTICK',[['H+','3V3'],['H-','GND'],['H','X'],['V+','3V3'],['V-','GND'],
      ['V',mode==='tied'?'X':'Y'],['SEL+',mode==='noButton'?'OPEN':'CLK'],['SEL-','GND']]],host]);
    const r=card(i,'S9');
    assert.equal(r.assembly.feature==='双轴摇杆',mode!=='tied');
    assert.equal(r.beginner.includes('按下摇杆'),mode==='ok');
  }
});
