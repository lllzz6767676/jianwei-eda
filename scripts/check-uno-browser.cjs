const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { parseArgs } = require('node:util');
const esbuild = require('esbuild');
const { startBrowser, until, enterOffline } = require('./browser-test.cjs');
const { readArchive } = require('./build-uno-demo.cjs');
const { loadCore } = require('./model.cjs');

const defaultFile = path.resolve(__dirname, '../build/dist/v'+require('../extension.json').version+'/jianwei-uno-demo.html');
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  'require-records': { type: 'boolean' }, screenshot: { type: 'string' }, record: { type: 'string' },
} });
const token = 'uno-replay-local-only';

async function action(browser, selector, index = 0, label) {
  const point = await until(() => browser.evaluate((selector, index, label) => {
    const nodes = [...document.querySelectorAll(selector)].filter(node => !label || node.textContent.includes(label));
    const node = nodes[index];
    if (!node) return;
    node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const box = node.getBoundingClientRect();
    const position = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    if (box.width && box.height && node.contains(document.elementFromPoint(position.x, position.y))) {
      const marker = document.querySelector('#uno-film-pointer');
      if (marker) Object.assign(marker.style, { display: 'block', left: position.x + 'px', top: position.y + 'px' });
      return { ...position, mark: Boolean(marker) };
    }
  }, selector, index, label), 'visible ' + selector + (label ? ' ' + label : ''));
  const { mark, ...coordinates } = point;
  if (mark) await delay(200);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await browser.cdp('Input.dispatchMouseEvent', { type, button: 'left', buttons: type === 'mousePressed' ? 1 : 0,
      clickCount: 1, ...coordinates });
  }
}

async function open(browser, url) {
  await browser.cdp('Page.navigate', { url });
  await until(() => browser.evaluate(url => location.href === url && document.querySelector('dialog.reader-start[open]'), url), 'UNO model entry');
  assert.equal(await browser.evaluate(() => navigator.onLine), false);
}

async function page(browser, value) {
  await browser.evaluate(value => {
    const picker = document.querySelector('#page-picker');
    picker.value = String(value);
    picker.dispatchEvent(new Event('change'));
  }, value);
}

async function select(browser, key) {
  await browser.evaluate(key => {
    const picker = document.querySelector('#object-picker');
    picker.value = key;
    picker.dispatchEvent(new Event('change'));
  }, key);
}

async function showReview(browser) {
  if (!await browser.evaluate(() => document.querySelector('#ask > details').open)) await action(browser, '#ask > details > summary');
}

async function pluginCards() {
  const root = path.resolve(__dirname, '..');
  const [core, bundle, ...netlists] = await Promise.all([
    loadCore(),
    esbuild.build({ stdin: { contents: 'export {assemblyVerdict} from "./src/assembly";', resolveDir: root },
      platform: 'node', format: 'esm', bundle: true, write: false }),
    ...['original', 'rewired'].map(name => fs.readFile(path.join(root, 'examples/uno-rev3', name + '.netlist.json'), 'utf8')),
  ]);
  const { assemblyVerdict } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  return { assemblyVerdict, refs: netlists.map(text => {
    const index = core.parseJlcNetlist(text);
    return Object.fromEntries(['ON', 'RN4', 'RX', 'TX'].map(ref => [ref, core.lookupCard(index, 'component:' + ref)]));
  }) };
}

async function verifyOmission(browser, expected) {
  await action(browser, '#selection .assembly [data-goal="omit"]');
  const hidden = await browser.evaluate(() => document.querySelector('#selection .assembly-checks').hidden);
  assert.equal(hidden,expected.status==='待确认','与串口共用的线路不应展示勾选后可省装的选项');
  if (!hidden) {
    for (const name of ['noDebug', 'noAcceptance']) await action(browser, '#selection .assembly input[name="' + name + '"]');
  }
  assert.deepEqual(await browser.evaluate(() => ({
    status: document.querySelector('#selection .assembly-status').textContent,
    reason: document.querySelector('#selection .assembly-reason').textContent,
  })), expected);
}

