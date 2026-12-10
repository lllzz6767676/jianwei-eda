const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { CircuitIndex, parseJlcNetlist } = require('../build/test/src/circuit.js');
const { explainComponent, explainNet } = require('../build/test/src/explanations.js');
const fixture = require('./fixtures/sample.json');
const host = require('./fixtures/host-netlist.json');

const index = new CircuitIndex(fixture.components, fixture.nets);
const hostIndex = parseJlcNetlist(JSON.stringify(host));
const findRef = (circuit, ref) => [...circuit.components.values()].find(component => component.ref === ref);

function hash(relative) {
  return createHash('sha256').update(readFileSync(path.resolve(__dirname, '..', relative))).digest('hex');
}

function endpoints(circuit, net) {
  return net.endpoints.map(endpoint => {
    const component = circuit.components.get(endpoint.componentId);
    return `${component.ref}.${endpoint.pin}`;
  }).sort();
}

function netsForPin(circuit, ref, pin) {
  const component = findRef(circuit, ref);
  return circuit.netsFor(component.id).filter(net =>
    net.endpoints.some(endpoint => endpoint.componentId === component.id && endpoint.pin === pin));
}

test('原版工程、BOM 哈希以及 36 个 BOM 位号', () => {
  const projectSha = hash('upstream/Hardware/ProPrj_stm32_2025-12-13.epro');
  const bomSha = hash('upstream/Fabrication/BOM_Board1_1_PCB1_1_2025-12-13.xlsx');
  assert.equal(projectSha, '66e823abdfdf5571b7648eb047586b3c74efeb98731ec41bb0ddaccf7c3a834e');
  assert.equal(projectSha, fixture.source.projectSha256);
  assert.equal(bomSha, fixture.source.bomSha256);
  assert.equal(index.components.size, 36);
  assert.equal(new Set(fixture.components.map(component => component.ref)).size, 36);
  assert.equal(hostIndex.components.size, 36);
  for (const component of fixture.components) {
    assert.match(component.partNumber, /^C\d+$/);
    const hostComponent = findRef(hostIndex, component.ref);
    assert.equal(hostComponent.model, component.model, component.ref);
    assert.equal(hostComponent.partNumber, component.partNumber, component.ref);
    const explanation = explainComponent(hostIndex, hostComponent);
    assert.ok(explanation.engineer && explanation.beginner && explanation.evidence.length, component.ref);
  }
});

test('真实宿主网表与原版原理图的 51 条网络逐一对应', () => {
  const signatures = circuit => [...circuit.nets.values()]
    .map(net => `${/^\$\d+N\d+$/.test(net.name) ? '' : net.name}|${endpoints(circuit, net).join(',')}`)
    .sort();
  assert.equal(index.nets.size, 51);
  assert.deepEqual(signatures(hostIndex), signatures(index));
});

test('R13 与 R14 共用相同的料号，各自连接给出不同的限流解释', () => {
  for (const circuit of [index, hostIndex]) {
    const r13 = findRef(circuit, 'R13');
    const r14 = findRef(circuit, 'R14');
    assert.equal(r13.value, '1kΩ');
    assert.equal(r14.value, '1kΩ');
    assert.equal(r13.partNumber, 'C11702');
    assert.equal(r14.partNumber, 'C11702');
    assert.equal(netsForPin(circuit, 'R13', '2')[0].name, '3V3');
    assert.equal(netsForPin(circuit, 'R14', '2')[0].name, 'PC13');
    assert.ok(endpoints(circuit, netsForPin(circuit, 'R13', '1')[0]).includes('LED2.2'));
    assert.ok(endpoints(circuit, netsForPin(circuit, 'R14', '1')[0]).includes('LED1.2'));
    const power = explainComponent(circuit, r13);
    const user = explainComponent(circuit, r14);
    assert.match(power.engineer, /限流|限制.+电流/);
    assert.match(power.engineer, /电源指示/);
    assert.match(user.engineer, /限流|限制.+电流/);
    assert.match(user.engineer, /PC13/);
    assert.match(user.engineer, /主控|GPIO/);
    assert.notEqual(power.beginner, user.beginner);
  }
});

