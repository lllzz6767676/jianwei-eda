const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const fs=require('node:fs/promises');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const directory=path.resolve('build/dist/v'+require('../extension.json').version);
async function main(){
  const b=await startBrowser();
  const capture=async label=>{
    if(!process.argv.includes('--screenshots'))return;
    const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
    await fs.mkdir('build/host',{recursive:true});
    await fs.writeFile('build/host/board-'+label+'.png',Buffer.from(shot.data,'base64'));
  };
  const viewport=(width,height)=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  const open=async file=>{
    await b.cdp('Page.navigate',{url:pathToFileURL(file).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')), '启动页');
    await enterOffline(b.evaluate);
    await b.evaluate(()=>document.querySelector('#board-open').click());
    await until(()=>b.evaluate(()=>document.querySelector('.jw-board[open]')!==null),'整板取舍');
  };
  const summary=()=>b.evaluate(()=>document.querySelector('.jw-summary').innerText);
  const checks=()=>b.evaluate(()=>[...document.querySelectorAll('.jw-feature [name=noDebug]')].map(x=>x.closest('.jw-feature').dataset.refs));
  const size=()=>b.evaluate(()=>[...document.querySelectorAll('.jw-board,.jw-scroll,.jw-feature,.jw-bottom,.jw-top')].every(el=>el.scrollWidth<=el.clientWidth+2));
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await viewport(1280,880);
    await open(path.join(directory,'jianwei-handbook-demo.html'));
    assert.deepEqual(await checks(),['R13、LED2','R14、LED1']);
    assert.match(await summary(),/62\.51/);
    await b.evaluate(()=>{
      const card=document.querySelector('.jw-feature[data-refs*="R13"]');
      card.querySelector('[data-goal=omit]').click();
      card.querySelector('[name=noDebug]').click();
    });
    assert.match(await summary(),/每板少装 0/);
    await b.evaluate(()=>document.querySelector('.jw-feature[data-refs*="R13"] [name=noAcceptance]').click());
    assert.match(await summary(),/每板少装 2.*采购总额不变/);
    assert.ok(await size());
    await capture('features');
    await b.evaluate(()=>[...document.querySelectorAll('.jw-tools button')].find(x=>x.textContent==='100 块').click());
    assert.match(await summary(),/6\.86/);
    assert.match(await summary(),/17\/18/);
    await viewport(390,620);
    assert.ok(await size(),'390px 侧栏出现横向滚动');
    await capture('narrow');
    await b.evaluate(()=>document.querySelector('.jw-tabs button:last-child').click());
    assert.ok(await size());
    const cost=await b.evaluate(()=>document.querySelector('.jw-scroll').innerText);
    assert.match(cost,/库存不足/); assert.match(cost,/需求 200 → 100/);
    await viewport(1280,880);
    await capture('cost');
    await b.evaluate(()=>{
      const date=document.querySelector('.jw-quote input[type=date]');
      date.value='2026-12-12';
      const transfer=new DataTransfer();
      transfer.items.add(new File(['商品编号,型号,阶梯数量,单价,起购数量,购买倍数\nC11702,0402WGF1001TCE,100,0.012321,100,100'],
        'private-bom.csv',{type:'text/csv'}));
      document.querySelector('.jw-quote input[type=file]').files=transfer.files;
      document.querySelector('.jw-quote button:last-child').click();
    });
    await until(()=>b.evaluate(()=>document.querySelector('.jw-quote + p').textContent.includes('已读取 1')),'临时报价导入');
    assert.match(await summary(),/7\.51/);
    const files=await b.evaluate(async()=>{
      const outputs=[],create=URL.createObjectURL.bind(URL);
      URL.createObjectURL=blob=>{outputs.push(blob);return create(blob);};
      HTMLAnchorElement.prototype.click=function(){};
      const actions=document.querySelectorAll('.jw-foot button');
      actions[0].click();actions[1].click();actions[2].click();
      document.querySelector('#save-plan').click();
      const [decisions,bom,html]=await Promise.all(outputs.map(o=>o.text()));
      const project=JSON.parse(new DOMParser().parseFromString(html,'text/html').querySelector('#project-data').textContent);
      window.saved=html;
      return {decisions,bom,saved:project.schematics[0].assemblyChoices,batch:project.schematics[0].batch,
        catalog:project.catalog.length,privateData:/private-bom\.csv|0\.012321|jianwei-before-v2-|api[_-]key\s*=\s*["'][\w-]{18}/i.test(html)};
    });
    assert.match(files.decisions,/省装候选/);assert.match(files.bom,/库存不足/);assert.match(files.bom,/C84263/);
    assert.match(files.bom,/0\.012321/);
    assert.equal(files.batch,100);assert.equal(files.saved.length,1);assert.equal(files.catalog,18);
    assert.equal(files.privateData,false);
    await fs.mkdir('build/host',{recursive:true});
    const saved=path.resolve('build/host/board-roundtrip.html');
    await fs.writeFile(saved,await b.evaluate(()=>window.saved));
    await open(saved);
    assert.match(await summary(),/6\.86/);
    assert.match(await summary(),/每板少装 2/);
    await open(path.join(directory,'jianwei-uno-demo.html'));
    assert.ok((await checks()).includes('ON'));
    await b.evaluate(()=>{
      document.querySelector('.jw-close').click();
      const menu=document.querySelector('#page-picker');
      menu.selectedIndex=1;menu.dispatchEvent(new Event('change'));
    });
    await until(()=>b.evaluate(()=>!document.querySelector('.jw-board')),'关闭旧方案');
    await b.evaluate(()=>document.querySelector('#board-open').click());
    assert.ok(!(await checks()).includes('ON'));
    assert.match(await b.evaluate(()=>document.querySelector('.jw-feature[data-refs=ON]').innerText),/待确认/);
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(link=>! /^(file:|data:|blob:|about:)/.test(link)),[]);
    console.log('离线通过。1 块差价 0，100 块差价 6.86 元，缺价单列，390px 侧栏、两份 CSV 与 HTML 重开均通过。UNO 改线后 ON 停止推荐。');
  } finally {await b.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
