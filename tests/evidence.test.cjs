const assert = require('node:assert/strict');
const test = require('node:test');
const { CircuitIndex, parseJlcNetlist } = require('../build/test/src/circuit.js');
const { makeAnalysisContext } = require('../build/test/src/analysis.js');
const { circuitFindings } = require('../build/test/src/answer-evidence.js');
const { applyConnectionChange } = require('../scripts/evaluate.cjs');
const native = require('./fixtures/host-netlist.json');

const part = (ref, value = '', description = '') => ({ id: ref, ref, value, description, model: '' });
const pin = (componentId, number, pinName = '') => ({ componentId, pin: number, pinName });
const wire = (name, ...endpoints) => ({ id: name, name, endpoints });

test('names the actual series parts and open circuit without promising brightness or current limiting', () => {
  const parts = [part('R56', '0Ω'), part('D18', '', 'light-emitting diode'), part('J47')];
  const supply = wire('ENABLE', pin('R56', 'A'));
  const ground = wire('GND', pin('D18', 'K'));
  const junction = wire('only-two-pins', pin('R56', 'B'), pin('D18', 'A'));
  const paired = new CircuitIndex(parts, [supply, junction, ground]);
  const findings = circuitFindings(makeAnalysisContext(paired, 'component', 'R56')).join('\n');
  assert.match(findings, /ENABLE.*R56.*only-two-pins.*D18.*GND/);
  assert.match(findings, /R56\.B 和 D18\.A 两个引脚/);
  assert.match(findings, /焊盘留空.*支路就断开/);
  assert.match(findings, /短接 R56.*绕过原电阻/);
  assert.doesNotMatch(findings, /亮|限流|0Ω/);

  const branched = new CircuitIndex(parts, [supply, { ...junction, endpoints: [...junction.endpoints, pin('J47', '1')] }, ground]);
  assert.deepEqual(circuitFindings(makeAnalysisContext(branched, 'component', 'R56')), []);
  assert.deepEqual(circuitFindings(makeAnalysisContext(paired, 'net', 'only-two-pins')), []);
});

test('different names for equal nominal voltages show their own endpoints', () => {
  const index = new CircuitIndex([part('U4'), part('REG3'), part('J6')], [
    wire('1V8', pin('U4', '24', 'VDD_1')),
    wire('+1.80V', pin('REG3', '5', 'VOUT')),
    wire('-1.8V', pin('J6', '9')),
    wire('2.5V', pin('J6', '3')),
  ]);
  const findings = circuitFindings(makeAnalysisContext(index, 'board'));
  assert.equal(findings.length, 1);
  assert.match(findings[0], /「\+1\.80V」含 REG3\.5\(VOUT\).*「1V8」含 U4\.24\(VDD_1\)/);
  assert.match(findings[0], /判断它们之间是否有供电路径，还需要看到实际连接/);
  assert.doesNotMatch(findings[0], /-1\.8V|2\.5V/);
});

test('recognizes only a valued capacitor whose shown pins reach supply and ground', () => {
  const ground = wire('AGND', pin('C47', '1'));
  const index = new CircuitIndex([part('C47', '2.2 µF')], [ground, wire('VDD', pin('C47', '2'))]);
  assert.match(circuitFindings(makeAnalysisContext(index, 'component', 'C47'))[0], /AGND.*C47\.1.*C47\.2.*VDD.*C47（2\.2 µF）并联/);
  const signal = new CircuitIndex([part('C47', '2.2 µF')], [ground, wire('RESET', pin('C47', '2'))]);
  assert.deepEqual(circuitFindings(makeAnalysisContext(signal, 'component', 'C47')), []);
});

test('sample R14 distinguishes original and rewired copies, and C6 confirms its two rail names', () => {
  const raw = JSON.stringify(native);
  const index = parseJlcNetlist(raw);
  const rewired = parseJlcNetlist(applyConnectionChange(raw, { ref: 'R14', pin: '2', from: 'PC13', to: '3V3' }));
  assert.match(circuitFindings(makeAnalysisContext(index, 'component', 'R14'))[0], /PC13.*R14.*\$1N1788.*LED1.*GND/);
  assert.match(circuitFindings(makeAnalysisContext(rewired, 'component', 'R14'))[0], /3V3.*R14.*\$1N1788.*LED1.*GND/);
  assert.match(circuitFindings(makeAnalysisContext(index, 'component', 'C6'))[0], /GND.*C6\.1.*C6\.2.*3V3.*100nF/);
  assert.match(circuitFindings(makeAnalysisContext(index, 'board'))[0], /「3\.3V」含 LDO1\.5\(VOUT\).*「3V3」含 U1\.24\(VDD_1\)/);
});
