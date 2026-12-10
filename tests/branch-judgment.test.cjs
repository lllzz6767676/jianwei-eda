const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { config } = require('../model/providers.cjs');
const { analyze } = require('../scripts/model.cjs');
const core = require('../build/test/src/model-core.js');
const { applyConnectionChange } = require('../scripts/evaluate.cjs');

const status = readFileSync('examples/status-indicator.netlist.json', 'utf8');
const proMicro = readFileSync('examples/field-boards/pro-micro-v20/original.netlist.json', 'utf8');
const context = (text, ref) => core.makeAnalysisContext(core.parseJlcNetlist(text), 'component', ref);
const statusPower = applyConnectionChange(status, { ref: 'R3', pin: '1', from: 'STAT_EN', to: 'VDD_5V' });
const proMicroPower = applyConnectionChange(proMicro, { ref: 'R6', pin: '1', from: 'TXLED', to: 'GND' });
const cfg = config({ provider: 'siliconflow', model: 'mock' }, { SILICONFLOW_API_KEY: 'test-key-not-a-real-credential' });
const question = '这盏灯接在哪里？什么时候亮？只留空电阻会怎样？';
const cleanAnswer = 'D3 作电源指示，VDD_5V 电压足够且器件装齐时会亮。R3 留空会使灯支路开路。';
const archivedKimi = require('../competition/evidence-trial-runs/kimi-k2_7-code.json').cases.find(r => r.id === 'status-rewired').answer;

function mockJson(ctx, choose) {
  return async (_url, options) => {
    const query = JSON.parse(options.body).messages[1].content;
    const requestId = /支路核对编号 (BR-[a-f0-9-]+)/.exec(query)?.[1];
    const branchJudgment = core.expectedBranchJudgment(ctx, requestId);
    assert(requestId && branchJudgment);
    const citations = Object.values(branchJudgment.nets);
    const reply = choose({ requestId, branchJudgment, citations, answer: cleanAnswer });
    return Response.json({ model: 'mock', choices: [{ message: { content: JSON.stringify(reply), reasoning_content: 'private' } }] });
  };
}

test('binds real Pro Micro A/C and PD5 pins, and never mistakes pullups or supply nets for a lamp', () => {
  const original = context(proMicro, 'R6');
  const rewired = context(proMicroPower, 'R6');
  const gpio = original.branchEvidence;
  const power = rewired.branchEvidence;
  assert.equal(gpio?.topology, 'gpio-sink');
  assert.equal(gpio.control.endpoint.label, 'U3.22');
  assert.equal(gpio.control.endpoint.name, 'PD5');
  assert.equal(gpio.control.level, 'low');
  assert.equal(gpio.path.pins.anode.label, 'D3.A');
  assert.equal(gpio.path.pins.cathode.label, 'D3.C');
  assert.equal(gpio.path.junction.id, core.parseJlcNetlist(proMicro).netFor({ name: 'N$7' }).id);
  assert.equal(power?.topology, 'supply');
  assert.equal(power.control, null);
  assert.notEqual(gpio.evidenceId, power.evidenceId);
  assert.equal(context(proMicro, 'D3').branchEvidence.topology, 'gpio-sink');
  assert.equal(context(proMicroPower, 'D3').branchEvidence.topology, 'supply');
  assert(power.outOfBranch.some(s => s.net.name === 'TXLED' && s.endpoint.label === 'U3.22'));
  assert(core.branchConflicts(rewired, 'U3.22 拉低时，D3 才会点亮。').length);
  for (const part of ['C1', 'R5', 'R2']) assert.equal(context(proMicro, part).branchEvidence, undefined, part);
});

