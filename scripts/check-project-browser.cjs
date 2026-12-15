const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { parseArgs } = require('node:util');
const { startBrowser, until, enterOffline } = require('./browser-test.cjs');

const usage = 'node scripts/check-project-browser.cjs --status <原状态灯.HTML> --rewired <改线副本.HTML> --reset <按钮复位.HTML> [--art <EDA原图.HTML>]';

async function spot(browser, selector, key) {
  const point = await browser.evaluate((selector, key) => {
    const candidates = [...document.querySelectorAll(selector)].filter(node => !key || node.dataset.key === key);
    for (const candidate of candidates) {
      candidate.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = candidate.getBoundingClientRect();
      const points = r.width && r.height ? [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }] : [];
      if (candidate instanceof SVGElement) {
        const paths = 'path,polyline,line';
        const shapes = [...(candidate.matches(paths) ? [candidate] : []), ...candidate.querySelectorAll(paths)];
        for (const shape of shapes) {
          const matrix = shape.getScreenCTM();
          if (!matrix) continue;
          const length = shape.getTotalLength();
          for (const fraction of [.5, .2, .8]) points.push(shape.getPointAtLength(length * fraction).matrixTransform(matrix));
        }
      }
      for (const { x, y } of points) {
        const target = document.elementFromPoint(x, y);
        if (target && candidate.contains(target) && (!key || target.closest('[data-key]')?.dataset.key === key)) return { x, y };
      }
    }
  }, selector, key);
  assert(point, 'no clickable element ' + (key || selector));
  await browser.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...point });
  await browser.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...point });
}

async function choose(browser, key, title) {
  await spot(browser, '#drawing [data-key]', key);
  return until(async () => {
    const current = await browser.evaluate(() => ({
      title: document.querySelector('#selection .part-title')?.innerText,
      selected: document.querySelector('#object-picker')?.value,
      engineer: [...document.querySelectorAll('#selection .reading')].find(r=>r.querySelector('h3').textContent==='工程师')?.querySelector('p').textContent,
      text: document.querySelector('#selection')?.textContent,
    }));
    return current.selected === key && title.test(current.title ?? '') && current;
  }, title + ' selection');
}

async function opening(browser, url, art = false) {
  await browser.cdp('Page.navigate', { url });
  await until(() => browser.evaluate(url => location.href === url && document.querySelector('#object-picker')?.options.length > 1, url), 'project page');
  await enterOffline(browser.evaluate);
  assert.equal(await browser.evaluate(() => navigator.onLine), false);
  const drawing = await browser.evaluate(() => ({
    title: document.querySelector('#drawing-title').innerText,
    note: document.querySelector('#drawing-note').innerText,
    svg: Boolean(document.querySelector('#drawing svg')),
  }));
  assert.equal(drawing.svg, art);
  assert.match(drawing.title, art ? /原理图/ : /网表连接视图/);
  if (!art) assert.match(drawing.note, /没有可显示的原始图形/);
  await spot(browser, '#mode button[data-mode="engineer"]');
}

async function inputText(browser, field, text) {
  await spot(browser, '#selection .calculation input[name="' + field + '"]');
  const selectAll = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 };
  await browser.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...selectAll });
  await browser.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...selectAll });
  await browser.cdp('Input.insertText', { text });
  return browser.evaluate(() => document.querySelector('#selection .calculation output').innerText);
}

async function testLedCalculation(browser, rewired) {
  await spot(browser, '.detailed-review > summary');
  await spot(browser, '#selection .calculation > summary');
  const inputs = await browser.evaluate(() => Object.fromEntries([...document.querySelectorAll('#selection .calculation input')].map(field => [field.name, field.value])));
  assert.equal(inputs.R, '1000');
  assert.equal(inputs.vs, rewired ? '5' : '');
  assert.equal(inputs.vf, '', 'LED forward voltage must be entered by the user');
  if (!rewired) {
    assert.match(await inputText(browser, 'vf', '2.1'), /待确认.*STAT_EN/);
    assert.match(await inputText(browser, 'vs', '4.8'), /2\.7 mA/);
  } else {
    assert.match(await inputText(browser, 'vf', '2.1'), /2\.9 mA/);
    assert.match(await inputText(browser, 'ledLimit', '2'), /超出该值/);
  }
}

