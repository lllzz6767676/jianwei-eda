'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {parseJlcNetlist} = require('../build/test/src/circuit.js');
const {componentCard} = require('../build/test/src/reader.js');
const {counters, session} = require('../model/deepseek.cjs');
const {usage, expected} = require('../问题记录/04-DeepSeek用量/账单读数.json');

test('JW-14 用时段汇总核对输入命中率，不从输出总量猜测推理数', async () => {
  const counts = counters(usage);
  assert.equal(counts.input, expected.input);
  assert.equal(counts.input + counts.output, usage.total_tokens);
  assert.equal(counts.reasoning, expected.reasoning);
  assert.equal(Math.round(counts.output * 1000 / usage.total_tokens) / 10, expected.outputSharePercent);
  // Feed the aggregates once to exercise the same percentage calculation as the helper.
  // The number of actual requests in the original time window is unknown.
  const meter = session();
  await meter.answer({}, {}, 'fixture', [], [], false, async record => {
    record(usage, 1, 'stop');
    return {};
  });
  assert.equal(meter.summary().hitRate, expected.hitRatePercent);
  assert.equal(meter.summary().reasoningReports, 0);
});

function part(ref, model, pins) {
  const pinInfoMap = Object.fromEntries(pins.map(([number, name, net]) => [number, {number, name, net}]));
  return {props: {Designator: ref, 'Manufacturer Part': model}, pinInfoMap};
}
function explain(components) {
  const circuit = parseJlcNetlist(JSON.stringify({components}));
  return componentCard(circuit, circuit.components.get('cell'));
}

test('JW-03 蜂窝模块有供电和两条独立串口线时解释具体作用，改线后撤回对应判断', () => {
  // Synthetic fixture. It contains no original project identifiers or drawings.
  const parts = {
    cell: part('J7', 'ML307C', [
      ['1', 'GND', 'GND'], ['2', 'VBAT', 'RADIO_PWR'], ['3', 'TXD', 'NET_A'],
      ['4', 'RXD', 'NET_B'], ['5', 'USB_DP', 'NET_C'], ['6', 'USB_DM', 'NET_D']
    ]),
    peer: part('U1', 'UART', [['1', 'RX', 'NET_A'], ['2', 'TX', 'NET_B']]),
    power: part('U3', 'TPS22965', [['1', 'OUT', 'RADIO_PWR']]),
    tp1: part('TP1', 'test point', [['1', 'TP', 'NET_C']]),
    tp2: part('TP2', 'test point', [['1', 'TP', 'NET_D']])
  };
  const a = explain(parts);
  assert.match(a.beginner, /4G.*串口.*蜂窝通信/);
  assert.match(a.engineer, /RADIO_PWR.*U3.*NET_A.*U1\.1.*NET_B.*U1\.2/);
  assert.match(a.engineer, /只引到测试点/);
  assert.match(a.assembly.loss, /4G/);
  const external = structuredClone(parts);
  external.port = part('J2', 'connector', [['1', 'D+', 'NET_C']]);
  assert.doesNotMatch(explain(external).engineer, /只引到测试点/);
  for (const changedNet of ['NET_A', 'NO_PEER']) {
    const changed = structuredClone(parts);
    changed.cell.pinInfoMap['4'].net = changedNet;
    assert.doesNotMatch(explain(changed).beginner, /通过串口收发数据/);
  }
});
