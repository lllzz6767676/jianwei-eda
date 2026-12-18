'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {amp,mos}=require('../scripts/stage-examples.cjs');
const {CircuitIndex}=require('../build/test/src/circuit');
const {boardGuide}=require('../build/test/src/board-guide');
const {componentCard}=require('../build/test/src/reader');
const {signedGain,metric}=require('../build/test/src/stage-analysis');
const {rehearse}=require('../build/test/src/rehearsal');

const build=d=>new CircuitIndex(d.components,d.nets);
const wire=(d,id)=>d.nets.find(n=>n.id===id);
const part=(d,id)=>d.components.find(c=>c.id===id);
function move(d,id,pin,from,to) {
  const n=wire(d,from),i=n.endpoints.findIndex(e=>e.componentId===id&&e.pin===pin);
  assert(i>=0);
  const [e]=n.endpoints.splice(i,1);
  if(to)wire(d,to).endpoints.push(e);
}
const card=(d,id)=>componentCard(build(d),part(d,id));
const stage=(d,id)=>card(d,id).lesson?.stage;
const analog=d=>boardGuide(build(d))[2].routes.filter(r=>r.title.startsWith('模拟信号'));
const port=(d,id,pin)=>d.nets.flatMap(n=>n.endpoints).find(e=>e.componentId===id&&e.pin===pin);
const flip=d=>({components:d.components.slice().reverse(),nets:d.nets.slice().reverse().map(n=>({...n,endpoints:n.endpoints.slice().reverse()}))});

