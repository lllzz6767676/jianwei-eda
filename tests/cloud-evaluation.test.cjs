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
  if (context.scope === 'board') return 'J4.1 和 U3.3 同接 VDD_3V3，J4.2 接 GND。TP3.1 与 U3.1 同接 RESET_N，可在 TP3 测量复位信号。';
  if (context.target === 'RESET_N') return 'SW2.1 和 U3.1 同接 RESET_N。按住 SW2 时把该线拉到 GND，U3 进入复位。松开后电阻把复位线拉回 VDD_3V3，U3 恢复运行。';
  if (context.target === 'C8') return 'C8 两端分别接 RESET_N 和 GND。按下按钮时 C8 经 SW2 向地放电。松开后，VDD_3V3 经 R9 给 C8 充电，RESET_N 电压缓慢上升。';
  const drive = context.series.outer === 'STAT_EN'
    ? 'R3.1 接 STAT_EN 信号，输出高电平时 D3 亮。'
    : 'R3.1 接 VDD_5V，供电时 D3 亮。';
  return drive + 'R3.2 经 STATUS_LED_A 串接 D3 正极，R3 限流。若不需要这项指示，R3 和 D3 可一起留空。只装 D3，R3 留空时支路开路，灯不亮。';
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
  assert.equal(stored.schema, 3);
  assert.equal(stored.suite, 'cross-project');
  assert.equal(stored.round, 'connectivity');
  assert.equal(stored.sources.length, 2);
  assert.equal(new Set(stored.cases.map(row => row.netlistSha256)).size, 3);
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
