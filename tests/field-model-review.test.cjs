const assert = require('node:assert/strict');
const { mkdtemp, readFile, rm, rmdir } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { auditFieldRun, fieldMain, loadFieldInputs } = require('../scripts/check-field-models.cjs');

const key = 'sk-field-test-secret';
const question = '不需要指示时能怎样省装？只装灯、把电阻焊盘留空时会怎样？';
const source = 'examples/status-indicator.netlist.json';
const original = {
  id: 'original', board: 'indicator', ref: 'R3', question,
  expected: {
    facts: [
      { id: 'input', label: '信号控制', all: ['STAT_EN', '高电平', 'D3'] },
      { id: 'open', label: '焊盘留空后开路', any: ['开路', '不会亮'] },
      { id: 'both', label: '不用指示可两件一起留空', all: ['不用指示', '两件一起留空'] },
    ],
    conflicts: [{ id: 'short', label: '空焊过流', pattern: '空焊[^。]{0,18}会过流', ignore: '不会过流' }],
    evidence: [{ net: 'STAT_EN', pins: ['R3.1', 'U2.1'] }, { net: 'STATUS_LED_A', pins: ['R3.2', 'D3.1'] }],
  },
};
const rewired = {
  ...original, id: 'rewired', change: { ref: 'R3', pin: '1', from: 'STAT_EN', to: 'VDD_5V' },
  expected: { ...original.expected, facts: [{ id: 'powered', label: '指示供电', all: ['VDD_5V', '有电', 'D3'] },
    ...original.expected.facts.slice(1)],
    evidence: [{ net: 'VDD_5V', pins: ['R3.1', 'J3.1'] }, original.expected.evidence[1]] },
};
const manifest = { boards: { indicator: { netlist: source } }, cases: [original, rewired] };

function load(input = manifest) {
  return loadFieldInputs({ read: async file => file === 'model/field-cases.json'
    ? JSON.stringify(input) : (await readFile(file, 'utf8')).replaceAll('\r\n', '\n') });
}

const answerFor = context => (context.series.outer === 'STAT_EN'
  ? 'STAT_EN 输出高电平时 D3 会亮。' : 'VDD_5V 有电时 D3 会亮。')
  + '不用指示时，两件一起留空。只装 D3 时，电阻留空会使支路开路。';
const falselyConducts = '按照电路接法，R3 空焊会过流。';

async function mockRun(t, inputs, generate, model = 'demo/model') {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'reader-field-test-'));
  const output = path.join(dir, 'report.json');
  t.after(async () => {
    await rm(output, { force: true });
    await rmdir(dir);
  });
  const transport = async (url, request) => {
    assert.equal(url, 'https://api.siliconflow.cn/v1/chat/completions');
    const { reply, messages } = JSON.parse(request.body);
    assert.equal(messages[1].content, question);
    assert(!request.body.includes('空焊过流'));
    assert(!request.body.includes('焊盘留空后开路'));
    return Response.json({ model: 'observed-model', id: 'req-1', usage: { prompt_tokens: 31, completion_tokens: 8 },
      choices: [{ message: { content: JSON.stringify(reply), reasoning_content: 'do not record ' + key } }] });
  };
  const report = await fieldMain(['--model', model, '--out', output], {
    env: { SILICONFLOW_API_KEY: key, READER_BASE_URL: 'https://must-not-be-called.example/' },
    transport, generate, inputs,
  });
  const file = await readFile(output, 'utf8');
  assert(!file.includes(key));
  assert(!file.includes('do not record'));
  return { output, report: JSON.parse(file), returned: report };
}

function generateFrom(attemptsFor, finalFor = (_context, attempts) => attempts.at(-1)) {
  return async (cfg, context, query, transport) => {
    const replies = [];
    for (const reply of attemptsFor(context)) {
      const response = await transport(cfg.base + '/chat/completions', {
        headers: { Authorization: 'Bearer ' + cfg.key },
        body: JSON.stringify({ model: cfg.model, messages: [{ role: 'system', content: 'Same instruction' },
          { role: 'user', content: query }], reply }),
      });
      const raw = await response.json();
      replies.push(JSON.parse(raw.choices[0].message.content));
    }
    return { ...finalFor(context, replies), responseModel: 'observed-model', attempts: replies.map((_, i) => ({
      attempt: i + 1, usage: { prompt_tokens: 31, completion_tokens: 8 },
      ...(i === 0 && replies.length > 1 ? { issue: '复核接线' } : {}),
    })) };
  };
}

