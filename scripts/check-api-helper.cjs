const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {startBrowser,until}=require('./browser-test.cjs');
const {start}=require(path.resolve(process.argv[2]||'.','windows/api/server.cjs'));
const out=path.resolve('build/host/api-screens');
async function main(){
  await fs.mkdir(out,{recursive:true});
  let saved=null,mode='ok',pairs=0,requests=0;
  const storage={read:async()=>saved,save:async s=>saved=s,clear:async()=>saved=null};
  const source=await start({port:0,storage,editor:async()=>'/test-only',
    pair:async()=>{pairs++;return pairs>1;},
    transport:async(url,opts)=>{
      requests++;
      assert(!opts.body);
      assert(url.startsWith('https://api.deepseek.com/')||url.startsWith('http://127.0.0.1:'));
      if(mode==='deny')return new Response('invalid',{status:401});
      return Response.json({data:[{id:'model-one'},{id:'model-two'},{id:'disabled',available:false}]});
    }});
  const b=await startBrowser();
  const e=b.evaluate;
  const setWidth=(width,height)=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const click=id=>e(id=>document.getElementById(id).click(),id);
  const visible=id=>e(id=>!!document.getElementById(id).getClientRects().length,id);
  const text=id=>e(id=>document.getElementById(id).textContent,id);
  const set=(id,value)=>e((id,value)=>{
    const f=document.getElementById(id);f.value=value;
    f.dispatchEvent(new Event(f.tagName==='SELECT'?'change':'input'));
  },id,value);
  const fits=()=>e(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('article').scrollWidth<=document.querySelector('article').clientWidth);
  const shot=async file=>fs.writeFile(path.join(out,file+'.png'),Buffer.from((await b.cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
  const idle=()=>until(()=>e(()=>!document.getElementById('fields').disabled),'配置页面就绪');
  try{
    await b.cdp('Network.enable');await b.cdp('Page.enable');
    await setWidth(844,666);
    await b.cdp('Page.navigate',{url:source.address});
    await idle();
    assert.equal(await e(()=>location.hash),'');
    assert.equal(await e(()=>document.querySelectorAll('#provider option').length),19);
    assert.equal(await visible('key'),true);
    assert.equal(await e(()=>document.getElementById('key').type),'password');
    assert.equal(await e(()=>document.getElementById('remember').checked),false);
    assert.equal(requests,0);
    await shot('start');
    await set('key','test-placeholder');await click('toggle');
    assert.equal(await e(()=>document.getElementById('key').value),'');
    await setWidth(390,900);
    assert(await fits());assert(await visible('base'));
    await shot('custom');
    await set('key','test-placeholder');await set('base','http://127.0.0.1:1234/v1');
    assert.equal(await e(()=>document.getElementById('key').value),'');
    await set('provider','ollama');assert.equal(await visible('key'),false);
    await set('provider','deepseek');
    mode='deny';await set('key','test-placeholder');await click('remember');await click('connect');await idle();
    assert.match(await text('message'),/密钥/);
    assert.equal(saved,null);assert.equal(pairs,0);assert.equal(await visible('ready'),false);
    mode='ok';await click('connect');
    await until(()=>visible('retry'),'显示手动配对入口');
    assert.match(await text('ok'),/2 个模型/);
    assert.equal(await e(()=>document.getElementById('key').value),'');
    assert(await fits());assert.equal(await e(()=>document.getElementById('pairCode').value),'');
    await e(()=>document.querySelector('#manual summary').click());
    await until(()=>e(()=>document.getElementById('pairCode').value.length===32),'展开手动配对');
    await e(()=>document.querySelector('#manual summary').click());
    await until(()=>e(()=>!document.getElementById('pairCode').value),'折叠后清空临时配对码');
    await click('retry');await idle();assert.match(await text('paired'),/已自动配对/);
    await click('change');await idle();assert(await visible('restore'));
    await click('restore');await idle();await until(async()=>/已自动配对/.test(await text('paired')),'恢复后重新配对');
    await click('clear');await idle();assert.equal(saved,null);
    await click('change');await idle();assert.equal(await visible('restore'),false);
    await click('toggle');await set('base','http://127.0.0.1:1234/v1');await click('connect');await idle();
    await until(async()=>/已自动配对/.test(await text('paired')),'自建接口配对');assert(await fits());
    assert.equal(requests,4);assert.equal(pairs,4);
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(url=>!url.startsWith('http://127.0.0.1:')),[]);
    console.log('已检查 19 个入口、390 px、自定义接口、密钥切换清空、失败重试、自动与手动配对、恢复与清除。仅请求 4 次模拟列表。');
  }finally{await b.close();await source.close();}
}
main().catch(e=>{console.error(String(e.stack).replace(/#[a-f0-9]{48}/g,'#hidden').slice(0,500));process.exitCode=1;});
