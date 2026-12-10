const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');

const file = path.resolve(process.argv[2] || 'build/dist/STM32-原理图点读.html');
const fileUrl = pathToFileURL(file).href;
const screenshotDir = process.argv[3] && path.resolve(process.argv[3]);
const browserExe = process.env.READER_BROWSER || path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe');
const checkAll = process.env.SCHEMATIC_SMOKE_ALL !== '0';
const query = { canvas: '#schematic', picker: '#object-picker', mode: '#mode button[data-mode]',
  card: '#selection', title: '#selection .part-title', hotspot: '.hotspot[data-key]' };
const errors = [];
const loading = [];
let edge;
let profile;
let socket;

async function until(operation, description, timeout = 4500) {
  let last;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const result = await operation(); if (result) return result; } catch (error) { last = error; }
    await delay(35);
  }
  throw Error('Timed out waiting for ' + description, { cause: last });
}

async function startEdge() {
  profile = await fs.mkdtemp(path.join(os.tmpdir(), 'schematic-share-edge-'));
  edge = spawn(browserExe, ['--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-port=0', '--window-size=1440,1050',
    '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const port = await until(async () => (await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0], 'Edge', 10000);
  const endpoint = 'http://127.0.0.1:' + port;
  const info = await (await fetch(endpoint + '/json/version')).json();
  const pages = await (await fetch(endpoint + '/json/list')).json();
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (pending.has(message.id)) {
      const task = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) task.reject(Error(message.error.message));
      else task.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    } else if (message.method === 'Network.requestWillBeSent') {
      loading.push(message.params.request.url);
    }
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const cdp = async (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (fn, ...args) => {
    const expression = '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')';
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert(!exceptionDetails, exceptionDetails?.exception?.description || exceptionDetails?.text);
    return result.value;
  };
  return { info, cdp, evaluate };
}

async function main() {
  await fs.access(file);
  const fixture = JSON.parse(await fs.readFile('tests/fixtures/sample.json', 'utf8'));
  const byRef = new Map(fixture.components.map(part => [part.ref, 'component:' + part.id]));
  const byName = new Map(fixture.nets.filter(net => net.name).map(net => [net.name, 'net:' + net.id]));
  const expected = [...byRef.values(), ...fixture.nets.map(net => 'net:' + net.id)];
  const { info, cdp, evaluate } = await startEdge();

  const capture = async name => {
    if (!screenshotDir) return;
    await fs.mkdir(screenshotDir, { recursive: true });
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    await fs.writeFile(path.join(screenshotDir, name), Buffer.from(data, 'base64'));
  };
  const card = () => evaluate(({ card, title, picker, mode }) => ({
    title: document.querySelector(title)?.innerText || document.querySelector(title)?.textContent,
    text: document.querySelector(card)?.innerText,
    value: document.querySelector(picker)?.value,
    activeMode: [...document.querySelectorAll(mode)].find(button => button.getAttribute('aria-pressed') === 'true')?.dataset.mode,
  }), query);
  const expectSelection = async (key, title) => await until(async () => {
    const current = await card();
    return current.value === key && (title === undefined || title.test(current.title || '')) && current;
  }, 'selection ' + key + ' ' + (title || ''));
  const tapPoint = async ({ x, y }, touch = false) => {
    if (touch) {
      await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, radiusX: 1, radiusY: 1 }] });
      await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, x, y });
      await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, x, y });
    }
  };
  const findHotspot = (targetKey, preference) => evaluate(({ hotspot }, key, prefer) => {
    const viewport = window.visualViewport;
    const rects = ['rect', 'text', 'circle', 'ellipse', 'polygon'];
    const paths = ['line', 'path', 'polyline'];
    const shapeTags = [...(prefer === 'wire' ? paths : rects), ...(prefer === 'wire' ? rects : paths)];
    const zones = [...document.querySelectorAll(hotspot)].filter(zone => zone.dataset.key === key);
    for (const tag of shapeTags) {
      for (const zone of zones) {
        const shapes = [...(zone.matches(tag) ? [zone] : []), ...zone.querySelectorAll(tag)];
        for (const shape of shapes) {
          shape.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          const transform = shape.getScreenCTM();
          if (!transform) continue;
          const points = [];
          if (paths.includes(tag) && typeof shape.getTotalLength === 'function') {
            const total = shape.getTotalLength();
            for (const fraction of [0.5, 0.3, 0.7, 0.15, 0.85]) points.push(shape.getPointAtLength(total * fraction));
          } else {
            const { x, y, width, height } = shape.getBBox();
            for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]]) points.push(new DOMPoint(x + width * fx, y + height * fy));
          }
          for (const point of points) {
            const { x, y } = new DOMPoint(point.x, point.y).matrixTransform(transform);
            if (x < 1 || y < 1 || (viewport && (x >= viewport.width || y >= viewport.height))) continue;
            const element = document.elementFromPoint(x, y);
            if (element?.closest(hotspot)?.dataset.key === key) {
              return { x, y, key, shape: tag, aliasCount: zones.length };
            }
          }
        }
      }
    }
    return null;
  }, query, targetKey, preference);
  const clickHotspot = async (key, title, options = {}) => {
    const point = await findHotspot(key, options.preference);
    assert(point, 'physical hotspot has no clickable point ' + key);
    if (options.preference === 'wire') assert.match(point.shape, /^(line|path|polyline)$/);
    if (options.preference === 'label') assert.match(point.shape, /^(rect|text)$/);
    await tapPoint(point, options.touch);
    await expectSelection(key, title);
    return point;
  };
  const clickButton = async (selector, touch = false) => {
    const point = await evaluate(selector => {
      const button = document.querySelector(selector);
      if (!button) return;
      button.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const rect = button.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    }, selector);
    assert(point, 'missing control ' + selector);
    await tapPoint(point, touch);
  };
  const press = async (key, windowsVirtualKeyCode) => {
    const options = { key, code: key, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
    await cdp('Input.dispatchKeyEvent', { ...options, type: 'rawKeyDown' });
    await cdp('Input.dispatchKeyEvent', { ...options, type: 'keyUp' });
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await cdp('Page.navigate', { url: fileUrl });
  await until(() => evaluate(({ picker }) => document.querySelector(picker)?.options.length >= 87, query), 'file options');
  assert.equal(await evaluate(() => navigator.onLine), false);
  assert.equal(await evaluate(() => location.protocol), 'file:');
  const wiring = await evaluate(({ picker, hotspot }) => ({
    choices: [...document.querySelector(picker).options].map(option => option.value),
    labels: document.querySelector(picker).labels?.length || 0,
    keys: [...new Set([...document.querySelectorAll(hotspot)].map(zone => zone.dataset.key))],
  }), query);
  assert.deepEqual(wiring.choices.filter(choice => /^(component|net):/.test(choice)).sort(), expected.toSorted(), 'fixture and select choices');
  for (const key of byRef.values()) assert(wiring.keys.includes(key), 'missing SVG component hotspot ' + key);
  for (const name of ['NRST', 'PA13/SWDIO', '3.3V', '3V3']) assert(wiring.keys.includes(byName.get(name)), 'missing SVG net hotspot ' + name);
  assert(wiring.labels, 'fallback picker has no programmatic label');

  await expectSelection(byRef.get('R14'), /^R14\b/);

  // Locations visually identified on the independently rendered original PDF
  // (1500x1063 pixels). This checks that the hitboxes align with the actual drawing.
  const paperLandmarks = [
    ['R13 body', byRef.get('R13'), 607, 71], ['R14 body', byRef.get('R14'), 671, 71],
    ['LED2 body', byRef.get('LED2'), 607, 128], ['LED1 body', byRef.get('LED1'), 671, 128],
    ['NRST label', byName.get('NRST'), 763, 85], ['3.3V label', byName.get('3.3V'), 544, 44],
    ['3V3 label', byName.get('3V3'), 607, 26], ['U1 body', byRef.get('U1'), 662, 368],
    ['USB1 body', byRef.get('USB1'), 99, 103], ['J2 body', byRef.get('J2'), 1257, 367],
    ['X1 body', byRef.get('X1'), 265, 775], ['X2 body', byRef.get('X2'), 532, 744],
  ];
  const landmarkResults = await evaluate(({ canvas, hotspot }, landmarks) => {
    const svg = document.querySelector(canvas);
    const { width, height } = JSON.parse(document.querySelector('#board-data').textContent).geometry;
    const matrix = svg.getScreenCTM();
    return landmarks.map(([name, expected, x, y]) => {
      const point = new DOMPoint(x * width / 1500, y * height / 1063).matrixTransform(matrix);
      const actual = document.elementFromPoint(point.x, point.y)?.closest(hotspot)?.dataset.key;
      return { name, expected, actual };
    });
  }, query, paperLandmarks);
  for (const { name, expected, actual } of landmarkResults) assert.equal(actual, expected, 'upstream drawing landmark ' + name);

  await clickHotspot(byRef.get('R13'), /^R13\b/);
  assert.match((await card()).text, /LED2/);
  await clickHotspot(byRef.get('R14'), /^R14\b/);
  assert.match((await card()).text, /LED1/);
  assert.match((await card()).text, /PC13/);
  const resetHit = await clickHotspot(byName.get('NRST'), /NRST/, { preference: 'label' });
  await clickButton('#selection details:first-of-type summary');
  assert.match((await card()).text, /U1/);
  assert.match((await card()).text, /SW1/);
  await clickHotspot(byName.get('PA13/SWDIO'), /PA13\/SWDIO/, { preference: 'wire' });
  await clickHotspot(byName.get('3.3V'), /3\.3V/, { preference: 'label' });
  await clickHotspot(byName.get('3V3'), /3V3/, { preference: 'label' });

  for (const mode of ['engineer', 'beginner', 'both']) {
    await clickButton('#mode button[data-mode=' + mode + ']');
    const current = await expectSelection(byName.get('3V3'), /3V3/);
    assert.equal(current.activeMode, mode);
  }
  await clickHotspot(byRef.get('R14'), /^R14\b/);
  await evaluate(({ picker }) => document.querySelector(picker).focus(), query);
  await press('ArrowUp', 38);
  await expectSelection(byRef.get('R13'), /^R13\b/);
  assert.equal(await evaluate(({ picker }) => document.activeElement === document.querySelector(picker), query), true);

  const getDiagramWidth = () => evaluate(({ canvas }) => document.querySelector(canvas).getBoundingClientRect().width, query);
  await clickButton('#zoom-fit');
  const baseWidth = await getDiagramWidth();
  await clickButton('#zoom-in');
  await until(async () => (await getDiagramWidth()) > baseWidth, 'zoom in');
  await clickButton('#locate');
  await expectSelection(byRef.get('R13'), /^R13\b/);
  await clickButton('#zoom-fit');
  await until(async () => Math.abs((await getDiagramWidth()) - baseWidth) < 3, 'zoom fit');

  if (checkAll) {
    for (const [ref, key] of byRef) await clickHotspot(key, new RegExp('^' + ref + '\\b'));
    for (const net of fixture.nets) await clickHotspot('net:' + net.id);
  }
  await clickHotspot(byRef.get('R14'), /^R14\b/);
  await capture('schematic-share-desktop.png');

  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await until(() => evaluate(() => innerWidth <= 392 && navigator.maxTouchPoints > 0), '390px mobile viewport');
  const mobile = await evaluate(() => ({
    width: innerWidth, height: innerHeight, pageWidth: document.documentElement.scrollWidth,
    dpr: devicePixelRatio, touches: navigator.maxTouchPoints,
  }));
  assert(mobile.pageWidth <= mobile.width + 2, 'page overflows phone viewport: ' + JSON.stringify(mobile));
  await clickHotspot(byRef.get('R13'), /^R13\b/, { touch: true });
  await clickHotspot(byName.get('NRST'), /NRST/, { preference: 'label', touch: true });
  await evaluate(({ title }) => document.querySelector(title).scrollIntoView({ block: 'start', behavior: 'instant' }), query);
  await delay(550);
  await capture('schematic-share-phone.png');
  await clickButton('.back-to-diagram', true);
  await until(() => evaluate(() => location.hash === '#drawing-heading' && document.querySelector('#drawing-heading').getBoundingClientRect().top >= -2 && document.querySelector('#drawing-heading').getBoundingClientRect().top < innerHeight), 'mobile return to drawing');
  const mobileBaseWidth = await getDiagramWidth();
  await clickButton('#zoom-in', true);
  await until(async () => (await getDiagramWidth()) > mobileBaseWidth, 'mobile touch zoom');
  await clickHotspot(byRef.get('R14'), /^R14\b/, { touch: true });

  // Exercise the paid-API controls without making a billable request. The model protocol tests run separately.
  const comparison = await evaluate(async () => {
    const form = document.querySelector('#ask form');
    const named = key => form.elements.namedItem(key);
    const calls = [];
    const realFetch = window.fetch;
    window.fetch = async (url, init) => {
      if (new URL(url).pathname === '/models') return Response.json({ defaultModel: 'first', models: ['first','second'].map(id =>
        ({ id, label: id, local: false, service: 'test.invalid' })) });
      const payload = JSON.parse(init.body);
      calls.push(payload);
      return Response.json({ model: payload.model, answer: payload.model + ' 的独立模拟回复', citations: ['N1'] });
    };
    try {
      document.querySelector('#ask details').open = true;
      named('pair').value = 'test-pair';
      named('load').click();
      for (let i = 0; i < 50 && named('primary').disabled; i++) await new Promise(resolve => setTimeout(resolve, 10));
      named('second').value = 'second';
      named('second').dispatchEvent(new Event('change'));
      named('question').value = '这颗电阻接到哪里？';
      form.requestSubmit();
      for (let i = 0; i < 50 && !document.querySelector('.ask-status').textContent.includes('共同引用'); i++) await new Promise(resolve => setTimeout(resolve, 10));
      const outputs = document.querySelector('.ask-answer').textContent;
      const common = document.querySelector('.ask-status').textContent;
      const destination = document.querySelector('.ask-destination').textContent;
      named('scope').value = 'board';
      named('scope').dispatchEvent(new Event('change'));
      return { calls, outputs, common, destination, clearedAfterSwitch: !document.querySelector('.ask-answer').textContent };
    } finally { window.fetch = realFetch; }
  });
  const { loadCore, readCircuit } = require('./model.cjs');
  const core = await loadCore();
  assert.deepEqual(comparison.calls.map(c => c.model), ['first', 'second']);
  assert.deepEqual(comparison.calls[0].context, core.makeAnalysisContext(await readCircuit(), 'component', 'R14'));
  assert.deepEqual(comparison.calls[0].context, comparison.calls[1].context);
  assert.equal(comparison.calls[0].question, comparison.calls[1].question);
  assert.ok(!JSON.stringify(comparison.calls[1]).includes('独立模拟回复'));
  assert.match(comparison.outputs, /first 的独立模拟回复.*second 的独立模拟回复/s);
  assert.match(comparison.common, /共同引用 N1/);
  assert.match(comparison.destination, /test\.invalid/);
  assert.ok(comparison.clearedAfterSwitch);

  assert.deepEqual(errors, [], 'page runtime exceptions');
  const dependentFiles = [...new Set(loading)].filter(url => url !== fileUrl && !/^(data:|blob:|about:)/.test(url));
  assert.deepEqual(dependentFiles, [], 'single file must not load another file or remote request');
  console.log(JSON.stringify({
    browser: info.Browser, offline: true, desktop: 'physical rect/line click', keyboard: 'native select ArrowUp',
    componentChoices: byRef.size, netChoices: fixture.nets.length, componentHotspots: wiring.keys.filter(key => key.startsWith('component:')).length,
    paperLandmarks: landmarkResults.length, netHotspots: wiring.keys.filter(key => key.startsWith('net:')).length, resetHit, allComponentAndNetHotspotsClicked: checkAll,
    mobile, comparisonWithSimulatedResponses: true, independentResources: dependentFiles.length, runtimeErrors: errors.length, screenshotDir,
  }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  socket?.close();
  if (edge && edge.exitCode === null) edge.kill();
  if (profile && path.dirname(path.resolve(profile)) === path.resolve(os.tmpdir()) && path.basename(profile).startsWith('schematic-share-edge-')) {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }).catch(() => {});
  }
});

