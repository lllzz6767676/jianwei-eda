'use strict';
// Run the packaged DOM in Edge and forward its exact request arguments to
// sys_ClientUrl in a new, empty EDA CLI session. The CLI has no DOM or URL.
// Only generated test credentials and a public fixture go to 127.0.0.1.
const assert=require('node:assert/strict');
const http=require('node:http');
const {randomUUID}=require('node:crypto');
const path=require('node:path');
const fs=require('node:fs/promises');
const {promisify}=require('node:util');
const exec=promisify(require('node:child_process').execFile);
const {readCircuit,loadCore}=require('./model.cjs');
const JSZip=require('jszip');
const {pathToFileURL}=require('node:url');
const {startBrowser,until}=require('./browser-test.cjs');
const root=path.resolve(__dirname,'..');
const exe=process.argv[2]||'lceda-pro.exe';
async function cli(...args){
  const options={windowsHide:true,timeout:95000,maxBuffer:3*1024*1024,cwd:root};
  const {stdout}=await exec(exe,args,options).catch(e=>({stdout:e.stdout}));
  if(!stdout?.trimStart().startsWith('{'))throw Error('EDA CLI 无法执行 '+args[0]);
  const {ok,value,error}=JSON.parse(stdout);
  if(!ok)throw Error('EDA CLI '+args[0]+' '+String(error?.message||'failed').slice(0,170));
  return value;
}
async function main(){
  const version=require('../extension.json').version;
  const artifact=process.argv[3]||'build/dist/marketplace/schematic-reader_v'+version+'.eext';
  const [core,index,archive]=await Promise.all([loadCore(),readCircuit(),
    fs.readFile(artifact).then(bytes=>JSZip.loadAsync(bytes,{checkCRC32:true}))]);
  const view={mode:'both',card:core.lookupCard(index,'component:C7'),analysis:{
    selected:core.makeAnalysisContext(index,'component',index.componentFor('','C7').id),board:core.makeAnalysisContext(index,'board'),
  }};
  const canary='fixture-'+randomUUID(), calls=[];
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Private-Network','true');
    res.setHeader('Access-Control-Allow-Headers','accept,authorization,content-type');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    if(req.method==='OPTIONS'){res.writeHead(204);return res.end();}
    if(req.headers.authorization!=='Bearer '+canary){res.writeHead(401);return res.end();}
    let body='';for await(const chunk of req)body+=chunk;
    const list=req.method==='GET'&&req.url==='/v1/models';
    const chat=req.method==='POST'&&req.url==='/v1/chat/completions';
    if(!list&&!chat){res.writeHead(404);return res.end();}
    calls.push({method:req.method,body:!!body,mentionsPart:body.includes('C7'),leaked:(body+req.url).includes(canary)});
    res.setHeader('Content-Type','application/json');
    const content=JSON.stringify({answer:body.includes('整张原理图')
      ?'整图回放中，主控的电源连接到 3V3，多颗旁路电容连接到 GND。'
      :'C7 在供电与地之间，给电源提供短时电流。',citations:['N1','N2']});
    res.end(JSON.stringify(list?{data:[{id:'test-chat'},{id:'test-embedding'}]}:{
      model:'test-chat',choices:[{finish_reason:'stop',message:{content}}]}));
  });
  const dir=await fs.mkdtemp(path.join(root,'build/host/connection-'));
  const before=await cli('session','list');
  let id;
  try{
    await new Promise((r,j)=>server.once('error',j).listen(0,'127.0.0.1',r));
    const endpoint='http://127.0.0.1:'+server.address().port+'/v1';
    const session=await cli('open','--headless','true');
    assert(session.sessionId&&!before.some(s=>s.sessionId===session.sessionId));
    id=session.sessionId;
    const current=(await cli('session','list')).find(s=>s.sessionId===id);
    assert(current?.origin==='cli'&&current.headless&&!current.path);
    for(const file of ['index.html','panel.js','theme.css','panel.css','assembly.css','questions.css']){
      const source=await archive.file('iframe/'+file).async('string');
      await fs.writeFile(path.join(dir,file),file==='index.html'?source.replaceAll('"/iframe/','"./'):source);
    }
    const {cdp,evaluate,errors,close}=await startBrowser();
    try{
      await cdp('Network.enable');
      await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      await cdp('Page.enable');
      await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+function(){
        window.eda={
          sys_MessageBus:{subscribe:(_,cb)=>{window.renderView=cb;return {cancel(){}};},publish:()=>{}},
          sys_Storage:{getExtensionUserConfig:()=>undefined,setExtensionUserConfig:async()=>false},
          sys_ClientUrl:{request:(url,method,body,options)=>new Promise(resolve=>{
            window.pending={url,method,body,options};
            window.deliver=r=>{
              window.pending=null;
              resolve(Response.json(r.data,{status:r.status}));
            };
          })},
        };
      }.toString()+')()'});
      await cdp('Page.navigate',{url:pathToFileURL(path.join(dir,'index.html')).href});
      await until(()=>evaluate(()=>!!window.renderView),'open EEXT panel');
      await evaluate((v,url,key)=>{
        window.renderView(v);
        document.querySelector('#jw-ai-open').click();
        const set=(name,value,event)=>{
          const el=document.querySelector('[name="'+name+'"]');
          el.value=value;el.dispatchEvent(new Event(event,{bubbles:true}));
        };
        set('apiProvider','custom','change');set('apiBase',url,'input');set('apiSecret',key,'input');
        document.querySelector('[name=apiConnect]').click();
      },view,endpoint,canary);
      async function forward(method,suffix){
        const req=await until(()=>evaluate(()=>window.pending),'await '+method);
        // Refuse any other endpoint or any input other than this test account.
        assert(req.url===endpoint+suffix && req.method===method);
        assert(req.options.headers.Authorization==='Bearer '+canary);
        const code=path.join(dir,method+'.js');
        const lines=[
          'if(await eda.dmt_Project.getCurrentProjectInfo())throw Error("Expected an empty session.");',
          'const q='+JSON.stringify(req)+';',
          'const response=await eda.sys_ClientUrl.request(q.url,q.method,q.body,q.options);',
          'return {version:eda.sys_Environment.getEditorCurrentVersion(),status:response.status,data:await response.json()};'
        ];
        await fs.writeFile(code,lines.join('\n'));
        const result=await cli('invoke','--session',id,'--code-file',code,'--timeout','13000');
        assert.equal(result.status,200);
        await evaluate(data=>window.deliver(data),result);
        return result.version;
      }
      const version=await forward('GET','/models');
      await until(()=>evaluate(()=>document.querySelector('.ask-connection')?.dataset.state==='ok'),'list parsed');
      assert.equal(calls.length,1);
      assert.deepEqual(await evaluate(()=>Array.from(document.querySelector('[name=primary]').options,o=>o.value)),['test-chat']);
      await evaluate(()=>{
        const form=document.querySelector('#ask form');
        form.elements.scope.value='board';
        form.elements.scope.dispatchEvent(new Event('change'));
        form.requestSubmit();
      });
      await forward('POST','/chat/completions');
      await until(()=>evaluate(()=>document.body.innerText.includes('整图回放中')&&
        document.querySelector('.board-answer article p')?.getBoundingClientRect().height>0),'visible board reply');
      assert.equal(calls.length,2);
      assert(await evaluate(()=>!document.querySelector('#selection').innerText.includes('整图回放中')));
      await evaluate(()=>document.querySelector('.ask-selected').click());
      await forward('POST','/chat/completions');
      await until(()=>evaluate(()=>document.querySelector('.ask-answer').textContent.includes('给电源提供短时电流')),'direct reply');
      await evaluate(()=>document.querySelector('.reader-show-answer').click());
      assert(await evaluate(()=>document.body.innerText.includes('给电源提供短时电流')&&
        !document.body.innerText.includes('整图回放中')));
      assert.deepEqual(errors,[]);
      assert(await evaluate(key=>!document.body.innerHTML.includes(key),canary));
      console.log('EEXT 面板与 EDA '+version+' SDK 回环测试通过',JSON.stringify(calls));
    }finally{await close();}
    assert.deepEqual(calls,[{method:'GET',body:false,mentionsPart:false,leaked:false},
      {method:'POST',body:true,mentionsPart:true,leaked:false},{method:'POST',body:true,mentionsPart:true,leaked:false}]);

  } finally {
    server.close();
    server.closeAllConnections();
    if(id) {
      const s=(await cli('session','list')).find(s=>s.sessionId===id);
      if(s?.origin==='cli'&&s.headless&&!s.path)await cli('session','close','--session',id,'--destroy');
      const live=new Set((await cli('session','list')).filter(x=>x.status==='alive').map(x=>x.sessionId));
      assert(!live.has(id)&&before.every(x=>x.status!=='alive'||live.has(x.sessionId)));
    }
  }
}
main().catch(e=>{console.error(String(e.message).replace(/fixture-[0-9a-f-]+/gi,'<test>').slice(0,250));process.exitCode=1;});
