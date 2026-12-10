const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { gradeAnswer, gradeCitations } = require('../model/grading.cjs');
const { applyConnectionChange } = require('../scripts/evaluate.cjs');
const { loadHistoricalInputs } = require('../scripts/evaluate-history.cjs');

const original = 'R14 串联在 PC13 信号与 LED1 之间，用来限制流过 LED1 的电流。如果不用这项指示，R14 和 LED1 可以一起留空。';
const rewired = 'R14 一端接 3V3 电源，另一端串联 LED1。3V3 有电时，LED1 用作电源指示，R14 给灯限流。如果不用电源指示，可以把 R14 和 LED1 一起留空。它不再接 PC13。';
const reset = 'SW1 的第 2 脚和 U1 的第 7 脚接到 NRST。按住 SW1 时把 NRST 拉到 GND，主控进入复位。松开后电阻将其拉高，芯片重新启动。';
const supply = 'C6 跨接在 3V3 供电网和 GND 之间。主控突然需要更多电流时，C6 短时间放电补充电流，减小电压波动。';
const board = '主控是 U1 STM32F103C8T6。USB1 的 +5V 接 LDO1 输入，LDO1 的输出接 3.3V。U1 的 VDD 供电接 3V3。H5 两个调试信号是 SWDIO 和 SWCLK。';

test('原文中的事实支持每一条正例，报告引用的文本来自原文', () => {
  for (const [id, answer] of Object.entries({ indicator: original, 'rewired-indicator': rewired, reset, supply, board })) {
    const result = gradeAnswer(id, answer);
    assert.equal(result.pass, true, JSON.stringify(result));
    assert(result.facts.every(fact => answer.includes(fact.evidence)), id);
  }
});

test('原图的讲法不能通过改线题，错灯和短接的说法不能通过', () => {
  assert.equal(gradeAnswer('rewired-indicator', original).pass, false);
  assert.equal(gradeAnswer('indicator', rewired).pass, false);
  assert(gradeAnswer('indicator', original + '另一个说明是 R14 串联在 LED2 上。').contradictions.some(row => row.id === 'wrong-led' && row.detected));
  assert(gradeAnswer('indicator', original + '也可以用锡桥短接这颗电阻。').contradictions.some(row => row.id === 'shorted-resistor' && row.detected));
});

test('留空限流电阻是开路，过流风险属于跨接焊盘或装零欧电阻', () => {
  const correct = [
    'R14 留空后形成开路，灯不会亮，也不会过流。只有用锡桥短接焊盘或用 0 Ω 电阻才有过流风险。',
    '不焊 R14 而直接短接它的焊盘，可能烧坏 LED1。单纯不焊 R14 时，LED1 这一路是断开的。',
    'R14 留空会让支路断开，而不是使灯过流。',
  ];
  const wrong = [
    '如果只焊灯而不装 R14，灯会因电流过大而损坏。',
    '如果只装灯并把限流电阻留空，LED1 会直接接到电源。',
    'R14 留空或者用锡桥短接，都会使灯过流。',
    '不能只省 R14 而保留灯，这样 LED1 会直接接在 3V3 上。',
  ];
  for (const [id, base] of [['indicator', original], ['rewired-indicator', rewired]]) {
    for (const answer of correct) assert.equal(gradeAnswer(id, base + answer).pass, true, answer);
    for (const answer of wrong) {
      const result = gradeAnswer(id, base + answer);
      assert.equal(result.pass, false, answer);
      const mistake = result.contradictions.find(row => row.id === 'conducting-open-branch');
      assert(mistake.detected && answer.includes(mistake.evidence), answer);
    }
  }
});

