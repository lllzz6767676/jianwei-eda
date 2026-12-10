const assert = require('node:assert/strict');
const test = require('node:test');
const { CircuitIndex, parseJlcNetlist } = require('../build/test/src/circuit');
const { calculateFor, evaluateCalculation, passiveValue } = require('../build/test/src/calculations');
const { explainComponent } = require('../build/test/src/explanations');
const { makeAnalysisContext } = require('../build/test/src/analysis');
const { branchConflicts, circuitFindings } = require('../build/test/src/answer-evidence');
const rawIndicator = require('../examples/status-indicator.netlist.json');
const rawReset = require('../examples/button-rc-reset.netlist.json');
const host = require('./fixtures/host-netlist.json');
const parse = raw => parseJlcNetlist(JSON.stringify(raw));
const indicator = parse(rawIndicator);
const reset = parse(rawReset);
const planFor = (index, ref) => calculateFor(index, { part: index.componentFor('', ref) });
const result = (plan, values = {}) => evaluateCalculation(plan, values).join('\n');

test('resistor and capacitor values retain units, case and embedded decimals', () => {
  for (const [text, value] of [['1kΩ',1000],['4K7',4700],['1MΩ',1e6],['1mΩ',.001],['4R7',4.7],['0Ω',0]]) assert.equal(passiveValue(text,'R'),value);
  for (const [text, value] of [['0.1 μF',1e-7],['100nF',1e-7],['4n7',4.7e-9],['22pF',22e-12]]) assert(Math.abs(passiveValue(text,'C') - value) < value * 1e-10);
  for (const text of ['104','100nF/50V','GRM155R71H104KE14D']) assert.equal(passiveValue(text,'C'),undefined);
});

test('LED estimates require drive and diode data, then compare particular limits', () => {
  const plan = planFor(indicator, 'R3');
  assert.equal(plan.type,'led');
  assert.match(result(plan), /待确认.*高电平.*正向压降/);
  const measured = result(plan, { vs: '4.8', vf: '2.1', ledLimit: '10', pinLimit: '2' });
  assert.match(measured,/2\.7 mA/); assert.match(measured,/输出电流为 2 mA，估算电流超出/);
  assert.match(result(plan, { vs: '1.3', vf: '2' }), /无法满足/);
  assert.match(result(plan,{ R:'0' }),/输入无效/);
});

test('source and sink drive, a reversed diode and a third junction pin give different results', () => {
  const changed = structuredClone(rawIndicator);
  const pins = changed.components.gge3.pinInfoMap;
  changed.components.gge2.pinInfoMap['1'].net = 'VDD_5V';
  let plan = planFor(parse(changed), 'D3');
  assert.match(result(plan,{ vf:'2.1' }),/2\.9 mA/);
  assert(!plan.fields.some(f => f.key === 'pinLimit'));
  pins['2'].net = 'STAT_EN';
  plan = planFor(parse(changed), 'D3');
  assert.match(result(plan),/VOL/);
  assert.match(result(plan,{ vf:'2.1', vol:'.2' }),/2\.7 mA/);
  pins['1'].name = 'K'; pins['2'].name = 'A';
  assert.equal(planFor(parse(changed), 'R3'), undefined);
  const fork = structuredClone(rawIndicator);
  fork.components.gge4.pinInfoMap['3'] = { number: '3', net: 'STATUS_LED_A' };
  assert.equal(planFor(parse(fork), 'R3'),undefined);
});

test('a simple reset branch derives tau and threshold time and will not silently accept another load', () => {
  for (const ref of ['R9','C8','SW2']) {
    const plan = planFor(reset,ref);
    assert.equal(plan.type,'rc');
    assert.match(result(plan),/10000 Ω × 100 nF = 1 ms/);
    assert.match(result(plan),/待确认.*阈值/);
    assert.match(result(plan,{ threshold:'1.65' }),/0\.69315 ms/);
    assert.match(result(plan,{ threshold:'3.3' }),/无法到达/);
  }
  const actual = parse(host);
  assert.match(planFor(actual,'R15').assumption,/J1\.4/);
  const extra = structuredClone(rawReset);
  extra.components.extra = structuredClone(extra.components.gge2);
  extra.components.extra.props.Designator = 'R17';
  assert.equal(planFor(parse(extra),'C8'),undefined);
});

test('replays both rounds of the rewired power branch against the independent local cross-check', () => {
  const raw = structuredClone(rawIndicator); raw.components.gge2.pinInfoMap['1'].net = 'VDD_5V';
  const context = makeAnalysisContext(parse(raw),'component','R3');
  assert.match(circuitFindings(context).join(' '),/VDD_5V 接到 GND.*STAT_EN/);
  const folders = ['cross-project-runs','cross-project-connectivity-runs'];
  for (const folder of folders) {
    for (const file of ['deepseek-v4_1-flash','kimi-k2_7-code','qwen3_8-27b','glm5_3-flash']) {
      const row = require('../competition/' + folder + '/' + file + '.json').cases.find(r => r.id === 'status-rewired');
      assert.equal(branchConflicts(context,row.answer).length,file.startsWith('glm') ? 0 : 1, folder + '/' + file);
    }
  }
  assert.deepEqual(branchConflicts(context,'无论 STAT_EN 是高电平还是低电平，灯都亮。'),[]);
  assert.deepEqual(branchConflicts(makeAnalysisContext(indicator,'component','R3'),'STAT_EN 高电平时灯亮。'),[]);
});

test('shunt TVS and series fuse use distinct population advice supported by the pins', () => {
  const part = (id,model) => ({ id,ref:id,model });
  const parts = [part('D7','TVS'),part('F8','自恢复保险丝')];
  const net = (id,ends) => ({ id,name:id,endpoints:ends.map(([componentId,pin]) => ({ componentId,pin })) });
  const index = new CircuitIndex(parts,[net('VIN',[['F8','1']]),net('LOAD',[['F8','2'],['D7','1']]),net('GND',[['D7','2']])]);
  assert.match(explainComponent(index,parts[0]).beginner,/留空.*少了一层保护/);
  assert.match(explainComponent(index,parts[1]).beginner,/留空.*路就断了/);
});
