const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { config, infer, protocols } = require('../model/providers.cjs');
const { createBridge } = require('../model/bridge.cjs');
const { analyze, modelCatalog } = require('../scripts/model.cjs');
const core = require('../build/test/src/model-core.js');

const host = readFileSync('tests/fixtures/host-netlist.json', 'utf8');
const index = core.parseJlcNetlist(host);
const ctx = core.makeAnalysisContext(index, 'component', 'R14');
const legacyContext = { ...ctx, branchEvidence: undefined };
const answer = 'R14 与 LED1 串联在 PC13 上，限制灯的电流。';
const final = JSON.stringify({ answer, citations: ['N1', 'N2'] });
const examples = {
  chat: ['/chat/completions', { model: 'demo', choices: [{ message: { reasoning_content: 'private', content: final } }] }],
  responses: ['/responses', { model: 'demo', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: final }] }] }],
  anthropic: ['/messages', { model: 'demo', content: [{ type: 'thinking', thinking: 'private' }, { type: 'text', text: final }] }],
  gemini: ['/models/unit:generateContent', { modelVersion: 'demo', candidates: [{ content: { parts: [{ thought: true, text: 'private' }, { text: final }] } }] }],
  ollama: ['/api/chat', { model: 'demo', message: { content: final } }],
  cohere: ['/chat', { message: { content: [{ type: 'text', text: final }] } }],
};
for (const protocol of protocols) test('六协议模拟收发，传入真实接线并显示模型原文 · ' + protocol, async () => {
  const cfg = config({ provider: 'custom', base: 'http://127.0.0.1:80', protocol, model: 'unit' }, { READER_API_KEY: 'test-value' });
  const [suffix, fixture] = examples[protocol];
  const result = await analyze(cfg, legacyContext, '电阻接哪儿？', async (url, req) => {
    assert.equal(url, cfg.base + suffix);
    assert.equal(req.headers[protocol === 'anthropic' ? 'x-api-key' : protocol === 'gemini' ? 'x-goog-api-key' : 'Authorization'],
      ['anthropic', 'gemini'].includes(protocol) ? 'test-value' : 'Bearer test-value');
    assert.match(req.body, /PC13.+R14\.2/);
    assert.match(req.body, /LED1\.2/);
    assert.ok(!req.body.includes(core.lookupCard(index, 'component:R14').beginner));
    assert.ok(!req.body.includes('test-value'));
    return Response.json(fixture);
  });
  assert.equal(result.answer, answer);
  assert.deepEqual(result.citations, ['N1', 'N2']);
  assert.deepEqual(result.warnings, []);
  assert.ok(!JSON.stringify(result).includes('private'));
});

test('不同问法收到模型当次回答，接线冲突要求重新作答，仍有问题时保留警示', async () => {
  const bad = JSON.stringify({ answer: 'R14作为下拉电阻，灯可以直接接电源。', citations: ['N1'] });
  const texts = [bad, final];
  const cfg = config({}, {});
  const result = await analyze(cfg, legacyContext, '它可以省吗？', async (_, opt) => {
    if (texts.length === 1) assert.match(opt.body, /上次回答/);
    return Response.json({ message: { content: texts.shift() } });
  });
  assert.equal(result.answer, answer);
  assert.equal(result.attempts.length, 2);
  assert.equal(result.warnings.length, 0);
  const flagged = await analyze(cfg, legacyContext, '它可以省吗？', async () => Response.json({ message: { content: bad } }));
  assert.equal(flagged.answer, JSON.parse(bad).answer);
  assert.ok(flagged.warnings.length > 0);
  assert.deepEqual(core.reviewAnalysis(ctx, 'LED1 不可以直接接电源。', ['N1']), []);
});

