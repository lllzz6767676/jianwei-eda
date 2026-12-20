'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {randomUUID} = require('node:crypto');
const {openDirect, profiles} = require('../model/native-adapter.cjs');
const {loadCore,readCircuit} = require('../scripts/model.cjs');

test('直连仅接受本次列表中的对话模型，平台切换不读取命令行的凭据',async()=>{
  const key=randomUUID();
  for (const [provider,[protocol,base]] of Object.entries(profiles)) {
    const url=base||'https://api.example.invalid/v1';
    let count=0;
    const api=openDirect({provider,base:url,key,currentOnly:false},{},async (endpoint,options)=>{
      count++;
      assert.equal(new URL(endpoint).origin,new URL(url).origin);
      assert(!endpoint.includes(key));
      assert(!options.body);
      const auth=options.headers;
      if(protocol==='gemini')assert.equal(auth['x-goog-api-key'],key);
      else if(protocol==='anthropic')assert.equal(auth['x-api-key'],key);
      else assert.equal(auth.Authorization,'Bearer '+key);
      const rows=['live-model','live-model','embed','blocked',key].map(id=>({
        id, name:id, available:id!=='blocked'
      }));
      return Response.json(count===1?{models:rows}:{data:[]});
    },randomUUID);
    await assert.rejects(()=>api.analyze('live-model'),/模型列表/);
    const list=await api.list();
    assert.deepEqual(list.models.map(m=>m.id),['live-model']);
    assert(!JSON.stringify(list).includes(key));
    await assert.rejects(()=>api.analyze('blocked'),/模型列表/);
    assert.equal(count,1);
    await api.list().catch(()=>{});
    await assert.rejects(()=>api.analyze('live-model'),/模型列表/);
    assert.equal(count,2);
  }
});

test('直连经真实回环 HTTP 完成列表、单次点读、已撤销的密钥和异常回答，不发送到外网',async t=>{
  const fake=randomUUID();
  const [core,index]=await Promise.all([loadCore(),readCircuit()]);
  const context=core.makeAnalysisContext(index,'component',index.componentFor('','C7').id);
  const log=[];
  const server=http.createServer(async(req,res)=>{
    let body='';
    for await (const block of req)body+=block;
    const endpoint=req.url;
    log.push({endpoint,method:req.method,auth:req.headers.authorization==='Bearer '+fake,
      refers:body.includes('C7'),hasBody:!!body,leak:(endpoint+body).includes(fake)});
    res.setHeader('Content-Type','application/json');
    if (endpoint==='/v1/models')return res.end(JSON.stringify({data:[{id:'loop-chat'}]}));
    if (log.length===3){res.statusCode=401;return res.end(JSON.stringify({error:fake}));}
    const content=log.length===2?JSON.stringify({answer:'C7 在供电端提供短时电流。',citations:['N1','N2']}):fake;
    res.end(JSON.stringify({model:'loop-chat',choices:[{finish_reason:'stop',message:{content}}]}));
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  t.after(()=>new Promise(r=>server.close(r)));
  const base='http://127.0.0.1:'+server.address().port+'/v1';
  const api=openDirect({provider:'custom',base,key:fake},core,async(url,opts)=>{
    assert.equal(new URL(url).origin,new URL(base).origin);
    return fetch(url,opts);
  },randomUUID);
  await api.list();
  const ask=()=>api.analyze('loop-chat',context,'它的作用是什么？',false);
  const reply=await ask();
  assert.match(reply.answer,/提供短时电流/);
  assert.equal(log.length,2);
  assert.deepEqual(log.map(x=>[x.method,x.endpoint,x.hasBody,x.refers]),
    [['GET','/v1/models',false,false],['POST','/v1/chat/completions',true,true]]);
  for (const failure of [/401|密钥|授权/,/不能记录|不能显示/]) {
    const result=await ask().catch(e=>({error:e.message}));
    assert.match(result.error||'',failure);
    assert(!JSON.stringify(result).includes(fake));
  }
  assert.equal(log.length,4);
  assert(log.every(x=>x.auth&&!x.leak));
});
