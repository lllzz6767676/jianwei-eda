const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const test = require('node:test');
const { applyConnectionChange, auditRun, loadEvaluationInputs } = require('../scripts/evaluate.cjs');
const { loadCrossProjectBaseline, loadHistoricalInputs } = require('../scripts/evaluate-history.cjs');
const { loadCore } = require('../scripts/model.cjs');
const { gradeAnswer, gradeCitations } = require('../model/cross-project-grading.cjs');

const original = 'R3.1 接 STAT_EN，输出高电平时 D3 亮。R3.2 经 STATUS_LED_A 接 D3 阳极并限流。不需要指示时 R3 和 D3 一起留空。只焊 D3 而让 R3 空着时，灯不会发光。';
const rewired = original.replace('STAT_EN，输出高电平', 'VDD_5V，供电');
const pressed = 'SW2 第1脚和 U3 第1脚共接 RESET_N。按下时 RESET_N 被接到 GND，U3 进入复位。松开后 R9 将 RESET_N 拉高，U3 释放复位并重新开始运行。';
const timing = 'C8 连接 RESET_N 和 GND。按下 SW2 时，C8 经 SW2 向地释放电荷。松开时，C8 由 VDD_3V3 经 R9 充电，RESET_N 电压逐渐升高。';
const board = 'J4 的第1脚与 U3.3 同在 VDD_3V3 上。J4 的第2脚接 GND。TP3 用于测量 RESET_N，与 U3.1 同网。';

test('两份公开输入覆盖五题，每个引用对应可审计的引脚组', async () => {
  const { sources, scenarios } = await loadEvaluationInputs();
  assert.equal(sources.length, 2);
  const [before, after] = scenarios;
  const raw = await readFile(sources[0].source, 'utf8');
  const component = data => Object.values(data.components).find(part => part.props.Designator === 'R3');
  assert.equal(before.scenario.question, after.scenario.question);
  assert.notEqual(before.contextSha256, after.contextSha256);
  assert.notEqual(before.promptSha256, after.promptSha256);
  const onlyPinChanged = JSON.parse(raw);
  component(onlyPinChanged).pinInfoMap['1'].net = 'VDD_5V';
  assert.deepEqual(JSON.parse(applyConnectionChange(raw, after.scenario.change)), onlyPinChanged);
  for (const { scenario, context } of scenarios) {
    assert(!context.truncated, scenario.id);
    const nets = context.nets.map(row => row.id);
    assert.equal(gradeCitations(scenario.id, nets, context.nets).pass, true, scenario.id);
    assert.equal(gradeCitations(scenario.id, [nets[0]], context.nets).pass, false, scenario.id);
    assert.equal(gradeCitations(scenario.id, [...nets, 'N999'], context.nets).pass, false, scenario.id);
  }
});

test('每道题接受有依据的解释，并拦截相反结论', () => {
  for (const [id, answer] of Object.entries({
    'status-original': original, 'status-rewired': rewired,
    'reset-button': pressed, 'reset-timing': timing, 'reset-connections': board,
  })) assert.equal(gradeAnswer(id, answer).pass, true, JSON.stringify(gradeAnswer(id, answer)));
  assert.equal(gradeAnswer('status-original', rewired).pass, false);
  assert.equal(gradeAnswer('status-original', original.replace('输出高', '输出低')).pass, false);
  assert.equal(gradeAnswer('status-original', original + '如果不需要指示，可以短接 R3 焊盘来省电阻。').pass, false);
  assert.equal(gradeAnswer('status-rewired', original).pass, false);
  assert.equal(gradeAnswer('status-rewired', rewired + 'R3 留空，灯会亮。').pass, false);
  assert.equal(gradeAnswer('status-rewired', rewired + '如果把 R3 焊盘用锡桥短接，就可能过流。').pass, true);
  assert.equal(gradeAnswer('reset-button', pressed.replace('被接到 GND', '断开 GND 并上升')).pass, false);
  assert.equal(gradeAnswer('reset-timing', timing + '按下时，C8 还经过 R9 和 SW2 放电。').pass, false);
  assert.equal(gradeAnswer('reset-connections', board + 'J4.1 接 GND，J4.2 接 VDD_3V3。').pass, false);
});

test('档案原始报告仅接受对应的历史实现、网表与题集', async () => {
  const archive = require('../competition/cloud-runs/deepseek-v4_1-flash.json');
  const historical = await loadHistoricalInputs();
  assert.equal((await auditRun(archive, historical)).pass, true);
  assert.equal((await auditRun(archive)).valid, false);
  const relabelled = { ...archive, release: '1.4.0' };
  assert.equal((await auditRun(relabelled, historical)).valid, false);
});

test('支路阅读方向由引脚名决定，与网名和符号引脚编号无关', async () => {
  const core = await loadCore();
  const fixture = JSON.parse(await readFile('examples/status-indicator.netlist.json', 'utf8'));
  const part = ref => Object.values(fixture.components).find(part => part.props.Designator === ref);
  part('R3').props.Designator = 'R42';
  part('D3').props.Designator = 'D71';
  const make = () => core.makeAnalysisContext(core.parseJlcNetlist(JSON.stringify(fixture)), 'component', 'R42');
  const direct = make();
  assert.match(direct.anchors[0], /STAT_EN → R42\.1 → R42\.2.*D71\.1\(A\) → D71\.2\(K\).*GND/);
  assert.match(core.analysisQuery(direct, '灯亮吗？'), /只能|才能把该信号列入点亮条件/);
  assert.match(core.analysisQuery(direct, '灯亮吗？'), /逐个检查.*闭合路径/);
  part('D71').pinInfoMap['1'].name = '阴极';
  part('D71').pinInfoMap['2'].name = '阳极';
  assert.match(make().anchors[0], /GND → D71\.2\(阳极\) → D71\.1\(阴极\).*R42\.2 → R42\.1.*STAT_EN/);
  part('D71').pinInfoMap['2'].name = '2';
  assert.match(make().anchors[0], /未标明完整极性/);
  assert.doesNotMatch(make().anchors[0], /→/);
});

test('第二轮只更换支路网表提示，首轮原文和所有冻结输入仍可独立复算', async () => {
  const [before, after] = await Promise.all([loadCrossProjectBaseline(), loadEvaluationInputs()]);
  assert.equal(after.round, 'connectivity');
  for (const key of ['suiteSha256', 'gradingSha256', 'netlistSha256']) assert.equal(before[key], after[key], key);
  assert.notEqual(before.implementationSha256, after.implementationSha256);
  assert.deepEqual(before.scenarios.map(s => s.scenario), after.scenarios.map(s => s.scenario));
  assert.deepEqual(before.scenarios.map(s => s.netlistSha256), after.scenarios.map(s => s.netlistSha256));
  for (const [i, scenario] of after.scenarios.entries()) {
    assert.equal(scenario.promptSha256 === before.scenarios[i].promptSha256, !scenario.context.series, scenario.scenario.id);
  }
  const saved = require('../competition/cross-project-runs/deepseek-v4_1-flash.json');
  assert.equal((await auditRun(saved, before)).valid, true);
  assert.equal((await auditRun(saved, after)).valid, false);
});
