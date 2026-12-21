// Runs the packaged EDA iframe in an isolated Edge profile with a simulated
// EDA message bus and deterministic provider responses. No external API keys.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const JSZip = require('jszip');
const { startBrowser, until } = require('./browser-test.cjs');
const { readCircuit, loadCore } = require('./model.cjs');
const version = require('../extension.json').version;

async function main(){
  const artifact=process.argv[2]||'build/dist/schematic-reader_v'+version+'.eext';
  const archive=await JSZip.loadAsync(await fs.readFile(artifact),{checkCRC32:true});
  const sandbox=path.resolve('build/host/direct-api-check');
  await fs.mkdir(sandbox,{recursive:true});
  for(const name of ['index.html','panel.js','theme.css','questions.css','panel.css','assembly.css']){
    const contents=await archive.file('iframe/'+name).async('string');
    await fs.writeFile(path.join(sandbox,name),name==='index.html'?contents.replaceAll('"/iframe/','"./'):contents);
  }
  const html=await archive.file('viewer/project.html').async('string');
  assert.doesNotMatch(html,/apiSecret|jianwei-direct-binding|api\.deepseek\.com|jianwei-bd507936-accounts/);
  const [core,index]=await Promise.all([loadCore(),readCircuit()]);
  const c=index.componentFor('','C7');
  const view={mode:'both',card:core.lookupCard(index,'component:C7'),analysis:{
    selected:core.makeAnalysisContext(index,'component',c.id),board:core.makeAnalysisContext(index,'board'),
  }};
  const {cdp,evaluate:ev,close,errors}=await startBrowser();
  const snap=async file=>{
    if(!process.argv.includes('--screenshots'))return;
    const shot=await cdp('Page.captureScreenshot',{format:'png'});
    await fs.writeFile(path.join(sandbox,file+'.png'),Buffer.from(shot.data,'base64'));
  };
  const select=async (name,value)=>ev((n,v)=>{
    const el=document.querySelector('[name="'+n+'"]');el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}));
  },name,value);
  const waitStatus=async state=>until(()=>ev(s=>document.querySelector('.ask-connection')?.dataset.state===s,state),state,7500);
  const click=async name=>ev(n=>document.querySelector('[name="'+n+'"]').click(),name);
  const paste=async()=>ev(()=>{
    const key=document.querySelector('[name=apiSecret]');key.value=window.testKey;key.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const page=pathToFileURL(path.join(sandbox,'index.html')).href;
  const open=async()=>{
    const id=await ev(()=>window.loadId||'');
    await cdp('Page.navigate',{url:page});
    await until(()=>ev(id=>window.loadId!==id&&typeof window.view==='function',id),'panel ready');
    assert(await ev(()=>!document.querySelector('dialog[open]')&&!calls.length),'本地点读启动时不调用模型');
    await ev(v=>{view(v);document.querySelector('#jw-ai-open').click();},view);
  };
  try{
    await cdp('Network.enable');
    await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:620,deviceScaleFactor:1,mobile:false});
    await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+function(){
      window.loadId=crypto.randomUUID();
      window.calls=[];window.outbox=[];
      window.testKey='only-'+location.pathname.length+'-fixture-11223344'+(sessionStorage.getItem('test-other')?'-second-account':'');
      window.eda={
        sys_Storage:{
          getExtensionUserConfig:k=>JSON.parse(localStorage.getItem(k)||'null')??undefined,
          setExtensionUserConfig:async (k,v)=>{if(window.noStore)return false;localStorage.setItem(k,JSON.stringify(v));return true;},
        },
        sys_MessageBus:{subscribe:(_,cb)=>{window.view=cb;return {cancel(){}};},publish:(t,m)=>outbox.push(m)},
        sys_ClientUrl:{request:async (url,method,body,{headers})=>{
          if(!headers || headers.Authorization!=='Bearer '+testKey || url.includes(testKey) || body?.includes(testKey))
            throw Error('unexpected credentials');
          calls.push({url,method,model:body&&JSON.parse(body).model,hasInput:!!body,
            mentionsTarget:body?.includes('C7'),fast:body&&JSON.parse(body).thinking?.type==='disabled'});
          if(window.stub==='permission')throw Error('测试外部交互权限失效 '+testKey);
          if(window.stub==='401'||typeof window.stub==='number')return Response.json({error:testKey},{status:Number(window.stub)});
          if(window.stub==='empty')return Response.json({data:[]});
          if(window.stub==='slow')await new Promise(r=>window.releaseList=r);
          if(method==='GET'&&url.startsWith('https://test.example/'))return Response.json({data:[{id:'fixture-one'},{id:'fixture-two'}]});
          if(method==='GET')return Response.json({data:[{id:'deepseek-pro'},{id:'deepseek-flash'},{id:'disabled',available:false},
            {id:'foo-embedding'},{id:'deepseek-pro'},{id:testKey},{id:'qwen4-max'},{id:'glm-5.4'},{id:'kimi-k3.1-pro'},
            {id:'Xing4.1-Preview'},{id:'LongCat-2.0'},{id:'deepseek-ai/DeepSeek-V4.1-Flash'},
            {id:'Qwen/Qwen3.8-27B'},{id:'zai-org/GLM-5.3-Flash'},{id:'moonshotai/Kimi-K2.7-Code'}]});
          if(window.limitAfterFirst&&calls.length===3)return Response.json({error:'limit'},{status:429});
          if(window.stub==='late-limit'){
            await new Promise(r=>window.releaseLimit=r);
            return Response.json({error:'limit'},{status:429});
          }
          if(window.stub==='echo')return Response.json({choices:[{message:{content:testKey}}]});
          const answer=window.fixtureAnswer||'C7 接在电源与地之间，为芯片提供短时电流，建议保留。';
          const citations=window.fixtureCitations||['N1','N2'];
          if(window.stub==='long')await new Promise(r=>window.releaseAnswer=r);
          return Response.json({model:JSON.parse(body).model,choices:[{finish_reason:'stop',
            message:{content:JSON.stringify({answer,citations})}}]});
        }},
      };
    }.toString()+')()'});
    await open();
    await snap('first');
    const clip=await ev(()=>{
      const {left,top,width,height}=document.querySelector('dialog.reader-start').getBoundingClientRect();
      return {x:Math.floor(left),y:Math.floor(top),width:Math.ceil(width),height:Math.ceil(height),scale:1.25};
    });
    if(process.argv.includes('--screenshots')){
    const sample=await cdp('Page.captureScreenshot',{format:'png',clip});
    await fs.writeFile(path.join(sandbox,'demo-api.png'),Buffer.from(sample.data,'base64'));
    }
    assert(await ev(()=>!calls.length && document.querySelector('[name=apiSecret]').type==='password' &&
      !document.querySelector('[name=apiRemember]').checked && document.querySelector('#ask form [type=submit]').disabled));
    await paste();await select('apiProvider','custom');
    assert.equal(await ev(()=>document.querySelector('[name=apiSecret]').value.length),0);
    await ev(()=>document.querySelector('[name=apiBase]').value='http://invalid.example/v1');
    await paste();await click('apiConnect');await waitStatus('error');
    assert.equal(await ev(()=>calls.length),0);
    for(const [provider,id,base] of [
      ['qwen','qwen4-max','https://ws-demo.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'],
      ['zhipu','glm-5.4','https://open.bigmodel.cn/api/paas/v4'],
      ['moonshot','kimi-k3.1-pro','https://api.moonshot.cn/v1'],
      ['siliconflow','deepseek-ai/DeepSeek-V4.1-Flash','https://api.siliconflow.cn/v1']
    ]){
      await select('apiProvider',provider);
      assert(await ev(()=>document.querySelector('[name=apiSecret]').value===''));
      if(provider==='qwen')await ev(()=>{
        const el=document.querySelector('[name=apiWorkspace]');el.value='ws-demo';el.dispatchEvent(new Event('input'));
      });
      await paste();await click('apiConnect');await waitStatus('ok');
      const expected=provider==='siliconflow'?require('../model/siliconflow.json').map(m=>m.id):[id];
      assert.deepEqual(await ev(()=>Array.from(document.querySelector('[name=primary]').options,v=>v.value)),expected);
      await ev(()=>document.querySelector('.reader-start form').requestSubmit());
      await until(()=>ev(()=>document.querySelector('.reader-indicator')?.dataset.state==='done'),'current model reply '+provider);
      assert.deepEqual(await ev(()=>calls.map(q=>[q.url.split('?')[0],q.model||null])),[[base+'/models',null],[base+'/chat/completions',id]]);
      await open();
    }
    await select('apiProvider','deepseek');
    for(const failure of ['401','permission','empty']){
      await ev(s=>window.stub=s,failure);
      await paste();await click('apiConnect');await waitStatus('error');
      assert(await ev(()=>!document.body.innerText.includes(testKey)&&document.querySelector('#ask form [type=submit]').disabled));
    }
    await ev(()=>{window.stub='';calls.length=0;});
    await click('apiRemember');await paste();await click('apiConnect');await waitStatus('ok');
    await until(()=>ev(()=>document.querySelector('.native-save-status').textContent.includes('已在本机记住')),'encrypted save');
    assert.deepEqual(await ev(()=>[calls.length,calls[0].url,calls[0].method,calls[0].hasInput,
      document.querySelector('[name=primary]').value,document.querySelector('[name=primary]').options.length,
      document.querySelector('[name=apiSecret]').value.length]),[1,'https://api.deepseek.com/models','GET',false,'deepseek-flash',1,0]);
    await snap('connected');
    await ev(()=>{window.stub='long';document.querySelector('.reader-start form').requestSubmit();});
    await until(()=>ev(()=>!!window.releaseAnswer && document.querySelector('.reader-indicator')?.dataset.state==='thinking'),'thinking');
    const read=()=>ev(()=>[...document.querySelectorAll('#selection .reading:not([hidden]) > p')].map(p=>p.textContent));
    assert.deepEqual(await read(),[view.card.beginner,view.card.engineer]);
    await ev(()=>{window.stub='';releaseAnswer();});
    await until(()=>ev(()=>document.querySelector('.ask-answer').textContent.includes('短时电流')&&calls.length===2),'one reply');
    assert(await ev(()=>calls.slice(1).every(q=>q.method==='POST'&&q.fast&&q.mentionsTarget)
      &&!JSON.stringify([outbox,document.body.innerHTML,localStorage]).includes(testKey)));
    await snap('analysis');
    const aiText='C7 接在电源与地之间，为芯片提供短时电流，建议保留。';
    for(const mode of ['both','engineer','beginner','both']){
      await ev(v=>view(v),{...view,mode});
      assert.deepEqual(await read(),[aiText]);
      assert(await ev(()=>document.querySelector('.reader-indicator').textContent==='AI 讲解'&&
        calls.length===2&&!document.querySelector('.reader-feedback')));
    }
    assert.equal(await ev(text=>document.querySelector('#selection').innerText.split(text).length-1,aiText),1);
    await ev(()=>document.querySelector('#ask .review-settings').click());
    assert.deepEqual(await read(),[view.card.beginner,view.card.engineer]);
    await ev(v=>view(v),{...view,analysis:{...view.analysis,selected:{...view.analysis.selected,target:'C8'}}});
    await new Promise(r=>setTimeout(r,650));
    assert.equal(await ev(()=>calls.length),2);
    await open();
    await waitStatus('ok');
    assert(await ev(()=>calls.length===1&&calls[0].method==='GET'&&document.querySelector('[name=second]').value===''));
    assert(await ev(async()=>{
      const db=await new Promise(r=>{const o=indexedDB.open('jianwei-bd507936-accounts');o.onsuccess=()=>r(o.result);});
      const a=await new Promise(r=>{const q=db.transaction('connections').objectStore('connections').getAll();q.onsuccess=()=>r(q.result);});
      db.close();
      return a.length===1&&a[0].key.extractable===false&&!new TextDecoder().decode(a[0].ciphertext).includes(testKey);
    }));
    // If the storage switch fails the old encrypted record and its settings survive.
    await click('apiChange');
    await ev(()=>{window.noStore=true;window.testKey+='-replacement';});
    await click('apiRemember');await paste();await click('apiConnect');await waitStatus('ok');
    await until(()=>ev(()=>document.querySelector('.native-save-status').textContent.includes('加密保存失败')),'replace denied');
    await open();await waitStatus('ok');
    assert(await ev(()=>calls.length===1 && document.querySelector('[name=second]').value===''));
    await click('apiForget');await until(()=>ev(()=>!JSON.parse(localStorage.getItem('jianwei-direct-binding-v1'))),'forgot');
    assert.deepEqual(await ev(()=>JSON.parse(localStorage.getItem('jianwei-direct-models-v1'))),{});
    await open();
    assert(await ev(()=>calls.length===0 && document.querySelector('#ask form [type=submit]').disabled));
    await select('apiProvider','siliconflow');await paste();
    await ev(()=>{window.stub='slow';});await click('apiConnect');
    await until(()=>ev(()=>!!window.releaseList),'delayed list');
    await click('offline');
    await ev(async()=>{releaseList();await new Promise(r=>setTimeout(r,120));});
    assert(await ev(()=>calls[0].url==='https://api.siliconflow.cn/v1/models?type=text&sub_type=chat' &&
      calls.length===1&&!document.querySelector('dialog.reader-start[open]')&&document.querySelector('#ask form [type=submit]').disabled));
    await open();
    await paste();await click('apiConnect');await waitStatus('ok');
    await ev(()=>{window.stub='echo';document.querySelector('.reader-start form').requestSubmit();});
    await until(()=>ev(()=>document.querySelector('.reader-indicator')?.dataset.state==='failed'),'reject response with key');
    assert.deepEqual(await read(),[view.card.beginner,view.card.engineer]);
    assert(await ev(()=>!document.body.innerText.includes(testKey)&&calls.length===2));
    await open();
    assert(await ev(()=>calls.length===0&&!localStorage.getItem('jianwei-direct-binding-v1')?.includes(testKey)));
    const dual=async()=>{
      await select('apiProvider','custom');
      await ev(()=>{const el=document.querySelector('[name=apiBase]');el.value='https://test.example/v1';el.dispatchEvent(new Event('input'));});
    };
    // No storage permission must leave the live session usable. A revoked
    // provider credential must stop a second model and prevent auto-resubmits.
    await ev(()=>{window.noStore=true;});
    await dual();await click('apiRemember');await paste();await click('apiConnect');await waitStatus('ok');
    await until(()=>ev(()=>document.querySelector('.native-save-status').textContent.includes('加密保存失败')),'save failure');
    await select('second','fixture-two');
    await ev(()=>{window.stub='401';document.querySelector('.reader-start form').requestSubmit();});
    await until(()=>ev(()=>document.querySelector('.reader-indicator')?.dataset.state==='failed'),'revoked key');
    assert(await ev(()=>calls.length===2 && document.querySelector('.ask-connection').textContent.includes('已暂停分析')
      &&document.querySelector('#ask form [type=submit]').disabled));
    await open();
    assert.equal(await ev(()=>calls.length),0);
    const pause=ms=>new Promise(r=>setTimeout(r,ms));
    const observed={};
    // An invalid hidden URL must not block switching to the helper.
    await select('apiProvider','custom');
    await ev(()=>{const el=document.querySelector('[name=apiBase]');el.value='unfinished';el.dispatchEvent(new Event('input'));});
    await click('apiHelper');
    observed.helperFormValid=await ev(()=>document.querySelector('#ask form').checkValidity());
    await open();
    // A session-only dual model choice on the same platform is temporary.
    await dual();await paste();await click('apiConnect');await waitStatus('ok');
    await select('second','fixture-two');
    await ev(()=>document.querySelector('.reader-start form').requestSubmit());
    await until(()=>ev(()=>calls.length===3 && document.querySelector('.reader-indicator')?.dataset.state==='done'),'two temporary replies');
    await open();
    // Test what a user can actually see, not just the text inside closed disclosures.
    const overview='整图回放：主控由 3V3 供电，旁路电容接在 3V3 和 GND 之间。';
    const startBoard=async(compare=false)=>{
      await dual();await paste();await click('apiConnect');await waitStatus('ok');
      if(compare)await select('second','fixture-two');
      await select('scope','board');
      await ev(text=>{window.fixtureAnswer=text;document.querySelector('.reader-start form').requestSubmit();},overview);
    };
    await startBoard();
    await until(()=>ev(text=>document.querySelector('.board-result').textContent.includes(text),overview),'board received');
    await snap('board');
    const screen=await ev(text=>{
      const report=document.querySelector('.board-review');
      const p=report.querySelector('.board-answer article p');
      const box=p?.getBoundingClientRect();
      return {outer:report.open,inner:report.querySelector('.board-answer')?.open,
        visible:document.body.innerText.includes(text)&&box?.height>0&&box.top<innerHeight,
        state:document.querySelector('#selection .reader-indicator')?.textContent,
        card:document.querySelector('#selection').innerText.includes(text),calls:calls.length};
    },overview);
    console.log('整图初次显示',screen);
    assert(screen.visible && !screen.card && screen.calls===2,'整图收到回答后应直接显示正文，不能冒充所选元件分析或多发请求');
    assert.equal(screen.state,'本机讲解');
    await ev(v=>view({...v,mode:'engineer'}),view);
    assert(await ev(text=>document.body.innerText.includes(text)&&calls.length===2,overview));
    await ev(()=>{window.fixtureAnswer='';document.querySelector('.ask-selected').click();});
    await until(()=>ev(()=>document.querySelector('.reader-indicator').dataset.state==='done'),'separate C7 answer');
    await ev(()=>document.querySelector('.reader-show-answer').click());
    assert(await ev(text=>document.querySelector('#selection').innerText.includes('短时电流')&&
      !document.body.innerText.includes(text)&&calls.length===3,overview));
    // With nothing selected there is no component badge to carry the answer.
    const board=view.analysis.board;
    const pages=[1,2].map(n=>({...board,target:'整图分段 '+n+'/2'}));
    const empty={mode:'both',hint:'请点选元件',analysis:{board,pages}};
    await open();await ev(v=>view(v),empty);
    await startBoard(true);
    await until(()=>ev(()=>document.querySelectorAll('.board-answer').length===4),'two models on two segments');
    assert(await ev(text=>document.body.innerText.includes(text)&&!document.querySelector('.reading')&&
      document.querySelectorAll('.board-answer[open]').length===1&&calls.length===5,overview));
    await ev(()=>document.querySelector('.board-answer summary').click());
    await ev(v=>view(v),empty);
    assert(await ev(()=>!document.querySelector('.board-answer[open]')&&calls.length===5));
    // A diagram change must invalidate the old DOM. Returning to the first
    // circuit may use its exact cached data but must still reveal the answer.
    await ev(v=>{window.fixtureAnswer='第二张图的供电支路连接到主控电源脚。';view(v);},{mode:'both',analysis:{board}});
    await until(()=>ev(()=>document.body.innerText.includes('第二张图')&&calls.length===7),'new board visible');
    assert(await ev(text=>!document.body.innerText.includes(text),overview));
    await ev(v=>view(v),empty);
    await until(()=>ev(text=>document.body.innerText.includes(text)&&!document.body.innerText.includes('第二张图')&&
      document.querySelector('.board-review').dataset.state==='cache'&&calls.length===7,overview),'board cache visible');
    await open();
    await ev(v=>{window.limitAfterFirst=true;view(v);},empty);
    await startBoard(true);
    await until(()=>ev(()=>document.querySelector('.board-review').dataset.state==='partial'),'partial board response');
    assert(await ev(text=>document.body.innerText.includes(text)&&document.body.innerText.includes('429')&&
      document.body.innerText.includes('1/4')&&calls.length===3,overview));
    await snap('board-partial');
    await open();
    // A newly saved credential must not inherit a previous credential's
    // second model or board scope, even if closed before pressing Start.
    await ev(()=>{window.testKey+='-second-account';});
    await dual();await click('apiRemember');await paste();await click('apiConnect');await waitStatus('ok');
    await until(()=>ev(()=>document.querySelector('.native-save-status').textContent.includes('已在本机记住')),'replacement save');
    await ev(()=>sessionStorage.setItem('test-other','1'));
    await open();
    await waitStatus('ok');
    observed.newAccountSecond=await ev(()=>document.querySelector('[name=second]').value);
    await click('apiForget');await until(()=>ev(()=>!JSON.parse(localStorage.getItem('jianwei-direct-binding-v1'))),'clear replacement');
    await ev(()=>sessionStorage.removeItem('test-other'));
    await open();
    // A 429 belongs to the active connection even if the user moved on
    // while it was in flight. No further paid jobs until an explicit refresh.
    await dual();await paste();await click('apiConnect');await waitStatus('ok');
    await ev(()=>{window.stub='late-limit';document.querySelector('.reader-start form').requestSubmit();});
    await until(()=>ev(()=>!!window.releaseLimit),'pending limit');
    const next=index.componentFor('','C8');
    await ev(v=>view(v),{...view,card:core.lookupCard(index,'component:C8'),
      analysis:{...view.analysis,selected:core.makeAnalysisContext(index,'component',next.id)}});
    await pause(480);
    await ev(()=>{window.stub='';releaseLimit();});
    await until(()=>ev(()=>calls.length>2||document.querySelector('.ask-connection').textContent.includes('429')),'429 delivered');
    await pause(130);
    observed.postCountAfterLimit=await ev(()=>calls.filter(c=>c.method==='POST').length);
    observed.limitPaused=await ev(()=>document.querySelector('.ask-connection').textContent.includes('已暂停分析')
      &&document.querySelector('#ask form [type=submit]').disabled && document.querySelector('.reader-indicator')?.dataset.state==='failed');
    console.log('跨连接及延迟响应检查',JSON.stringify(observed));
    assert.deepEqual(observed,{helperFormValid:true,newAccountSecond:'',postCountAfterLimit:1,limitPaused:true});
    // A paused account is recoverable, but selecting another part, opening
    // settings and refreshing the list must not authorize another generation.
    await ev(v=>view(v),view);
    await pause(440);
    assert.equal(await ev(()=>calls.length),2);
    await ev(()=>document.querySelector('.reader-reconnect').click());
    await click('load');await waitStatus('ok');
    assert.deepEqual(await ev(()=>calls.map(c=>c.method)),['GET','POST','GET']);
    await ev(()=>document.querySelector('.reader-start form').requestSubmit());
    await until(()=>ev(()=>document.querySelector('.reader-indicator')?.dataset.state==='done'),'manual recovery');
    assert.equal(await ev(()=>calls.length),4);
    // Delay an otherwise valid C7 reply. A switch to a network must invalidate
    // it, even if a mode change arrives while the next answer is still pending.
    await open();await dual();await paste();await click('apiConnect');await waitStatus('ok');
    await ev(v=>{view(v);window.stub='long';document.querySelector('.reader-start form').requestSubmit();},{...view,mode:'beginner'});
    await until(()=>ev(()=>!!window.releaseAnswer),'pending C7');
    assert.deepEqual(await read(),[view.card.beginner]);
    const wire={mode:'engineer',card:core.lookupCard(index,'net:3V3'),
      analysis:{...view.analysis,selected:core.makeAnalysisContext(index,'net','3V3')}};
    const rail='3V3 是当前选择的供电网络，核对连接到该网络的电源引脚。';
    await ev((v,text)=>{
      view(v);window.fixtureAnswer=text;window.fixtureCitations=['N1'];
      const first=releaseAnswer;window.releaseAnswer=undefined;first();
    },wire,rail);
    await until(()=>ev(()=>!!window.releaseAnswer&&calls.length===3),'pending network');
    assert.deepEqual(await read(),[wire.card.engineer]);
    assert(!await ev(text=>document.querySelector('#selection').innerText.includes(text),aiText));
    await ev(v=>{view(v);window.stub='';releaseAnswer();},{...wire,mode:'beginner'});
    await until(()=>ev(()=>document.querySelector('.reader-indicator')?.dataset.state==='done'),'network reply');
    assert.deepEqual(await read(),[rail]);
    await ev(v=>view(v),wire);
    assert.deepEqual(await read(),[rail]);
    const emptySelection={mode:'engineer',analysis:{board:view.analysis.board},hint:'点选元件'};
    await ev((none,v)=>{view(none);view(v);},emptySelection,wire);
    await until(()=>ev(()=>document.querySelector('.reader-indicator')?.dataset.state==='cache'),'reuse checked answer');
    assert.deepEqual(await read(),[rail]);
    assert.equal(await ev(()=>calls.length),3);
    await ev(v=>{window.fixtureCitations=['N999'];view(v);},{...view,mode:'engineer'});
    await until(()=>ev(()=>document.querySelector('.reader-indicator')?.dataset.state==='review'),'reject wrong citations');
    assert.deepEqual(await read(),[view.card.engineer]);
    assert(!await ev(text=>document.querySelector('#selection').innerText.includes(text),rail));
    console.log('入门、工程师、双版、切换网络、延迟响应、缓存及错误引用均只显示当前对象的一份讲解。');
    for(const code of [402,403]){
      await open();
      await ev(v=>view({...v,analysis:{...v.analysis,pages:[v.analysis.board,v.analysis.board]}}),view);
      await dual();await paste();await click('apiConnect');await waitStatus('ok');
      await select('second','fixture-two');await select('scope','board');
      await ev(n=>{window.stub=n;document.querySelector('.reader-start form').requestSubmit();},code);
      await until(()=>ev(n=>document.querySelector('.ask-connection').textContent.includes('HTTP '+n),code),'billing or scope rejection');
      await pause(180);
      assert.equal(await ev(()=>calls.length),2);
    }
    assert.deepEqual(errors,[]);
    console.log('通过扩展面板直连回归。无真实 API 消费，已检查自动连接、鉴权失败、模型筛选、单次与双模型、撤销、密钥清除和导出隔离。');
  } catch(e) {
    console.error(await ev(()=>JSON.stringify([document.querySelector('.ask-connection')?.textContent,document.querySelector('.native-save-status')?.textContent,document.querySelector('.reader-indicator')?.textContent,document.querySelector('#ask form [type=submit]')?.disabled,window.calls?.length])).catch(()=>null),errors.length,e.stack?.split('\n').find(l=>l.includes('check-direct-browser.cjs')));
    throw e;
  } finally {await close();}
}
main().catch(e=>{console.error(e.message.slice(0,280));process.exitCode=1;});
