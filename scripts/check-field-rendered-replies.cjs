const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const esbuild = require('esbuild');
const { startBrowser, until } = require('./browser-test.cjs');
const { template } = require('./project-template.cjs');
const { loadField171, auditFieldRun } = require('./check-field-models.cjs');
const { applyConnectionChange } = require('./evaluate.cjs');
const suite = require('../model/field-cases.json');

const root = path.resolve(__dirname, '..');
const defaultReport = path.join(root, 'competition/field-runs-v1.7.1/kimi-k2_7-code.json');
const token = 'browser-replay-local-only';
const targets = [
  { id: 'legacy-supply', source: /STATUS_LED_A 被拉到足够低/, warning: /阳极电位高于阴极/, displayed: /VDD_5V/ },
  { id: 'tmp-scl-shunt', source: /SCL 信号稳定/, warning: /单凭滤波用途不能建议/, displayed: /拖慢信号上升/ },
  { id: 'pro-ground-optional', source: /电源被短路/, warning: /通路中仍有 D3/, displayed: /GND/ },
  { id: 'pro-tx-optional', source: /U3\.22 输出低电平/, displayed: /TXLED/ },
];

async function buildReplayPages(directory, reportPath) {
  const [page, inputs, report, bundled] = await Promise.all([
    template(), loadField171(), fs.readFile(reportPath, 'utf8').then(JSON.parse),
    esbuild.build({ stdin: { contents: 'export {projectHtml} from "./src/project-data";', resolveDir: root },
      platform: 'node', format: 'esm', bundle: true, write: false }),
  ]);
  const verified = await auditFieldRun(report, inputs);
  assert(verified.valid, verified.errors.join('、'));
  const { projectHtml } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
  return Promise.all(targets.map(async target => {
    const { input, context } = inputs.cases.find(entry => entry.input.id === target.id);
    const row = report.cases.find(item => item.id === target.id);
    assert.match(row.modelResult?.answer, target.source, target.id);
    const readable = row.attempts.find(item => item.attempt === row.modelResult.attempt);
    assert.equal(readable.answer, row.modelResult.answer);
    assert.deepEqual(readable.citations, row.modelResult.citations);
    if (context.branchEvidence) {
      assert.equal(row.branchReview?.status, 'verified');
      assert.equal(row.branchReview.evidence.evidenceId, context.branchEvidence.evidenceId);
      assert.equal(readable.branchJudgment?.requestId, readable.branchRequestId);
      assert.deepEqual(inputs.core.branchJudgmentIssues(context, readable.branchRequestId, readable.branchJudgment,
        row.modelResult.citations), []);
    } else {
      assert.equal(context.shunt?.kind, 'bus-capacitor');
      assert.equal(row.shuntReview?.status, 'reviewed');
    }
    assert.deepEqual(row.warnings, [], target.id + ' must reach the browser with no existing API warning');
    const reply = { model: report.model, answer: row.modelResult.answer, citations: row.modelResult.citations,
      warnings: row.warnings, attempts: row.attempts.map(({ attempt, answer, issue }) => ({ attempt, answer, issue })),
      ...(row.shuntReview ? { shuntReview: row.shuntReview } : {}),
      ...(row.branchReview ? { branchReview: { ...row.branchReview, evidenceId: row.branchReview.evidence.evidenceId,
        assemblyDecision: readable.branchJudgment.omitPair } } : {}) };
    const source = (await fs.readFile(path.join(root, suite.boards[input.board].netlist), 'utf8')).replaceAll('\r\n', '\n');
    const index = inputs.core.parseJlcNetlist(input.change ? applyConnectionChange(source, input.change) : source);
    const component = index.componentFor('', input.ref);
    assert(component, input.ref);
    const file = path.join(directory, target.id + '.html');
    const data = { id: 'archived-reply-replay', title: '真实答复回放', schematics: [{
      id: input.id, name: input.board, components: [...index.components.values()], nets: [...index.nets.values()],
      pages: [{ id: 'sheet', name: '完整网表' }],
    }], start: { schematic: input.id, page: 'sheet', object: 'component:' + component.id, mode: 'both' } };
    await fs.writeFile(file, projectHtml(page, data), { flag: 'wx' });
    // v1.7.1 predates partModel. Check the additional field against the
    // source netlist while keeping the archived wiring and reply intact.
    const expected = component.model ? { partModel: component.model, ...context } : context;
    return { ...target, file, context: expected, reply, question: input.question };
  }));
}

async function click(browser, selector) {
  const point = await until(() => browser.evaluate(selector => {
    const node = document.querySelector(selector);
    if (!node) return;
    node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const { x, y, width, height } = node.getBoundingClientRect();
    const point = { x: x + width / 2, y: y + height / 2 };
    if (width && height && node.contains(document.elementFromPoint(point.x, point.y))) return point;
  }, selector), 'visible ' + selector);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await browser.cdp('Input.dispatchMouseEvent', { type, button: 'left', buttons: type === 'mousePressed' ? 1 : 0,
      clickCount: 1, ...point });
  }
}

