// Exercise the packaged assistant over loopback. No stored credentials or remote provider.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(process.argv[2]||'.');
const {start}=require(path.join(root,'windows/api/server.cjs'));
const {loadCore}=require(path.join(root,'scripts/model.cjs'));

async function main(){
  const cycles=Number(process.argv[3]||60);
  assert(Number.isSafeInteger(cycles)&&cycles>=2&&cycles<=1000);
  const model='deepseek-flash';
  const answer='C6 的两端接到电源与地，负载电流突变时能帮助稳定电压。';
  const core=await loadCore();
  const input=fs.readFileSync(path.resolve(__dirname,'../tests/fixtures/host-netlist.json'),'utf8');
  const context=core.makeAnalysisContext(core.parseJlcNetlist(input),'component','C6');
  let calls=0,lists=0,previous;
  const app=await start({port:0,storage:{read:async()=>null},transport:async(url,opts)=>{
    if(url.endsWith('/models')){
      lists++;
      return Response.json({data:[{id:model}]});
    }
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    calls++;
    const body=JSON.parse(opts.body);
    assert.equal(body.model,model);
    assert.equal(body.thinking.type,calls%2?'disabled':'enabled');
    return Response.json({model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer,citations:['N1','N2']})}}],
      usage:{prompt_cache_hit_tokens:0,prompt_cache_miss_tokens:100,completion_tokens:12}});
  }});
  try{
    const setup=new URL(app.address);
    async function post(origin,route,token,data){
      assert.equal(new URL(origin).hostname,'127.0.0.1');
      const r=await fetch(origin+'/'+route,{method:'POST',signal:AbortSignal.timeout(8000),
        headers:{Origin:origin===setup.origin?origin:'null',Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(data)});
      const reply=await r.json();
      assert.equal(r.status,200);
      return reply;
    }
    const control=(route,data)=>post(setup.origin,route,setup.hash.slice(1),data);
    for(let i=1;i<=cycles;i++){
      const {session}=await control('connect',{provider:'deepseek',key:'test-placeholder',deepSeekMode:i%2?'fast':'deep'});
      assert(session?.pair&&session.pair!==previous,'重连没有产生独立配对码');
      const {pair}=session;
      if(previous)assert((await control('usage',{pair:previous})).error,'旧配对码未失效');
      const endpoint=new URL((await control('viewer',{pair})).url).origin;
      const ask=()=>post(endpoint,'analyze',pair,{model,context,question:'这颗电容有什么用？'});
      assert.equal((await control('usage',{pair})).stats.requests,0);
      assert.equal((await ask()).answer,answer);
      const repeated=await ask();
      assert.equal(repeated.answer,answer);
      assert.equal(repeated.localReuse,true);
      const {stats}=await control('usage',{pair});
      assert.deepEqual([stats.requests,stats.reused,stats.output],[1,1,12]);
      assert.equal(calls,i);
      assert.equal(lists,i);
      assert((await control('disconnect',{pair})).ok);
      previous=pair;
    }
    console.log(JSON.stringify({cycles,questions:cycles*2,simulatedProviderCalls:calls,localReuse:cycles,modelLists:lists}));
  }finally{await app.close();}
}
main().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1;});
