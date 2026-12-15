const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { parseArgs } = require('node:util');
const { startBrowser, until, enterOffline } = require('./browser-test.cjs');

const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'require-records': { type: 'boolean' } } });
const file = path.resolve(positionals[0] || path.join(__dirname, '../build/dist/见微-三张真实板点读.html'));
const part = ref => '#drawing [data-key="component:' + ref + '"]';
const oldText = '改图收到的旧答';
const heldText = '迟到的首条 HTTP 原文';
const freshText = '返回原图后的新答';
const privateValue = 'field-session-local-only';
const reviewSummary = '#ask > details > summary';
const automaticLabels = {
  'independent-first-pass': '模型首答通过自动评分', 'model-retry': '模型复答通过自动评分', 'local-review': '由本机复核接管',
  'needs-confirmation': '装配待确认', 'needs-review': '模型原答待复核', 'no-answer': '未取得可读模型原文',
};

async function open(browser, url) {
  await browser.cdp('Page.enable');
  await browser.cdp('Runtime.enable');
  await browser.cdp('Network.enable');
  await browser.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await browser.cdp('Page.navigate', { url });
  await until(() => browser.evaluate(url => location.href === url && document.querySelector('#page-picker')?.options.length >= 4 &&
    document.querySelector('dialog.reader-start[open]'), url), 'the original field-board views');
  assert.equal(await browser.evaluate(() => navigator.onLine), false);
}

async function click(browser, selector) {
  const point = await until(() => browser.evaluate(selector => {
    for (const node of document.querySelectorAll(selector)) {
      node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const box = node.getBoundingClientRect();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      if (box.width && box.height && node.contains(document.elementFromPoint(x, y))) return { x, y };
    }
  }, selector), 'visible ' + selector);
  await browser.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...point });
  await browser.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...point });
}

async function choosePage(browser, index) {
  await browser.evaluate(index => {
    const picker = document.querySelector('#page-picker');
    picker.selectedIndex = index;
    picker.dispatchEvent(new Event('change'));
  }, index);
  assert.equal(await browser.evaluate(() => document.querySelector('#page-picker').selectedIndex), index);
}

async function choosePart(browser, ref) {
  await click(browser, part(ref));
  await until(() => browser.evaluate(ref => document.querySelector('#object-picker').value === 'component:' + ref, ref), ref + ' selection');
}

async function installMock(browser) {
  await browser.evaluate((markers, token) => {
    const state = window.fieldSession = { calls: [], missing: [], holdReleased: false, listings: 0 };
    const models = ['alpha', 'beta'].map(id => ({ id, label: id, service: 'offline test', local: true }));
    window.fetch = (input, init) => {
      const url = new URL(input);
      if (url.origin !== 'http://127.0.0.1:4186' || init.headers.Authorization !== 'Bearer ' + token) {
        state.missing.push(url.href);
        return Promise.reject(Error('Unexpected resource'));
      }
      if (url.pathname === '/models') {
        state.listings++;
        return Promise.resolve(Response.json({ defaultModel: 'alpha', models }));
      }
      if (url.pathname !== '/analyze') {
        state.missing.push(url.pathname);
        return Promise.reject(Error('Unexpected service method'));
      }
      const { model, context, question } = JSON.parse(init.body);
      const proof = context.branchEvidence;
      if (context.target !== 'R6' || !proof) {
        state.missing.push(context.target);
        return Promise.reject(Error('Unexpected circuit submission'));
      }
      const isRewired = proof.topology === 'supply';
      const call = { model, context, question, outer: proof.path.resistorOuter.name, aborted: false, settled: false };
      state.calls.push(call);
      const prior = isRewired ? state.calls[0].context.branchEvidence : proof;
      const citations = [prior.path.resistorOuter.citation, prior.path.junction.citation, prior.path.ledOuter.citation];
      const answer = (isRewired ? markers[0] : state.calls.length === 1 ? markers[1] : markers[2]) +
        ' · ' + model + '。U3.22 的 TXLED 输出低电平时，D3 点亮。R6 的焊盘留空时，灯支路开路。';
      const response = () => {
        call.settled = true;
        return Response.json({ model, answer, citations, branchReview: { status: 'verified', evidenceId: prior.evidenceId, issues: [] } });
      };
      if (state.calls.length !== 1) return Promise.resolve(response());
      return new Promise(resolve => {
        // The HTTP server records cancellation but still finishes with the oldest response later.
        init.signal.addEventListener('abort', () => { call.aborted = true; }, { once: true });
        state.finishOriginal = () => { state.holdReleased = true; resolve(response()); };
      });
    };
  }, [oldText, heldText, freshText], privateValue);
}