async function testResetCalculation(browser) {
  await spot(browser, '.detailed-review > summary');
  await spot(browser, '#selection .calculation > summary');
  const initial = await browser.evaluate(() => document.querySelector('#selection .calculation output').innerText);
  assert.match(initial, /10000 Ω × 100 nF = 1 ms/);
  assert.match(initial, /阈值/);
  assert.match(await inputText(browser, 'threshold', '1.65'), /0\.69315 ms/);
  assert.match(await inputText(browser, 'threshold', '3.3'), /无法到达该阈值/);
}

function hasPins(context, network, ...pins) {
  const line = context.nets.find(net => net.line.startsWith(network + ' = '))?.line;
  assert(line, 'missing network ' + network);
  const endpoints = line.slice(line.indexOf(' = ') + 3).split(', ').map(text => text.split('(')[0]);
  for (const pin of pins) assert(endpoints.includes(pin), network + ' is missing pin ' + pin);
  return endpoints;
}

async function compareModels(browser, question, scope = 'selected') {
  if (!await browser.evaluate(() => document.querySelector('#ask details')?.open)) await spot(browser, '#ask details > summary');
  await until(() => browser.evaluate(() => document.querySelector('#ask details').open), 'model panel');
  // Reopening with a paired session triggers /models immediately, before the form is visible.
  await browser.evaluate(() => {
    window.restoreProjectFetch = window.fetch;
    window.projectTestCalls = [];
    window.fetch = async (input, init) => {
      if (new URL(input).pathname === '/models') return Response.json({defaultModel: 'alpha',
        models: ['alpha','beta'].map(id => ({id, label: id, local: true, service: '测试'}))});
      const payload = JSON.parse(init.body);
      window.projectTestCalls.push(payload);
      return Response.json({model: payload.model, answer: '独立测试答复 ' + payload.model, citations: ['N1']});
    };
  });
  await spot(browser, '.review-settings');
  const comparison = await browser.evaluate(async (question, scope) => {
    const widget = document.querySelector('#ask');
    const form = widget.querySelector('form');
    const answers = (scope === 'board' && document.querySelector('.board-result')) || widget.querySelector('.ask-answer');
    const named = key => form.elements.namedItem(key);
    const calls = window.projectTestCalls;
    const settle = async predicate => {
      const start = Date.now();
      while (!predicate() && Date.now() - start < 3000) await new Promise(resolve => setTimeout(resolve, 15));
      return predicate();
    };
    try {
      if (!named('pair')) {
        if (named('primary').disabled) form.dispatchEvent(new CustomEvent('jianwei-session', {detail:'browser-test'}));
      } else if (!named('pair').value) {
        named('pair').value = 'browser-test';
        named('pair').dispatchEvent(new Event('input'));
        named('load').click();
      }
      if (!await settle(() => !named('second').disabled)) throw Error('models unavailable');
      named('second').value = 'beta';
      named('second').dispatchEvent(new Event('change'));
      named('scope').value = scope;
      named('scope').dispatchEvent(new Event('change'));
      named('question').value = question;
      form.requestSubmit();
      if (!await settle(() => answers.querySelectorAll('article').length === 2)) throw Error('missing model replies');
      return { calls, answers: answers.textContent };
    } finally { window.fetch = window.restoreProjectFetch; delete window.restoreProjectFetch; delete window.projectTestCalls; }
  }, question, scope);
  assert.deepEqual(comparison.calls.map(call => call.model), ['alpha', 'beta']);
  assert.deepEqual(comparison.calls.map(call => call.question), [question, question]);
  assert.deepEqual(comparison.calls[0].context, comparison.calls[1].context);
  assert.doesNotMatch(JSON.stringify(comparison.calls[1]), /独立测试答复/);
  assert.match(comparison.answers, /独立测试答复 alpha.*独立测试答复 beta/s);
  return comparison.calls[0].context;
}

