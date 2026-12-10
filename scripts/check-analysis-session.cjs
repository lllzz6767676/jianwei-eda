const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { startBrowser, until } = require('./browser-test.cjs');

async function checkC7Review(browser, url) {
  await browser.cdp('Page.navigate', { url });
  await until(() => browser.evaluate(() => !!document.querySelector('dialog[open] #ask form') &&
    document.querySelector('#object-picker')?.options.length > 1), 'C7 点读入口');
  const footer = await browser.evaluate(() => {
    const form = document.querySelector('#ask form');
    const picker = document.querySelector('#object-picker');
    picker.value = [...picker.options].find(o => /^C7\s/.test(o.textContent.trim())).value;
    picker.dispatchEvent(new Event('change'));
    const model = form.elements.primary.value;
    window.reviewCalls = [];
    window.fetch = async (url, init) => {
      if (new URL(url).pathname === '/models') return Response.json({
        defaultModel: model, models: [{ id: model, label: model, local: true, service: '本机测试' }] });
      const request = JSON.parse(init.body);
      window.reviewCalls.push(request.context.target);
      return Response.json({model, answer: '复核测试原文 · ' + request.context.target, citations: ['N1'],
        handbooks: [{ref:'C7',model:'GRM155R71H104KE14D',pdf:'https://atta.szlcsc.com/upload/public/pdf/source/20180326/C77020_39BD49C951FF1AF0DB1F1FAC5AC1E401.pdf',pages:[1,2]}]});
    };
    form.elements.scope.value = 'selected';
    form.elements.scope.dispatchEvent(new Event('change'));
    form.elements.pair.value = 'review-test';
    form.elements.pair.dispatchEvent(new Event('input'));
    const button = form.querySelector('button[type=submit]'), box = button.getBoundingClientRect();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    return { label: button.textContent, last: form.lastElementChild.lastElementChild === button, x, y,
      visible: !button.disabled && document.elementFromPoint(x,y) === button && box.bottom <= innerHeight,
      button: getComputedStyle(button).backgroundColor, header: getComputedStyle(document.querySelector('#ask summary')).backgroundColor };
  });
  assert.equal(footer.label, '开始'); assert(footer.last && footer.visible, '底部开始按钮在窄屏可点击');
  assert.equal(footer.button, 'rgb(24, 144, 255)'); assert.equal(footer.header, 'rgb(85, 136, 255)');
  await browser.cdp('Input.dispatchMouseEvent', {type:'mousePressed',button:'left',buttons:1,clickCount:1,x:footer.x,y:footer.y});
  await browser.cdp('Input.dispatchMouseEvent', {type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:footer.x,y:footer.y});
  await until(() => browser.evaluate(() => !document.querySelector('dialog[open]') &&
    document.querySelector('.ask-answer')?.textContent.includes('复核测试原文 · C7')), '底部开始按钮提交 C7');
  for (const mode of ['beginner', 'engineer', 'both']) {
    const face = await browser.evaluate(mode => {
      document.querySelector('[data-mode="' + mode + '"]').click();
      const card = document.querySelector('#selection'), review = card.querySelector('.detailed-review');
      const readings = [...card.querySelectorAll('.reading')];
      return { text: card.innerText, open: review.open, disclosures: card.querySelectorAll('.detailed-review').length,
        calls: window.reviewCalls, label: review.querySelector('summary').textContent,
        headings: readings.map(r => r.firstElementChild.textContent),
        first: readings.every(r => !!(r.compareDocumentPosition(review) & Node.DOCUMENT_POSITION_FOLLOWING)) };
    }, mode);
    assert.equal(face.open, false); assert.equal(face.label, '详细复核'); assert.equal(face.disclosures, 1);
    assert(face.first); assert.deepEqual(face.calls, ['C7']); assert.doesNotMatch(face.text,/复核测试原文|本机网表核对|手册第 [12] 页/);
    assert.deepEqual(face.headings, mode === 'both' ? ['入门','工程师'] : [mode === 'beginner' ? '入门' : '工程师']);
    if (mode !== 'engineer') assert.match(face.text, /芯片突然需要更多电流时.*第一次装板建议保留/);
    if (mode !== 'beginner') assert.match(face.text, /该电容跨接 3V3 和 GND.*U1 · 9\/VDDA/);
    const expanded = await browser.evaluate(() => {
      const review = document.querySelector('.detailed-review'); review.querySelector('summary').click();
      return { text:review.innerText, urls:[...review.querySelectorAll('.ask-answer a')].map(a => a.href) };
    });
    assert.match(expanded.text,/本机网表核对/); assert.match(expanded.text,/复核测试原文 · C7/);
    assert.deepEqual(expanded.urls.map(u=>new URL(u).hash), ['#page=1','#page=2']);
  }
  await browser.evaluate(() => {
    const picker=document.querySelector('#object-picker');
    picker.value=[...picker.options].find(o=>/^C8\s/.test(o.textContent.trim())).value; picker.dispatchEvent(new Event('change'));
  });
  assert.equal(await browser.evaluate(()=>document.querySelector('.detailed-review').open),false);
}

