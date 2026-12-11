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
  const core=await loadCore(), viewer=createViewer(await loadDrawing(core));
  const model='quickstart-browser-fixture', calls=[];
  const bridge=createBridge({viewer:viewer.handle, validate:core.validAnalysisContext,
    list:async()=>({defaultModel:model,models:[{id:model,label:model,local:true,service:'回放'}]}),
    analyze:async(id,context)=>{calls.push(context.target);return {model:id,answer:'本机测试回答',citations:[]};}});
  const port=await startServer(bridge.server,0);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'jianwei-quickstart-test-'));
  const browser=await startBrowser();
  try {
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
    await browser.evaluate(()=>{
      const d=document.querySelector('iframe').contentDocument, p=d.querySelector('#object-picker');
      p.value='component:r2'; p.dispatchEvent(new Event('change'));
      d.querySelector('dialog form button[type=submit]').click();
    });
    await until(()=>calls.length===1,'点开始后分析当前选择');
    assert.deepEqual(calls,['R2']);
    await browser.evaluate(()=>document.querySelector('iframe').contentDocument.querySelector('#save-plan').click());
    const saved=await until(async()=>{const f=(await fs.readdir(dir)).find(x=>x.endsWith('.html'));return f&&path.join(dir,f);},'转发 HTML');
    const content=await fs.readFile(saved,'utf8');
    assert(!content.includes(bridge.token) && !content.includes(new URL(entry).hash.slice(1)));
    assert(!content.includes('127.0.0.1:'+port));assert(content.includes('127.0.0.1:4186'));
    assert.deepEqual(browser.errors,[]);
    console.log('浏览器实测通过：自动配对与读模型、开始前零分析请求、点选 R2、转发文件无配对凭证。');
  } finally {
    await browser.close();bridge.server.close();
    const resolved=path.resolve(dir);
    if(path.dirname(resolved)===path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('jianwei-quickstart-test-')) await fs.rm(resolved,{recursive:true,force:true});
  }
}
check().catch(e=>{console.error(e.message);process.exitCode=1;});
