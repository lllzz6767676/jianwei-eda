// Verify the shipped HTML with networking disabled in Chromium.
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const version=require('../extension.json').version;

async function verify(){
  const b=await startBrowser();
  const size=width=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height:910,mobile:false,deviceScaleFactor:1});
  const click=selector=>b.evaluate(s=>document.querySelector(s).click(),selector);
  const capture=async name=>{
    if(!process.argv.includes('--screenshots'))return;
    const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
    const dir='build/host/qa-v240';
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(dir+'/'+name+'.png',Buffer.from(shot.data,'base64'));
  };
  const input=(selector,v)=>b.evaluate(([s,value])=>{
    const field=document.querySelector(s);
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
  },[selector,v]);
  const preview=async (omit,keep)=>{
    await input('.jw-trim input[name=omit]',omit);
    await input('.jw-trim input[name=keep]',keep);
    assert.equal(await b.evaluate(()=>document.querySelector('.tw-output').textContent),'');
    await click('.tw-run');
    assert.equal(await b.evaluate(()=>document.querySelectorAll('.jw-chosen').length),0);
    return b.evaluate(()=>document.querySelector('.tw-output').textContent);
  };
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await size(1280);
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+version+'/jianwei-lab-demo.html')).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'启动');
    await enterOffline(b.evaluate);
    await until(()=>b.evaluate(()=>!!document.querySelector('.calculation input[name=cb]')),'R1 计算');
    assert.equal(await b.evaluate(()=>document.querySelector('#page-picker').options.length),7);
    await click('.detailed-review > summary');
    await click('.calculation summary');
    for(const [key,value] of Object.entries({other:'4700',cb:'100',tr:'300',vol:'0.4',iol:'3'}))
      await input('.calculation input[name='+key+']',value);
    const result=()=>b.evaluate(()=>document.querySelector('.calculation output').textContent);
    assert.match(await result(),/199\.116 ns.*\n.*398\.231 ns.*上升太慢/);
    await b.evaluate(()=>document.querySelector('.calculation output').scrollIntoView({block:'end'}));
    assert(await b.evaluate(()=>document.querySelector('.calculation output').getBoundingClientRect().height>5));
    await capture('calculation');
    await input('.calculation input[name=cb]','');
    assert.doesNotMatch(await result(),/199\.116|398\.231/);
    await click('#board-open');
    await click('.jw-trim summary');
    assert.match(await preview('第二个接口','测温'),/J2.*可逐项评估/);
    assert.match(await preview('第二个接口','J2'),/保留冲突/);
    const unknown=await preview('第二个接口','不存在的功能');
    assert.match(unknown,/未匹配/);
    assert.doesNotMatch(unknown,/可逐项评估/);
    // Force a close and a new board in one task, before the close event.
    const title=await b.evaluate(()=>{
      const pages=document.querySelector('#page-picker');
      for(const index of ['1','0','1']){
        document.querySelector('.jw-board[open] .jw-close').click();
        pages.value=index;pages.dispatchEvent(new Event('change',{bubbles:true}));
        document.querySelector('#board-open').click();
        if(document.querySelectorAll('.jw-board').length!==1)return '有多个面板';
      }
      return document.querySelector('.jw-board[open] .jw-top')?.textContent;
    });
    assert.match(title,/数据记录板/);
    assert.equal(await b.evaluate(()=>document.querySelector('#object-picker').value),'component:J6');
    await click('.jw-trim summary');
    const out=await preview('存储卡','主控');
    assert.match(out,/J6.*待核对/);assert.match(out,/SCK/);assert.match(out,/Q1\./);
    await capture('trim');
    await click('.tw-card summary');
    for(const width of [390,360,320,1280]){
      await size(width);
      const overflow=await b.evaluate(()=>[...document.querySelectorAll('.jw-board,.jw-scroll,.jw-trim,.tw-card,.tw-output')]
        .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.clientWidth,e.scrollWidth]));
      assert.deepEqual(overflow,[],width+' px');
      if(width===390)await capture('trim-phone');
    }
    await click('.jw-close');
    await b.evaluate(()=>{
      const pages=document.querySelector('#page-picker');
      pages.value='6';pages.dispatchEvent(new Event('change',{bubbles:true}));
    });
    await until(()=>b.evaluate(()=>!!document.querySelector('.calculation input[name=amps]')),'电流采样');
    await click('.detailed-review > summary');
    await click('.calculation summary');
    for(const [key,value] of Object.entries({amps:'2',span:'160',power:'0.25'}))
      await input('.calculation input[name='+key+']',value);
    assert.match(await result(),/202 mV.*0\.404 W.*超过测量量程.*超过降额/s);
    await b.evaluate(()=>document.querySelector('.calculation output').scrollIntoView({block:'end'}));
    assert(await b.evaluate(()=>document.querySelector('.calculation output').getBoundingClientRect().height>5));
    await capture('sense');
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(url=>!/^(file:|data:|blob:|about:)/.test(url)),[]);
    console.log('断网下完成七页切换入口与电流采样、R1 复算、无效输入清空、保留冲突、J6 剩余端点和四种宽度检查。');
  }finally{await b.close();}
}
verify().catch(e=>{console.error(e);process.exitCode=1;});
