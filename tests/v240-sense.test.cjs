const assert=require('node:assert/strict'),test=require('node:test');
const {CircuitIndex}=require('../build/test/src/circuit');
const {BoardPlan,eligible}=require('../build/test/src/board-plan');
const {componentCard}=require('../build/test/src/reader');
const {evaluateCalculation}=require('../build/test/src/calculations');

function sample(chip='INA219AIDCNR',value='0.1Ω/1%',option=''){
  const components=[{id:'R8',ref:'R8',model:'R',value},{id:'U3',ref:'U3',model:chip}];
  const nets=[['SENSE_P','IN+','1'],['SENSE_N','IN−','2']].map(([id,pinName,pin])=>({
    name:id,id,endpoints:[{componentId:'R8',pin},{componentId:'U3',pin,pinName}]
  }));
  if(option==='parallel'){
    components.push({id:'R9',ref:'R9',model:'R',value:'0.2'});
    nets.forEach((net,k)=>net.endpoints.push({componentId:'R9',pin:String(k+1)}));
  }
  if(option==='dnp')components[0].excluded='dnp';
  if(option==='missing')nets[1].endpoints[1].pinName='GPIO';
  if(option==='tie')nets[0].endpoints.push(...nets.pop().endpoints);
  if(option==='swap')[nets[0].endpoints[1],nets[1].endpoints[1]]=[nets[1].endpoints[1],nets[0].endpoints[1]];
  return new CircuitIndex(components,nets);
}
const card=(i,ref='R8')=>componentCard(i,i.componentFor('',ref));
const calc=i=>card(i).calculation;
const evaluate=(plan,entries)=>evaluateCalculation(plan,entries).join(' ');
test('分流电阻和检测芯片共用同一条差分接线证据，区分拆除影响',()=>{
  const i=sample(),r=card(i),u=card(i,'U3');
  assert.match(r.beginner,/电压差.*拿掉它会断开/);
  assert.match(u.beginner,/电流仍可能流过电阻/);
  assert.match(r.assembly.short,/旁路/);
  assert.deepEqual(r.calculation,u.calculation);
  assert.deepEqual(new BoardPlan(i).features.filter(eligible),[]);
  assert.match(r.engineer,/IN\+.*SENSE_P/);
  assert.match(card(sample(undefined,undefined,'swap')).engineer,/IN\+.*SENSE_N/);
});
test('INA219 量程由配置决定。缺失时不设默认值，公差可能使标称范围内的样品越界',()=>{
  const plan=calc(sample());
  assert.equal(plan.type,'sense');
  assert.match(evaluate(plan,{}),/待确认.*量程/);
  assert.match(evaluate(plan,{amps:'1.59',span:'160',power:'0.8'}),/160\.59 mV.*超过测量量程.*在所填限制内/);
  assert.match(evaluate(plan,{amps:'2',span:'160',power:'0.25'}),/202 mV.*0\.404 W.*超过测量量程.*超过降额/);
  assert.match(evaluate(plan,{amps:'1.6',span:'160',tol:'0'}),/未留余量/);
  assert.match(evaluate(plan,{amps:'1',span:'190'}),/PGA/);
  for(const [key,v] of [['amps','1e300'],['R','0'],['tol','100'],['span','-1'],['amps','NaN']])
    assert.match(evaluate(plan,{[key]:v}),/超出|无效/);
});
test('对 INA226 的双向范围取较小绝对值，型号、器件状态或拓扑不匹配时不套算式',()=>{
  const p=calc(sample('INA226','10mΩ'));
  assert.match(evaluate(p,{amps:'9'}),/90 mV.*超过测量量程/);
  assert.match(evaluate(p,{amps:'2',span:'82'}),/最多 81\.9175/);
  for(const item of [sample('INA2190'),sample('TLV9062'),sample(undefined,'0R'),...['parallel','dnp','missing','tie'].map(k=>sample(undefined,undefined,k))]){
    assert.notEqual(calc(item)?.type,'sense');
    assert.notEqual(card(item,'U3').calculation?.type,'sense');
  }
});