async function startAnalysis(browser) {
  await browser.evaluate(token => {
    const form = document.querySelector('dialog form');
    if (form.elements.pair) {
      form.elements.pair.value = token;
      form.elements.load.click();
    } else form.dispatchEvent(new CustomEvent('jianwei-session', {detail:token}));
  }, privateValue);
  await until(() => browser.evaluate(() => document.querySelector('dialog select[name="second"]')?.querySelector('option[value="beta"]')), 'two mock models');
  await browser.evaluate(() => {
    const second = document.querySelector('dialog select[name="second"]');
    second.value = 'beta';
    second.dispatchEvent(new Event('change'));
  });
  await click(browser, 'dialog button[type="submit"]');
  await until(() => browser.evaluate(() => window.fieldSession.calls.length === 1), 'first original request is held');
}

async function showReview(browser) {
  if (!await browser.evaluate(() => document.querySelector('#ask > details').open)) await click(browser, reviewSummary);
}

function readReview(browser) {
  return browser.evaluate(() => {
    const ask = document.querySelector('#ask');
    const replies = [...ask.querySelectorAll('.ask-answer article')];
    return { body: ask.innerText, status: ask.querySelector('.ask-status').textContent,
      local: ask.querySelector('.ask-evidence').innerText,
      replies: replies.map(article => {
        const details = [...article.querySelectorAll(':scope > details')];
        const raw = details.find(node => node.firstElementChild.textContent.startsWith('查看模型原文'));
        const references = details.find(node => node.firstElementChild.textContent.startsWith('核对引用的接线'));
        return { title: article.querySelector('h4')?.innerText, conclusion: article.querySelector('h4 + p')?.innerText,
          visible: article.innerText, raw: raw?.textContent, rawOpen: raw?.open,
          references: [...(references?.querySelectorAll('li') || [])].map(li => li.textContent) };
      }),
    };
  });
}