async function inspectDraft(browser) {
  const project = await browser.evaluate(() => JSON.parse(document.querySelector('#project-data').textContent));
  assert.deepEqual(project.schematics.map(row => row.id), ['uno-original', 'uno-io0']);
  assert(project.schematics.every(row => row.partReadings === undefined), 'UNO 顶部不得覆盖插件点读文案');
  const expected = await pluginCards();
  await enterOffline(browser.evaluate);
  const card = () => browser.evaluate(() => ({
    key: document.querySelector('#object-picker').value,
    readings: [...document.querySelectorAll('#selection .reading > p')].map(element => element.textContent),
  }));
  const verifyCard = (actual, version, ref) => assert.deepEqual(actual, {
    key: 'component:' + ref,
    readings: [expected.refs[version][ref].beginner, expected.refs[version][ref].engineer],
  });
  let snapshot = await card();
  verifyCard(snapshot, 0, 'ON');
  assert.equal(await browser.evaluate(() => document.querySelector('#drawing svg').querySelectorAll('image').length), 2);
  const hotspots = [
    ['RN4', 0], ['RN4', 1], ['RX', 0], ['TX', 0], ['RN4', 2], ['RN4', 3], ['ON', 0],
  ];
  for (const [ref, location] of hotspots) {
    await action(browser, '#drawing svg [data-key="component:' + ref + '"]', location);
    snapshot = await card();
    verifyCard(snapshot, 0, ref);
  }
  await action(browser, '#mode [data-mode=beginner]');
  assert.equal((await card()).readings.length, 1);
  await action(browser, '#mode [data-mode=both]');
  assert.equal((await card()).readings.length, 2);
  if (values.screenshot) {
    await browser.evaluate(() => window.scrollTo(0, 0));
    const shot = await browser.cdp('Page.captureScreenshot', { format: 'png' });
    await fs.writeFile(path.resolve(values.screenshot), Buffer.from(shot.data, 'base64'));
  }
  const folds = [
    ['DefProc 外部实测', /53\/55 mA.*46\/48 mA.*12 V/s],
    ['LCSC 候选料与报价', /KP-2012CGCK.*KP-2012SYCK.*CAY16-102J4LF/s],
    ['1 块与 100 块候选料采购比较', /1 块下单 USD 1\.62.*100 块下单 USD 38\.83.*100 块下单 USD 14\.98/s],
  ];
  for (const [label, pattern] of folds) {
    const closed = await browser.evaluate(label => [...document.querySelectorAll('#selection details')]
      .find(node => node.firstElementChild.textContent === label).open, label);
    assert.equal(closed, false);
    await action(browser, '#selection details > summary', 0, label);
    const content = await browser.evaluate(label => [...document.querySelectorAll('#selection details')]
      .find(node => node.firstElementChild.textContent === label).innerText, label);
    assert.match(content, pattern);
  }
  const omit = expected.refs.map(board => expected.assemblyVerdict(board.ON.assembly, {
    goal: 'omit', noDebug: true, noAcceptance: true,
  }));
  assert.deepEqual(omit.map(value => value.status), ['省装候选', '待确认']);
  await verifyOmission(browser, omit[0]);
  await page(browser, 1);
  snapshot = await card();
  verifyCard(snapshot, 1, 'ON');
  await verifyOmission(browser, omit[1]);
  assert.equal(await browser.evaluate(() => document.querySelector('#drawing svg') === null), true);
  assert.equal(await browser.evaluate(() => document.querySelector('#page-picker').selectedOptions[0].textContent.includes('ON.C 从 GND 改接 IO0')), true);
  const connected = await browser.evaluate(() => [...document.querySelectorAll('#drawing .connection-row')].map(row => ({
    name: row.querySelector('.net')?.textContent,
    pins: [...row.querySelectorAll('.end')].map(node => node.textContent),
  })).find(row => row.name === 'IO0'));
  assert(connected.pins.some(pin => /^ON\.C\b/.test(pin)));
  assert(connected.pins.some(pin => /^ZU4\.2\b/.test(pin)));
  assert(connected.pins.some(pin => /^RN4\.2\b/.test(pin)));
  assert.equal(project.schematics[0].references[0].items[0].text, project.schematics[1].references[0].items[0].text);
  await showReview(browser);
  assert.equal(await browser.evaluate(() => document.querySelector('#uno-io0-calculation')?.open), false);
  await action(browser, '#uno-io0-calculation > summary');
  const calculation = await browser.evaluate(() => document.querySelector('#uno-io0-calculation').innerText);
  assert.match(calculation, /ZU4.*高阻.*U3.*RN4B.*拉低.*没有外接负载/s);
  assert.match(calculation, /I ≈ \(V5V − Vf\(I\) − VOL\(I\)\) \/ \(500 Ω \+ 1 kΩ\)/);
  assert.match(calculation, /VIO0 ≈ VOL\(I\) \+ I × 1 kΩ/);
  assert.match(calculation, /2 脚是 PD0\/RXD，3 脚是 PD1\/TXD/);
  assert.match(calculation, /0\.3 × VCC.*5\.0 V.*1\.5 V/);
  assert.match(calculation, /实测 IO0 波形并核对低电平与 1\.5 V 阈值/);
  const docs = await browser.evaluate(() => [...document.querySelectorAll('#uno-io0-calculation a')].map(a => a.href));
  assert.deepEqual(docs, [
    'https://datasheet.lcsc.com/datasheet/pdf/d9e30ea629a043868e6b4013ce2d732a.pdf?productCode=C33901#page=3',
    'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061A.pdf#page=322',
  ]);
  assert.match(calculation, /Atmel 简表第 3 页.*Microchip DS40002061A 第 322 页/s);
  return { project, hotspots: hotspots.length, sourceFolds: folds.length, pluginCardChecks: hotspots.length + 2,
    omissionVerdicts: omit.map(value => value.status) };
}