test('原题与单处改线使用同一提问，并对照完整网表及传入模型的引脚', async () => {
  const { cases, fingerprints } = await load();
  const [first, changed] = cases;
  assert.equal(first.input.question, changed.input.question);
  assert.notEqual(first.input.netlistSha256, changed.input.netlistSha256);
  assert.notEqual(first.input.contextSha256, changed.input.contextSha256);
  assert.notEqual(first.input.promptSha256, changed.input.promptSha256);
  assert.equal(first.input.netlistSha256, fingerprints.boards.indicator.sha256);
  assert.equal(first.input.componentCount, 4);
  assert.equal(first.input.netCount, 4);
  assert.deepEqual(first.input.evidence[0].pins, ['R3.1', 'U2.1']);
  assert.deepEqual(changed.input.evidence[0].pins, ['R3.1', 'J3.1']);
  assert.deepEqual(changed.input.evidence[1], first.input.evidence[1]);
  await assert.rejects(load({ ...manifest, cases: [original, { ...rewired, question: '另外的问题' }] }), /完全相同/);
  const wrong = { ...original, expected: { ...original.expected, evidence: [{ net: 'STAT_EN', pins: ['J3.1'] }] } };
  await assert.rejects(load({ ...manifest, cases: [wrong] }), /完整网表不符/);
});

test('保留每次实际收到的回答，区分自行正确、模型重试与人工复核', async t => {
  const inputs = await load();
  const generate = generateFrom(context => {
    const citations = context.nets.map(net => net.id);
    const final = { answer: answerFor(context), citations };
    return context.series.outer === 'STAT_EN'
      ? [{ answer: falselyConducts, citations }, final] : [final];
  });
  const { report, output } = await mockRun(t, inputs, generate);
  assert.equal(report.cases[0].status, 'model-retry');
  assert.equal(report.cases[1].status, 'independent-first-pass');
  assert.equal(report.summary.validModelAnswers, 2);
  assert.equal(report.summary.modelPass, 2);
  assert.equal(report.cases[0].attempts[0].answer, falselyConducts);
  assert.equal(report.cases[0].attempts[0].checked.conflicts[0].evidence, falselyConducts);
  assert.equal(report.cases[0].attempts[0].usage.prompt_tokens, 31);
  assert.equal(report.cases[0].attempts[0].requestSha256.length, 64);
  assert.equal(report.cases[0].modelResult.answer, answerFor(inputs.cases[0].context));
  const reviews = { 'demo/model': { original: { signature: report.cases[0].reviewSignature, verdict: '需限定', note: '原话可核对。' },
    rewired: { signature: 'outdated', verdict: '吻合', note: '此条已失效。' } } };
  const audit = await auditFieldRun(report, inputs, reviews);
  assert.equal(audit.valid, true, JSON.stringify(audit.errors));
  assert.equal(audit.cases[0].manual.verdict, '需限定');
  assert.equal(audit.cases[1].manual, null);
  assert.equal((await fieldMain(['--audit', output], { env: {}, inputs })).valid, true);
  report.cases[0].modelResult.answer = report.cases[0].modelResult.answer.replace(/。$/, '');
  assert.equal((await auditFieldRun(report, inputs)).valid, false);
});

test('本机补写的结论、无证据的引用和条件不足都不会计入模型通过', async t => {
  const inputs = await load();
  const generate = generateFrom(context => [{ answer: answerFor(context), citations: ['N404'] }],
    (context, attempts) => context.series.outer === 'STAT_EN'
      ? { answer: answerFor(context), citations: context.nets.map(net => net.id),
        branchReview: { status: 'local-review', conclusion: '本机提供正确结论。', issues: [], evidence: { authorization: key } } }
      : { ...attempts.at(-1), branchReview: { status: 'needs-confirmation', conclusion: '供电配置需核对。', issues: [] } });
  const { report } = await mockRun(t, inputs, generate);
  assert.equal(report.summary.modelPass, 0);
  assert.equal(report.cases[0].status, 'local-review');
  assert.equal(report.cases[0].branchReview.conclusion, '本机提供正确结论。');
  assert.deepEqual(report.cases[0].modelResult.citations, ['N404']);
  assert.deepEqual(report.cases[0].checked.citations.invalid, ['N404']);
  assert.equal(report.cases[1].status, 'needs-confirmation');
  assert.equal((await auditFieldRun(report, inputs)).valid, true);
});

test('服务失败保留诊断，没有模型可读答案或通过记录', async t => {
  const inputs = await load();
  const { report } = await mockRun(t, inputs, async () => {
    const error = new Error('Authorization: Bearer ' + key);
    error.apiMetadata = { attempts: [{ attempt: 1, usage: { prompt_tokens: 5 } }] };
    throw error;
  });
  assert.equal(report.summary.validModelAnswers, 0);
  assert.equal(report.summary.modelPass, 0);
  assert.equal(report.cases[0].status, 'no-answer');
  assert.equal(report.cases[0].error, '模型请求失败。');
  assert.equal(report.cases[0].attempts[0].usage.prompt_tokens, 5);
  assert.equal((await auditFieldRun(report, inputs)).valid, true);
});