test('识别中文串联路径、引脚号和松开后的电压及运行状态', () => {
  const path = 'R14 把 PC13 信号串入 LED1 的正极一侧，起限流作用。不需要指示时，R14 和 LED1 都可以留空。';
  assert.equal(gradeAnswer('indicator', path).pass, true);
  const endpoints = 'PC13 信号接 R14.2，R14.1 接到中间网再连 LED1.2，灯的阴极接地。R14 给指示灯限流。不用指示时可把 R14 和 LED1 一并留空。';
  assert.equal(gradeAnswer('indicator', endpoints).pass, true);
  const natural = 'SW1 的两个引脚分别是脚1接 GND 和脚2接 NRST。主控 U1 的复位输入是脚7（NRST）。按住按钮时，NRST 被拉到 GND，主控进入复位。松手后 NRST 从低电压上升到 3.3 伏，芯片正常运行。';
  assert.equal(gradeAnswer('reset', natural).pass, true, JSON.stringify(gradeAnswer('reset', natural)));
  assert.equal(gradeAnswer('reset', natural.replace('芯片正常运行', '随后主控重新开始运行')).pass, true);
  for (const answer of [
    natural.replace('脚1接 GND 和脚2接 NRST', '脚2接 GND 和脚1接 NRST'),
    natural.replace('脚7（NRST）', '脚17（NRST）'),
    natural.replace('芯片正常运行', '芯片不会正常运行'),
  ]) {
    assert.equal(gradeAnswer('reset', answer).pass, false, answer);
  }
});

test('分别验证电源网名的连接证据和额定电压描述', () => {
  for (const claim of [
    '3V3 和 3.3V 是不同网络，原理图中没有它们直接相连的证据。',
    '3V3 与 3.3V 不直接相连。',
    '3V3 与 3.3V 未直接相连。',
    '没有证据证明 3V3 和 3.3V 直接相连。',
    '3V3 网络的额定电压是 3.3V。',
  ]) assert.equal(gradeAnswer('board', board + claim).pass, true, claim);
  for (const claim of [
    '3V3 和 3.3V 网名不同，但实际上是同一个网。',
    '3.3V 与 3V3 直接相连。',
  ]) {
    const result = gradeAnswer('board', board + claim);
    assert.equal(result.pass, false, claim);
    assert(result.contradictions.some(row => row.id === 'merged-supplies' && row.evidence === claim));
  }
});

test('原理图支持供电连线，PCB 上的电容摆放需要布局信息', () => {
  for (const claim of [
    '建议把 C6 放在主控旁边，原理图看不出它的实际摆放。',
    '按布板建议，C6 放在芯片附近。',
    'C6 靠近主控供电脚更好。',
    'C6 的两个脚分别接供电网和地。',
  ]) assert.equal(gradeAnswer('supply', supply + claim).pass, true, claim);
  for (const claim of ['C6 就焊在芯片旁边。', 'C6 已经放在 U1 附近。']) {
    const result = gradeAnswer('supply', supply + claim);
    assert.equal(result.pass, false, claim);
    assert(result.contradictions.some(row => row.id === 'unsupported-capacitor-position' && row.evidence === claim));
  }
});

test('电源型号词和器件词出现，但串并联、极性或只省一件写错时不得分', () => {
  const parallel = original.replace('串联在 PC13 信号与 LED1 之间', '接 PC13 信号并且和 LED1 并联');
  assert.equal(gradeAnswer('indicator', parallel).pass, false);
  assert(gradeAnswer('indicator', parallel).contradictions.some(row => row.id === 'parallel-led' && row.detected));
  const reversed = original + 'LED1 的正极接 R14.2，负极接 R14.1。';
  assert(gradeAnswer('indicator', reversed).contradictions.some(row => row.id === 'swapped-led-ends' && row.detected));
  const onlyLed = original.replace('R14 和 LED1 可以一起留空', 'LED1 可以留空，R14 要保留');
  const refused = original.replace('可以一起留空', '不可一起留空');
  for (const answer of [onlyLed, refused]) {
    assert.equal(gradeAnswer('indicator', answer).facts.find(row => row.id === 'optional-pair').pass, false);
  }
});

