const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startBrowser, until } = require('./browser-test.cjs');

const root = path.resolve(__dirname, '..');
const cases = [
  {
    scope: 'selected', source: '见微-原理图点读示例.html', object: 'component:gge12',
    question: '请用商城原厂手册复核 PC13 经 R14 给 LED1 供电是否符合要求，注明页码与实际接线。',
  },
  {
    scope: 'board', source: '见微-装配取舍示例.html', object: 'component:r2',
    question: '总结这张原理图的供电、状态指示、扩展接口及各自的装配影响。',
  },
];
const requestedModel = process.env.READER_VERIFY_MODEL || 'deepseek-ai/DeepSeek-V4.1-Flash';

async function runCase(browser, token, sample) {
  const url = pathToFileURL(path.join(root, 'build/dist', sample.source)).href;
  await browser.cdp('Page.navigate', { url });
  await until(() => browser.evaluate(() => !!document.querySelector('dialog[open] #ask [name=load]')), '模型入口');
  await browser.evaluate((token, object) => {
    const picker = document.getElementById('object-picker');
    picker.value = object;
    picker.dispatchEvent(new Event('change'));
    const { pair, load } = document.querySelector('#ask form').elements;
    pair.value = token;
    load.click();
  }, token, sample.object);
  await until(() => browser.evaluate(() => /^已读取/.test(document.querySelector('.ask-connection').textContent)), '读取模型', 35000);
  await browser.evaluate((sample, id) => {
    const form = document.querySelector('#ask form');
    const { primary, second, scope, question } = form.elements;
    if (![...primary.options].some(o => o.value === id)) throw Error('账户没有返回指定模型 ' + id);
    primary.value = id;
    second.value = '';
    scope.value = sample.scope;
    scope.dispatchEvent(new Event('change'));
    question.value = sample.question;
    form.requestSubmit();
  }, sample, requestedModel);
  await until(() => browser.evaluate(scope => {
    const status = (scope === 'board' && document.querySelector('.board-status')) || document.querySelector('.ask-status');
    return /^已收到/.test(status.textContent);
  }, sample.scope), '模型作答', 180000);
  const result = await browser.evaluate(scope => {
    const board = scope === 'board' && document.querySelector('.board-review');
    const answers = board ? board.querySelector('.board-result') : document.querySelector('#ask .ask-answer');
    const article = answers.querySelector('article');
    if (!article) throw Error(answers.textContent || '没有模型回答');
    return {
      model: board ? article.previousElementSibling.textContent.split(' · ').at(-1) : article.querySelector('strong').textContent,
      answer: [...article.children].find(e => e.tagName === 'P' && !e.className)?.textContent,
      documents: [...article.querySelectorAll('a')].map(a => ({ page: a.textContent, url: a.href })),
      networkEvidence: [...article.querySelectorAll('li')].map(i => i.textContent),
      warnings: [...article.querySelectorAll('.ask-warning,small')].map(e => e.textContent),
    };
  });
  assert.equal(result.model, requestedModel);
  assert(result.answer && result.networkEvidence.length);
  if (sample.scope === 'selected') assert(result.documents.some(d => d.url.endsWith('#page=33')), '缺少芯片驱动限制原页');
  return { ...sample, requestedModel, finishedAt: new Date().toISOString(), ...result };
}

async function main() {
  if (!process.env.SILICONFLOW_API_KEY) throw Error('请先通过云端启动器设置 SILICONFLOW_API_KEY，再从新终端运行。');
  const output = path.resolve(process.argv[2] || 'build/model-runs/v1.6-live-session.json');
  await fs.mkdir(path.dirname(output), { recursive: true });
  const child = spawn(process.execPath, ['scripts/model.cjs', 'serve', '--provider', 'siliconflow',
    '--base', 'https://api.siliconflow.cn/v1', '--protocol', 'chat'], {
    cwd: root, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
  });
  let token = '', tail = '', browser;
  child.stdout.on('data', chunk => {
    tail = (tail + chunk).slice(-1800);
    token = tail.match(/本机配对码 ([a-f0-9]+)/)?.[1] || token;
  });
  const record = { release: require('../extension.json').version, provider: 'SiliconFlow', runs: [] };
  try {
    await until(() => {
      if (child.exitCode !== null) throw Error('服务未启动。请检查本机 4186 端口是否被占用。');
      return token;
    }, '启动专用本机服务', 14000);
    browser = await startBrowser();
    await browser.cdp('Page.enable');
    await browser.cdp('Runtime.enable');
    for (const sample of cases) {
      try { record.runs.push(await runCase(browser, token, sample)); }
      catch (error) { record.runs.push({ ...sample, requestedModel, failure: error.message }); process.exitCode = 1; }
      await fs.writeFile(output, JSON.stringify(record, null, 2) + '\n');
      const run = record.runs.at(-1);
      console.log(sample.scope, run.failure || (run.networkEvidence.length + ' 条接线引用，' + run.documents.length + ' 个手册页链接'));
    }
  } finally {
    try { await browser?.close(); } finally { child.kill(); }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