test('R15 和 NRST 按真实端点识别上拉和按键低电平复位', () => {
  const r15 = findRef(hostIndex, 'R15');
  const reset = hostIndex.netFor({ name: 'NRST' });
  assert.equal(r15.value, '10kΩ');
  assert.equal(netsForPin(hostIndex, 'R15', '2')[0].name, '3V3');
  assert.match(explainComponent(hostIndex, r15).engineer, /上拉/);
  assert.deepEqual(endpoints(hostIndex, reset), ['C5.2', 'J1.4', 'R15.1', 'SW1.2', 'U1.7']);
  assert.equal(netsForPin(hostIndex, 'SW1', '1')[0].name, 'GND');
  const explanation = explainNet(hostIndex, reset);
  assert.match(explanation.engineer, /SW1/);
  assert.match(explanation.engineer, /地|GND/);
  assert.match(explanation.beginner, /重启|重新启动|重新开始|复位/);
  assert.ok(explanation.evidence.length);
});

test('数据线 SWDIO 与时钟线 SWCLK 的宿主网表和说明互相独立', () => {
  const data = hostIndex.netFor({ name: 'PA13/SWDIO' });
  const clock = hostIndex.netFor({ name: 'PA14/SWCLK' });
  assert.deepEqual(endpoints(hostIndex, data), ['H5.3', 'U1.34']);
  assert.deepEqual(endpoints(hostIndex, clock), ['H5.2', 'U1.37']);
  assert.match(explainNet(hostIndex, data).engineer, /双向/);
  assert.match(explainNet(hostIndex, clock).engineer, /时钟/);
  assert.match(explainNet(hostIndex, data).beginner, /双向|互相|来回|发送.{0,24}(?:回传|返回|回答)/);
  assert.match(explainNet(hostIndex, clock).beginner, /时钟|节拍|拍子|脉冲/);
});

test('单条接通或接反的 USB 数据线只说明已确认的连接及通信条件', () => {
  const mcu = findRef(index, 'U1');
  const positive = index.netFor({ name: 'USB_D+_PA12' });
  const negative = index.netFor({ name: 'USB_D-_PA11' });
  const parts = [...index.components.values()];
  const nets = [...index.nets.values()];

  const singleLine = new CircuitIndex(parts, nets.map(net => net.id === negative.id
    ? { ...net, endpoints: net.endpoints.filter(pin => pin.componentId !== mcu.id) }
    : net));
  const connected = explainNet(singleLine, singleLine.nets.get(positive.id));
  assert.match(connected.beginner, /D[+＋]/);
  assert.match(connected.beginner, /USB[^。]*(?:主控|芯片)|(?:主控|芯片)[^。]*USB/);
  assert.match(connected.beginner, /(?:另一|两|两条|一对)[根条]?[^。]{0,12}数据线|数据线[^。]{0,8}成对/);
  assert.match(connected.beginner, /程序|固件/);

  const positivePin = positive.endpoints.find(pin => pin.componentId === mcu.id);
  const negativePin = negative.endpoints.find(pin => pin.componentId === mcu.id);
  const crossed = new CircuitIndex(parts, nets.map(net => {
    if (net.id !== positive.id && net.id !== negative.id) return net;
    const replacement = net.id === positive.id ? negativePin : positivePin;
    return { ...net, endpoints: net.endpoints.map(pin => pin.componentId === mcu.id ? replacement : pin) };
  }));
  for (const [net, connectorPin, crossedMcuPin] of [
    [positive, /DP[12]/, '32'],
    [negative, /DN[12]/, '33'],
  ]) {
    const explanation = explainNet(crossed, crossed.nets.get(net.id));
    assert.match(explanation.beginner, /USB[^。]*数据线/);
    assert.doesNotMatch(explanation.beginner, /USB 收发|收发数据|正常(?:通信|工作)|成功(?:通信|枚举)/);
    assert.match(explanation.engineer, connectorPin);
    assert.ok(explanation.evidence.some(link => link.includes(`U1 · ${crossedMcuPin}`)));
  }
});