test('distinguishes reversed, branched and unknown nets and refuses mismatched excerpts', () => {
  const normal = context(status, 'R3');
  assert.equal(normal.branchEvidence.topology, 'gpio-source');
  const rev = JSON.parse(statusPower);
  rev.components.gge3.pinInfoMap['1'].name = 'CATHODE';
  rev.components.gge3.pinInfoMap['2'].name = 'ANODE';
  const reversed = context(JSON.stringify(rev), 'R3');
  assert.equal(reversed.branchEvidence.topology, 'reverse');
  assert.equal(reversed.branchEvidence.assembly.omitPair, 'review-required');
  assert.match(core.presentBranchReview(reversed).conclusion, /核对灯的极性/);

  const branched = JSON.parse(status);
  branched.components.gge4.pinInfoMap['3'] = { name: 'TP', number: '3', net: 'STATUS_LED_A' };
  const wider = context(JSON.stringify(branched), 'R3');
  assert.equal(wider.branchEvidence.reason, 'shared');
  assert.equal(wider.branchEvidence.path, null);
  assert.equal(wider.branchEvidence.assembly.resistorUnfitted, 'unknown');
  assert.equal(core.presentBranchReview(wider).status, 'needs-confirmation');
  assert.equal(core.expectedBranchJudgment(wider, 'BR-test'), undefined);
  const changedExcerpt = structuredClone(normal);
  changedExcerpt.nets.find(n => n.id === normal.branchEvidence.path.junction.citation).line += ', J3.7';
  assert.equal(core.validAnalysisContext(changedExcerpt), false);
  assert.equal(core.presentBranchReview(changedExcerpt), undefined);
});

test('even a matching structured judgment cannot make the archived wrong Kimi answer verified', async () => {
  const selected = context(statusPower, 'R3');
  let calls = 0;
  const result = await analyze(cfg, selected, question, mockJson(selected, data => {
    calls++;
    return { ...data, answer: archivedKimi };
  }));
  assert.equal(calls, 2);
  assert.equal(result.answer, archivedKimi);
  assert.equal(result.branchReview.status, 'local-review');
  assert.equal(result.groundStatus, 'unverified');
  assert.match(result.branchReview.conclusion, /VDD_5V.*GND.*STAT_EN 未直接接入/);
  assert(result.branchReview.issues.some(issue => /STAT_EN/.test(issue)));
  assert.equal(result.attempts[0].answer, archivedKimi);
  assert.equal(result.attempts[1].answer, archivedKimi);
  assert.doesNotMatch(JSON.stringify(result), /private|test-key/);
});

test('missing citation, stale request and failed responses are retained and bounded', async () => {
  const selected = context(statusPower, 'R3');
  const requests = [];
  const citationsRepaired = await analyze(cfg, selected, question, mockJson(selected, data => {
    requests.push(data.requestId);
    return requests.length === 1 ? { ...data, citations: data.citations.slice(0, 2) } : data;
  }));
  assert.equal(citationsRepaired.branchReview.status, 'verified');
  assert.notEqual(requests[0], requests[1]);
  assert.match(citationsRepaired.attempts[0].issue, /引用未覆盖/);
  assert.equal(citationsRepaired.attempts[1].branchReviewStatus, 'verified');
  assert.equal(core.presentBranchReview(context(status, 'R3'), citationsRepaired.branchReview).status, 'local-review');
  assert.equal(core.presentBranchReview(selected, citationsRepaired.branchReview, archivedKimi).status, 'local-review');
  const stale = await analyze(cfg, selected, question, mockJson(selected, data =>
    ({ ...data, branchJudgment: { ...data.branchJudgment, requestId: requests[0] } })));
  assert.equal(stale.branchReview.status, 'local-review');
  assert.match(stale.attempts[1].issue, /不属于这次请求/);
  const failed = await analyze(cfg, selected, question, async () => new Response(null, { status: 401 }));
  assert.equal(failed.answer, '');
  assert.match(failed.error, /401/);
  assert.equal(failed.attempts.length, 1);
  assert.equal(failed.branchReview.status, 'local-review');
  assert.match(failed.branchReview.conclusion, /支路开路/);
});