test('两个模型的首轮请求可离线对照，同一检查可排除模型 ID 后核验请求正文', async t => {
  const inputs = await load();
  const generate = generateFrom(context => [{ answer: answerFor(context), citations: context.nets.map(net => net.id) }]);
  const first = await mockRun(t, inputs, generate, 'demo/first');
  const second = await mockRun(t, inputs, generate, 'demo/second');
  const comparison = await fieldMain(['--audit', first.output, '--audit', second.output], { env: {}, inputs });
  assert.equal(comparison.valid, true, JSON.stringify(comparison.errors));
  assert(comparison.cases.every(row => row.sameInitialRequest === true));
  assert.equal(comparison.reports[0].summary.usage.prompt_tokens, 62);
  assert.equal((await fieldMain(['--audit', first.output, '--audit', first.output], { env: {}, inputs })).valid, false);
});

test('通过现有分析适配器和模拟 HTTP 复现格式重试及正确引用', async t => {
  const reset = {
    id: 'reset', board: 'reset-circuit', ref: 'C8', question: 'C8 怎么接？按下按钮和松开按钮时电荷从哪来？',
    expected: {
      facts: [{ id: 'routes', label: '按下与松开路径', all: ['经 SW2 放电', '经 R9 充电'] }],
      evidence: [{ net: 'RESET_N', pins: ['C8.1', 'SW2.1', 'R9.2'] }, { net: 'GND', pins: ['C8.2', 'SW2.2'] }],
    },
  };
  const inputs = await load({ boards: { 'reset-circuit': { netlist: 'examples/button-rc-reset.netlist.json' } }, cases: [reset] });
  const dir = await mkdtemp(path.join(os.tmpdir(), 'reader-field-test-'));
  const output = path.join(dir, 'report.json');
  t.after(async () => {
    await rm(output, { force: true });
    await rmdir(dir);
  });
  let calls = 0;
  const body = { answer: 'C8 接 RESET_N 和 GND。按下时经 SW2 放电，松开后经 R9 充电，复位电压逐渐升高。',
    citations: inputs.cases[0].input.evidence.map(row => row.citation) };
  const report = await fieldMain(['--model', 'demo/model', '--out', output], {
    env: { SILICONFLOW_API_KEY: key }, inputs,
    transport: async (_url, request) => {
      calls++;
      assert.match(JSON.parse(request.body).messages[1].content, /C8 怎么接/);
      const content = calls === 1 ? '不符合约定的回答格式。' : JSON.stringify(body);
      return Response.json({ model: 'demo/model', id: 'observed-' + calls, usage: { total_tokens: 12 },
        choices: [{ message: { content } }] });
    },
  });
  assert.equal(calls, 2);
  assert.equal(report.cases[0].status, 'model-retry');
  assert.equal(report.cases[0].modelResult.answer, body.answer);
  assert.equal(report.cases[0].attempts[0].answer, undefined);
  assert.match(report.cases[0].attempts[0].issue, /格式|约定/);
  assert.equal(report.summary.usage.total_tokens, 24);
  assert.equal((await auditFieldRun(report, inputs)).valid, true);
});

test('支路结构化结论需要当次请求编号，首轮对照只排除编号和模型 ID', async t => {
  const inputs = await load();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'reader-field-branch-'));
  const outputs = ['first', 'second'].map(label => path.join(dir, label + '.json'));
  t.after(async () => {
    await Promise.all(outputs.map(file => rm(file, { force: true })));
    await rmdir(dir);
  });
  const reports = [];
  for (const [index, out] of outputs.entries()) {
    let calls = 0;
    reports.push(await fieldMain(['--model', 'demo/model-' + index, '--out', out], {
      inputs, env: { SILICONFLOW_API_KEY: key },
      transport: async (_url, request) => {
        const query = JSON.parse(request.body).messages[1].content;
        const nonce = /支路核对编号 (BR-[a-f0-9-]+)/.exec(query)?.[1];
        assert(nonce, query);
        const context = inputs.cases[calls < 2 ? 0 : 1].context;
        const branchJudgment = inputs.core.expectedBranchJudgment(context, nonce);
        branchJudgment.scratchpad = '不属于协议的额外内容';
        if (calls++ === 0) branchJudgment.requestId = 'BR-00000000-0000-0000-0000-000000000001';
        const reply = { answer: answerFor(context), citations: context.nets.map(net => net.id), branchJudgment };
        return Response.json({ model: 'observed-model-' + index, choices: [{ message: { content: JSON.stringify(reply) } }] });
      },
    }));
    assert.equal(calls, 3);
  }
  const [first, second] = reports;
  assert.equal(first.cases[0].status, 'model-retry');
  assert.equal(first.cases[1].status, 'independent-first-pass');
  const [stale, corrected] = first.cases[0].attempts;
  assert.match(stale.localChecks.join(' '), /不属于这次请求/);
  assert.equal(corrected.branchJudgment.requestId, corrected.branchRequestId);
  assert.equal(corrected.branchJudgment.scratchpad, undefined);
  assert.equal(corrected.branchReviewStatus, 'verified');
  assert.notEqual(stale.requestSha256, second.cases[0].attempts[0].requestSha256);
  assert.equal(stale.comparableRequestSha256, second.cases[0].attempts[0].comparableRequestSha256);
  assert.equal((await fieldMain(outputs.flatMap(file => ['--audit', file]), { env: {}, inputs })).valid, true);
});