async function inspectRecords(browser, project, archive) {
  const totals = { records: 0, blind: 0, assisted: 0, unreadable: 0 };
  for (const [i, board] of project.schematics.entries()) {
    await page(browser, i);
    for (const key of new Set(board.records.map(row => row.key))) {
      await select(browser, key);
      await showReview(browser);
      const matching = board.records.filter(row => row.key === key);
      for (const [j, record] of matching.entries()) {
        const group = '#records > details.record-group:nth-of-type(' + (j + 1) + ')';
        const assisted = record.provenance.runMode === 'local-assembly-review';
        const current = assisted ? archive.assisted : archive;
        const fold = await browser.evaluate(selector => {
          const details = document.querySelector(selector);
          return { open: details.open, mode: details.dataset.runMode, label: details.firstElementChild.textContent };
        }, group);
        assert.deepEqual(fold, { open: false, mode: record.provenance.runMode,
          label: (assisted ? '附本机网表复核' : '盲测') + ' · 2 款模型实测' });
        await action(browser, group + ' > summary');
        const input = current.inputs.cases.find(row => row.input.id === record.provenance.caseId).input;
        assert.equal(record.provenance.netlistSha256, input.netlistSha256);
        assert.equal(record.provenance.promptSha256, input.promptSha256);
        assert.equal(record.question, input.question);
        assert.equal(record.answers.length, 2);
        if (assisted) {
          const shown = await browser.evaluate(selector => [...document.querySelectorAll(selector + ' .uno-assistance-note li')]
            .map(node => node.textContent), group);
          assert.deepEqual(shown, input.attachedEvidence);
        }
        for (const [n, article] of current.articles.entries()) {
          const selector = group + ' > details.record-answer:nth-of-type(' + (n + 1) + ')';
          await action(browser, selector + ' > summary');
          const result = await browser.evaluate(selector => {
            const row = document.querySelector(selector);
            const raw = row.querySelector(':scope > p:last-of-type');
            return { label: row.querySelector(':scope > summary').innerText, raw: raw.textContent,
              visible: raw.getClientRects().length > 0, note: row.querySelector('.record-note')?.innerText,
              presentation: row.querySelector('.record-presentation')?.innerText,
              cites: [...row.querySelectorAll('li')].map(item => item.textContent) };
          }, selector);
          const archived = article.rows.get(input.id);
          assert(result.label.startsWith(article.report.model));
          assert.equal(result.raw, archived.modelResult?.answer || archived.error || '未取得可读回答。');
          assert(result.visible);
          if (archived.modelResult) {
            assert.equal(result.note, '人工复核 · ' + article.reviewed.get(input.id).note);
            totals[assisted ? 'assisted' : 'blind']++;
          } else {
            assert.equal(input.id, 'uno-rx-optional');
            assert.equal(article.report.model, 'zai-org/GLM-5.3-Flash');
            assert.match(result.label, /未取得正文/);
            assert.match(result.raw, /超时/);
            totals.unreadable++;
          }
          if (record.answers[n].automation.presentation?.status === 'package-review') {
            assert.equal(result.presentation, '本机按同一封装的实际引脚复核');
          }
          assert.deepEqual(result.cites, record.answers[n].sources.map(wire => wire.id + '　' + wire.line));
          await action(browser, selector + ' > summary');
          totals.records++;
        }
        await action(browser, group + ' > summary');
      }
    }
  }
  assert.deepEqual(totals, { records: 16, blind: 11, assisted: 4, unreadable: 1 });
  return totals;
}

