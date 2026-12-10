const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { config, infer, protocols } = require('../model/providers.cjs');
const { createBridge } = require('../model/bridge.cjs');
const core = require('../build/test/src/model-core.js');
const { checkCase } = require('../scripts/model.cjs');
const cases = require('../model/cases.json');
const index = core.parseJlcNetlist(readFileSync('tests/fixtures/host-netlist.json', 'utf8'));

const wires = {
  chat: ['/chat/completions', { model: 'v1', choices: [{ message: { content: 'PINS' } }] }],
  responses: ['/responses', { model: 'v1', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'PINS' }] }] }],
  anthropic: ['/messages', { model: 'v1', content: [{ type: 'thinking', thinking: 'ignored' }, { type: 'text', text: 'PINS' }] }],
  gemini: ['/models/unit:generateContent', { modelVersion: 'v1', candidates: [{ content: { parts: [{ thought: true, text: 'ignored' }, { text: 'PINS' }] } }] }],
  ollama: ['/api/chat', { model: 'v1', message: { content: '"PINS"' } }],
  cohere: ['/chat', { message: { content: [{ type: 'text', text: 'PINS' }] } }],
};

for (const protocol of protocols) test('模拟 HTTP 协议收发 · ' + protocol, async () => {
  const cfg = config({ provider: 'custom', base: 'http://127.0.0.1:80', protocol, model: 'unit' }, { READER_API_KEY: 'test-value' });
  const [suffix, fixture] = wires[protocol];
  const result = await infer(cfg, core.routeInstruction, 'question', core.topics, async (url, req) => {
    assert.equal(url, cfg.base + suffix);
    assert.equal(req.headers[protocol === 'anthropic' ? 'x-api-key' : protocol === 'gemini' ? 'x-goog-api-key' : 'Authorization'],
      ['anthropic', 'gemini'].includes(protocol) ? 'test-value' : 'Bearer test-value');
    assert.ok(req.body.includes('question'));
    assert.ok(!req.body.includes('test-value'));
    return Response.json(fixture);
  });
  assert.equal(core.readTopic(result.text), 'PINS');
  assert.equal(result.reportedModel, protocol === 'cohere' ? '' : 'v1');
});

test('自定义域名不会继承原供应商密钥，异常内容不会回显', async () => {
  assert.throws(() => config({ provider: 'openai', model: 'm', base: 'https://another.example/v1' }, { OPENAI_API_KEY: 'secret' }), /未设置/);
  assert.throws(() => config({ provider: 'custom', base: 'https://example.invalid?key=private', model: 'm' }, {}), /基址/);
  const cfg = config({}, {});
  await assert.rejects(infer(cfg, '', '', core.topics, async () => new Response('private content', { status: 401 })), e => e.message.includes('401') && !e.message.includes('private'));
  await assert.rejects(infer(cfg, '', '', core.topics, async () => Response.json({})), /可读取/);
});

test('只接受单个栏目，保留完整网表和报价来源', () => {
  for (const s of cases) {
    const card = core.lookupCard(index, s.select);
    assert.equal(checkCase(core, card, s, s.expected).pass, true);
    assert.equal(checkCase(core, card, s, 'UNKNOWN').pass, false);
  }
  assert.equal(core.readTopic('<think>private</think>\n"PINS"'), 'PINS');
  assert.equal(core.readTopic('"FUNCTION"[UNUSED_TOKEN_145]'), 'FUNCTION');
  assert.equal(core.readTopic('"FIT"<|im_end|>'), 'FIT');
  assert.equal(core.readTopic('"FIT" plus more[UNUSED_TOKEN_145]'), undefined);
  assert.equal(core.readTopic('FIT or PRICE'), undefined);
  const card = core.lookupCard(index, 'component:R14');
  assert.match(core.answerFromCard(card, 'PRICE').text, /没有可核对/);
  card.price = { quote: { code: 'C1', model: 'test', quotedAt: '2026-01-01', source: '合成样例' }, tier: { unitPrice: .2, quantity: 100, kind: 'tier' } };
  const price = core.answerFromCard(card, 'PRICE');
  assert.match(price.text, /0\.2.*100/);
  assert.match(price.evidence.join(''), /2026-01-01.*合成样例/);
  assert.throws(() => core.lookupCard(index, 'net:missing'), /定位/);
});

test('本机配对、并发保护、失败恢复和切换对象', async t => {
  let release, entered;
  const busy = new Promise(resolve => { entered = resolve; });
  const wait = new Promise(resolve => { release = resolve; });
  const { server, token } = createBridge(async (kind, question) => {
    if (question === 'wait') { entered(); await wait; }
    if (question === 'error') throw new Error('服务异常');
    return { topic: kind === 'net' ? 'PINS' : 'FIT' };
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/route';
  const post = (kind, question, auth = token) => fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + auth }, body: JSON.stringify({ kind, question }) });
  assert.equal((await post('component', 'hello', 'bad')).status, 401);
  assert.equal((await post('net', 'a'.repeat(481))).status, 400);
  const pending = post('component', 'wait');
  await busy;
  assert.equal((await post('net', 'second')).status, 429);
  release();
  assert.equal((await (await pending).json()).topic, 'FIT');
  assert.equal((await post('net', 'error')).status, 502);
  assert.equal((await (await post('net', 'new')).json()).topic, 'PINS');
});