async function multipageFixture(directory) {
  // Each sheet has its own R1 and LOCAL. GND is shared across sheets.
  const fixtures = [
    { id: 'side-a', resistor: 'ra', peer: 'pa', value: '10kΩ', ref: 'U4', pin: '1' },
    { id: 'side-b', resistor: 'rb', peer: 'pb', value: '22kΩ', ref: 'U5', pin: '2' },
  ];
  const components = Object.fromEntries(fixtures.flatMap(page => [[page.resistor, {
    sheetId: page.id, props: { Designator: 'R1', Value: page.value },
    pinInfoMap: { [page.pin]: { net: 'LOCAL', netScope: 'local' }, 3: { net: 'GND', netScope: 'global' } },
  }], [page.peer, {
    sheetId: page.id, props: { Designator: page.ref }, pinInfoMap: { [page.pin]: { net: 'LOCAL', netScope: 'local' } },
  }]]));
  const [core, html] = await Promise.all([require('./model.cjs').loadCore(), require('./project-template.cjs').template()]);
  const index = core.parseJlcNetlist(JSON.stringify({ components }));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200">
    <g data-component="R1"><rect x="55" y="70" width="45" height="28" fill="#166745"/></g>
    <line data-net="LOCAL" x1="100" y1="84" x2="330" y2="84" stroke="#027a48"/>
  </svg>`;
  const pages = fixtures.map(({ id }) => ({ id, name: id, svg }));
  const data = { title: '局部网络隔离验证', schematics: [{ id: 'scope-test', name: 'scope-test',
    components: [...index.components.values()], nets: [...index.nets.values()], pages }] };
  const file = path.join(directory, 'multipage.html');
  await fs.writeFile(file, html.replace('<!--PROJECT_JSON-->', () => JSON.stringify(data).replaceAll('<', '\\u003c')));
  return pathToFileURL(file).href;
}

async function testMultipage(browser, url) {
  await opening(browser, url, true);
  assert.equal(await browser.evaluate(() => document.querySelector('#page-picker').options.length), 2);
  const first = await choose(browser, 'component:ra', /^R1 10kΩ$/);
  assert.match(first.text, /R1 · 1/);
  const firstNet = await choose(browser, 'net:sheet:side-a:LOCAL', /^LOCAL$/);
  assert.match(firstNet.text, /U4 · 1/);
  assert.doesNotMatch(firstNet.text, /U5/);
  await browser.evaluate(() => document.querySelector('#page-picker').focus());
  const key = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 };
  await browser.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
  await browser.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
  await until(() => browser.evaluate(() => document.querySelector('#page-picker').value === '1'), 'second page');
  const second = await choose(browser, 'component:rb', /^R1 22kΩ$/);
  assert.match(second.text, /R1 · 2/);
  const secondNet = await choose(browser, 'net:sheet:side-b:LOCAL', /^LOCAL$/);
  assert.match(secondNet.text, /U5 · 2/);
  assert.doesNotMatch(secondNet.text, /U4/);
}

async function testRealArt(browser, url) {
  await opening(browser, url, true);
  const bound = await browser.evaluate(() => {
    const data = JSON.parse(document.querySelector('#project-data').textContent);
    const board = data.schematics[Number(document.querySelector('#page-picker').value)];
    const ids = new Set([...document.querySelectorAll('#drawing svg [data-key]')].map(item => item.dataset.key));
    const part = 'component:' + board.components.find(part => part.ref === 'R14').id;
    const wire = 'net:' + board.nets.find(net => net.name === 'NRST').id;
    return { part, wire, original: ids.has(part) && ids.has(wire), hitTargets: ids.size };
  });
  assert(bound.original, 'real EDA artwork has R14 and NRST hit targets');
  const part = await choose(browser, bound.part, /^R14\b/);
  assert.match(part.engineer, /PC13/);
  const wire = await choose(browser, bound.wire, /^NRST$/);
  assert.match(wire.text, /SW1/);
  assert.match(wire.text, /U1/);
  return bound.hitTargets;
}

async function main() {
  const { values } = parseArgs({ options: {
    status: { type: 'string' }, rewired: { type: 'string' }, reset: { type: 'string' }, art: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(usage); return; }
  assert(values.status && values.rewired && values.reset, usage);
  const files = [values.status, values.rewired, values.reset, values.art].filter(Boolean).map(file => path.resolve(file));
  assert.equal(new Set(files).size, files.length, 'supply each distinct project HTML');
  await Promise.all(files.map(file => fs.access(file)));
  const urls = files.map(file => pathToFileURL(file).href);
  const browser = await startBrowser();
  try {
    const { cdp, errors, loading, info } = browser;
    await cdp('Page.enable');
    await cdp('Runtime.enable');
    await cdp('Network.enable');
    await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

    const question = 'R3 接在哪里，D3 何时点亮？';
    const connections = [];
    for (const [index, outer] of ['STAT_EN', 'VDD_5V'].entries()) {
      await opening(browser, urls[index]);
      await choose(browser, 'component:gge3', /^D3\b/);
      const card = await choose(browser, 'component:gge2', /^R3\b/);
      assert.match(card.text, new RegExp(outer));
      if (index === 0) {
        assert.match(card.engineer, /STAT_EN.*控制.*指示/);
        assert.doesNotMatch(card.engineer, /电源指示/);
      } else {
        assert.match(card.engineer, /VDD_5V.*电源指示/);
        assert.doesNotMatch(card.engineer, /STAT_EN.*控制/);
      }
      await testLedCalculation(browser, index !== 0);
      const context = await compareModels(browser, question);
      assert.equal(context.target, 'R3');
      assert.equal(context.scope, 'component');
      assert.deepEqual(context.series, { resistor: 'R3', led: 'D3', shared: 'STATUS_LED_A', outer, ledOuter: 'GND', resistorPin: '2', ledPin: '1' });
      hasPins(context, outer, 'R3.1', index === 0 ? 'U2.1' : 'J3.1');
      hasPins(context, 'STATUS_LED_A', 'R3.2', 'D3.1');
      hasPins(context, 'GND', 'D3.2');
      assert(!hasPins(context, index === 0 ? 'VDD_5V' : 'STAT_EN', index === 0 ? 'U2.3' : 'U2.1').includes('R3.1'));
      connections.push(outer);
    }

    const resetHtml = await fs.readFile(files[2], 'utf8');
    const resetHasArt = Boolean(JSON.parse(resetHtml.match(/id="project-data">([\s\S]*?)<\/script>/)[1]).schematics[0].pages[0].svg);
    await opening(browser, urls[2], resetHasArt);
    const button = await choose(browser, 'component:gge4', /^SW2\b/);
    assert.match(button.engineer, /RESET_N.*GND.*低电平复位/);
    const cap = await choose(browser, 'component:gge3', /^C8\b/);
    assert.match(cap.text, /RESET_N/);
    assert.match(cap.text, /GND/);
    assert.match(cap.engineer, /RC.*复位/);
    await testResetCalculation(browser);
    const wire = await choose(browser, 'net:RESET_N', /^RESET_N$/);
    assert.match(wire.engineer, /U3.*SW2.*拉到地/);
    const reset = await compareModels(browser, '按钮、测试点和复位输入接到哪些脚？');
    assert.equal(reset.target, 'RESET_N');
    assert.equal(reset.scope, 'net');
    hasPins(reset, 'RESET_N', 'U3.1', 'SW2.1', 'C8.1', 'TP3.1', 'R9.2');
    hasPins(reset, 'GND', 'C8.2', 'SW2.2');
    hasPins(reset, 'VDD_3V3', 'R9.1', 'U3.3', 'J4.1');
    const board = await compareModels(browser, '这块板从哪里取电，在哪里测复位信号？', 'board');
    assert.equal(board.scope, 'board');
    assert.equal(board.componentCount, 6);
    hasPins(board, 'VDD_3V3', 'J4.1', 'U3.3');
    hasPins(board, 'GND', 'J4.2');
    hasPins(board, 'RESET_N', 'TP3.1', 'U3.1');
    const artHitTargets = values.art ? await testRealArt(browser, urls[3]) : undefined;
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'reader-multipage-'));
    try {
      const fixture = await multipageFixture(temp);
      urls.push(fixture);
      await testMultipage(browser, fixture);
    } finally {
      await fs.rm(path.join(temp, 'multipage.html'), { force: true });
      await fs.rmdir(temp);
    }

    const dependentFiles = [...new Set(loading)].filter(url => !urls.includes(url) && !/^(data:|blob:|about:)/.test(url));
    assert.deepEqual(dependentFiles, [], 'project HTML must not request other files or network resources');
    assert.deepEqual(errors, [], 'page runtime exceptions');
    console.log(JSON.stringify({ browser: info.Browser, offline: true, exportedHtmlFiles: files.length,
      indicatorConnections: connections, resetPins: 5, mockedModelRequests: 8, calculations: 3, artHitTargets,
      multipageLocalNets: true, independentResources: 0, runtimeErrors: 0 }, null, 2));
  } finally { await browser.close(); }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