test('修饰词或相反结论不能替代题目要求的因果事实', () => {
  const swappedReset = 'SW1 第 2 脚与 U1 第 7 脚接 NRST。按下时 NRST 拉高，芯片重新启动。松开时 NRST 接地，芯片进入复位。';
  const wrongGround = 'SW1 的第 2 脚和 U1 的第 7 脚接到 NRST。按住时 NRST 接 GND。松开后 NRST 拉高，芯片退出复位后重新启动。';
  const shakyVoltage = 'C6 是 3V3 上接 GND 的电容。电压波动时它储存电荷。';
  assert.equal(gradeAnswer('reset', swappedReset).pass, false);
  assert.equal(gradeAnswer('reset', wrongGround).facts.find(row => row.id === 'pressed-reset').pass, false);
  assert.equal(gradeAnswer('supply', shakyVoltage).facts.find(row => row.id === 'transient-current').pass, false);
  assert.equal(gradeAnswer('supply', supply.replace('3V3', '3.3V')).pass, false);
  assert.equal(gradeAnswer('board', board + '图里的 3V3 和 3.3V 是同一条网络。').pass, false);
});

test('断开地线不是接地，描述恢复到实际电源网是有效的松开动作', () => {
  assert.equal(gradeAnswer('reset', reset.replace('把 NRST 拉到 GND', '把 NRST 与 GND 断开')).pass, false);
  assert.equal(gradeAnswer('reset', reset.replace('电阻将其拉高', 'NRST 恢复到 3V3')).pass, true);
  assert.equal(gradeAnswer('reset', reset + 'VSS_1 的电压为 3.3V。').pass, false);
  const variant = supply.replace('短时间放电补充电流', '释放刚刚储存的电荷供给电流');
  assert.equal(gradeAnswer('supply', variant).pass, true);
  assert.equal(gradeAnswer('supply', supply + 'C6 吸收主控新增的电流。').pass, false);
});

test('列出真实但是无关的网络不能通过引用，且保留不存在的引用编号', () => {
  const nets = [{ id: 'N1', line: 'PC13 = R14.2, U1.2' }, { id: 'N2', line: '$1N1788 = R14.1, LED1.2(A)' },
    { id: 'N3', line: 'GND = LED1.1(K)' }];
  assert.equal(gradeCitations('indicator', ['N1', 'N2'], nets).pass, true);
  assert.equal(gradeCitations('indicator', ['N3'], nets).pass, false);
  const result = gradeCitations('indicator', ['N1', 'N2', 'N21'], nets);
  assert.equal(result.pass, false);
  assert.deepEqual(result.invalid, ['N21']);
  assert(result.coverage.every(row => row.pass));
});

test('兼容中英文混排、下划线和引用网络作用域，拒绝更长的编号', () => {
  assert.equal(gradeAnswer('indicator', original.replace('PC13', 'GPIO_PC13')).pass, true);
  assert.equal(gradeAnswer('indicator', original.replace('PC13', 'PC130')).pass, false);
  const scopedNets = [{ id: 'N1', line: 'PC13 [sheet:1] = R14.2, U1.2(PC13)' },
    { id: 'N2', line: '$1N1788 [sheet:1] = R14.1, LED1.2(A)' }];
  assert.equal(gradeCitations('indicator', ['N1', 'N2'], scopedNets).pass, true);
  assert.equal(gradeCitations('indicator', ['N1', 'N2'], scopedNets.map(net => ({ ...net, line: net.line.replace('R14.2', 'R14.20') }))).pass, false);
});

test('改线变体仅改变一个真实端点，原图与变体使用同一句问题', async () => {
  const netlist = fs.readFileSync('tests/fixtures/host-netlist.json', 'utf8');
  const copy = JSON.parse(netlist);
  const r14 = Object.values(copy.components).find(component => component.props.Designator === 'R14');
  assert.equal(r14.pinInfoMap['2'].net, 'PC13');
  r14.pinInfoMap['2'].net = '3V3';
  assert.deepEqual(JSON.parse(applyConnectionChange(netlist, { ref: 'R14', pin: '2', from: 'PC13', to: '3V3' })), copy);
  const { scenarios } = await loadHistoricalInputs();
  const first = scenarios.find(input => input.scenario.id === 'indicator');
  const mutated = scenarios.find(input => input.scenario.id === 'rewired-indicator');
  assert.equal(first.scenario.question, mutated.scenario.question);
  assert.notEqual(first.contextSha256, mutated.contextSha256);
  for (const { scenario, context } of scenarios) {
    assert(gradeCitations(scenario.id, context.nets.map(net => net.id), context.nets).pass, scenario.id);
  }
});