async function liveReplay(browser, url, archive, id, pageIndex) {
  const { context, input } = archive.inputs.cases.find(({ input }) => input.id === id);
  const replies = archive.articles.map(article => {
    const row = article.rows.get(id);
    const latest = row.attempts.find(attempt => attempt.attempt === row.modelResult?.attempt);
    const checked = row.branchReview;
    if (checked?.evidence) {
      assert.equal(checked.evidence.evidenceId, context.branchEvidence?.evidenceId);
      if (latest?.branchRequestId && checked.status === 'verified') {
        assert.deepEqual(archive.inputs.core.branchJudgmentIssues(context, latest.branchRequestId,
          latest.branchJudgment, row.modelResult.citations), []);
      }
    }
    return { model: article.report.model, answer: row.modelResult?.answer ?? '', citations: row.modelResult?.citations ?? [],
      warnings: row.warnings, error: row.error, attempts: row.attempts.map(({ attempt, answer, issue }) => ({ attempt, answer, issue })),
      shuntReview: row.shuntReview, branchReview: checked && { ...checked, evidenceId: checked.evidence?.evidenceId,
        assemblyDecision: latest?.branchJudgment?.omitPair, retainedParts: latest?.branchJudgment?.retainedParts },
    };
  });
  await open(browser, url);
  await page(browser, pageIndex);
  await browser.evaluate((replies, token, question, assisted) => {
    window.unoReplay = { requests: [], rejected: [] };
    window.fetch = (input, init) => {
      const url = new URL(input);
      if (url.origin !== 'http://127.0.0.1:4186' || init.headers.Authorization !== 'Bearer ' + token ||
        !['/models', '/analyze'].includes(url.pathname)) {
        window.unoReplay.rejected.push(url.href);
        return Promise.reject(Error('Unexpected HTTP endpoint'));
      }
      if (url.pathname === '/models') return Promise.resolve(Response.json({ defaultModel: replies[0].model,
        models: replies.map(({ model }) => ({ id: model, label: model, local: true, service:'离线回放' })) }));
      const body = JSON.parse(init.body);
      window.unoReplay.requests.push(body);
      return Promise.resolve(Response.json(replies.find(reply => reply.model === body.model)));
    };
    const form = document.querySelector('dialog form');
    form.elements.question.value = question;
    form.elements.scope.value = 'selected';
    form.elements.scope.dispatchEvent(new Event('change'));
    form.elements.withEvidence.checked = assisted;
    form.elements.withEvidence.dispatchEvent(new Event('change'));
    if (form.elements.pair) {
      form.elements.pair.value = token;
      form.elements.load.click();
    } else form.dispatchEvent(new CustomEvent('jianwei-session', {detail:token}));
  }, replies, token, input.question, Boolean(archive.mode));
  await until(() => browser.evaluate(model => {
    const dialog = document.querySelector('dialog.reader-start');
    return dialog.querySelector('.ask-connection').innerText.startsWith('已连接，已读取 2 个模型') &&
      !dialog.querySelector('button[type=submit]').disabled &&
      [...dialog.querySelector('select[name=second]').options].some(option => option.value === model && !option.disabled);
  }, replies[1].model), 'the second archived model');
  await browser.evaluate(models => {
    const form = document.querySelector('dialog form');
    for (const [i, name] of ['primary', 'second'].entries()) {
      form.elements[name].value = models[i];
      form.elements[name].dispatchEvent(new Event('change'));
    }
  }, replies.map(reply => reply.model));
  await action(browser, 'dialog button[type=submit]');
  await until(() => browser.evaluate(() => document.querySelectorAll('#ask .ask-answer article').length === 2), id + ' two replayed replies');
  const sent = await browser.evaluate(() => window.unoReplay);
  assert.deepEqual(sent.rejected, []);
  assert.equal(sent.requests.length, 2);
  const boardFile = path.resolve(__dirname, '../examples/uno-rev3', input.change ? 'rewired.netlist.json' : 'original.netlist.json');
  const [core, netlist] = await Promise.all([loadCore(), fs.readFile(boardFile, 'utf8')]);
  const part = core.parseJlcNetlist(netlist).componentFor('', input.ref);
  assert(part?.model);
  assert.deepEqual(sent.requests[0].context, sent.requests[1].context);
  sent.requests.forEach((request, i) => {
    assert.equal(request.model, replies[i].model);
    assert.equal(request.question, input.question);
    // New exports carry the manufacturer model as well as the historical wiring evidence.
    const expected = Object.hasOwn(request.context, 'partModel') ? { ...context, partModel: part.model } : context;
    assert.deepEqual(request.context, expected);
  });
  await showReview(browser);
  for (const [i, reply] of replies.entries()) {
    const selector = '#ask .ask-answer article:nth-of-type(' + (i + 1) + ')';
    const expected = archive.assemblyReading(context, reply);
    const heading = await browser.evaluate(selector => document.querySelector(selector + ' h4')?.innerText, selector);
    if (expected.status === 'verified') assert.match(heading, /模型的结构化引脚和支路判断已通过/);
    if (expected.status === 'local-review') assert.match(heading, /本机接线结论.*模型未通过/);
    if (expected.status === 'needs-confirmation') assert.match(heading, /装配待确认/);
    if (expected.status === 'package-review') assert.equal(heading, '本机按同一封装的实际引脚复核');
    if (expected.warnings.length) {
      const warning = await browser.evaluate(selector => document.querySelector(selector + ' .ask-warning')?.innerText, selector);
      assert.equal(warning, '接线复核 · ' + expected.warnings.join(' '));
    }
    const details = Boolean(expected.status || expected.warnings.length);
    if (details) {
      const label = await browser.evaluate(selector => document.querySelector(selector + ' details:first-of-type > summary')?.textContent, selector);
      assert.match(label, /查看模型原文/, reply.model);
      await action(browser, selector + ' details:first-of-type > summary');
    }
    const body = await browser.evaluate((selector, details) => {
      const row = document.querySelector(selector);
      const p = details ? row.querySelector(':scope > details:first-of-type > p:last-of-type') : row.querySelector(':scope > p');
      return { answer: p.textContent, visible: p.getClientRects().length > 0 };
    }, selector, details);
    assert.deepEqual(body, { answer: reply.answer || reply.error || '没有收到可读的模型正文。', visible: true });
  }
  return sent.requests.length;
}

