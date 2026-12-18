const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs/promises');
const { startBrowser, until } = require('./browser-test.cjs');
const { template } = require('./project-template.cjs');

async function currentViewer(name, directory, html) {
  const archived = await fs.readFile(path.join('build/dist', name), 'utf8');
  const data = archived.match(/<script type="application\/json" id="project-data">([\s\S]*?)<\/script>/)?.[1];
  assert(data, '测试案例缺少工程数据 ' + name);
  const output = path.join(directory, name);
  await fs.writeFile(output, html.replace('<!--PROJECT_JSON-->', () => data));
  return output;
}

async function checkC7Review(browser, url) {
  await browser.cdp('Page.navigate', { url });
  await until(() => browser.evaluate(() => !!document.querySelector('dialog[open] #ask form') &&
    document.querySelector('#object-picker')?.options.length > 1), 'C7 点读入口');
  const footer = await browser.evaluate(async () => {
    const form = document.querySelector('#ask form');
    const picker = document.querySelector('#object-picker');
    picker.value = [...picker.options].find(o => /^C7\s/.test(o.textContent.trim())).value;
    picker.dispatchEvent(new Event('change'));
    const model = 'review-fixture';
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
    if (form.elements.pair) {
      // Archived standalone readers still use the original form.
      form.elements.pair.value = 'review-test';
      form.elements.load.click();
    } else form.dispatchEvent(new CustomEvent('jianwei-session', {detail:'review-test'}));
    for(let n=0;form.elements.primary.disabled&&n<80;n++)await new Promise(r=>setTimeout(r,10));
    form.elements.primary.value=model;
    form.elements.primary.dispatchEvent(new Event('change'));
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
    const face = await browser.evaluate(async mode => {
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

async function checkShortReading(browser,url) {
  for (const mode of ['correct','wrong-pin','swapped-summary','swapped-body']) {
    const correct = mode === 'correct';
    await browser.cdp('Page.navigate',{url});
    await until(() => browser.evaluate(() => document.querySelector('#object-picker')?.options.length > 1), '电阻点读入口');
    await browser.evaluate(async mode => {
      const f = document.querySelector('#ask form'), model = 'summary-fixture';
      const choose = id => { const p=document.querySelector('#object-picker');p.value='component:'+id;p.dispatchEvent(new Event('change')); };
      window.pickPart = choose;
      window.shortCalls = [];
      window.fetch = async (url, init) => {
        if (new URL(url).pathname === '/models') return Response.json({defaultModel:model,models:[{id:model,label:model,local:true,service:'测试'}]});
        const {context,cardSummary} = JSON.parse(init.body);
        window.shortCalls.push([context.target,cardSummary===true]);
        if(context.target !== 'R8') return Response.json({model,answer:'其他元件的详细复核正文。',citations:['N1']});
        const one=context.nets.find(n=>n.line.startsWith('AUX_IO =')).id, two=context.nets.find(n=>n.line.startsWith('EXT_IO =')).id;
        const swapped='R8.1 接 EXT_IO，R8.2 接 AUX_IO，串在主控和接口之间。';
        return Response.json({model,groundStatus:'linked',answer:'仅在详细复核中显示的完整正文。'+(mode==='swapped-body'?swapped:''),citations:[one,two],
          cardSummary:{beginner:'主控通过这颗电阻把信号送到外部接口，少装就会断开这条通路。',
            engineer:mode==='swapped-summary'?swapped:'R8.1 接 AUX_IO，R8.2 接 EXT_IO，串在主控和接口之间。',pins:[{pin:'1',net:mode==='wrong-pin'?two:one},{pin:'2',net:two}]}});
      };
      choose('r8');
      f.elements.scope.value='selected';
      f.elements.scope.dispatchEvent(new Event('change'));
      f.dispatchEvent(new CustomEvent('jianwei-session', {detail:'test-short'}));
      for(let n=0;f.elements.primary.disabled&&n<80;n++)await new Promise(r=>setTimeout(r,10));
      f.elements.primary.value=model;
      f.elements.primary.dispatchEvent(new Event('change'));
      f.requestSubmit();
    },mode);
    await until(() => browser.evaluate(() => document.querySelector('.ask-answer')?.textContent.includes('完整正文')), '收到当前器件的原文');
    if(mode==='swapped-body')assert.equal(await browser.evaluate(()=>document.querySelector('.reader-indicator').innerText),'需复核');
    const hasSummary = () => browser.evaluate(()=>!!document.querySelector('.reading .summary-source'));
    assert.equal(await hasSummary(),correct);
    assert.deepEqual(await browser.evaluate(()=>window.shortCalls),[['R8',true]]);
    const visible = await browser.evaluate(()=>document.querySelector('#selection').innerText);
    assert.equal(visible.includes('主控通过这颗电阻'),correct);
    assert(!visible.includes('完整正文'));
    await browser.evaluate(()=>document.querySelector('[data-mode="engineer"]').click());
    assert.equal(await hasSummary(),correct);
    await browser.evaluate(()=>window.pickPart('r2'));
    assert.equal(await hasSummary(),false);
    await until(() => browser.evaluate(()=>document.querySelector('.ask-answer')?.textContent.includes('其他元件')), '切到不同支路');
    await browser.evaluate(()=>window.pickPart('r8'));
    await until(() => browser.evaluate(()=>document.querySelector('.ask-status')?.textContent.includes('相同接线')), '重新点选命中缓存');
    assert.equal(await hasSummary(),correct);
  }
}

async function main() {
  const directory = await fs.mkdtemp(path.resolve('build/viewer-session-'));
  const files = [];
  let browser;
  try {
    const html = await template();
    for (const name of ['见微-装配取舍示例.html', '见微-原理图点读示例.html']) files.push(await currentViewer(name, directory, html));
    const url = pathToFileURL(files[0]).href;
    browser = await startBrowser();
    await browser.cdp('Page.enable');
    await browser.cdp('Runtime.enable');
    for (const scope of ['selected', 'board']) {
      await browser.cdp('Page.navigate', { url });
      await until(() => browser.evaluate(() => !!document.querySelector('dialog[open] #ask')), '见微启动窗口');
      await browser.evaluate(async (scope) => {
        window.mockCalls = [];
        window.mockQuestions = [];
        let active = false;
        const preset = 'Qwen/Qwen3.8-27B';
        window.fetch = async (url, init) => {
          if (new URL(url).pathname === '/models')
            return Response.json({
              defaultModel: 'primary',
              models: ['primary', preset].map(id => ({ id, label: id, service: '本机测试', local: true })),
            });
          const b = JSON.parse(init.body);
          if (b.model !== preset) throw Error('预选模型与实际请求不符');
          if (active) throw Error('本机服务仍在处理上一项');
          active = true;
          window.mockCalls.push(b.context.target);
          window.mockQuestions.push(b.question);
          await new Promise((r) => setTimeout(r, 490));
          active = false;
          if (b.context.target === 'J2' && b.cardSummary) {
            const refs=['EXT_IO','GND'].map(name=>b.context.nets.find(n=>n.line.startsWith(name+' = ')).id);
            return Response.json({model:preset,answer:'接口信号和地均能在网表中找到。',citations:refs,groundStatus:'linked',
              cardSummary:{beginner:'这个接口把信号线和地线引出，方便连接外部设备。',
                engineer:'J2.1 接 EXT_IO，J2.2 接 GND，接口将信号与参考地引出。',
                pins:refs.map((net,i)=>({pin:String(i+1),net}))}});
          }
          return Response.json({ model: 'primary', answer: '当前对象 ' + b.context.target, citations: ['N1'] });
        };
        const f = document.querySelector('#ask form'),
          field = (n) => f.elements.namedItem(n);
        if (!field('primary').disabled || field('primary').value || !f.querySelector('[type=submit]').disabled)
          throw Error('未读取服务前不允许选择模型');
        f.dispatchEvent(new CustomEvent('jianwei-session', {detail:'session-test'}));
        for (let n = 0; field('primary').disabled && n < 80; n++) await new Promise((r) => setTimeout(r, 10));
        field('primary').value = preset;
        field('primary').dispatchEvent(new Event('change'));
        field('scope').value = scope;
        field('scope').dispatchEvent(new Event('change'));
        if (scope === 'board') field('question').value = '整图的各路供电是什么？';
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
        () => browser.evaluate(() => document.querySelector('.ask-answer')?.textContent.includes('当前对象 R8')),
        '当前范围答复',
      );
      let calls = await browser.evaluate(() => window.mockCalls);
      if (scope === 'board') {
        assert.deepEqual(calls, ['整板', 'R8']);
        const lanes = await browser.evaluate(() => ({
          board: document.querySelector('.board-result').textContent,
          selected: document.querySelector('.ask-answer').textContent,
          boardOutsideCard: !document.querySelector('#selection .board-review'),
          boardClosed: !document.querySelector('.board-review').open,
          questions: window.mockQuestions,
        }));
        assert.match(lanes.board, /当前对象 整板/);
        assert.doesNotMatch(lanes.board, /当前对象 R8/);
        assert.doesNotMatch(lanes.selected, /当前对象 整板/);
        assert(lanes.boardOutsideCard && lanes.boardClosed);
        assert.equal(lanes.questions[0], '整图的各路供电是什么？');
        assert.match(lanes.questions[1], /当前选中的器件或网络/);
        await choose('j2');
        await until(()=>browser.evaluate(()=>document.querySelector('#selection').innerText.includes('这个接口把信号线和地线引出')),
          '整图之后点选已有本机讲解的元件，显示引脚核对通过的模型简述');
        await browser.evaluate(()=>document.querySelector('[data-mode="engineer"]').click());
        assert(await browser.evaluate(()=>document.querySelector('#selection').innerText.includes('J2.1 接 EXT_IO') &&
          !!document.querySelector('#selection .summary-source')));
        await browser.evaluate(()=>document.querySelector('#guide-open').click());
        await browser.evaluate(()=>document.querySelector('.jw-guide[open] .jw-open-report').click());
        assert(await browser.evaluate(()=>document.body.innerText.includes('当前对象 整板')&&
          !document.querySelector('.jw-guide[open]')&&document.querySelector('.board-answer[open] article').getBoundingClientRect().height>0));
        assert.deepEqual(await browser.evaluate(()=>window.mockCalls),['整板','R8','J2']);
      } else {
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
    await checkShortReading(browser,url);
    await browser.cdp('Emulation.setDeviceMetricsOverride', {width:390,height:520,deviceScaleFactor:1,mobile:false});
    for (const file of [files[1], path.resolve('build/dist/STM32-原理图点读.html')]) {
      await checkC7Review(browser, pathToFileURL(file).href);
    }
    assert.deepEqual(browser.errors, []);
    console.log('通过启动选择、整图与逐项分析、按当前引脚核对模型简述、切换与缓存，以及窄屏和三种点读模式。');
  } finally {
    await browser?.close();
    for (const file of files) await fs.unlink(file);
    await fs.rmdir(directory);
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
