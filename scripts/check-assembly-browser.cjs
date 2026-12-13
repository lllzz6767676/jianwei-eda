const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { parseArgs } = require('node:util');
const { startBrowser, until, enterOffline } = require('./browser-test.cjs');

const defaultFile = path.resolve(__dirname, '../build/dist/v'+require('../extension.json').version+'/jianwei-assembly-demo.html');
const goal = value => '.assembly [data-goal="' + value + '"]';
const part = id => '#drawing [data-key="component:' + id + '"]';
const status = browser => browser.evaluate(() => document.querySelector('.assembly-status')?.textContent);
async function click(browser, selector) {
  const point = await browser.evaluate(selector => {
    const node = document.querySelector(selector);
    if (!node) throw Error(selector);
    node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    const r = node.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (!node.contains(document.elementFromPoint(x,y))) throw Error('目标被遮挡 ' + selector);
    return { x,y };
  },selector);
  await browser.cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
  await browser.cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
}
async function open(browser, source) {
  const url = pathToFileURL(source).href;
  await browser.cdp('Page.enable'); await browser.cdp('Network.enable'); await browser.cdp('Runtime.enable');
  await browser.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await browser.cdp('Page.navigate',{url});
  await until(()=>browser.evaluate(url=>location.href===url && !!document.querySelector('.assembly-status'),url),'装配方案载入');
  await enterOffline(browser.evaluate);
}
async function main() {
  const { values, positionals } = parseArgs({allowPositionals:true, options:{native:{type:'string'}}});
  assert(positionals.length <= 1, '可指定一个待检查的装配取舍 HTML。');
  const file = positionals.length ? path.resolve(positionals[0]) : defaultFile;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'jianwei-assembly-'));
  const first = await startBrowser();
  let second, saved;
  try {
    await open(first,file);
    const appearance = await first.evaluate(()=>({
      titles:[...document.querySelectorAll('.reading h3')].map(h=>h.textContent),
      header:getComputedStyle(document.querySelector('.top')).backgroundColor,
      card:getComputedStyle(document.querySelector('aside')).backgroundColor,
    }));
    assert.deepEqual(appearance,{titles:['入门','工程师'],header:'rgb(85, 136, 255)',card:'rgb(255, 255, 255)'});
    assert.equal(await status(first),'待确认');
    await click(first,part('r2')); await click(first,goal('keep'));
    assert.equal(await status(first),'应保留');
    assert.deepEqual(await first.evaluate(()=>[document.querySelector('.assembly-path').textContent,
      document.querySelector('.branch-wire').closest('[data-key]').dataset.key,
      document.querySelector('.branch-part').closest('[data-key]').dataset.key]),['STAT_EN ─ R2 ─ D1 ─ GND','net:LED_A','component:d1']);
    await click(first,goal('omit')); await click(first,'input[name="noDebug"]');
    assert.equal(await status(first),'待确认');
    await click(first,'input[name="noAcceptance"]'); assert.equal(await status(first),'省装候选');
    await click(first,part('d1')); assert.equal(await status(first),'省装候选');
    await click(first,'input[name="noDebug"]'); assert.equal(await status(first),'待确认');
    await click(first,'input[name="noDebug"]');
    await click(first,part('f1')); await click(first,goal('omit')); assert.equal(await status(first),'待确认');
    assert(!await first.evaluate(()=>!!document.querySelector('.branch-wire,.branch-part')));
    await click(first,goal('keep')); assert.equal(await status(first),'应保留');
    await click(first,part('r8')); await click(first,goal('review')); assert.equal(await status(first),'待确认');
    assert.match(await first.evaluate(()=>document.querySelector('.reading p').textContent),/U1 的 4 脚.*J2 的 1 脚/);
    assert.match(await first.evaluate(()=>document.querySelector('#assembly-summary').textContent),/3 项功能需求，省装候选 2 个装配位/);
    await click(first,'#mode [data-mode="engineer"]');
    // A local form value is never part of the saved document.
    await first.evaluate(()=>{
      const transient = document.createElement('input');
      transient.value='local-form-only-41'; transient.setAttribute('value',transient.value); document.body.append(transient);
    });
    await first.cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
    await click(first,'#save-plan');
    saved = await until(async()=>{const name=(await fs.readdir(dir)).find(n=>n.endsWith('.html')); return name && path.join(dir,name);},'保存的 HTML');
    const html = await fs.readFile(saved,'utf8');
    assert(!html.includes('local-form-only-41'));
    const project = JSON.parse(html.match(/id="project-data">([\s\S]*?)<\/script>/)[1]);
    assert.equal(project.schematics[0].assemblyChoices.length,3);
    assert.equal(project.start.object,'component:r8');
    second = await startBrowser(); await open(second,saved);
    assert.equal(await second.evaluate(()=>document.querySelector('#mode [aria-pressed=true]').dataset.mode),'engineer');
    assert.equal(await second.evaluate(()=>document.querySelector('#object-picker').value),'component:r8');
    assert.equal(await second.evaluate(()=>document.querySelector('.assembly-flag').textContent),'移出待确认清单');
    await click(second,'#assembly-list [data-key="component:d1"]'); assert.equal(await status(second),'省装候选');
    await click(second,'.assembly details summary');
    const proof = await second.evaluate(()=>document.querySelector('.assembly details').innerText);
    for (const word of ['R2.1','D1.1','LED_A','空着','绕过限流']) assert(proof.includes(word),word);
    await click(second,'#assembly-list [data-key="component:f1"]'); assert.equal(await status(second),'应保留');
    await second.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await click(second,part('r2')); await click(second,goal('undecided'));
    assert.equal(await status(second),'待确认');
    assert.match(await second.evaluate(()=>document.querySelector('#assembly-summary').textContent),/2 项功能需求，省装候选 0 个装配位/);
    assert(await second.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if (values.native) {
      await open(second,path.resolve(values.native));
      assert.equal(await status(second),'省装候选');
      const restored = await second.evaluate(()=>{
        const s=JSON.parse(document.querySelector('#project-data').textContent).schematics[0];
        return {parts:s.components.length,nets:s.nets.length,svg:!!s.pages[0].svg,selected:document.querySelector('.part-title').textContent,
          confirmed:[...document.querySelectorAll('.assembly-checks input')].every(input=>input.checked),summary:document.querySelector('#assembly-summary').textContent};
      });
      assert.equal(restored.parts,36); assert.equal(restored.nets,51); assert(restored.svg && restored.confirmed);
      assert.match(restored.selected,/R14/); assert.match(restored.summary,/1 项功能需求，省装候选 2 个装配位/);
      console.log('EDA 菜单导出的整板样例恢复了 R14、LED1、两项确认和原始图纸。');
    }
    for(const browser of [first,second]) {
      assert.deepEqual(browser.errors,[]);
      assert(browser.loading.every(url=>/^(file:|data:|blob:|about:)/.test(url)));
    }
    console.log(first.info.Browser + '：断网下从原图点选三条支路，两个全新浏览器之间转交方案通过。核对了 3 项需求、2 个候选装配位、390 px 窄屏撤回和接线依据。');
  } finally {
    await first.close();
    if (second) await second.close();
    if (saved) await fs.rm(saved,{force:true});
    await fs.rmdir(dir);
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
