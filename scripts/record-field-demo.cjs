const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const { startBrowser, until } = require('./browser-test.cjs');

const root = path.resolve(__dirname, '..');
const input = path.join(root, 'build', 'dist', '见微-三张真实板点读.html');
const output = path.join(root, 'competition', '见微-改一脚再点读.mp4');
const part = ref => '#drawing [data-key="component:' + ref + '"]';
const fps = 15;
const durationRange = [30, 50];
const digest = raw => createHash('sha256').update(raw).digest('hex');

async function record(browser, encoder, url) {
  const { cdp, evaluate } = browser;
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await cdp('Page.navigate', { url });
  await until(() => evaluate(() => document.querySelector('#page-picker')?.options.length === 6 && document.querySelector('dialog[open]')), 'trial HTML');

  await evaluate(() => {
    const css = document.createElement('style');
    css.textContent = `.workspace{grid-template-columns:minmax(0,1fr) minmax(455px,31%)}
      aside{max-height:calc(100vh - 208px)} #drawing{max-height:calc(100vh - 255px)}
      #film-caption{position:fixed;bottom:0;left:0;right:0;z-index:9999;background:#153f68;color:white;
      font:600 22px/1.45 system-ui,sans-serif;padding:12px 35px;pointer-events:none;text-align:center}
      #film-pointer{position:fixed;z-index:9998;pointer-events:none;width:24px;height:24px;border:3px solid #f18a13;
      border-radius:50%;box-shadow:0 0 0 2px white;transform:translate(-50%,-50%);
      transition:left .23s ease-out,top .23s ease-out;display:none}`;
    document.head.append(css);
    for (const id of ['film-caption', 'film-pointer']) {
      const overlay = document.createElement('div'); overlay.id = id;
      overlay.setAttribute('aria-hidden', 'true'); document.body.append(overlay);
    }
  });

  let frames = 0, running = true, failed;
  const start = performance.now();
  const interval = 1000 / fps;
  const timeline = [];
  const capture = (async () => {
    while (running) {
      const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 91, captureBeyondViewport: false });
      const jpeg = Buffer.from(data, 'base64');
      const count = Math.max(frames + 1, Math.floor((performance.now() - start) / interval));
      while (frames < count) {
        if (!encoder.stdin.write(jpeg)) await once(encoder.stdin, 'drain');
        frames++;
      }
      await delay(Math.max(0, start + frames * interval - performance.now()));
    }
  })().catch(error => { failed = error; });

  const hold = ms => delay(ms);
  const subtitle = async text => {
    if (failed) throw failed;
    timeline.push({ seconds: Math.round((performance.now() - start) / 100) / 10, text });
    await evaluate(text => { document.querySelector('#film-caption').textContent = text; }, text);
  };
  async function focusPoint(selector) {
    const point = await until(() => evaluate(selector => {
      for (const node of document.querySelectorAll(selector)) {
        node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        const box = node.getBoundingClientRect();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        if (box.width && box.height && node.contains(document.elementFromPoint(x, y))) {
          const marker = document.querySelector('#film-pointer');
          Object.assign(marker.style, { display: 'block', left: x + 'px', top: y + 'px' });
          return { x, y };
        }
      }
    }, selector), 'visible click target ' + selector);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    await hold(300);
    return point;
  }
  async function click(selector) {
    const point = await focusPoint(selector);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point });
    }
    await hold(120);
  }
  async function show(selector, expected) {
    const visible = await until(() => evaluate(selector => {
      const node = document.querySelector(selector);
      if (!node || !node.getClientRects().length) return;
      node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      window.scrollTo({ top: 0, behavior: 'instant' });
      return node.innerText || node.textContent;
    }, selector), 'visible content ' + selector);
    assert.match(visible, expected);
  }
  async function nextPage(next) {
    await focusPoint('#page-picker');
    await evaluate(() => document.querySelector('#page-picker').focus({ preventScroll: true }));
    const key = { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 };
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await until(() => evaluate(next => document.querySelector('#page-picker').selectedIndex === next, next), 'page ' + next);
    await hold(430);
  }

  try {
    await subtitle('打开单个 HTML，离线点读与复看已保存的模型实测。');
    await hold(1700);
    await click('dialog button[name="offline"]');

    await subtitle('点 R6 看原图。U3 的 TXLED 拉低时，发送灯点亮。');
    await click(part('D3'));
    await click(part('R6'));
    await show('#selection .part-title', /^R6\b/);
    await show('#selection .assembly-path', /TXLED/);
    await hold(4000);

    await subtitle('只将 R6.1 改接 GND。灯随 VCC 供电状态亮灭。');
    await nextPage(1);
    await click(part('R6'));
    await show('#selection .assembly-path', /GND/);
    await show('#drawing-title', /网表连接视图/);
    await hold(4200);

    const group = '#records > .record-group';
    const kimi = group + ' > .record-answer:first-of-type';
    const glm = group + ' > .record-answer:nth-of-type(2)';
    await subtitle('展开同一问题的两份实测原文。这里回放已保存的回答。');
    await click('#ask .detailed-review > summary');
    await click(group + ' > summary');
    await click(kimi + ' > summary');
    await show(kimi + ' .record-presentation', /当前点读页采用本机结论/);
    await hold(5100);

    await subtitle('Kimi 原答保留。本机按 VCC 到 GND 的真实支路给结论。');
    await show(kimi + ' li:first-child', /GND.*R6\.1/);
    await hold(3300);

    await subtitle('展开 GLM 的独立回答与本题引脚引用，供逐条核对。');
    await click(kimi + ' > summary');
    await click(glm + ' > summary');
    await show(glm + ' > summary', /GLM/);
    await show(glm + ' .record-note', /需|正确|明确|通过|指出|完整|采用|相符|依据/);
    await hold(2700);
    await show(glm + ' li:first-child', /[A-Z].*=/);
    await hold(3000);

    await subtitle('在 TMP117 原版点 R5。图上可核对 SCL 上拉支路。');
    await nextPage(2);
    await click(part('R5'));
    await click('#selection .assembly [data-goal="omit"]');
    await show('#selection .assembly-status', /待确认/);
    await hold(2300);

    await subtitle('只确认外部上拉，仍要复核实际速率和负载下的波形。');
    await click('#selection input[name="externalPullup"]');
    await show('#selection .assembly-status', /待确认/);
    await hold(2500);

    await subtitle('确认电平和上升时间实测合格后，R5 才列为省装候选。');
    await click('#selection input[name="busMeasured"]');
    await show('#selection .assembly-status', /省装候选/);
    await hold(4800);
  } finally {
    running = false;
    await capture;
  }
  if (failed) throw failed;
  const seconds = frames / fps;
  assert(seconds >= durationRange[0] && seconds <= durationRange[1], 'recording duration ' + seconds);
  assert.deepEqual(browser.errors, []);
  assert.deepEqual(browser.loading.filter(dependency => dependency !== url && !/^(data:|blob:|about:)/.test(dependency)), []);
  return { seconds, frames, timeline };
}

async function main() {
  const startHash = digest(await fs.readFile(input));
  const url = pathToFileURL(input).href;
  const stage = output + '.' + randomUUID() + '.tmp.mp4';
  const browser = await startBrowser();
  const ffmpeg = spawn(process.env.READER_FFMPEG || 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', stage,
  ], { stdio: ['pipe', 'ignore', 'inherit'], windowsHide: true });
  const done = once(ffmpeg, 'close');
  done.catch(() => {});
  ffmpeg.stdin.on('error', () => {});
  try {
    const clip = await record(browser, ffmpeg, url);
    ffmpeg.stdin.end();
    const [exit] = await done;
    assert.equal(exit, 0, 'ffmpeg encoding');
    assert.equal(digest(await fs.readFile(input)), startHash, 'frozen input HTML changed');
    await fs.rename(stage, output);
    console.log(JSON.stringify({ file: path.relative(root, output), inputSha256: startHash, ...clip }, null, 2));
  } finally {
    ffmpeg.stdin.end();
    if (ffmpeg.exitCode === null) ffmpeg.kill();
    await done.catch(() => {});
    await browser.close();
    await fs.rm(stage, { force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
