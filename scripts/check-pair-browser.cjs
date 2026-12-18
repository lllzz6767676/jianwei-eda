'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url'),{startBrowser,enterOffline,until}=require('./browser-test.cjs');
const {dir,version}=require('./pair-fixtures.cjs');
const dest=dir+'/evidence';
async function run(){
  const b=await startBrowser(),e=b.evaluate;
  const click=id=>e(id=>document.querySelector(id).click(),id);
  const select=(id,key)=>e((id,key)=>{
    const n=document.querySelector(id);if(!n)throw Error('missing '+id);
    const option=[...n.options].find(o=>o.value===key||o.textContent.split(' ')[0]===key);
    if(!option)throw Error('no '+key+' in '+id);
    n.value=option.value;n.dispatchEvent(new Event('change',{bubbles:true}));
  },id,key);
  const screen=async(name)=>{
    await e(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(1)))));
    const raw=await b.cdp('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(dest+'/'+name+'.png',Buffer.from(raw.data,'base64'));
  };
  const view=async(width,height,scale=1)=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:scale,mobile:false});
  const open=async file=>{
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve(file)).href});
    await until(()=>e(()=>document.readyState==='complete'&&!!document.querySelector('dialog.reader-start[open]')),'启动页',15000);
    await enterOffline(e);
  };
  const text=()=>e(()=>document.querySelector('dialog.jw-trial[open]').innerText);
  const checks=[];
  try{
    fs.mkdirSync(dest,{recursive:true});
    await b.cdp('Runtime.enable');await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await view(1440,1000);
    await open(dir+'/jianwei-review-lab.html');
    await e(()=>{const orig=URL.createObjectURL;URL.createObjectURL=function(blob){window.report=blob;return orig.call(URL,blob);};});
    await screen('01-board');
    await click('#pair-open');assert.match(await text(),/R13\.1/);assert.match(await text(),/LED2\.2/);
    await screen('02-pad');
    await e(()=>{document.querySelector('[data-pad="e26e13"]').dispatchEvent(new Event('click'));});
    assert.match(await text(),/R13\.1/);assert.equal(await e(()=>document.querySelector('#trial-back').disabled),false);
    await click('#trial-back');checks.push('圈选焊盘反查并返回');
    await select('#trial-pin','2');await select('#trial-net','PC13');await click('#trial-move');
    assert.match(await text(),/R13\.2 从 3V3 改接 PC13/);assert.match(await text(),/撤回原判断/);assert.match(await text(),/电流源/);
    await screen('03-change');
    await click('#trial-mode');assert.match(await text(),/R13\.2 从 3V3 改接 PC13/);
    await e(()=>document.querySelector('#trial-risk').scrollIntoView({block:'center'}));await screen('04-proof');
    await click('#trial-export summary');await click('#trial-save');
    const report=await e(()=>window.report.text());assert.match(report,/PC13/);assert.doesNotMatch(report,/apiKey|<script|data:image|[A-Za-z]:\\Users\\/i);
    fs.writeFileSync(dir+'/jianwei-review.html',report);
    checks.push('单脚改网、切模式、保留脚号、下载 HTML');
    await click('#trial-conflict');assert.match(await text(),/暂停定位/);assert.equal(await e(()=>!!document.querySelector('.jw-trial svg')),false);
    await screen('05-stop');await click('#trial-reset');assert.match(await text(),/R13\.2 接 3V3/);
    assert.doesNotMatch(await text(),/模拟异板冲突|从 3V3 改接 PC13/);
    await screen('06-restore');checks.push('异板禁定位、恢复接线');
    await click('#trial-omit');assert.match(await text(),/LED2 不会亮/);
    await view(390,800,1.25);
    await e(()=>document.querySelector('#trial-ohms').value='4k7');
    await click('#trial-value');assert.match(await text(),/4k7/);
    for(const w of [390,320]){
      await view(w,800,1.25);
      const widths=await e(()=>{const n=document.querySelector('.jw-trial');return [n.scrollWidth,n.clientWidth];});
      assert(widths[0]<=widths[1]+1,widths.join('/'));
      if(w===390)await screen('07-narrow');
    }
    checks.push('不装、改阻值、390 与 320 CSS 像素，设备像素比 1.25');
    await view(1440,1000);
    await click('#trial-close');
    await select('#page-picker','1');await click('#pair-open');await select('#trial-pin','C');await select('#trial-net','IO0');await click('#trial-move');
    assert.match(await text(),/接收端/);await click('#trial-reset');await select('#trial-part','RN4');await click('#trial-omit');
    assert.match(await text(),/串口/);assert.match(await text(),/RN4\.8/);await screen('08-array');checks.push('UNO 改接与整包保护');
    await click('#trial-close');await select('#page-picker','2');await click('#pair-open');
    assert.match(await text(),/SparkFun/);assert(await e(()=>!!document.querySelector('.jw-trial svg')));
    await click('#trial-close');await select('#page-picker','3');await click('#pair-open');
    assert.match(await text(),/复位/);await select('#trial-part','r7');assert.match(await text(),/采样/);
    await select('#trial-part','r2');await e(()=>document.querySelector('#trial-ohms').value='22k');await click('#trial-value');
    assert.match(await text(),/45.95%/);await click('#trial-omit');assert.match(await text(),/停止原分压计算/);
    await click('#trial-reset');await click('#trial-proof summary');await click('#trial-locate');
    assert.equal(await e(()=>document.querySelector('#object-picker').value),'component:r2');
    checks.push('蜂鸣器定位、教学图上拉与滤波、反馈断开停算、返回原图');
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve(dir+'/jianwei-review.html')).href});
    await until(()=>e(()=>document.querySelector('#proof')&&document.readyState==='complete'),'报告重开');
    await screen('09-report');await click('#old');assert.equal(await e(()=>getComputedStyle(document.querySelector('article:nth-child(2)')).display),'none');
    await click('#new');assert.equal(await e(()=>getComputedStyle(document.querySelector('article')).display),'none');
    checks.push('断网重开报告并切换改前与改后');
    assert.deepEqual(b.errors,[]);
    const external=b.loading.filter(s=>/^https?:/.test(s));
    assert.deepEqual(external,[]);
    fs.writeFileSync(dest+'/browser.json',JSON.stringify({version,checks,external},null,2));
    console.log(checks);
  }catch(err){
    console.error(b.errors.slice(0,2));await screen('failure');throw err;
  }finally{await b.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
