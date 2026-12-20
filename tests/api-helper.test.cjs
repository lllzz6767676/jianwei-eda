const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {presets,connection,settings,vault}=require('../windows/api/connection.cjs');
const {start}=require('../windows/api/server.cjs');
const {profiles,requestFor}=require('../model/providers.cjs');
const fixture='testing-only-local-credential';

async function client(t,opts={}){
  const startPage=await start({storage:{read:async()=>null},editor:async()=>null,port:0,...opts});
  t.after(()=>startPage.close());
  const url=new URL(startPage.address);
  const headers={Origin:url.origin,Authorization:'Bearer '+url.hash.slice(1),'Content-Type':'application/json'};
  const call=async(route,data={},extra={})=>fetch(url.origin+'/'+route,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(data)});
  const request=async(...args)=>{
    const r=await call(...args);assert.equal(r.status,200);
    const raw=await r.text();assert(!raw.includes(fixture));return JSON.parse(raw);
  };
  return {request,call};
}
test('配置助手覆盖全部平台预设与六种协议，只选当前服务列出的对话模型',async()=>{
  assert.deepEqual(presets.map(p=>p.id).sort(),Object.keys(profiles).sort());
  const formats=new Set();
  for(const p of presets){
    const cfg=settings({provider:p.id,key:fixture,base:'https://custom.example/v1',protocol:'chat'});
    formats.add(cfg.protocol);
    if(p.id!=='custom')assert.equal(cfg.base,p.base);
    let calls=0;
    const {catalog}=connection(cfg,async(url,options)=>{
      calls++;
      assert.equal(options.redirect,'error');assert.equal(options.body,undefined);
      assert(url.startsWith(cfg.base.replace(/\/v2$/,'')+'/'));
      assert(!url.includes(fixture));
      assert.equal(JSON.stringify(options.headers).includes(fixture),!p.local);
      const record=id=>p.protocol==='ollama'?{name:id}:p.protocol==='gemini'?{name:'models/'+id}:{id};
      const models=[record('A'),record('B'),record('B'),record('text-embedding-3'),...(p.local?[]:[record(fixture)]),{...record('off'),disabled:true}];
      return Response.json(p.protocol==='chat'?{data:models}:{models});
    },false);
    const list=await catalog.list();
    assert.equal(calls,1);
    assert.deepEqual(list.models.map(m=>m.id),['A','B'],p.name);
    assert.equal(catalog.resolve('B').model,'B');
    const answer=requestFor(catalog.resolve('B'),'角色','问题');
    assert.equal(JSON.stringify(answer.headers).includes(fixture),!p.local);
    assert.throws(()=>catalog.resolve('stale'),/读取/);
  }
  assert.equal(formats.size,6);
});
test('自定义连接不继承其他账号，远程需 HTTPS，拒绝把密钥和具体接口混进地址',()=>{
  const custom=base=>settings({provider:'custom',protocol:'chat',base});
  for(const base of ['http://remote.example','https://name:pass@host.example','https://server.example/v1/chat/completions',
    'https://server.example/?key=fixture','https://x.example/models','bad address','file:///test']){
    assert.throws(()=>custom(base));
  }
  assert.equal(connection(custom('http://127.0.0.1:1234/v1/')).cfg.key,'');
  assert.throws(()=>settings({provider:'deepseek'}),/密钥|Key/);
  assert.equal(settings({provider:'ollama',key:fixture}).key,'');
});
test('配置接口校验本机来源，读失败不配对，不回显上游内容或保存失败的密钥',async t=>{
  let calls=0,saved=0,response;
  const {request,call}=await client(t,{storage:{save:async()=>saved++,read:async()=>null},transport:async()=>{
    calls++;return response;
  }});
  const input={provider:'deepseek',key:fixture,remember:true};
  assert.equal((await call('connect',input,{Origin:'https://example.org'})).status,403);
  assert.equal((await call('connect',input,{Authorization:'Bearer wrong'})).status,403);
  assert.equal(calls,0);
  for(const [value,pattern] of [[new Response(fixture,{status:401}),/权限/],[Response.json({data:[]}),/对话模型/],
    [new Response('bad'),/读取模型失败/],[new Response('',{status:429}),/限流/]]){
    response=value;
    assert.match((await request('connect',input)).error,pattern);
    assert.equal((await request('info')).session,null);
  }
  assert.equal(saved,0);
});
test('配置后 EDA 与浏览器共用当次列表，换平台前断开旧服务，恢复仅限原地址',async t=>{
  let last,requests=0,paired='';
  const {request}=await client(t,{storage:{read:async()=>last,save:async data=>last=data,clear:async()=>last=null},
    editor:async()=>'fixture',pair:async(e,secret)=>{paired=secret;return true;},transport:async(url,options)=>{
      assert.equal(url,'https://api.deepseek.com/models');assert.equal(options.body,undefined);requests++;
      return Response.json({data:[{id:'deepseek-flash'},{id:'other'}]});
    }});
  const first=await request('connect',{provider:'deepseek',key:fixture,remember:true});
  assert.equal(requests,1);
  assert.deepEqual(first.session.models,['DeepSeek V4.1 Flash']);
  const pair=first.session.pair;
  assert.equal((await request('pair',{pair})).paired,true);
  assert.equal(paired,pair);
  const entry=new URL((await request('viewer',{pair})).url);
  assert(!entry.href.includes(fixture));
  const models=await fetch(entry.origin+'/models',{method:'POST',headers:{Authorization:'Bearer '+pair}});
  assert.deepEqual((await models.json()).models.map(m=>m.label),first.session.models);
  assert.equal(requests,2);
  assert((await request('disconnect',{pair})).ok);
  assert((await request('restore',{saved:{...first.saved,base:'https://bad.example'}})).error);
  assert.equal(requests,2);
  const next=await request('restore',{saved:first.saved});
  assert.notEqual(next.session.pair,pair);
  assert((await request('pair',{pair})).error);
  await request('forget');assert.equal(last,null);
});
test('已有问答服务占用端口时不冒充配对成功',async t=>{
  const other=http.createServer();await new Promise(ok=>other.listen(0,'127.0.0.1',ok));
  t.after(()=>other.close());
  const {request}=await client(t,{port:other.address().port,transport:async()=>Response.json({data:[{id:'deepseek-flash'}]})});
  const result=await request('connect',{provider:'deepseek',key:fixture});
  assert.match(result.error,/已被占用/);assert.equal(result.session,undefined);
});
test('Windows 账号加密记录可用且可清除', {skip:process.platform!=='win32'},async t=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'jianwei-api-test-'));
  const store=vault(temp);
  t.after(async()=>{await store.clear();await fs.rmdir(temp);});
  assert.equal(await store.read(),null);
  const config=settings({provider:'qwen',key:fixture});
  await store.save(config);
  const buf=await fs.readFile(path.join(temp,'last-api.dpapi'));
  assert(!buf.includes(fixture));
  assert.deepEqual(await store.read(),config);
  await store.clear();assert.equal(await store.read(),null);
});