async function record(browser, url, output, archive) {
  const fps = 15;
  await browser.cdp('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  await open(browser, url);
  await browser.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = `
      .workspace{grid-template-columns:minmax(0,1fr) minmax(480px,33%)}
      aside{max-height:calc(100vh - 214px)} #drawing{max-height:calc(100vh - 255px)}
      #uno-film-caption{position:fixed;bottom:0;left:0;right:0;z-index:1001;background:#153f68;color:white;
        font:600 22px/1.45 system-ui,sans-serif;padding:12px 24px;pointer-events:none;text-align:center}
      #uno-film-pointer{position:fixed;z-index:1000;pointer-events:none;width:24px;height:24px;border:3px solid #f18a13;
        border-radius:50%;box-shadow:0 0 0 2px white;transform:translate(-50%,-50%);display:none}
    `;
    document.head.append(style);
    for (const id of ['uno-film-caption', 'uno-film-pointer']) {
      const element = document.createElement('div');
      element.id = id;
      element.setAttribute('aria-hidden', 'true');
      document.body.append(element);
    }
  });
  const stage = output + '.' + randomUUID() + '.tmp.mp4';
  await fs.mkdir(path.dirname(output), { recursive: true });
  const encoder = spawn(process.env.READER_FFMPEG || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', stage,
  ], { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true });
  encoder.stdin.on('error', () => {});
  const encoded = once(encoder, 'close');
  encoded.catch(() => {});
  let running = true, frames = 0, failure;
  const start = performance.now();
  const interval = 1000 / fps;
  const capture = (async () => {
    while (running) {
      const { data } = await browser.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 90, captureBeyondViewport: false });
      const jpeg = Buffer.from(data, 'base64');
      const count = Math.max(frames + 1, Math.floor((performance.now() - start) / interval));
      while (frames < count) {
        if (!encoder.stdin.write(jpeg)) await once(encoder.stdin, 'drain');
        frames++;
      }
      await delay(Math.max(0, start + frames * interval - performance.now()));
    }
  })().catch(error => { failure = error; });
  const timeline = [];
  const caption = async text => {
    if (failure) throw failure;
    timeline.push({ seconds: Math.round((performance.now() - start) / 100) / 10, text });
    await browser.evaluate(text => { document.querySelector('#uno-film-caption').textContent = text; }, text);
  };
  try {
    await caption('打开 Arduino UNO Rev3 点读文件，选择离线查看。');
    await delay(1400);
    await action(browser, 'dialog button[name=offline]');
    await caption('原接线：ON 的阴极接地。两路 1 kΩ 电阻并联给绿灯限流。');
    await action(browser, '#drawing svg [data-key="component:ON"]');
    await delay(3500);
    await caption('点 RN4：C/D 给绿灯限流，A/B 接串口。要保留串口，就保留整颗排阻。');
    await action(browser, '#drawing svg [data-key="component:RN4"]');
    await delay(4200);
    await caption('切到单脚改线副本：ON.C 改接 IO0，查看灯对串口信号的负载。');
    await browser.evaluate(() => document.querySelector('#page-picker').focus());
    const key = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 };
    await browser.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
    await browser.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await until(() => browser.evaluate(() => document.querySelector('#page-picker').selectedIndex === 1), 'UNO rewired page');
    await delay(3900);
    const group = '#records > details.record-group:first-of-type';
    await caption('展开详细复核。两款实测针对同一道题，使用当前改线网表。');
    await showReview(browser);
    await action(browser, group + ' > summary');
    await delay(2100);
    for (const [i, article] of archive.articles.entries()) {
      const row = group + ' > details.record-answer:nth-of-type(' + (i + 1) + ')';
      const answer = article.rows.get('uno-on-io0');
      assert(answer.modelResult?.answer, article.report.model + ' 缺少复看原文');
      await caption((i === 0 ? 'Kimi' : 'GLM') + ' 的已存实测原文。可同时核对人工复核与引用的引脚。');
      await action(browser, row + ' > summary');
      const displayed = await browser.evaluate(row => {
        const element = document.querySelector(row + ' > p:last-of-type');
        element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        return element.textContent;
      }, row);
      assert.equal(displayed, answer.modelResult.answer);
      await delay(4800);
      await action(browser, row + ' > summary');
    }
    await action(browser, group + ' > summary');
    await caption('下方另列附本机网表复核的两款回答，保留相同问题与实际发送的接线提示。');
    await action(browser, '#records > details[data-run-mode="local-assembly-review"] > summary');
    await delay(4000);
    running = false;
    await capture;
    if (failure) throw failure;
    encoder.stdin.end();
    const [exit] = await encoded;
    assert.equal(exit, 0, 'ffmpeg encoding');
    assert(frames / fps >= 23 && frames / fps <= 45);
    await fs.rename(stage, output);
    return { file: output, seconds: frames / fps, timeline };
  } finally {
    running = false;
    encoder.stdin.end();
    if (encoder.exitCode === null) encoder.kill();
    await encoded.catch(() => {});
    await capture;
    await fs.rm(stage, { force: true });
  }
}