test('并行最多同时处理指定题数，报表题序与完成顺序无关', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'reader-field-jobs-'));
  const output = path.join(dir, 'report.json');
  t.after(async () => {
    await rm(output, { force: true });
    await rmdir(dir);
  });
  const given = [0, 1, 2, 3].map(i => ({ ...original, id: 'job-' + i, question: '题号 ' + i }));
  const inputs = await load({ ...manifest, cases: given });
  const cli = ['--model', 'demo/model', '--out', output];
  for (const jobs of ['0', '4', '1.5', '2e0']) {
    await assert.rejects(fieldMain([...cli, '--jobs', jobs], { env: {}, inputs }), /并行|--jobs/);
  }
  let releaseFirst;
  const firstReady = new Promise(resolve => { releaseFirst = resolve; });
  let running = 0;
  let peak = 0;
  const finished = [];
  const report = await fieldMain([...cli, '--jobs', '2'], {
    env: { SILICONFLOW_API_KEY: key }, inputs, generate: async (_cfg, _ctx, questionText) => {
      const id = Number(questionText.at(-1));
      peak = Math.max(peak, ++running);
      if (id === 0) await firstReady;
      finished.push(id);
      if (id === 1) releaseFirst();
      running--;
      throw new Error('模拟服务失败。');
    },
  });
  assert.equal(peak, 2);
  assert.equal(finished[0], 1);
  assert.deepEqual(report.cases.map(row => row.id), given.map(row => row.id));
  assert.equal(report.jobs, 2);
  assert(report.reproduction.includes('--jobs'));
  assert.equal((await auditFieldRun(report, inputs)).valid, true);
});

test('对地支路重试仍误判或没有正文时，本机复核保留并不计模型通过', async t => {
  const { cases, ...shared } = await loadFieldInputs();
  const shuntCase = cases.find(({ input }) => input.id === 'pca-ground-shunt');
  assert.equal(shuntCase.context.shunt.kind, 'differential-to-ground');
  const inputs = { ...shared, cases: [shuntCase] };
  const dir = await mkdtemp(path.join(os.tmpdir(), 'reader-field-shunt-'));
  const outputs = ['correct', 'wrong', 'missing'].map(label => path.join(dir, label + '.json'));
  t.after(async () => {
    await Promise.all(outputs.map(file => rm(file, { force: true })));
    await rmdir(dir);
  });
  const citations = shuntCase.input.evidence.map(net => net.citation);
  const answers = [
    'R2 横接在 DSCL+ 和 GND，是对地负载，不能作为跨线终端。长线末端需要恢复跨线终端，把 R2 的地端改接 DSCL-。',
    'R2 接在 DSCL+ 与 GND。它是对地负载，也能直接作为差分终端、保持传输线匹配。',
  ];
  for (const [index, output] of outputs.entries()) {
    const report = await fieldMain(['--model', 'demo/model', '--out', output], {
      env: { SILICONFLOW_API_KEY: key }, inputs, transport: async () => {
        if (index === 2) return Response.json({}, { status: 403 });
        const content = JSON.stringify({ answer: answers[index], citations });
        return Response.json({ model: 'demo/model', choices: [{ message: { content } }] });
      },
    });
    const [row] = report.cases;
    assert.equal(row.modelPass, index === 0);
    assert.equal(row.shuntReview.status, index === 0 ? 'reviewed' : 'local-review');
    assert.equal(row.status, index === 0 ? 'independent-first-pass' : 'local-review');
    assert.equal(row.attempts.length, index === 1 ? 2 : 1);
    assert.equal(row.modelResult?.answer, answers[index]);
    assert.match(row.shuntReview.conclusion, /R2.*DSCL\+.*GND/);
    assert.equal((await auditFieldRun(report, inputs)).valid, true);
    row.shuntReview.conclusion = '误写为有效差分终端';
    assert.match((await auditFieldRun(report, inputs)).errors.join(' '), /对地支路复核不一致/);
  }
});
