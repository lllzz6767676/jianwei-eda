const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');

async function main(){
  const url=pathToFileURL(path.resolve(process.argv[2] || 'build/dist/v'+require('../extension.json').version+'/jianwei-handbook-demo.html')).href;
  const b=await startBrowser();
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await b.cdp('Page.navigate',{url});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')), '选择离线模式');
    await enterOffline(b.evaluate);
    const state=()=>b.evaluate(()=>({
      warning:document.querySelector('.design-warning')?.textContent||'',
      label:document.querySelector('.assembly-status')?.textContent,
      lines:[...document.querySelectorAll('.reading > p')].map(p=>p.textContent),
      reason:document.querySelector('.assembly-reason')?.textContent,
    }));
    const hit=ref=>b.evaluate(ref=>{
      const page=JSON.parse(document.querySelector('#project-data').textContent).schematics[0];
      const key='component:'+page.components.find(p=>p.ref===ref).id;
      const target=[...document.querySelectorAll('#drawing svg [data-key]')].find(node=>node.dataset.key===key);
      if(!target)throw Error('找不到图上位号 '+ref);
      target.dispatchEvent(new MouseEvent('click',{bubbles:true}));
      return document.querySelector('#object-picker').value===key;
    },ref);
    const first=await state();
    assert.equal(first.label,'待确认');
    assert.match(first.warning,/PC13.*33/);
    assert.match(first.lines[0],/R14.*LED1/);
    await b.evaluate(()=>document.querySelector('.assembly [data-goal="keep"]').click());
    assert.equal((await state()).label,'待确认');
    assert.ok(await hit('R12'));
    const control=await state();
    assert.equal(control.warning,'');
    assert.equal(control.label,'建议保留');
    assert.match(control.lines[0],/LDO1/);
    assert.match(control.reason,/LDO1/);
    assert.ok(await hit('R9'));
    assert.match((await state()).lines[0],/CC[12]/);
    assert.ok(await hit('LED1'));
    assert.equal((await state()).warning,first.warning);
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(link=>! /^(file:|data:|blob:|about:)/.test(link)),[]);
    console.log('离线手册示例通过。R14 与 LED1 显示同一限制，切换到 R12、R9 后提示按各自接线更新。');
  } finally {await b.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