test('same feedback parts, different signal and reference give different signed small-signal gains',()=>{
  for(const inv of [false,true]){
    const d=amp(inv),a=stage(d,'u1');
    assert.equal(signedGain(a.gain),inv?-2:3);
    assert.match(metric(a),/7.958 kHz/);
    for(const id of ['u1','r1','r2','c1']){
      assert.equal(stage(d,id).key,a.key);
      assert.match(card(d,id).beginner,inv?/反向变化约 20 mV/:/同向变化约 30 mV/);
      assert.match(card(d,id).engineer,inv?/−R2\/R1 = -2/:/1 \+ R2\/R1 = 3/);
      assert.match(card(d,id).engineer,/线性区/);
    }
    assert.equal(stage(d,'r1').role,inv?'反相输入电阻':'反馈下臂电阻');
    assert.equal(stage(d,'r2').role,'负反馈电阻');
    assert.equal(stage(d,'c1').role,'反馈支路电容');
    assert.match(stage(d,'r2').loss,/断开这条直流负反馈/);
    assert.equal(rehearse(build(d),{id:'r2',pin:'1'}).available,false);
  }
});
test('explicit channel, pin name and supply mapping only, never infer by pin number',()=>{
  const d=amp();
  part(d,'u1').model='LM358';
  for(const names of [['OUTA','INA-','INA+'],['1OUT','IN1-','IN1+'],['AOUT','A-IN','A+IN']]){
    names.forEach((name,i)=>{port(d,'u1',String(i+1)).pinName=name;});
    assert.equal(signedGain(stage(d,'r2').gain),3);
  }
  port(d,'u1','1').pinName='BOUT';
  assert(!stage(d,'r2'));
  assert.match(card(d,'r2').needsCheck,/同一通道/);
  assert(!analog(d).length);
});
test('disconnected, shorted, loaded, ambiguous and unpopulated feedback never prove gain',()=>{
  for(const damage of [
    d=>{part(d,'u1').model='LM393';},
    d=>{part(d,'u1').description='COMPARATOR';},
    d=>{part(d,'r1').excluded=true;},
    d=>{part(d,'c1').value='?';},
    d=>{part(d,'r1').value='0R';},
    d=>{delete port(d,'u1','2').pinName;},
    d=>{port(d,'u1','4').pin='3';},
    d=>move(d,'u1','4','GND'),
    d=>move(d,'u1','5','+5V'),
    d=>move(d,'j1','3','SENSE'),
    d=>move(d,'u1','3','SENSE','FB_A'),
    d=>move(d,'r2','2','AMP_OUT','SENSE'),
    d=>move(d,'r2','2','AMP_OUT'),
    d=>move(d,'r1','2','GND','AMP_OUT'),
    d=>move(d,'c1','2','AMP_OUT','GND'),
    d=>move(d,'c2','1','SAMPLE','FB_A'),
    d=>{wire(d,'AMP_OUT').endpoints.push({componentId:'u2',pin:'7',pinName:'OUT'});}
  ]){
    const d=amp(); damage(d);
    for(const id of ['u1','r1','r2','c1'])assert(!stage(d,id)?.gain,String(damage));
    assert.equal(analog(d).length,0,String(damage));
  }
});
test('direct unity feedback has its own conditions and does not claim an Rf ratio',()=>{
  const d=amp();
  move(d,'u1','2','FB_A','AMP_OUT');
  d.nets=d.nets.filter(n=>n.id!=='FB_A');
  for(const n of d.nets)n.endpoints=n.endpoints.filter(e=>!['c1','r1','r2'].includes(e.componentId));
  wire(d,'AMP_OUT').name='VOUT';
  assert(stage(d,'u1').follower);
  assert.match(card(d,'u1').engineer,/增益为 1/);
  assert(!stage(d,'u1').gain);
  assert.equal(analog(d).length,1);
});
test('ADC filter joins only at exact net identity, keeps IN and OUT, rejects extra sampling loads',()=>{
  const d=amp(),[path]=analog(d);
  assert.deepEqual(path.steps.map(p=>p.label),['SENSE','U1.IN+','U1.OUT','AMP_OUT','R3','SAMPLE','U2.ADC1']);
  assert.equal(path.focus,'net:SENSE');
  assert.equal(stage(d,'c2').role,'对地滤波电容');
  assert.equal(stage(d,'r3').role,'采样串联电阻');
  assert.match(metric(stage(d,'c2')),/100 µs.*1.592 kHz/);
  assert.deepEqual(analog(amp(true))[0].steps.slice(0,3).map(p=>p.label),['SENSE','R1','U1.IN-']);
  d.nets.push({id:'different',name:'AMP_OUT',endpoints:[{componentId:'j1',pin:'8'}]});
  move(d,'r3','1','AMP_OUT','different');
  assert(stage(d,'r3').filter);
  assert.equal(analog(d).length,0);
  wire(d,'SAMPLE').endpoints.push({componentId:'j1',pin:'9'});
  assert(!stage(d,'c2'));
});
test('rehearse recomputes gain and RC, retracts invalid claims on selected and neighboring parts, leaves original intact',()=>{
  const d=amp(),ix=build(d),target={id:'r2',pin:'1'},old=JSON.stringify(d);
  const val=rehearse(ix,target,{type:'value',ohms:'40k'});
  assert.match(val.broken,/增益 3 倍.*7.958 kHz.*增益 5 倍.*3.979 kHz/);
  assert.doesNotMatch(val.broken,/电流约为/);
  assert.match(rehearse(ix,{id:'r3',pin:'1'},{type:'value',ohms:'2k'}).broken,/200 µs.*795.8 Hz/);
  for(const change of [{type:'omit'},{type:'move',net:'SENSE'}]){
    const r=rehearse(ix,target,change);
    assert.match(r.broken,/停用原计算/);
    assert(!r.calls.some(s=>s.includes('同相放大')));
    assert(!r.available);
  }
  const extra=rehearse(ix,{id:'c2',pin:'1'},{type:'move',net:'FB_A'});
  assert.equal(extra.calls.filter(s=>s.includes('同相放大')).length,1);
  assert.equal(JSON.stringify(d),old);
});
test('N low-side and P high-side separate gate drive, bias and current paths',()=>{
  for(const p of [false,true]){
    const d=mos(p),s=stage(d,'q1');
    assert.equal(s.gate.pChannel,p);
    assert.equal(stage(d,'r5').role,p?'栅源上拉电阻':'栅源下拉电阻');
    assert.equal(stage(d,'r4').role,'栅极串联电阻');
    assert.match(card(d,'r4').beginner,/负载电流不经过/);
    assert.equal(stage(d,'r6').role,'受控支路负载电阻');
    assert.deepEqual(s.routes[1].steps.map(x=>x.label),p?['+5V','Q1','LOAD','R6','GND']:['+5V','R6','LOAD','Q1','GND']);
    assert.match(s.routes[0].steps[0].label,/U1.GPIO7/);
    assert.match(card(d,'q1').engineer,/VGS/);
    assert.match(stage(d,'r5').loss,/悬空/);
  }
});
test('unverified polarity, missing drive or bias, and multiple loads suppress gate prediction',()=>{
  for(const damage of [
    d=>{part(d,'q1').model='MOSFET';},
    d=>{part(d,'q1').description='P-CHANNEL';},
    d=>{part(d,'r5').excluded=true;},
    d=>{port(d,'q1','3').pinName='?';},
    d=>move(d,'r5','2','GND','+5V'),
    d=>move(d,'u1','2','GND'),
    d=>move(d,'u1','1','+5V'),
    d=>move(d,'j1','1','+5V','LOAD'),
    d=>move(d,'r6','1','+5V','GND')
  ]){const d=mos();damage(d);assert(!stage(d,'q1')?.gate,String(damage)); assert(!stage(d,'r4')?.gate,String(damage));}
});
test('stage explanations and guide stay stable under component, net and endpoint permutations',()=>{
  for(const d of [amp(),amp(true),mos(),mos(true)]){
    const alt=flip(d);
    for(const c of d.components){
      const a=stage(d,c.id);
      if(a)assert.deepEqual(stage(alt,c.id),a);
    }
    assert.deepEqual(boardGuide(build(alt)),boardGuide(build(d)));
  }
});