test('接线变动会改变真实输入，整板可直接核对供电、复位、调试并排除已有解释', () => {
  const revised = JSON.parse(host);
  Object.values(revised.components).find(c => c.props.Designator === 'R14').pinInfoMap['2'].net = '3V3';
  const next = core.makeAnalysisContext(core.parseJlcNetlist(JSON.stringify(revised)), 'component', 'R14');
  assert.equal(ctx.series.outer, 'PC13');
  assert.equal(next.series.outer, '3V3');
  assert.notEqual(core.analysisQuery(ctx, '接哪里？'), core.analysisQuery(next, '接哪里？'));
  const board = core.makeAnalysisContext(index, 'board');
  assert.equal(board.components.length, 36);
  assert.equal(board.nets.length, 51);
  assert.ok(board.anchors.some(row => /H5.*SWDIO/.test(row)));
  assert.ok(board.anchors.some(row => /LDO1\.5\(VOUT\).*3\.3V/.test(row)));
  assert.ok(!core.analysisQuery(board, '整板怎样工作？').includes('报价单'));
  assert.equal(core.validAnalysisContext({ ...ctx, nets: [{ id: 'N999', line: 'forced' }] }), false);
  assert.throws(() => core.readAnalysis('FIT', ctx), /约定/);
  assert.throws(() => core.readAnalysis('<think>unfinished', ctx), /最终/);
  assert.equal(core.readAnalysis(JSON.stringify({ answer, citations: ['N888'] }), ctx).groundStatus, 'unverified');
});

test('服务将凭据放入响应元数据时，正常和空回答都不保留原值', async () => {
  const key = 'fixture-only-value';
  const cfg = config({ provider: 'siliconflow' }, { SILICONFLOW_API_KEY: key });
  for (const content of [final, '']) {
    await assert.rejects(infer(cfg, '检查', '问题', async () =>
      Response.json({ id: 'echo-' + key, choices: [{ message: { content } }] })),
      error => /不能记录/.test(error.message) && !error.apiMetadata && !error.message.includes(key));
  }
});

test('云端只列账户支持的对话模型，API Key 仅发至配置的服务', async () => {
  const cfg = config({ provider: 'siliconflow' }, { SILICONFLOW_API_KEY: 'test-value' });
  assert.equal(config({}, { SILICONFLOW_API_KEY: 'test-value' }).profile, 'siliconflow');
  const catalog = modelCatalog(cfg, {}, async (url, options) => {
    assert.equal(url, 'https://api.siliconflow.cn/v1/models?type=text&sub_type=chat');
    assert.equal(options.headers.Authorization, 'Bearer test-value');
    return Response.json({ data: [{ id: 'zai-org/GLM-5.3-Flash' }, { id: 'Other/Available' }, { id: 'echo/test-value' }] });
  });
  const list = await catalog.list();
  assert.deepEqual(list.models.map(m => m.id), ['zai-org/GLM-5.3-Flash', 'Other/Available']);
  assert.equal(list.defaultModel, list.models[0].id);
  assert.ok(list.models.every(m => !m.local && m.service === 'api.siliconflow.cn'));
  assert.ok(!JSON.stringify(list).includes('test-value'));
  assert.throws(() => catalog.resolve('Unlisted'));
  assert.throws(() => config({ provider: 'siliconflow', base: 'https://another.example/v1' }, { SILICONFLOW_API_KEY: 'test-value' }), /密钥/);
  await assert.rejects(infer(cfg, '', '', async () => new Response('test-value', { status: 401 })), e => e.message.includes('401') && !e.message.includes('test-value'));
  await assert.rejects(infer(cfg, '', '', async () => Response.json({})), /可读取/);
});

