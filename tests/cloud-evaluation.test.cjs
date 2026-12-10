const assert = require('node:assert/strict');
const test = require('node:test');
const { mkdtemp, readFile, rm, rmdir } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const catalog = require('../model/cloud-models.json');
const { auditRun, evaluateMain } = require('../scripts/evaluate.cjs');
const { reviewFor } = require('../scripts/review.cjs');

test('复核意见只随同一份回答、网表上下文和引用交付', () => {
  const { createHash } = require('node:crypto');
  const row = { id: 'case', contextSha256: 'original-netlist-context', answer: '只焊灯而将它串联的电阻留空时，灯熄灭。', citations: ['N1'] };
  const signature = createHash('sha256').update(JSON.stringify([row.contextSha256, row.answer, row.citations])).digest('hex');
  const notes = { Demo: { case: { signature, verdict: '吻合', note: '两个空焊盘之间没有导体。' } } };
  assert.equal(reviewFor('Demo', row, notes).verdict, '吻合');
  for (const edit of [{ contextSha256: 'different-netlist' }, { answer: row.answer + '新回答。' }, { citations: ['N2'] }]) {
    assert.equal(reviewFor('Demo', { ...row, ...edit }, notes), undefined);
  }
  assert.equal(reviewFor('Other', row, notes), undefined);
});

const configuredModel = catalog[0];
const key = 'sk-local-test-only-should-never-be-written';
const apiModel = 'actual/model-label';
const usage = { prompt_tokens: 321, completion_tokens: 123, total_tokens: 444,
  completion_tokens_details: { reasoning_tokens: 82, accepted_prediction_tokens: 4 },
  prompt_tokens_details: { cached_tokens: 200 }, prompt_cache_hit_tokens: 200, prompt_cache_miss_tokens: 121 };

function exampleAnswer(context) {
  if (context.scope === 'board') return '主控是 U1 STM32F103C8T6。USB1 的 +5V 接 LDO1 输入，LDO1 的输出接 3.3V。U1 的 VDD 供电接 3V3。H5 引出的两条调试信号是 SWDIO 和 SWCLK。';
  if (context.target === 'NRST') return 'SW1 的第 2 脚与 U1 的第 7 脚接到 NRST。按住 SW1 时把 NRST 拉到 GND，主控进入复位。松开后电阻将其拉高，芯片重新启动。';
  if (context.target === 'C6') return 'C6 跨接在 3V3 供电网和 GND 之间。主控突然需要更多电流时，C6 短时间放电补充电流，减小电压波动。';
  if (context.nets.some(net => /^PC13\b/.test(net.line))) return 'R14 串联在 PC13 信号与 LED1 之间，用来限制流过 LED1 的电流。如果不用这项指示，R14 和 LED1 可以一起留空。';
  return 'R14 一端接 3V3 电源，另一端串联 LED1。3V3 有电时，LED1 用作电源指示，R14 给灯限流。如果不用电源指示，可以把 R14 和 LED1 一起留空。';
}

async function simulatedRun(t, replyFor) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'reader-cloud-test-'));
  const output = path.join(dir, 'report.json');
  t.after(async () => {
    await rm(output, { force: true });
    await rmdir(dir);
  });
  const previousCode = process.exitCode;
  const logging = t.mock.method(console, 'log', () => {});
  try {
    const report = await evaluateMain(['--provider', 'siliconflow', '--model', configuredModel.id, '--out', output], {
      env: { SILICONFLOW_API_KEY: key },
      generate: async (cfg, context, question) => {
        assert.equal(cfg.model, configuredModel.id);
        assert.equal(cfg.key, key);
        assert(typeof question === 'string' && question.length > 0);
        return replyFor(context);
      },
    });
    const serialized = await readFile(output, 'utf8');
    assert(!serialized.includes(key));
    return { report, serialized, stored: JSON.parse(serialized) };
  } finally {
    process.exitCode = previousCode;
    logging.mock.restore();
  }
}

test('云端动态别名没有权重摘要也可通过，保存实际模型、采样时间和完整用量', async t => {
  let sequence = 0;
  const { stored, serialized } = await simulatedRun(t, context => {
    sequence++;
    return {
      answer: exampleAnswer(context), citations: context.nets.map(net => net.id),
      responseModel: apiModel, reportedModel: apiModel, apiModelVersion: 'api-2026-12-01',
      systemFingerprint: sequence === 5 ? 'fp_later' : 'fp_earlier', responseId: 'response-' + sequence,
      responseCreated: 1783456096, usage, attempts: [{ kind: 'structured', success: true, usage, authorization: key,
        querySha256: '1'.repeat(64), issue: '格式复核', responseModel: apiModel, responseId: 'attempt-1' }],
      warnings: ['provider-model-alias', 'Authorization: Bearer ' + key], rawReply: 'NEVER_SAVE_RAW_BODY',
      reasoning_content: 'NEVER_SAVE_INTERNAL_REASONING',
    };
  });
  assert.equal(sequence, 5);
  assert.equal(stored.schema, 2);
  assert.equal(stored.vendor, configuredModel.vendor);
  assert.equal(stored.modelName, configuredModel.name);
  assert.equal(stored.modelSource, configuredModel.source);
  assert.equal(stored.pass, true);
  assert.equal(stored.compatibilityPass, true);
  assert.equal(stored.digest, undefined);
  assert.equal(stored.modelIdentity.kind, 'api-model-alias');
  assert.equal(stored.modelIdentity.weights, 'not-provided');
  assert.equal(stored.modelIdentity.sampledAt, stored.startedAt);
  assert.equal(stored.modelIdentity.consistentReturnedIdentifiers, false);
  assert.deepEqual(stored.modelIdentity.responseModels, [apiModel]);
  assert.deepEqual(stored.modelIdentity.apiModelVersions, ['api-2026-12-01']);
  assert.deepEqual(stored.modelIdentity.systemFingerprints, ['fp_earlier', 'fp_later']);
  assert.equal(stored.cases[0].responseCreated, 1783456096);
  assert.equal(stored.cases[0].responseId, 'response-1');
  assert.deepEqual(stored.cases[0].usage, usage);
  assert.deepEqual(stored.cases[0].attempts, [{ kind: 'structured', success: true, usage,
    querySha256: '1'.repeat(64), issue: '格式复核', responseModel: apiModel, responseId: 'attempt-1' }]);
  assert.deepEqual(stored.cases[0].warnings, ['provider-model-alias']);
  assert.doesNotMatch(serialized, /NEVER_SAVE/);
  assert.equal((await auditRun(stored)).valid, true);
});

test('模型格式失败仍可保存返回的计费用量，丢弃原始响应和不安全的诊断', async t => {
  const { stored, serialized } = await simulatedRun(t, () => {
    const error = new Error('Authorization: Bearer ' + key);
    error.rawReply = 'NEVER_SAVE_RAW_ERROR';
    error.apiMetadata = { responseModel: apiModel, responseCreated: 1783456096, usage };
    throw error;
  });
  assert.equal(stored.pass, false);
  assert.equal(stored.compatibilityPass, false);
  assert.equal(stored.cases[0].answer, undefined);
  assert.equal(stored.cases[0].error, '模型请求失败。');
  assert.equal(stored.cases[0].responseModel, apiModel);
  assert.deepEqual(stored.cases[0].usage, usage);
  assert.doesNotMatch(serialized, /NEVER_SAVE/);
  assert.equal((await auditRun(stored)).valid, true);
});
