// Exercise the same three tabs in the standalone viewer, including narrow windows.
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const version=require('../extension.json').version;
async function main(){
  const b=await startBrowser();
  const sizing=(width,height)=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  const click=selector=>b.evaluate(s=>document.querySelector(s).click(),selector);
  const widthFits=()=>b.evaluate(()=>[...document.querySelectorAll('.jw-board,.jw-top,.jw-tabs,.jw-scroll,.jw-bottom')].every(e=>e.scrollWidth<=e.clientWidth+1));
  const capture=async name=>{
    if(!process.argv.includes('--screenshots'))return;
    const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
    await fs.mkdir('build/host',{recursive:true});
    await fs.writeFile('build/host/'+name+'.png',Buffer.from(shot.data,'base64'));
  };
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await sizing(1310,925);
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+version+'/jianwei-field-demo.html')).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'启动');
    await enterOffline(b.evaluate);
    await until(()=>b.evaluate(()=>!!document.querySelector('svg [data-key="component:J3"]')),'J3 原图');
    const count=await b.evaluate(()=>new Set([...document.querySelectorAll('svg [data-key^="component:"]')].map(n=>n.dataset.key)).size);
    assert.equal(count,17);
    for(const ref of ['J2','J3']){
      await b.evaluate(r=>document.querySelector('svg [data-key="component:'+r+'"]').dispatchEvent(new MouseEvent('click',{bubbles:true})),ref);
      assert.match(await b.evaluate(()=>document.body.innerText),ref==='J2'?/这个方案保留 J2/:/不装 J3/);
    }
    await capture('v231-TMP117');
    await click('#board-open');
    assert.deepEqual(await b.evaluate(()=>[...document.querySelectorAll('.jw-tabs button')].map(x=>x.textContent)),['功能清单','改版复核','采购对比']);
    const port='.jw-feature[data-refs="J3"] ';
    assert(!await b.evaluate(()=>!!document.querySelector('.jw-feature[data-refs="J2"] [data-goal=omit]')));
    await click(port+'[data-goal=omit]');
    for(const check of ['portAccessible','portIndependent','noDebug','noAcceptance']){
      assert.equal(await b.evaluate(()=>document.querySelectorAll('.jw-chosen').length),0);
      await click(port+'[name='+check+']');
    }
    assert.deepEqual(await b.evaluate(()=>[...document.querySelectorAll('.jw-chosen')].map(n=>n.dataset.refs)),['J3']);
    await capture('v231-port');
    for(const width of [390,360,320,1310]){
      await sizing(width,820);
      for(const nth of [2,3,1]){
        await click('.jw-tabs button:nth-child('+nth+')');
        assert.ok(await widthFits(),width+' px 第 '+nth+' 页溢出');
        const visible=await b.evaluate(()=>({
          active:[...document.querySelectorAll('.jw-tabs button')].map(btn=>btn.getAttribute('aria-pressed')),
          foot:!document.querySelector('.jw-bottom').hidden,
          chosen:[...document.querySelectorAll('.jw-chosen')].map(el=>el.dataset.refs),
          sections:document.querySelectorAll('.jw-scroll > section:not([hidden])').length,
        }));
        assert.deepEqual(visible.active,[1,2,3].map(n=>String(n===nth)));
        assert.equal(visible.foot,nth!==2);assert.equal(visible.sections,1);
        assert.deepEqual(visible.chosen,['J3']);
        if(width===390&&nth===1)await capture('v231-narrow');
      }
    }
    await click(port+'[name=noAcceptance]');
    assert.equal(await b.evaluate(()=>document.querySelectorAll('.jw-chosen').length),0);
    await sizing(1310,925);
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+version+'/jianwei-uno-demo.html')).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'UNO 启动');
    await enterOffline(b.evaluate);
    const card=await b.evaluate(()=>{
      const select=document.querySelector('#object-picker');
      select.value='component:U5';select.dispatchEvent(new Event('change'));
      return document.body.innerText;
    });
    assert.match(card,/RN1A.*RN1B.*6\.6 V.*RN2A.*跟随器/);
    assert.match(card,/不能为省一盏灯/);
    await capture('v231-uno');
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(link=>!/^(file:|data:|blob:|about:)/.test(link)),[]);
    console.log('离线 U5 两路点读、J3 四条件、选择撤回、四种窗口宽度和三个页签切换通过。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