async function testRace(browser) {
  await installMock(browser);
  const serial = await browser.evaluate(() => !document.querySelector('dialog form').elements.pair);
  // The sensor demo opens on J3. The delayed replies exercise Pro Micro R6.
  if (await browser.evaluate(() => JSON.parse(document.querySelector('#project-data').textContent).start?.schematic === 'qwiic-tmp117')) {
    assert.equal(await browser.evaluate(() => document.querySelector('#object-picker').value), 'component:J3');
    await choosePage(browser, 0);
  }
  assert.equal(await browser.evaluate(() => document.querySelector('#object-picker').value), 'component:R6');
  await startAnalysis(browser);
  assert(await browser.evaluate(() => !window.fieldSession.calls[0].settled));

  await choosePage(browser, 1);
  await choosePart(browser, 'R6');
  await showReview(browser);
  if (serial) {
    // The current bridge runs one request at a time. Hold the old reply past
    // the selection debounce, verify the new request queues, then release it.
    await delay(450);
    assert.match((await readReview(browser)).status, /等待分析 R6/);
    assert.equal(await browser.evaluate(() => window.fieldSession.calls.length), 1);
    await browser.evaluate(() => window.fieldSession.finishOriginal());
  }
  const current = await until(async () => {
    const review = await readReview(browser);
    return review.replies.length === 2 && review;
  }, 'answers for the new wiring');
  const requestState = await browser.evaluate(() => ({ calls: window.fieldSession.calls, held: !window.fieldSession.holdReleased }));
  assert.equal(requestState.held, !serial);
  assert.equal(requestState.calls[0].settled, serial);
  assert.equal(requestState.calls[0].aborted, !serial);
  assert.doesNotMatch(JSON.stringify(current.replies), new RegExp(heldText));
  assert.deepEqual(requestState.calls.map(call => [call.model, call.outer]), [['alpha', 'TXLED'], ['alpha', 'GND'], ['beta', 'GND']]);
  assert.deepEqual(requestState.calls[1].context, requestState.calls[2].context);
  const firstProof = requestState.calls[0].context.branchEvidence;
  const newProof = requestState.calls[1].context.branchEvidence;
  assert.notEqual(firstProof.evidenceId, newProof.evidenceId);
  assert.equal(firstProof.path.resistorOuter.citation, newProof.path.junction.citation);
  assert.match(current.local, /VCC.*GND/);
  assert.match(current.status, /0 款的支路判断通过/);
  assert.doesNotMatch(current.body, new RegExp(oldText));
  for (const reply of current.replies) {
    assert.match(reply.title, /本机接线结论.*未通过/);
    assert.match(reply.conclusion, /从 VCC 接到 GND.*电源指示/);
    assert.match(reply.raw, new RegExp(oldText));
    assert.equal(reply.rawOpen, false);
    assert(reply.references.some(line => line.startsWith(firstProof.path.resistorOuter.citation + '　N$7 = ')));
    assert(reply.references.some(line => /^N\d+　GND = R6\.1/.test(line)));
    assert(!reply.references.some(line => /　TXLED =/.test(line)));
  }
  await click(browser, '#ask .ask-answer article:first-child details:first-of-type > summary');
  assert.match((await readReview(browser)).body, new RegExp(oldText));
  await click(browser, '#ask .ask-answer article:first-child details:first-of-type > summary');

  if (!serial) await browser.evaluate(() => { window.fieldSession.finishOriginal(); });
  await delay(100);
  assert(await browser.evaluate(() => window.fieldSession.calls[0].settled));
  assert.deepEqual((await readReview(browser)).replies, current.replies);

  await choosePage(browser, 0);
  await choosePart(browser, 'R6');
  await showReview(browser);
  const original = await until(async () => {
    const review = await readReview(browser);
    return review.replies.length === 2 && review;
  }, 'returning to original starts a fresh original request');
  for (const reply of original.replies) {
    assert.match(reply.title, /模型的.*支路判断已通过当前接线核对/);
    assert.match(reply.conclusion, /U3\.22.*TXLED.*低电平/);
    assert.match(reply.raw, new RegExp(freshText));
    assert.doesNotMatch(reply.raw, new RegExp(heldText + '|' + oldText));
    assert(reply.references.some(line => /^N\d+　TXLED = R6\.1, U3\.22/.test(line)));
  }
  assert.match(original.status, /2 款的支路判断通过/);

  for (const [page, expected] of [[1, current], [0, original]]) {
    await choosePage(browser, page);
    await choosePart(browser, 'R6');
    await showReview(browser);
    const cached = await until(async () => {
      const review = await readReview(browser);
      return /相同接线的分析/.test(review.status) && review;
    }, 'isolated cache on page ' + page);
    assert.deepEqual(cached.replies, expected.replies);
  }
  const final = await browser.evaluate(() => ({ calls: window.fieldSession.calls.map(call => [call.model, call.outer]),
    listings: window.fieldSession.listings, unexpected: window.fieldSession.missing }));
  assert.equal(final.listings, 1);
  assert.deepEqual(final.unexpected, []);
  assert.deepEqual(final.calls, [['alpha', 'TXLED'], ['alpha', 'GND'], ['beta', 'GND'], ['alpha', 'TXLED'], ['beta', 'TXLED']]);
  await click(browser, '#ask .review-settings');
  await enterOffline(browser.evaluate);
  return { mockedAnalyses: final.calls.length, staleReplySuppressed: true, twoIndependentCaches: true };
}

