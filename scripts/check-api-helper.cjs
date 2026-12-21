const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {startBrowser,until}=require('./browser-test.cjs');
const {start}=require(path.resolve(process.argv[2]||'.','windows/api/server.cjs'));
const model=require(path.resolve(process.argv[2]||'.','model/current-models.cjs')).targetFor('deepseek').id;
const out=path.resolve('build/host/api-screens');
async function main(){
  await fs.mkdir(out,{recursive:true});
  let saved=null,mode='ok',pairs=0,requests=0,posts=0;
  const storage={read:async()=>saved,save:async s=>saved=s,clear:async()=>saved=null};
  const source=await start({port:0,storage,editor:async()=>'/test-only',
    pair:async()=>{pairs++;return pairs!==1 && pairs!==3;},
    transport:async(url,opts)=>{
      if(opts.body){
        posts++;
        assert.equal(url,'https://api.deepseek.com/chat/completions');
        const body=JSON.parse(opts.body);
        assert.equal(body.model,model);
        assert.equal(body.thinking.type,'disabled');
        assert.equal(body.max_tokens,1536);
        const answer='C6 的两端接到电源与地，负载电流突变时能帮助稳定电压。';
        return Response.json({model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer,citations:['N1','N2']})}}],
          usage:{prompt_cache_hit_tokens:2176,prompt_cache_miss_tokens:10895,completion_tokens:768}});
      }
      requests++;
      assert(!opts.body);
      assert(url.startsWith('https://api.deepseek.com/')||url.startsWith('http://127.0.0.1:'));
      if(mode==='deny')return new Response('invalid',{status:401});
      return Response.json({data:[{id:model},{id:'other-model'},{id:'disabled',available:false}]});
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
    assert.equal(await e(()=>document.getElementById('provider').value),'siliconflow');
    assert(!await visible('costMode'));
    await set('provider','deepseek');
    assert(await visible('costMode'));
    await set('deepSeekMode','deep');
    assert.match(await text('modeHint'),/8,192/);
    await set('deepSeekMode','fast');
    await shot('start');
    await set('key','test-placeholder');await click('toggle');
    assert.equal(await e(()=>document.getElementById('key').value),'');
    await setWidth(390,900);
    assert(await fits());assert(await visible('base'));assert(!await visible('costMode'));
    await shot('custom');
    await set('key','test-placeholder');await set('base','http://127.0.0.1:1234/v1');
    assert.equal(await e(()=>document.getElementById('key').value),'');
    await set('provider','ollama');assert.equal(await visible('key'),false);
    await set('provider','deepseek');
    mode='deny';await set('key','test-placeholder');await click('remember');await click('connect');await idle();
    assert.match(await text('message'),/密钥/);
    assert.equal(saved,null);assert.equal(pairs,0);assert.equal(await visible('ready'),false);
    mode='ok';await click('connect');
    await until(()=>visible('retry'),'显示重新连接入口');
    assert.match(await text('ok'),/读取到 1 个模型/);
    assert.equal(await e(()=>document.getElementById('key').value),'');
    assert(await fits());
    assert.equal(await e(()=>document.querySelector('#pairCode, #manual, #copy')), null);
    assert.match(await text('paired'), /允许外部交互.*自动重试/);
    assert(await visible('meter'));
    await until(async()=>/尚无缓存明细/.test(await text('meterBreakdown')),'没有统计时不虚报');
    const core=await require(path.resolve(process.argv[2]||'.','scripts/model.cjs')).loadCore();
    const ctx=core.makeAnalysisContext(core.parseJlcNetlist(await fs.readFile('tests/fixtures/host-netlist.json','utf8')),'component','C6');
    const body={context:ctx,question:'这颗电容有什么用？',model};
    const page=new URL(source.address);
    const setup=async(route,payload)=>fetch(page.origin+'/'+route,{method:'POST',
      headers:{Origin:page.origin,Authorization:'Bearer '+page.hash.slice(1),'Content-Type':'application/json'},
      body:JSON.stringify(payload)}).then(r=>r.json());
    const {session}=await setup('info',{});
    const viewer=await setup('viewer',{pair:session.pair});
    for(let i=0;i<2;i++){
      const reply=await fetch(new URL(viewer.url).origin+'/analyze',{method:'POST',
        headers:{Authorization:'Bearer '+session.pair,'Content-Type':'application/json'},body:JSON.stringify(body)});
      assert.equal(reply.status,200);await reply.json();
    }
    await click('refreshUsage');
    await until(async()=>/16\.6%/.test(await text('meterHit')),'只按输入计算命中率');
    assert.equal(await text('meterIn'),'13,071');assert.equal(await text('meterOut'),'768');
    assert.match(await text('meterCounts'),/助手复用 1 次/);
    assert(await fits());await shot('meter');
    assert(!await e(secret=>document.body.innerText.includes(secret),session.pair));
    await click('retry');await idle();assert.match(await text('paired'),/EDA 已连接/);
    await click('change');await idle();assert(await visible('restore'));
    await click('restore');await idle();
    await until(()=>visible('retry'),'恢复时 EDA 尚未就绪');
    await until(async()=>/EDA 已连接/.test(await text('paired')),'EDA 就绪后自动重试',22000);
    assert.equal(await visible('retry'),false);
    await click('clear');await idle();assert.equal(saved,null);
    await click('change');await idle();assert.equal(await visible('restore'),false);
    await click('toggle');await set('base','http://127.0.0.1:1234/v1');await click('connect');await idle();
    await until(async()=>/EDA 已连接/.test(await text('paired')),'自建接口连接');assert(await fits());
    assert(!await visible('meter'));assert.equal(posts,1);
    assert.equal(requests,4);assert.equal(pairs,5);
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(url=>!url.startsWith('http://127.0.0.1:')),[]);
    console.log('已检查 19 个入口、390 px、自定义接口、密钥切换清空、失败重试、自动连接、恢复与清除。模拟列表 4 次，2 次点读只用 1 次模拟生成，输入命中率 16.6%。');
  }finally{await b.close();await source.close();}
}
main().catch(e=>{console.error(String(e.stack).replace(/#[a-f0-9]{48}/g,'#hidden').slice(0,500));process.exitCode=1;});
