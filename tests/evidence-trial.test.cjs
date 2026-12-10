const assert = require('node:assert/strict');
const test = require('node:test');
const { prepareTrial, runTrial, auditTrial } = require('../scripts/evidence-trial.cjs');

test('仅附加本机复核，原接和改接各发一次，格式错误也不重试', async () => {
  const trial = await prepareTrial();
  const sent = [];
  const report = await runTrial('deepseek-ai/DeepSeek-V4.1-Flash', trial, {
    env: { SILICONFLOW_API_KEY: 'test-key-do-not-save' },
    transport: async (_url, options) => {
      sent.push(JSON.parse(options.body));
      if (sent.length === 1) return new Response(JSON.stringify({
        model: 'example',
        choices: [{ message: { content: '', reasoning_content: 'hidden' } }],
        usage: { total_tokens: 19 },
      }));
      return new Response(JSON.stringify({
        model: 'example',
        choices: [{ message: { content: JSON.stringify({
          answer: 'R3.1 接 VDD_5V，上电时 D3 亮。R3 经 STATUS_LED_A 与 D3 串联限流。如果不用指示，R3 和 D3 可以一起留空。只装 D3 而让 R3 留空，支路断开。',
          citations: ['N1', 'N2', 'N3'],
        }) } }],
      }));
    },
  });
  assert.equal(sent.length, 2);
  for (const [i, body] of sent.entries()) assert.equal(body.messages[1].content, trial.cases[i].query);
  assert.notEqual(trial.cases[0].input.netlistSha256, trial.cases[1].input.netlistSha256);
  assert.equal(trial.cases[0].input.question, trial.cases[1].input.question);
  assert.equal(report.cases[0].error, '模型没有返回可读取的答案。');
  assert.equal(report.cases[0].usage.total_tokens, 19);
  assert.doesNotMatch(JSON.stringify(report), /test-key|hidden/);
  assert.deepEqual(auditTrial(report, trial), { calls: 2, readable: 1, factual: 1, cited: 1, passed: 1 });
  report.cases[1].attachedEvidence = ['替换后的证据'];
  assert.throws(() => auditTrial(report, trial), /attachedEvidence/);
});
