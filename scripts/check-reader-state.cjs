const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {startBrowser,until}=require('./browser-test.cjs');
const version=require('../extension.json').version;
async function main(){
  const b=await startBrowser();
  try{
    const file=path.resolve('build/dist/v'+version+'/jianwei-assembly-demo.html');
    await b.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:700,mobile:false,deviceScaleFactor:1});
    await b.cdp('Page.navigate',{url:pathToFileURL(file).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog[open] form')),'分析窗口');
    const initial=await b.evaluate(()=>{
      const form=document.querySelector('dialog[open] form');
      const f=window.f=form.elements;
      window.calls=[];
      window.fetch=async(url,init)=>{
        if(new URL(url).pathname==='/models'){
          const item=id=>({id,label:id,service:'回放',local:true});
          switch(window.stage){
            case 'offline':throw new TypeError('network failure');
            case 'auth':return Response.json({error:'unauthorized'},{status:401});
            case 'empty':return Response.json({models:[]});
            case 'changed':return Response.json({models:[item('replacement')],defaultModel:'replacement'});
            case 'broken':return new Response('???');
            case 'later':return new Promise(resolve=>window.finishList=()=>resolve(Response.json({models:[item('stale')]})));
            default:return Response.json({models:[item('real-choice'),item('real-choice'),item('other')],defaultModel:'real-choice'});
          }
        }
        const {context,model}=JSON.parse(init.body);
        window.calls.push({target:context.target,model});
        return new Promise(resolve=>window.finishAsk=fail=>resolve(fail?
          Response.json({error:'模型请求失败，账户没有权限。'},{status:502}):
          Response.json({model,answer:'当前元件的模型回答，仅显示在详细复核。',citations:['N1'],groundStatus:'linked'})));
      };
      window.state=()=>({ids:[...f.primary.options].map(o=>o.value).filter(Boolean),blocked:f.primary.disabled&&f.second.disabled&&form.querySelector('[type=submit]').disabled,
        status:form.querySelector('.ask-connection').innerText,loading:f.load.disabled,started:window.calls.length});
      window.startRead=stage=>{
        window.stage=stage;
        form.dispatchEvent(new CustomEvent('jianwei-session', {detail:'test-'+stage}));
      };
      return {...state(), asksForCode:!!f.pair, visibleButtons:[...form.querySelectorAll('button')].filter(b=>b.getClientRects().length).map(b=>b.textContent)};
    });
    assert.ok(initial.blocked);assert.deepEqual(initial.ids,[]);
    assert.equal(initial.asksForCode,false);
    assert.deepEqual(initial.visibleButtons,['仅离线点读']);
    const read=async stage=>{
      await b.evaluate(stage=>startRead(stage),stage);
      await until(()=>b.evaluate(()=>!state().loading),'列表读取结束');
      return b.evaluate(()=>state());
    };
    for(const stage of ['offline','auth','empty','broken']){
      const fail=await read(stage);
      assert.ok(fail.blocked);assert.deepEqual(fail.ids,[]);assert.match(fail.status,/读取失败/);
      assert.equal(fail.started,0);
    }
    await b.evaluate(()=>startRead('later'));
    const list=await read('ok');
    await b.evaluate(()=>finishList());
    assert.deepEqual(list.ids,['real-choice','other']);assert.ok(!list.blocked);assert.match(list.status,/已连接，已读取 2/);
    assert.equal(list.started,0);
    assert.deepEqual(await b.evaluate(()=>state().ids),list.ids);
    const failAgain=await read('auth');assert.ok(failAgain.blocked);assert.deepEqual(failAgain.ids,[]);
    await read('success');
    const before=await b.evaluate(()=>{
      const text=document.querySelector('#selection .reading p').innerText;
      f.primary.value='other';f.primary.dispatchEvent(new Event('change'));f.primary.form.requestSubmit();
      return text;
    });
    const badge=()=>b.evaluate(()=>document.querySelector('.reader-indicator')?.innerText);
    await until(async()=>await badge()==='模型思考中','显示思考中');
    assert.equal(await b.evaluate(()=>document.querySelector('#selection .reading p').innerText),before);
    assert.equal(await b.evaluate(()=>window.calls[0].model),'other');
    if(process.argv.includes('--screenshot')){
      await b.evaluate(()=>document.querySelector('#selection .reading').scrollIntoView({block:'center'}));
      const img=await b.cdp('Page.captureScreenshot',{format:'png'});
      await fs.mkdir('build/host',{recursive:true});await fs.writeFile('build/host/reader-thinking.png',Buffer.from(img.data,'base64'));
    }
    await b.evaluate(()=>finishAsk(false));
    await until(async()=>await badge()==='分析完成','完成');
    const next=await b.evaluate(()=>{
      const p=document.querySelector('#object-picker');
      p.value=[...p.options].find(o=>o.value.startsWith('component:')&&o.value!==p.value).value;
      p.dispatchEvent(new Event('change'));
      return document.querySelector('#selection .reading p').textContent;
    });
    await until(()=>b.evaluate(()=>window.calls.length===2),'新选择');
    assert.equal(await badge(),'模型思考中');
    await b.evaluate(()=>finishAsk(true));
    await until(async()=>await badge()==='分析失败','失败提示');
    assert.match(await b.evaluate(()=>document.querySelector('.reader-feedback').innerText),/权限/);
    assert.equal(await b.evaluate(()=>document.querySelector('#selection .reading p').textContent),next);
    const waitCalls=n=>until(()=>b.evaluate(n=>window.calls.length===n,n),'收到第 '+n+' 个请求');
    const finish=fail=>b.evaluate(fail=>finishAsk(fail),fail);
    await b.evaluate(()=>document.querySelector('.reader-retry').click());
    await waitCalls(3);await finish(false);
    await until(async()=>await badge()==='分析完成','重试成功');
    assert.deepEqual(await b.evaluate(()=>window.calls[1]),await b.evaluate(()=>window.calls[2]));
    await b.evaluate(()=>{window.stage='changed';document.querySelector('.review-settings').click();});
    await until(()=>b.evaluate(()=>!state().loading),'更新模型列表');
    assert.deepEqual(await b.evaluate(()=>[f.primary.value,f.second.disabled,f.primary.form.querySelector('[type=submit]').disabled]),['',true,true]);
    assert.match(await b.evaluate(()=>state().status),/上次选择不在/);
    assert.equal(await b.evaluate(()=>window.calls.length),3);
    await read('ok');
    await b.evaluate(()=>{
      f.primary.value='real-choice';f.primary.dispatchEvent(new Event('change'));
      f.second.value='other';f.second.dispatchEvent(new Event('change'));
      f.primary.form.requestSubmit();
    });
    await waitCalls(4);await finish(false);
    await waitCalls(5);await finish(true);
    await until(async()=>await badge()==='部分失败','对照模型失败');
    assert.match(await b.evaluate(()=>document.querySelector('.reader-retry').innerText),/只重试失败/);
    await b.evaluate(()=>document.querySelector('.reader-retry').click());
    await waitCalls(6);await finish(false);
    await until(async()=>await badge()==='分析完成','仅重试失败模型');
    assert.deepEqual(await b.evaluate(()=>window.calls.slice(3).map(c=>c.model)),['real-choice','other','other']);
    assert.equal(await b.evaluate(()=>document.querySelectorAll('.ask-answer article').length),2);
    await b.evaluate(()=>{
      const p=document.querySelector('#object-picker');
      p.value=[...p.options].find(o=>o.value.startsWith('component:')&&o.value!==p.value).value;
      p.dispatchEvent(new Event('change'));
    });
    await waitCalls(7);await finish(true);
    await waitCalls(8);await finish(false);
    await until(async()=>await badge()==='部分失败','主模型失败');
    await b.evaluate(()=>document.querySelector('.reader-retry').click());
    await waitCalls(9);await finish(false);
    await until(async()=>await badge()==='分析完成','只补主模型');
    assert.deepEqual(await b.evaluate(()=>window.calls.slice(6).map(c=>c.model)),['real-choice','other','real-choice']);
    await b.evaluate(()=>document.querySelector('.review-settings').click());
    await until(()=>b.evaluate(()=>!state().loading),'重开面板');
    await b.evaluate(()=>{
      f.second.value='';f.second.dispatchEvent(new Event('change'));
      f.scope.value='board';f.scope.dispatchEvent(new Event('change'));
      f.primary.form.requestSubmit();
    });
    await waitCalls(10);
    assert.equal(await badge(),'模型思考中');
    assert.match(await b.evaluate(()=>document.querySelector('.reader-feedback').innerText),/整图分析/);
    await finish(true);
    await until(async()=>await badge()==='分析失败','整图失败立即可见');
    assert.match(await b.evaluate(()=>document.querySelector('.reader-feedback').innerText),/权限/);
    assert.deepEqual(b.errors,[]);
    console.log('通过未连接、配对过期、空列表、格式错误、刷新清空、旧请求迟到、仅选真实返回项、思考中、整图失败可见、双模型分别失败并只重试失败项。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.message.slice(0,500));process.exitCode=1;});
