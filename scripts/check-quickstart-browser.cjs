const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {startBrowser,until} = require('./browser-test.cjs');
const {createViewer} = require('./quickstart-viewer.cjs');
const {loadDrawing,startServer} = require('./quickstart.cjs');
const {createBridge} = require('../model/bridge.cjs');
const {loadCore} = require('./model.cjs');

async function check() {
  const core=await loadCore();
  const example=await fs.readFile(path.resolve('examples/assembly-options.netlist.json'),'utf8');
  const revised=example.replaceAll('STAT_EN','REWIRED');
  const project=core.netlistProject(revised,'改线副本.json');
  project.schematics[0].pages[0].name='控制页';
  const id='1'.repeat(32);
  let pages=[];
  const viewer=createViewer(await loadDrawing(core),{pages:async()=>pages,capture:async chosen=>chosen===id?project:null});
  const model='quickstart-browser-fixture', calls=[];
  const bridge=createBridge({viewer:viewer.handle, validate:core.validAnalysisContext,
    list:async()=>({defaultModel:model,models:[model,'second-fixture'].map(id=>({id,label:id,local:true,service:'回放'}))}),
    analyze:async(id,context)=>{calls.push(context.target);return {model:id,answer:'本机测试回答',citations:[]};}});
  const port=await startServer(bridge.server,0);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'jianwei-quickstart-test-'));
  let browser;
  try {
    browser=await startBrowser();
    await browser.cdp('Page.enable');await browser.cdp('Runtime.enable');
    await browser.cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:dir});
    const entry=viewer.entry(port);
    await browser.cdp('Page.navigate',{url:entry});
    await until(()=>browser.evaluate(m=>{
      const f=document.querySelector('iframe')?.contentDocument?.querySelector('dialog[open] form');
      return f?.elements.primary.value===m && f.querySelector('.ask-connection')?.textContent.includes('已读取') && !f.querySelector('button[type=submit]').disabled;
    },model),'首次打开页面时模型已自动读取');
    assert.deepEqual(calls,[],'点击开始以前不分析');
    assert.equal(await browser.evaluate(()=>location.hash),'');
    const screenshot=async name=>{
      if (!process.env.JIANWEI_TEST_SCREENSHOTS) return;
      const {data}=await browser.cdp('Page.captureScreenshot',{format:'png'});
      await fs.writeFile(path.join(process.env.JIANWEI_TEST_SCREENSHOTS,name+'.png'),Buffer.from(data,'base64'));
    };
    await screenshot('welcome');
    assert.deepEqual(await browser.evaluate(()=>{
      const d=document.querySelector('iframe').contentDocument;
      const input=d.querySelector('.entry-filter input'),form=input.form;
      input.value='SECOND';input.dispatchEvent(new Event('input'));
      const visible=Array.from(form.elements.primary.options).filter(o=>!o.hidden).map(o=>o.value);
      form.elements.scope.value='board';form.elements.scope.dispatchEvent(new Event('change'));
      return [visible,form.elements.primary.value,!!d.querySelector('#start-object')];
    }),[['second-fixture'],model,false]);
    const paired=title=>until(()=>browser.evaluate((title,model)=>{
      const f=document.querySelector('iframe:not([hidden])')?.contentDocument?.querySelector('dialog[open] form');
      return document.querySelector('#source').textContent.includes(title) && f?.elements.primary.value===model &&
        !f.querySelector('button[type=submit]').disabled && !f.elements.pair;
    },title,model),'切换图纸后已配对 · '+title);
    const upload=(contents,name='自选电路.netlist.json')=>browser.evaluate((contents,name)=>{
      const input=document.querySelector('#file'),transfer=new DataTransfer();
      transfer.items.add(new File([contents],name));
      input.files=transfer.files;input.dispatchEvent(new Event('change'));
    },contents,name);
    const warning=text=>until(()=>browser.evaluate(text=>!document.querySelector('#notice').hidden &&
      document.querySelector('#notice.error')?.textContent.includes(text),text),'错误提示 · '+text);
    const click=selector=>browser.evaluate(selector=>document.querySelector(selector).click(),selector);
    await click('#eda');await warning('没有找到');
    await upload('{invalid');await warning('未识别');
    await paired('装配取舍示例');
    await upload(example);await paired('自选电路');
    await browser.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
    await screenshot('mobile');
    assert(await browser.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await browser.cdp('Emulation.clearDeviceMetricsOverride');
    const network=()=>browser.evaluate(()=>document.querySelector('iframe:not([hidden])').contentDocument.querySelector('#drawing').textContent);
    assert((await network()).includes('STAT_EN'));
    pages=[{title:'过期窗口',page:'旧图',id:'2'.repeat(32)},{title:'正确窗口',page:'控制页',id}];
    await click('#eda');
    await until(()=>browser.evaluate(()=>document.querySelector('dialog[open] #choices')?.children.length===2),'多窗口图页选择');
    await click('#choices button:first-child');await warning('图页已切换');
    assert((await network()).includes('STAT_EN'));
    await click('#eda');
    await until(()=>browser.evaluate(()=>!!document.querySelector('dialog[open]')),'重新选图');
    await click('#choices button:last-child');await paired('改线副本 · 控制页');
    assert((await network()).includes('REWIRED') && !(await network()).includes('STAT_EN'));
    await click('#reset');await paired('装配取舍示例');
    pages=pages.slice(1);
    await click('#eda');await paired('改线副本 · 控制页');
    assert.deepEqual(calls,[],'换图后必须重新确认开始');
    await browser.evaluate(()=>{
      const d=document.querySelector('iframe').contentDocument, p=d.querySelector('#start-object');
      p.value='component:r2'; p.dispatchEvent(new Event('change'));
      d.querySelector('dialog form button[type=submit]').click();
    });
    await until(()=>calls.length===1,'点开始后分析当前选择');
    assert.deepEqual(calls,['R2']);
    await browser.evaluate(()=>document.querySelector('iframe').contentDocument.querySelector('#save-plan').click());
    const saved=await until(async()=>{const f=(await fs.readdir(dir)).find(x=>x.endsWith('.html'));return f&&path.join(dir,f);},'转发 HTML');
    const content=await fs.readFile(saved,'utf8');
    assert(content.includes('REWIRED') && !content.includes('STAT_EN'));
    assert(!content.includes('start-object') && !content.includes('entry-filter'));
    assert(!content.includes(bridge.token) && !content.includes(new URL(entry).hash.slice(1)));
    assert(!content.includes('127.0.0.1:'+port));assert(content.includes('127.0.0.1:4186'));
    await click('#reset');await paired('装配取舍示例');
    await upload('<p>其他网页</p>','invalid.html');await warning('点读 HTML');
    const board = '<script type="application/json" id="board-data">';
    await upload(board+'{}</script>', '空白.html');await warning('数据不完整');
    await upload(board+JSON.stringify(project.schematics[0])+'</script>', '旧单页.html');
    await paired('旧单页 · 网表');
    assert((await network()).includes('REWIRED'));
    await upload(content+'<script>parent.injected=true</script>', '保存的点读.html');
    await paired('改线副本');
    assert((await network()).includes('REWIRED'));
    assert(!await browser.evaluate(()=>window.injected));
    assert.deepEqual(calls,['R2'],'导入点读文件后必须重新确认开始');
    assert.deepEqual(browser.errors,[]);
    console.log('浏览器实测通过，已验证配对、网表导入、异常保留、多窗口选择、改线切换、开始前零分析请求和无配对信息的导出。');
  } finally {
    bridge.server.close();bridge.server.closeAllConnections();
    await browser?.close();
    const resolved=path.resolve(dir);
    if(path.dirname(resolved)===path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('jianwei-quickstart-test-')) await fs.rm(resolved,{recursive:true,force:true});
  }
}
check().catch(e=>{console.error(e.message);process.exitCode=1;});
