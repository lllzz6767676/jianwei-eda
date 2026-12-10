const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { startBrowser, until } = require('./browser-test.cjs');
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
    assert.deepEqual(browser.errors, []);
    console.log('启动选择、整图运行一次、快速换件、丢弃旧答复与相同接线复用通过。');
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