test('从独立的串联支路判断空焊，保留短接条件与布局建议', () => {
  const other = { ...ctx, series: { ...ctx.series, resistor: 'R207', led: 'D3' } };
  for (const claim of ['只装灯不装电阻会因电流过大损坏 LED。', '不能只省 R207 而装 D3，因为那样灯会直接接在 3V3 与地之间。']) {
    assert.match(core.reviewAnalysis(other, claim, ['N1']).join(' '), /留空/);
  }
  for (const claim of ['R207 留空，灯不亮，不会过流。', '不装 R207 只会开路，若用焊锡把空焊盘短接才会过流。', 'R207 不装也不会烧坏 LED。']) {
    assert.deepEqual(core.reviewAnalysis(other, claim, ['N1']), []);
  }
  assert.deepEqual(core.reviewAnalysis({ ...other, series: undefined }, '只装灯不装电阻会因电流过大损坏 LED。', ['N1']), []);
  const cap = core.makeAnalysisContext(index, 'component', 'C6');
  assert.match(core.reviewAnalysis(cap, 'C6 就在芯片旁边。', ['N1']).join(' '), /布局|距离/);
  assert.deepEqual(core.reviewAnalysis(cap, '布局时通常建议 C6 紧贴芯片电源脚。仅凭网表无法判断 C6 是否位于芯片旁边。', ['N1']), []);
});

test('硅基流动适配快速回答，明确拒绝可选参数时调整一次，并保留同一份接线', async () => {
  const cfg = config({ provider: 'siliconflow' }, { SILICONFLOW_API_KEY: 'test-value' });
  const requests = [];
  const result = await analyze(cfg, legacyContext, '电阻接哪儿？', async (_, req) => {
    requests.push(JSON.parse(req.body));
    if (requests.length === 1) return Response.json({ error: { message: 'enable_thinking is not supported' } }, { status: 400 });
    return Response.json(examples.chat[1]);
  });
  assert.deepEqual(requests[0].messages, requests[1].messages);
  assert.equal(requests[0].enable_thinking, false);
  assert.equal(requests[0].max_tokens, 4096);
  assert.equal(requests[1].enable_thinking, undefined);
  assert.equal(cfg.timeout, 240000);
  assert.equal(result.answer, answer);
  assert.equal(result.attempts.length, 2);
  let calls = 0;
  await assert.rejects(analyze(cfg, legacyContext, '帮我读图', async () => {
    calls++; return new Response(null, { status: 401 });
  }), /401/);
  assert.equal(calls, 1);
});

test('推理耗尽限额且没有最终文本时保留用量，再请求一次最终回答', async () => {
  const cfg = config({ provider: 'siliconflow' }, { SILICONFLOW_API_KEY: 'test-value' });
  let calls = 0;
  const decoded = await analyze(cfg, ctx, '帮我读图', async () => {
    if (++calls === 1) return Response.json({ choices: [{ finish_reason: 'length', message: { content: '', reasoning_content: 'private' } }], usage: { completion_tokens: 4096 } });
    return Response.json(examples.chat[1]);
  });
  assert.equal(decoded.attempts.length, 2);
  assert.equal(decoded.attempts[0].finishReason, 'length');
  assert.equal(decoded.attempts[0].usage.completion_tokens, 4096);
  assert.equal(decoded.answer, answer);
  assert.ok(!JSON.stringify(decoded).includes('private'));
});

test('本机配对、并发保护、校验、模型列表和失败恢复', async t => {
  let release, entered;
  const busy = new Promise(resolve => { entered = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const { server, token } = createBridge({ list: async () => ({ models: [{ id: 'one' }] }), validate: core.validAnalysisContext,
    analyze: async (model, context, question) => {
      if (question === 'wait') { entered(); await wait; }
      if (question === 'error') throw new Error('服务异常');
      return { answer: context.target, model };
    } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, data, auth = token) => fetch(base + path, { method: 'POST', headers: { Authorization: 'Bearer ' + auth }, body: JSON.stringify(data) });
  const ask = q => post('/analyze', { context: ctx, model: 'one', question: q });
  assert.equal((await post('/models', {}, 'bad')).status, 401);
  assert.equal((await (await post('/models', {})).json()).models[0].id, 'one');
  assert.equal((await post('/route', {})).status, 404);
  assert.equal((await ask('x'.repeat(481))).status, 400);
  const pending = ask('wait');
  await busy;
  assert.equal((await ask('again')).status, 429);
  release();
  assert.equal((await (await pending).json()).answer, 'R14');
  assert.equal((await ask('error')).status, 502);
  assert.equal((await ask('new')).status, 200);
});