test('two-stage small-signal magnitude uses parallel feedback, unity term and independent RC roll-off',()=>{
  const {chainAt}=require('../build/test/src/stage-analysis');
  const non=analog(amp())[0].chain,inv=analog(amp(true))[0].chain;
  assert.equal(chainAt(non,0).combined,3);
  assert.equal(chainAt(inv,0).combined,2);
  const fc=1/(2*Math.PI*1000*100e-9);
  assert(Math.abs(chainAt(non,fc).ratio-Math.SQRT1_2)<1e-12);
  const fp=1/(2*Math.PI*20000*1e-9);
  assert(Math.abs(chainAt(non,fp).amp-Math.sqrt(5))<1e-12);
  assert(Math.abs(chainAt(inv,fp).amp-Math.sqrt(2))<1e-12);
  assert.equal(chainAt(non,Infinity),undefined);
  assert.equal(chainAt(inv,-1),undefined);
  const d=amp();move(d,'c1','1','FB_A');move(d,'c1','2','AMP_OUT');
  assert.equal(chainAt(analog(d)[0].chain,10000).amp,3);
});

function uno(){
  return require('../build/test/src/circuit').parseJlcNetlist(JSON.stringify(require('../examples/uno-rev3/original.netlist.json')));
}
test('real UNO Rev3 traces power selector back to the comparator and separates the shared indicator buffer',()=>{
  const ix=uno(),lookup=ref=>componentCard(ix,ix.componentFor('',ref));
  const u=lookup('U5'),t=lookup('T1');
  assert.equal(u.lesson.stage.key,t.lesson.stage.key);
  assert.equal(u.lesson.stage.compare.threshold,6.6);
  assert.match(t.beginner,/USBVCC.*\+5V.*U5.*GATE_CMD/);
  assert.match(t.engineer,/T1\.3.*U5\.1.*6\.6 V/);
  assert.match(u.engineer,/RN1A.*RN1B.*6\.6 V.*SCK.*RN2A/);
  assert.match(u.lesson.stage.loss,/同时失去/);
  assert(!t.lesson.stage.routes.some(r=>r.name.startsWith('B 路')));
  const g=boardGuide(ix);
  assert.equal(g[3].routes.filter(r=>r.title.includes('U5 → T1')).length,1);
  assert(g[2].routes.find(r=>r.title.includes('SCK → L')).steps.some(s=>s.label==='RN2A'));
  assert(g[2].routes.find(r=>r.title.includes('VIN → T1')).steps.some(s=>s.label==='T1.3'));
  for(const r of g.flatMap(g=>g.routes))for(const s of r.steps)assert(s.key.startsWith('net:')?ix.nets.has(s.key.slice(4)):ix.components.has(s.key.slice(10)));
});
test('UNO extra divider load or missing gate proof withdraws comparison but preserves the other channel',()=>{
  for(const change of [
    ix=>ix.netFor({name:'CMP'}).endpoints.push({componentId:'unknown',pin:'1'}),
    ix=>{ix.componentFor('','RN1').excluded='dnp';},
    ix=>{ix.netFor({name:'GATE_CMD'}).endpoints.find(e=>e.componentId==='T1').pinName='S';}
  ]){
    const ix=uno();change(ix);
    const c=ref=>componentCard(ix,ix.componentFor('',ref));
    assert(!c('T1').lesson?.stage?.compare);
    assert(!c('U5').lesson?.stage?.compare);
    assert.doesNotMatch(c('U5').engineer,/6\.6 V/);
    assert.match(c('U5').engineer,/电压跟随器/);
  }
});

test('native imports restore the exact part number only with matching symbol, package and eight labeled pins',()=>{
  const {parseNativeJlcNetlist}=require('../build/test/src/native-netlist');
  const source=structuredClone(require('../examples/uno-rev3/original.netlist.json'));
  const sym=source.components.U5;
  Object.assign(sym.props,{DeviceName:'linear_LMV358?*_MM',Name:'LMV358IDGKR','Origin Footprint':'MSOP08',Value:''});
  for(const c of Object.values(source.components)){
    if(c.props.DeviceName==='TP_SP')Object.assign(c.props,{DeviceName:'SmartPrj_TP_SP_',Name:'TP_SP','Origin Footprint':'TP-SP'});
  }
  const read=d=>parseNativeJlcNetlist(JSON.stringify(d));
  const ix=read(source);
  assert.equal(componentCard(ix,ix.components.get('T1')).lesson.stage.compare.threshold,6.6);
  for(const change of [
    c=>c.props['Origin Footprint']='DIP8',
    c=>c.props.Name='LMV358?',
    c=>c.props.Value='LM393',
    c=>c.pinInfoMap['7'].name='IN',
    c=>c.pinInfoMap['3'].number='2'
  ]){
    const d=structuredClone(source);change(d.components.U5);
    assert.notEqual(read(d).components.get('U5').value,'LMV358IDGKR');
  }
  source.components.TP_GATE.props['Origin Footprint']='unknown';
  const bad=read(source);
  assert(!componentCard(bad,bad.components.get('T1')).lesson?.stage?.compare);
});
test('role lookup matches the same validated card and does not list a disconnected feedback resistor',()=>{
  const data=amp(),roles=new Map();
  boardGuide(build(data),roles);
  assert.equal(roles.get('r2'),'负反馈电阻');
  assert.equal(roles.get('c2'),'对地滤波电容');
  move(data,'r2','2','AMP_OUT','SENSE');
  const changed=new Map();boardGuide(build(data),changed);
  assert.notEqual(changed.get('r2'),'负反馈电阻');
});