async function replay(browser, fixture) {
  const { id, question, reply, context } = fixture;
  const url = pathToFileURL(fixture.file).href;
  await browser.cdp('Page.navigate', { url });
  await until(() => browser.evaluate(url => location.href === url && document.querySelector('dialog.reader-start[open]'), url), id + ' settings');
  assert.equal(await browser.evaluate(() => navigator.onLine), false);
  await browser.evaluate((reply, token, question) => {
    window.replay = { requests: [], rejected: [] };
    window.fetch = (input, init) => {
      const url = new URL(input);
      if (url.origin !== 'http://127.0.0.1:4186' || init.headers.Authorization !== 'Bearer ' + token) {
        window.replay.rejected.push(url.href);
        return Promise.reject(Error('Unexpected HTTP request'));
      }
      if (url.pathname === '/models') {
        return Promise.resolve(Response.json({ defaultModel: reply.model,
          models: [{ id: reply.model, label: reply.model, local: true, service:'离线回放' }] }));
      }
      if (url.pathname !== '/analyze') {
        window.replay.rejected.push(url.pathname);
        return Promise.reject(Error('Unexpected HTTP path'));
      }
      window.replay.requests.push(JSON.parse(init.body));
      return Promise.resolve(Response.json(reply));
    };
    const form = document.querySelector('dialog form');
    for (const element of [form.elements.question, form.elements.scope]) {
      element.value = element.name === 'question' ? question : 'selected';
      element.dispatchEvent(new Event(element.name === 'scope' ? 'change' : 'input'));
    }
    form.elements.withEvidence.checked = false;
    form.dispatchEvent(new CustomEvent('jianwei-session', {detail:token}));
  }, reply, token, question);
  await until(() => browser.evaluate(model => document.querySelector('dialog select[name="primary"]').value === model &&
    !document.querySelector('dialog button[type=submit]').disabled, reply.model), id + ' paired');
  await click(browser, 'dialog button[type="submit"]');
  await until(() => browser.evaluate(() => document.querySelector('#ask .ask-answer article')), id + ' response');
  const sent = await browser.evaluate(() => window.replay);
  assert.deepEqual(sent.rejected, []);
  assert.equal(sent.requests.length, 1);
  assert.equal(sent.requests[0].model, reply.model);
  assert.equal(sent.requests[0].question, question);
  // A two-terminal observation can now start at the selected net or the
  // lowest physical pin. Only allow complete reversal, never a pin swap.
  const submitted = sent.requests[0].context;
  const traces = context.traces.map((line,i) => {
    const reversed = line.replace(/^(.+) — (.+) \/ (.+) — (.+)$/, '$4 — $3 / $2 — $1');
    return submitted.traces[i] === reversed ? reversed : line;
  });
  assert.deepEqual(submitted, {...context,traces}, id + ' exact submitted electrical context');
  await click(browser, '#ask > details > summary');
  const article = '#ask .ask-answer article';
  const collapsed = await browser.evaluate(selector => {
    const card = document.querySelector(selector);
    return { heading: card.querySelector('h4').innerText, conclusion: card.querySelector('h4 + p').innerText,
      warning: card.querySelector('.ask-warning')?.innerText, rawOpen: card.querySelector('details').open,
      rawLabel: card.querySelector('details summary').innerText };
  }, article);
  assert.match(collapsed.conclusion, fixture.displayed, id);
  if (fixture.warning) {
    assert.match(collapsed.heading, /本机接线结论.*模型未通过/, id);
    assert.match(collapsed.warning, fixture.warning, id);
  } else {
    assert.match(collapsed.heading, /模型的结构化引脚和支路判断已通过/, id);
    assert.equal(collapsed.warning, undefined);
  }
  assert.equal(collapsed.rawOpen, false);
  assert.match(collapsed.rawLabel, /查看模型原文/);
  await click(browser, article + ' details:first-of-type > summary');
  const raw = await browser.evaluate(selector => {
    const details = document.querySelector(selector + ' details');
    const final = details.querySelector('p:last-of-type');
    return { open: details.open, answer: final.textContent, visible: final.getClientRects().length > 0 };
  }, article);
  assert.deepEqual(raw, { open: true, answer: reply.answer, visible: true }, id);
  await click(browser, article + ' details:nth-of-type(2) > summary');
  const sources = await browser.evaluate(selector => [...document.querySelectorAll(selector + ' details:nth-of-type(2) li')]
    .map(item => item.textContent), article);
  assert.deepEqual(sources, context.nets.filter(net => reply.citations.includes(net.id)).map(net => net.id + '　' + net.line));
  return { case: id, displayed: fixture.warning ? 'local-review' : 'verified', originalVisible: true,
    verifiedArchiveProof: Boolean(context.branchEvidence), citations: sources.length };
}

async function main() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'jianwei-rendered-replies-'));
  let browser;
  try {
    const fixtures = await buildReplayPages(directory, path.resolve(process.argv[2] ?? defaultReport));
    browser = await startBrowser();
    for (const name of ['Page', 'Runtime', 'Network']) await browser.cdp(name + '.enable');
    await browser.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const results = [];
    for (const fixture of fixtures) results.push(await replay(browser, fixture));
    const localFiles = fixtures.map(fixture => pathToFileURL(fixture.file).href);
    assert.deepEqual(browser.errors, []);
    assert.deepEqual(browser.loading.filter(url => !localFiles.includes(url) && !/^(data:|blob:|about:)/.test(url)), []);
    console.log(JSON.stringify({ browser: browser.info.Browser, offline: true, externalRequests: 0, results }, null, 2));
  } finally {
    await browser?.close();
    for (const filename of await fs.readdir(directory)) await fs.rm(path.join(directory, filename), { force: true });
    await fs.rmdir(directory);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
