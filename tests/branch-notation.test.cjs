const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { config } = require('../model/providers.cjs');
const { analyze } = require('../scripts/model.cjs');
const { applyConnectionChange } = require('../scripts/evaluate.cjs');
const core = require('../build/test/src/model-core.js');

const proMicro = readFileSync('examples/field-boards/pro-micro-v20/original.netlist.json', 'utf8');
const teaching = readFileSync('examples/status-indicator.netlist.json', 'utf8');
const context = (text, ref) => core.makeAnalysisContext(core.parseJlcNetlist(text), 'component', ref);
const key = 'local-simulation-key';
const cfg = config({ provider: 'siliconflow', model: 'mock' }, { SILICONFLOW_API_KEY: key });

const pro = context(proMicro, 'R6');
const proInput = '验收必须看发送灯闪烁。R6 或 D3 能省装吗？请沿真实引脚说明。';
const proAnswer = 'D3 阳极接 VCC，经 D3、R6 到 U3.22 的 PD5。该输出低电平时有电流，R6 不焊则灯不亮。验收必须看到指示灯，因此本次保留 R6 和 D3。';
const requiredRefs = judgment => Object.values(judgment.nets);
const notation = (judgment, omitPair = judgment.omitPair) => ({
  ...judgment, omitPair,
  pins: { ...judgment.pins, cathode: 'D3.C(K)' },
  control: { ...judgment.control, pin: 'U3.22(PD5)' },
});

test('精确核对物理脚号及可选的真实脚名，拒绝别名替换、错误括号和重复支路网', () => {
  const request = 'BR-notation';
  const expected = core.expectedBranchJudgment(pro, request);
  const refs = requiredRefs(expected);
  const check = judgment => core.branchJudgmentIssues(pro, request, judgment, refs);
  assert.deepEqual(check(expected), []);
  assert.deepEqual(check(notation(expected)), []);
  for (const cathode of ['K', 'D3.K', 'D3.C(A)', 'D3.C(CATHODE)', 'D3.C(K)(A)']) {
    assert.notEqual(check({ ...expected, pins: { ...expected.pins, cathode } }).length, 0, cathode);
  }
  for (const pin of ['PD5', 'U3.PD5', 'U3.22(TXLED)', 'U3.23(PD5)']) {
    assert.notEqual(check({ ...expected, control: { ...expected.control, pin } }).length, 0, pin);
  }
  const original = context(teaching, 'R3');
  const led = core.expectedBranchJudgment(original, request);
  assert.notEqual(led.nets.anodeSide, led.nets.junction);
  assert(core.branchJudgmentIssues(original, request,
    { ...led, nets: { ...led.nets, anodeSide: led.nets.junction } }, requiredRefs(led)).length);
});

test('模型可采用保守装配判断，展示绑定的保留建议并拒绝放松网表限制', () => {
  const request = 'BR-retain';
  const expected = core.expectedBranchJudgment(pro, request);
  assert.equal(expected.omitPair, 'if-unused');
  assert.deepEqual(core.branchJudgmentIssues(pro, request, notation(expected, 'review-required'), requiredRefs(expected)), []);
  const retained = core.presentBranchReview(pro, {
    evidenceId: pro.branchEvidence.evidenceId, status: 'verified', issues: [], assemblyDecision: 'review-required',
  }, proAnswer);
  assert.equal(retained.assemblyDecision, 'review-required');
  assert.equal(retained.status, 'verified');
  assert.match(retained.conclusion, /本次.*保留/);

  const outside = JSON.parse(teaching);
  outside.components.gge4.pinInfoMap['3'] = { name: 'SIGNAL', number: '3', net: 'STAT_EN' };
  const restricted = context(JSON.stringify(outside), 'R3');
  const guarded = core.expectedBranchJudgment(restricted, request);
  assert.equal(guarded.omitPair, 'review-required');
  const widened = { ...guarded, omitPair: 'if-unused' };
  assert(core.branchJudgmentIssues(restricted, request, widened, requiredRefs(guarded)).length);
  const visible = core.presentBranchReview(restricted, {
    evidenceId: restricted.branchEvidence.evidenceId, status: 'verified', issues: [], assemblyDecision: 'if-unused',
  });
  assert.equal(visible.assemblyDecision, 'review-required');
  assert.equal(visible.status, 'local-review');
});

test('带真实引脚名的正确结构在 mock 单次通过，保守选择进入本机展示', async () => {
  let calls = 0;
  const reply = await analyze(cfg, pro, proInput, async (_url, options) => {
    calls++;
    const query = JSON.parse(options.body).messages[1].content;
    const id = /支路核对编号 (BR-[0-9a-f-]+)/.exec(query)[1];
    const judgment = notation(core.expectedBranchJudgment(pro, id), 'review-required');
    assert.match(query, /整个.*串联支路|完整.*串联支路/);
    return Response.json({ model: 'mock', choices: [{ message: { content: JSON.stringify({
      answer: proAnswer, citations: requiredRefs(judgment), branchJudgment: judgment,
    }) } }] });
  });
  assert.equal(calls, 1);
  assert.equal(reply.branchReview.status, 'verified');
  assert.equal(reply.branchReview.assemblyDecision, 'review-required');
  assert.equal(reply.attempts[0].answer, proAnswer);
  assert.match(reply.branchReview.conclusion, /本次.*保留/);
});

test('重放首轮真实原文，合法标注得以通过，错误的外端网及 STAT_EN 控制仍被拦截', () => {
  const kimi = require('../competition/field-runs/kimi-k2_7-code.json');
  const glm = require('../competition/field-runs/glm5_3-flash.json');
  const read = (report, id) => report.cases.find(row => row.id === id).attempts;
  const pwr = context(applyConnectionChange(proMicro, { ref: 'R6', pin: '1', from: 'TXLED', to: 'GND' }), 'R6');
  const rewired = context(applyConnectionChange(teaching, { ref: 'R3', pin: '1', from: 'STAT_EN', to: 'VDD_5V' }), 'R3');
  const verification = (selected, attempt) => core.branchJudgmentIssues(selected, attempt.branchRequestId, attempt.branchJudgment, attempt.citations);
  for (const report of [kimi, glm]) {
    for (const id of ['pro-tx-optional', 'pro-tx-required', 'pro-ground-optional']) {
      const attempt = read(report, id)[0];
      assert.deepEqual(verification(id === 'pro-ground-optional' ? pwr : pro, attempt), [], report.model + ' ' + id);
      assert.equal(attempt.branchReviewStatus, 'local-review'); // The first-run report keeps its original verdict.
    }
  }
  const wrongOuterNet = read(kimi, 'legacy-signal')[0];
  assert(verification(context(teaching, 'R3'), wrongOuterNet).length);
  const [first, second] = read(kimi, 'legacy-supply');
  assert.deepEqual(verification(rewired, first), []);
  assert.deepEqual(core.branchConflicts(rewired, first.answer), []);
  assert(verification(rewired, second).length);
  assert.match(core.branchConflicts(rewired, second.answer).join(' '), /STAT_EN/);
  assert.equal(core.presentBranchReview(rewired,
    { evidenceId: rewired.branchEvidence.evidenceId, status: 'verified', issues: [] }, second.answer).status, 'local-review');
});