test('自建 OpenAI 兼容接口从列模型到两次回答，开始前不提交接线',async t=>{
  const calls=[];
  const remote=http.createServer(async(req,res)=>{
    const parts=[];
    for await(const part of req)parts.push(part);
    const body=parts.length?JSON.parse(Buffer.concat(parts).toString()):null;
    calls.push({method:req.method,address:req.url,body,authorized:req.headers.authorization==='Bearer '+fixture});
    res.setHeader('Content-Type','application/json');
    if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'first'},{id:'second'}]}));
    const content=JSON.stringify({answer:'所选网络连接了示例中的器件引脚，复核请对照第一条接线。',citations:['N1']});
    res.end(JSON.stringify({model:body.model,choices:[{message:{content}}]}));
  });
  await new Promise(ok=>remote.listen(0,'127.0.0.1',ok));
  t.after(()=>{remote.closeAllConnections();remote.close();});
  const {request}=await client(t);
  const result=await request('connect',{provider:'custom',protocol:'chat',base:'http://127.0.0.1:'+remote.address().port+'/v1',key:fixture});
  const pair=result.session.pair;
  const origin=new URL((await request('viewer',{pair})).url).origin;
  const post=async(route,body)=>fetch(origin+route,{method:'POST',headers:{Authorization:'Bearer '+pair,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const listed=await (await post('/models',{})).json();
  assert.deepEqual(listed.models.map(m=>m.id),['first','second']);
  assert.deepEqual(calls.map(c=>c.method),['GET','GET']);
  const core=await require('../scripts/model.cjs').loadCore();
  const context=core.makeAnalysisContext(core.parseJlcNetlist(await fs.readFile(path.join(__dirname,'../examples/assembly-options.netlist.json'),'utf8')),'board');
  const question='请解释这张原理图的主要支路。';
  for(const model of ['first','second']){
    const response=await post('/analyze',{model,question,context});
    const answer=await response.json();
    assert.equal(response.status,200,answer.error);assert.equal(answer.model,model);assert.match(answer.answer,/器件引脚/);
    assert(!JSON.stringify(answer).includes(fixture));
  }
  assert.deepEqual(calls.slice(2).map(c=>[c.address,c.body.model]),[['/v1/chat/completions','first'],['/v1/chat/completions','second']]);
  assert(calls.every(c=>c.authorized));
  for(const c of calls.slice(2))assert(JSON.stringify(c.body).includes(question));
});
