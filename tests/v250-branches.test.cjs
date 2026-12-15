const test=require('node:test');
const assert=require('node:assert/strict');
const {parseNativeJlcNetlist:parse}=require('../build/test/src/native-netlist');
const {componentCard}=require('../build/test/src/reader');
const {BoardPlan,eligible}=require('../build/test/src/board-plan');
const load=id=>structuredClone(require('../examples/validation-v240/'+id+'/original.netlist.json'));
const read=(d,ref)=>{
  const i=parse(JSON.stringify(d));
  return componentCard(i,i.componentFor('',ref));
};
function pin(d,ref,name){
  const ps=Object.values(d.components[ref].pinInfoMap).filter(a=>a.name===name);
  assert.equal(ps.length,1,ref+'.'+name);
  return ps[0];
}
test('voltage divider is derived from the resistor values and rejects a loaded substitution',()=>{
  const d=load('OpenLog_Artemis');
  for(const r of ['R6','R7'])assert.match(read(d,r).engineer,/0\.33333 × VIN/);
  d.components.R6.props.Value='2M';
  assert.match(read(d,'R7').beginner,/50%/);
  d.components.R7.props.Value='TBD';
  assert.doesNotMatch(read(d,'R6').engineer,/V中|0\.33333/);
  d.components.R7.props.Value='2M';
  pin(d,'R7','2').net='GND';
  assert.doesNotMatch(read(d,'R6').engineer,/V中/);
});
test('released reset RC is computed from the grounded capacitor only',()=>{
  const d=load('Qwiic_Micro_OLED');
  assert.match(read(d,'R2').engineer,/10 ms/);
  d.components.C7.props.Value='47nF';
  assert.match(read(d,'R2').engineer,/470 µs/);
  const g=Object.values(d.components.C7.pinInfoMap).find(a=>a.net==='GND');
  g.net='OTHER';
  assert.doesNotMatch(read(d,'R2').engineer,/τ|470 µs/);
  assert.doesNotMatch(read(load('OpenLog_Artemis'),'R29').engineer,/τ/);
});
test('DNP, shared ISP and an encoder channel are independent',()=>{
  const d=load('Qwiic_Twist');
  const reserved=read(d,'R10');
  assert.match(reserved.engineer,/DNP.*R14/);
  assert.ok(reserved.assembly.excluded);
  assert.match(read(d,'R14').engineer,/编程/);
  assert.match(read(d,'R5').engineer,/100 µs/);
  pin(d,'SW1','-B').net='GND';
  assert.doesNotMatch(read(d,'R10').engineer,/仍经 R14/);
  assert.doesNotMatch(read(d,'R14').engineer,/公共正端/);
  assert.match(read(d,'R5').engineer,/100 µs/);
});
test('address jumper center reassignment invalidates both arms while supply swap reverses them',()=>{
  const d=load('holdout/SparkFun_Qwiic_Pressure_Sensor_BMP384-full');
  assert.match(read(d,'R3').assembly.feature,/高电平/);
  const x=pin(d,'JP1','1'),y=pin(d,'JP1','3');
  [x.net,y.net]=[y.net,x.net];
  assert.match(read(d,'R3').assembly.feature,/高电平/);
  assert.match(read(d,'R3').evidence.join(),/JP1\.1/);
  pin(d,'JP1','2').net='NC_REMOVED';
  for(const r of ['R3','R4'])assert.doesNotMatch(read(d,r).assembly.feature,/地址选择/);
});
test('conditional jumper and active-low LED require actual polarity and supply',()=>{
  const d=load('OpenLog_Artemis');
  assert.match(read(d,'R5').engineer,/5V → D2 → R5 → CHG_LED/);
  const a=pin(d,'D2','A'),k=pin(d,'D2','K');
  [a.net,k.net]=[k.net,a.net];
  assert.doesNotMatch(read(d,'R5').assembly.feature,/充电状态/);
  const b=load('Qwiic_Micro_OLED');
  pin(b,'I2C','2').net='GND';
  for(const r of ['R13','R14'])assert.doesNotMatch(read(b,r).assembly.feature,/经焊桥接入/);
});
test('do not collapse the two sides of a translator or the backup battery diode',()=>{
  const d=load('OpenLog_Artemis');
  assert.match(read(d,'R45').engineer,/Q7.*U13/);
  pin(d,'Q7','S').net=pin(d,'Q7','D').net;
  assert.doesNotMatch(read(d,'R45').assembly.feature,/电平转换/);
  assert.match(read(d,'R1').engineer,/D3.*并联/);
  pin(d,'D3','C').net='BROKEN';
  assert.doesNotMatch(read(d,'R1').engineer,/D3.*并联/);
});
test('driver base, relay coil and indicator have different effects',()=>{
  const d=load('holdout/Qwiic_Relay');
  assert.match(read(d,'R1').assembly.feature,/线圈串联/);
  assert.match(read(d,'R2').assembly.feature,/线圈驱动/);
  assert.match(read(d,'R4').beginner,/不能证明/);
  pin(d,'Q4','C').net='BROKEN';
  for(const r of ['R2','R4','U3'])assert.doesNotMatch(read(d,r).assembly.feature,/继电器/);
});
test('unnamed and partially mapped resistor packs never acquire guessed gate pairs',()=>{
  const make=()=>({components:{R:{props:{Designator:'R',DeviceName:'RESISTOR_4PACK',Value:'10k'},pinInfoMap:
    Object.fromEntries(Array.from({length:8},(_,i)=>[String(i+1),{number:String(i+1),name:String(1+i%2),eagleGate:'G$'+(1+(i>>1)),eaglePin:String(1+i%2),net:'NET'+i}]))}}});
  const pairs=d=>parse(JSON.stringify(d)).componentFor('','R').resistorSections;
  const d=make();
  assert.equal(pairs(d).length,4);
  d.components.R.pinInfoMap[2].eagleGate='G$2';
  assert.equal(pairs(d),undefined);
  const n=make();for(const p of Object.values(n.components.R.pinInfoMap))delete p.eagleGate;
  assert.equal(pairs(n),undefined);
});
test('buzzer multiple returns do not imply a unique volume setting or a safe deletion',()=>{
  const d=load('SparkFun_Qwiic_Buzzer');
  assert.match(read(d,'R9').engineer,/阻值由用户选定/);
  assert.match(read(d,'R15').engineer,/JP1.*R15/);
  assert.match(read(d,'R5').engineer,/不能指定/);
  const flags=new BoardPlan(parse(JSON.stringify(d))).features.filter(eligible).flatMap(f=>f.plan.parts.map(p=>p.ref));
  assert(!flags.some(r=>['R5','R9','R15','R17'].includes(r)));
  pin(d,'JP1','2').net='ISOLATED';
  assert.doesNotMatch(read(d,'R15').assembly.feature,/蜂鸣器/);
});