async function main() {
  const file = path.resolve(positionals[0] ?? defaultFile);
  const url = pathToFileURL(file).href;
  const browser = await startBrowser();
  try {
    for (const name of ['Page', 'Network', 'Runtime']) await browser.cdp(name + '.enable');
    await browser.cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await open(browser, url);
    const status = await inspectDraft(browser);
    const hasRecords = status.project.schematics.some(board => board.records.length);
    if (values['require-records'] || values.record) assert(hasRecords, '成品必须嵌入实测记录');
    let recorded = { records: 0, blind: 0, assisted: 0, unreadable: 0 };
    let replayedAnswers = 0, replayedAssisted = 0;
    let clip;
    const urls = [url];
    if (hasRecords) {
      const archive = await readArchive(true);
      recorded = await inspectRecords(browser, status.project, archive);
      for (const [i, id] of ['uno-on-serial', 'uno-on-io0'].entries()) {
        const replayUrl = url + '?replay=' + i;
        urls.push(replayUrl);
        replayedAnswers += await liveReplay(browser, replayUrl, archive, id, i);
        const assistedUrl = url + '?assisted=' + i;
        urls.push(assistedUrl);
        replayedAssisted += await liveReplay(browser, assistedUrl, archive.assisted, id, i);
      }
      if (values.record) {
        const inputHash = createHash('sha256').update(await fs.readFile(file)).digest('hex');
        clip = await record(browser, url, path.resolve(values.record), archive);
        assert.equal(createHash('sha256').update(await fs.readFile(file)).digest('hex'), inputHash, '录制期间 HTML 发生变化');
        clip.inputSha256 = inputHash;
      }
    }
    assert.deepEqual(browser.errors, []);
    assert.deepEqual(browser.loading.filter(value => !urls.includes(value) && !/^(data:|blob:|about:)/.test(value)), []);
    console.log(JSON.stringify({ browser: browser.info.Browser, offline: true, hotspots: status.hotspots,
      sourceFolds: status.sourceFolds, pluginCardChecks: status.pluginCardChecks, omissionVerdicts: status.omissionVerdicts,
      recorded, replayedAnswers, replayedAssisted, externalRequests: 0, runtimeErrors: 0,
      ...(clip ? { clip } : {}) }, null, 2));
  } finally {
    await browser.close();
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { liveReplay };