async function main() {
  const browser = await startBrowser(),
    url = pathToFileURL(path.resolve('build/dist/见微-装配取舍示例.html')).href;
  try {
    await browser.cdp('Page.enable');
    await browser.cdp('Runtime.enable');
    for (const scope of ['selected', 'board']) {
      await browser.cdp('Page.navigate', { url });
      await until(() => browser.evaluate(() => !!document.querySelector('dialog[open] #ask')), '见微启动窗口');
      await browser.evaluate(async (scope) => {
        window.mockCalls = [];
        const preset = 'Qwen/Qwen3.8-27B';
        window.fetch = async (url, init) => {
          if (new URL(url).pathname === '/models')
            return Response.json({
              defaultModel: 'primary',
              models: ['primary', preset].map(id => ({ id, label: id, service: '本机测试', local: true })),
            });
          const b = JSON.parse(init.body);
          if (b.model !== preset) throw Error('预选模型与实际请求不符');
          window.mockCalls.push(b.context.target);
          await new Promise((r) => setTimeout(r, 490));
          return Response.json({ model: 'primary', answer: '当前对象 ' + b.context.target, citations: ['N1'] });
        };
        const f = document.querySelector('#ask form'),
          field = (n) => f.elements.namedItem(n);
        if (field('primary').disabled || field('primary').options.length < 2 || !f.querySelector('[type=submit]').disabled)
          throw Error('首次进入时应可预选模型，运行需先配对');
        field('primary').value = preset;
        field('primary').dispatchEvent(new Event('change'));
        field('pair').value = 'session-test';
        field('pair').dispatchEvent(new Event('input'));
        field('load').click();
        for (let n = 0; field('primary').disabled && n < 80; n++) await new Promise((r) => setTimeout(r, 10));
        field('scope').value = scope;
        field('scope').dispatchEvent(new Event('change'));
        f.requestSubmit();
      }, scope);
      await until(
        () => browser.evaluate(() => window.mockCalls.length === 1 && !document.querySelector('dialog[open]')),
        '启动已发送模型任务',
      );
      const choose = (id) =>
        browser.evaluate((id) => {
          const sel = document.getElementById('object-picker');
          sel.value = 'component:' + id;
          sel.dispatchEvent(new Event('change'));
        }, id);
      await choose('u1');
      await choose('r8');
      await until(
        () =>
          browser.evaluate(
            (scope) =>
              document
                .querySelector('.ask-answer')
                ?.textContent.includes('当前对象 ' + (scope === 'selected' ? 'R8' : '整板')),
            scope,
          ),
        '当前范围答复',
      );
      let calls = await browser.evaluate(() => window.mockCalls);
      if (scope === 'board') assert.deepEqual(calls, ['整板']);
      else {
        assert.deepEqual(calls, ['R2', 'R8']);
        await choose('r2');
        await until(
          () =>
            browser.evaluate(
              () =>
                window.mockCalls.includes('R2') &&
                document.querySelector('.ask-answer')?.textContent.includes('当前对象 R2'),
            ),
          '原选区',
        );
        await choose('r8');
        await until(
          () => browser.evaluate(() => document.querySelector('.ask-status').textContent.includes('相同接线')),
          '相同输入使用会话缓存',
        );
      }
    }
    await browser.cdp('Emulation.setDeviceMetricsOverride', {width:390,height:520,deviceScaleFactor:1,mobile:false});
    for (const name of ['见微-原理图点读示例.html','STM32-原理图点读.html']) {
      await checkC7Review(browser, pathToFileURL(path.resolve('build/dist',name)).href);
    }
    assert.deepEqual(browser.errors, []);
    console.log('通过启动选择、整图与逐项分析、窄屏底部开始按钮、EDA 蓝色，以及 C7 在三种模式下的摘要与折叠复核。');
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