function assembly(browser) {
  return browser.evaluate(() => ({
    target: document.querySelector('#object-picker').value,
    status: document.querySelector('.assembly-status')?.textContent,
    choice: document.querySelector('.assembly-goals [aria-pressed="true"]')?.dataset.goal,
    checked: [...document.querySelectorAll('.assembly-checks input:checked')].map(input => input.name),
    summary: document.querySelector('#assembly-summary').textContent,
  }));
}

async function testAssembly(browser, directory) {
  await choosePage(browser, 2);
  await choosePart(browser, 'R5');
  await click(browser, '#selection .assembly [data-goal="omit"]');
  const confirmationStates = [];
  for (const [count, next, verdict] of [[0, undefined, '待确认'], [1, 'externalPullup', '待确认'], [2, 'busMeasured', '省装候选']]) {
    if (next) await click(browser, '#selection .assembly input[name="' + next + '"]');
    const state = await assembly(browser);
    assert.equal(state.choice, 'omit');
    assert.equal(state.checked.length, count);
    assert.equal(state.status, verdict);
    confirmationStates.push(verdict);
  }
  await click(browser, '#selection .assembly input[name="externalPullup"]');
  assert.equal((await assembly(browser)).status, '待确认', 'the measurement alone never authorizes omission');
  await click(browser, '#selection .assembly input[name="externalPullup"]');
  const approved = await assembly(browser);
  assert.deepEqual(approved.checked, ['externalPullup', 'busMeasured']);
  assert.match(approved.summary, /省装候选 1 个装配位/);

  await choosePage(browser, 3);
  assert.doesNotMatch((await assembly(browser)).summary, /省装候选 1/);
  await choosePage(browser, 2);
  assert.deepEqual(await assembly(browser), approved);
  await browser.cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await click(browser, '#save-plan');
  const saved = await until(async () => {
    const filename = (await fs.readdir(directory)).find(name => name.endsWith('.html'));
    return filename && path.join(directory, filename);
  }, 'download of current assembly plan');
  const html = await fs.readFile(saved, 'utf8');
  for (const marker of [oldText, heldText, freshText, privateValue]) assert(!html.includes(marker), 'saved HTML leaked a session value');
  const project = JSON.parse(html.match(/id="project-data">([\s\S]*?)<\/script>/)[1]);
  assert.equal(project.start.schematic, 'qwiic-tmp117');
  assert.equal(project.start.object, 'component:R5');
  for (const schematic of project.schematics) {
    const choices = schematic.assemblyChoices;
    if (schematic.id !== 'qwiic-tmp117') assert.deepEqual(choices, []);
    else {
      assert.equal(choices.length, 1);
      assert.equal(choices[0].partId, 'R5');
      assert.equal(choices[0].goal, 'omit');
      assert.equal(choices[0].externalPullup, true);
      assert.equal(choices[0].busMeasured, true);
    }
  }
  const reopened = await startBrowser();
  const savedUrl = pathToFileURL(saved).href;
  try {
    await open(reopened, savedUrl);
    await enterOffline(reopened.evaluate);
    assert.deepEqual(await assembly(reopened), approved);
    assertLocal(reopened, savedUrl);
  } finally { await reopened.close(); }
  return { confirmationStates, assemblySurvivesSwitchAndSave: true };
}