test('LDO 型号及两个 3.3 V 命名的网络各自保留实际引脚', () => {
  const ldo = findRef(hostIndex, 'LDO1');
  const regulator = hostIndex.netFor({ name: '3.3V' });
  const core = hostIndex.netFor({ name: '3V3' });
  assert.equal(ldo.model, 'ME6211C33M5G-N');
  assert.equal(ldo.partNumber, 'C82942');
  assert.equal(netsForPin(hostIndex, 'LDO1', '1')[0].name, '+5V');
  assert.equal(netsForPin(hostIndex, 'LDO1', '5')[0], regulator);
  assert.deepEqual(endpoints(hostIndex, regulator), ['C2.2', 'C4.1', 'LDO1.5', 'R11.2']);
  assert.ok(endpoints(hostIndex, core).includes('R15.2'));
  assert.ok(endpoints(hostIndex, core).includes('U1.48'));
  assert.notEqual(regulator.id, core.id);
  assert.match(explainComponent(hostIndex, ldo).engineer, /稳压|降压/);
});

test('主控、两个晶振、USB、排针与普通 GPIO 的说明引用原图连接', () => {
  const mcu = findRef(hostIndex, 'U1');
  assert.equal(mcu.model, 'STM32F103C8T6');
  assert.equal(mcu.partNumber, 'C8734');
  assert.match(explainComponent(hostIndex, mcu).engineer, /运行固件/);
  for (const [ref, names] of [
    ['X1', ['OSC_IN', 'OSC_OUT']], ['X2', ['OSC32_IN', 'OSC32_OUT']],
    ['USB1', ['+5V', 'USB_D+_PA12', 'USB_D-_PA11']], ['J1', ['PA0', 'NRST']],
    ['J2', ['USB_D+_PA12', 'PA9/USART1_TX']],
  ]) {
    const component = findRef(hostIndex, ref);
    const nets = hostIndex.netsFor(component.id);
    assert.ok(names.every(name => nets.some(net => net.name === name)), ref);
    const explanation = explainComponent(hostIndex, component);
    assert.ok(explanation.engineer && explanation.beginner && explanation.evidence.length, ref);
  }
  const gpio = hostIndex.netFor({ name: 'PA0' });
  assert.deepEqual(endpoints(hostIndex, gpio), ['J1.16', 'U1.10']);
  assert.match(explainNet(hostIndex, gpio).engineer, /固件|程序/);
});

test('解释随重新接线而变，复用料号和改位号不影响拓扑识别', () => {
  const original = findRef(index, 'R14');
  const renamed = { ...original, ref: 'P42' };
  const components = fixture.components.map(component => component.id === renamed.id ? renamed : component);
  const renamedCircuit = new CircuitIndex(components, fixture.nets);
  const before = explainComponent(renamedCircuit, renamed);
  assert.match(before.engineer, /限流|限制.+电流/);
  assert.match(before.engineer, /PC13/);

  const changedNets = structuredClone(fixture.nets);
  const pc13 = changedNets.find(net => net.name === 'PC13');
  const power = changedNets.find(net => net.name === '3V3');
  const endpoint = pc13.endpoints.find(pin => pin.componentId === renamed.id);
  pc13.endpoints = pc13.endpoints.filter(pin => pin !== endpoint);
  power.endpoints.push(endpoint);
  const rewired = new CircuitIndex(components, changedNets);
  const after = explainComponent(rewired, renamed);
  assert.match(after.engineer, /电源指示/);
  assert.doesNotMatch(after.engineer, /PC13/);
  assert.notEqual(before.beginner, after.beginner);
  assert.equal(original.partNumber, renamed.partNumber);
});

test('两页的同名局部网独立，全局同名网按显式范围解析', () => {
  const a = { id: 'a', name: 'TEST', scope: 'sheet:page-a', endpoints: [] };
  const b = { id: 'b', name: 'TEST', scope: 'sheet:page-b', endpoints: [] };
  const global = { id: 'g', name: 'TEST', scope: 'global', endpoints: [] };
  const circuit = new CircuitIndex([], [a, b, global]);
  assert.equal(circuit.netFor({ name: 'TEST' }), undefined);
  assert.equal(circuit.netFor({ name: 'TEST', sheetId: 'page-a', scope: 'sheet:page-a' }), a);
  assert.equal(circuit.netFor({ name: 'TEST', sheetId: 'page-b', scope: 'sheet:page-b' }), b);
  assert.equal(circuit.netFor({ name: 'TEST', scope: 'global' }), global);
});