async function testPublishedRecords(browser) {
  const project = await browser.evaluate(() => JSON.parse(document.querySelector('#project-data').textContent));
  if (!values['require-records'] && !project.schematics.some(schematic => schematic.records?.length)) return { publishedQuestions: 0 };
  const { readArchive, pageRecords, viewData, views } = require('./build-field-demo.cjs');
  const { loadCore } = require('./model.cjs');
  const suite = require('../model/field-cases.json');
  const [archive, core] = await Promise.all([readArchive(true), loadCore()]);
  let publishedQuestions = 0;
  let reviewedAnswers = 0;
  assert.equal(project.schematics.length, views.length);
  for (const [page, entry] of views.entries()) {
    const text = await viewData(suite, entry);
    const records = pageRecords(entry, text, core.parseJlcNetlist(text), archive);
    assert.equal(project.schematics[page].id, entry.id);
    assert.deepEqual(project.schematics[page].records, JSON.parse(JSON.stringify(records)));
    const sensorArt = entry.id === 'qwiic-tmp117' && project.start?.schematic === entry.id;
    assert.equal(Boolean(project.schematics[page].pages[0].svg), Boolean(entry.art || sensorArt));
    await choosePage(browser, page);
    const keys = new Set(records.map(record => record.key));
    for (const key of keys) {
      await choosePart(browser, key.slice('component:'.length));
      await showReview(browser);
      for (const [i, record] of records.filter(item => item.key === key).entries()) {
        const group = '#records > .record-group:nth-of-type(' + (i + 1) + ')';
        await click(browser, group + ' > summary');
        for (const [n, expected] of record.answers.entries()) {
          const row = group + ' > .record-answer:nth-of-type(' + (n + 1) + ')';
          await click(browser, row + ' > summary');
          const rendered = await browser.evaluate((group, row) => {
            const response = document.querySelector(row);
            const answer = response.querySelector(':scope > p:last-of-type');
            return { question: document.querySelector(group + ' > p').textContent,
              model: response.querySelector(':scope > summary').textContent,
              answer: answer.textContent, visible: answer.getClientRects().length > 0,
              automation: response.querySelector('.record-automation')?.textContent,
              presentation: response.querySelector('.record-presentation')?.textContent,
              details: [...response.querySelectorAll(':scope > p')].map(item => item.textContent),
              review: response.querySelector('.record-note')?.textContent,
              sources: [...response.querySelectorAll('li')].map(item => item.textContent) };
          }, group, row);
          assert.equal(rendered.question, record.question);
          assert(rendered.model.startsWith(expected.model + ' · '));
          assert.equal(rendered.answer, expected.answer || expected.error || '未取得可读回答。');
          assert(rendered.visible);
          assert.equal(rendered.automation, '自动核对 · ' + automaticLabels[expected.automation.status]);
          const presentation = expected.automation.presentation;
          assert.equal(rendered.presentation, presentation ? '当前点读页采用本机结论' +
            (presentation.status === 'needs-confirmation' ? ' · 装配待确认' : '') : undefined);
          const conclusion = presentation?.conclusion || expected.automation.conclusion;
          if (conclusion) assert(rendered.details.includes(conclusion));
          for (const warning of presentation?.warnings ?? []) assert(rendered.details.includes(warning));
          if (expected.automation.check === 'single-branch') assert(rendered.details.includes('实测时的单边接线核对未发现冲突。'));
          assert.deepEqual(rendered.sources, expected.sources.map(net => net.id + '　' + net.line));
          if (expected.review) {
            assert.match(expected.review.signature, /^[a-f0-9]{64}$/);
            assert.equal(rendered.review, '人工复核 · ' + expected.review.note);
            reviewedAnswers++;
          }
          await click(browser, row + ' > summary');
        }
        await click(browser, group + ' > summary');
        publishedQuestions++;
      }
    }
  }
  assert.equal(publishedQuestions, 8);
  return { publishedQuestions, reviewedAnswers };
}

function assertLocal(browser, url) {
  assert.deepEqual(browser.errors, []);
  assert.deepEqual(browser.loading.filter(dependency => dependency !== url && !/^(data:|blob:|about:)/.test(dependency)), []);
}

async function main() {
  const url = pathToFileURL(file).href;
  await fs.access(file);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'jianwei-field-session-'));
  let browser;
  try {
    browser = await startBrowser();
    await open(browser, url);
    const race = await testRace(browser);
    const assembly = await testAssembly(browser, directory);
    const records = await testPublishedRecords(browser);
    assertLocal(browser, url);
    console.log(JSON.stringify({ browser: browser.info.Browser, offline: true, externalRequests: 0, runtimeErrors: 0, ...race, ...assembly, ...records }, null, 2));
  } finally {
    await browser?.close();
    const downloads = await fs.readdir(directory);
    for (const name of downloads) await fs.rm(path.join(directory, name), { force: true });
    await fs.rmdir(directory);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
