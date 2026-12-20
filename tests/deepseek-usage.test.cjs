const test=require('node:test');
const assert=require('node:assert/strict');
const {config,requestFor}=require('../model/providers.cjs');
const {official,session,counters}=require('../model/deepseek.cjs');
const {analyze,readCircuit,loadCore}=require('../scripts/model.cjs');
const {settings,connection}=require('../windows/api/connection.cjs');
const {start}=require('../windows/api/server.cjs');

const key='mock-credential-never-send';
const cfg=config({provider:'deepseek',model:'deepseek-flash'},{DEEPSEEK_API_KEY:key});
const basic={answer:'C6 跨接在供电线与地之间，帮助稳定电源电压。',citations:['N1','N2']};
const usage={prompt_cache_hit_tokens:2176,prompt_cache_miss_tokens:10895,prompt_tokens:13071,
  completion_tokens:30646,completion_tokens_details:{reasoning_tokens:21300}};
const response=(value=basic,counts,finish='stop')=>Response.json({model:cfg.model,usage:counts,
  choices:[{message:{content:typeof value==='string'?value:JSON.stringify(value),reasoning_content:'hidden-test-field'},finish_reason:finish}]});
async function context(ref='C6'){
  const api=await loadCore();
  return api.makeAnalysisContext(await readCircuit(),'component',ref);
}

test('官方直连才设置思考和生成上限，其他 OpenAI 兼容端点不注入',()=>{
  for(const base of ['https://api.deepseek.com','https://api.deepseek.com/v1/']){
    const s=settings({provider:'custom',protocol:'chat',base,key,deepSeekMode:'deep'});
    const {cfg:c}=connection(s);
    assert(official(c));
    const {body}=requestFor(c,'JSON','问题');
    assert.equal(body.max_tokens,8192);assert.equal(body.thinking.type,'enabled');
  }
  for(const base of ['https://api.deepseek.com.proxy.example','https://example.org/v1','http://localhost:8080','https://api.deepseek.com/proxy']){
    const {body}=requestFor({...cfg,base},'JSON','问题');
    assert.equal(body.thinking,undefined);
    assert.equal(body.max_tokens,undefined);
  }
  const sf=requestFor({...cfg,base:'https://api.siliconflow.cn/v1',profile:'siliconflow'},'JSON','问题').body;
  assert.equal(sf.enable_thinking,false);assert.equal(sf.max_tokens,4096);
  assert.throws(()=>settings({provider:'deepseek',key,deepSeekMode:'unlimited'}),/模式/);
  assert.equal(settings({provider:'deepseek',key}).deepSeekMode,'fast');
});

test('相同元件追问复用手册前缀，每次支路核对仍有独立编号和真实接线',async()=>{
  const ctx=await context('R14'),core=await loadCore(),messages=[],ids=[];
  const docs=[{ref:'R14',model:'test',pages:[{page:1,text:'fixture-parameter'},{page:1,text:'fixture-parameter'}]}];
  for(const q of ['这颗电阻怎么用？','如果不装会怎样？']){
    const r=await analyze(cfg,ctx,q,async(_,options)=>{
      const x=JSON.parse(options.body);
      assert.deepEqual(x.messages.map(m=>m.role),['system','user']);
      assert.equal(x.thinking.type,'disabled');assert.equal(x.max_tokens,1536);
      assert.equal(x.response_format.type,'json_object');
      const text=x.messages[1].content;
      assert.match(text,/R14\.2/);assert.match(text,/PC13/);
      assert.equal(text.split('fixture-parameter').length,2);
      assert(text.indexOf(q)>text.indexOf('fixture-parameter'));
      const id=text.match(/支路核对编号 (BR-[a-f0-9-]+)$/)?.[1];
      assert(id);ids.push(id);messages.push(text.split('\n用户问题\n')[0]);
      return response({answer:'R14 与 LED1 串联在 PC13 支路，限制流过灯的电流。',citations:['N1','N2','N3'],
        branchJudgment:core.expectedBranchJudgment(ctx,id)});
    },docs);
    assert.equal(r.attempts.length,1);assert.equal(r.groundStatus,'linked');assert(!JSON.stringify(r).includes('hidden-test-field'));
  }
  assert.notEqual(ids[0],ids[1]);assert.equal(messages[0],messages[1]);
});

test('达到输出上限后不自动重复计费，截断的有效 JSON 也不能算作有效答案',async()=>{
  for(const content of ['',basic,'{"answer":']){
    let calls=0;
    const ctx=await context(),meter=session();
    await assert.rejects(meter.answer(cfg,ctx,'分析',[],[],false,record=>analyze(cfg,ctx,'分析',async()=>{
      calls++;return response(content,usage,'length');
    },[],false,record)),/已达上限/);
    assert.equal(calls,1);assert.equal(meter.summary().output,30646);assert.equal(meter.summary().truncated,1);
  }
});

test('输入命中率只除以输入总量，缺失或矛盾的明细不猜，推理属于输出',()=>{
  assert.deepEqual(counters(usage),{hit:2176,miss:10895,input:13071,output:30646,reasoning:21300});
  assert.equal(counters({prompt_tokens:600,prompt_tokens_details:{cached_tokens:350}}).miss,250);
  assert.equal(counters({prompt_tokens:50,prompt_cache_hit_tokens:75}).hit,null);
  assert.equal(counters({...usage,prompt_tokens:3}).hit,null);
  assert.equal(counters({completion_tokens:1,completion_tokens_details:{reasoning_tokens:3}}).reasoning,null);
  assert.equal(counters({}).miss,null);assert.equal(session().summary().hitRate,null);
});

test('会话复用绑定完整电气上下文、问题、模型、模式、摘要、手册和身份，有到期与容量限制',async()=>{
  let now=0,calls=0;
  const ctx=await context(),meter=session(()=>now);
  const read=(args={})=>meter.answer({...cfg,...args.cfg},args.ctx??ctx,args.q??'问题',args.materials??[],args.used??[],!!args.summary,async()=>{
    calls++;return {...basic,groundStatus:'linked',usage,cardSummary:{},attempts:[{usage}]};
  });
  await read();const cached=await read();
  assert.equal(calls,1);assert.equal(cached.localReuse,true);
  assert.equal(cached.usage,undefined);assert.deepEqual(cached.attempts,[]);
  const rewired=structuredClone(ctx);rewired.nets[1].line=rewired.nets[1].line.replace('GND','SCL');
  for(const v of [{q:'问题2'},{cfg:{model:'other'}},{cfg:{key:'other'}},{cfg:{deepSeekMode:'deep'}},
    {ctx:rewired},{materials:[{ref:'C6'}]},{used:[{pages:[{text:'different'}]}]},{summary:true}]){
    const a=await read(v);assert(!a.localReuse);assert((await read(v)).localReuse);
  }
  assert.equal(calls,9);
  now=600001;assert(!(await read()).localReuse);
  for(let i=0;i<24;i++)await read({q:'x'+i});
  assert(!(await read()).localReuse);
});
test('空答、引用未核准、手册缺失、警告、错误或缺少要求的简述均不复用',async()=>{
  for(const patch of [{answer:''},{error:'bad'},{warnings:['bad']},{groundStatus:'unverified'},{manualFailures:['bad']},
      {finishReason:'length'},{cardSummary:undefined}]){
    const meter=session();let calls=0;
    const read=()=>meter.answer(cfg,{},'问',[],[],true,async()=>{
      calls++;return {...basic,cardSummary:{},groundStatus:'linked',...patch};
    });
    await read();await read();assert.equal(calls,2);
  }
});

test('配置助手经真实 HTTP 验证去重、身份隔离、计量、旧版拦截与重连，格式错误不重复扣费',async t=>{
  const ctx=await context(),received=[];
  let entered,resume,hold=true;
  const ready=new Promise(resolve=>entered=resolve);
  const delay=new Promise(resolve=>resume=resolve);
  const app=await start({port:0,storage:{read:async()=>null},transport:async(url,opts)=>{
    if(url.endsWith('/models'))return Response.json({data:[{id:'deepseek-flash'},{id:'deepseek-v4-pro'}]});
    assert.equal(url,'https://api.deepseek.com/chat/completions');
    const body=JSON.parse(opts.body);
    received.push(body);
    if(hold){entered();await delay;}
    if(received.length===2)return response('no-json',{prompt_tokens:120,completion_tokens:41});
    return response(basic,usage);
  }});
  t.after(async()=>{resume();await app.close();});
  const base=new URL(app.address);
  const post=async(url,token,data,origin)=>fetch(url,{method:'POST',
    headers:{Origin:origin||'null','Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(data)});
  const setup=async(path,data)=> (await post(base.origin+'/'+path,base.hash.slice(1),data,base.origin)).json();
  const connect=async deepSeekMode=>(await setup('connect',{provider:'deepseek',key,deepSeekMode})).session;
  const {pair}=await connect('fast');
  const host=new URL((await setup('viewer',{pair})).url);
  const ask=(question='分析',model='deepseek-flash')=>post(host.origin+'/analyze',pair,{model,context:ctx,question});
  const read=async()=>(await setup('usage',{pair})).stats;
  const a=ask();await ready;
  const b=ask();
  const mismatch=await ask('其他问题');
  assert.equal(mismatch.status,429);
  hold=false;resume();
  const [one,two]=await Promise.all([(await a).json(),(await b).json()]);
  assert.equal(one.answer,basic.answer);assert.equal(two.answer,basic.answer);
  assert.equal(received.length,1);
  assert.equal((await (await ask()).json()).localReuse,true);
  const stats=await read();assert.equal(stats.hitRate,16.6);assert.equal(stats.output,30646);
  assert.equal(stats.reused,1);assert.equal(stats.joined,1);assert.equal(stats.requests,1);
  assert(!JSON.stringify(stats).includes(key));
  assert(!(await ask('分析','deepseek-v4-pro')).ok);
  assert.equal(received.length,1);
  await ask('核对引脚');
  assert.equal(received.length,2);
  assert.equal((await read()).retries,0);
  assert((await ask('再次核对引脚')).ok);
  const after=await read();
  assert.equal(after.retries,0);assert.equal(after.requests,3);
  assert.equal(after.output,61333);assert.equal(after.cacheReports,2);
  assert.equal(received[2].model,'deepseek-flash');
  assert.equal(received[0].thinking.type,'disabled');
  assert((await setup('usage',{pair:'bad'})).error);
  assert((await setup('disconnect',{pair})).ok);
  const other=await connect('deep');assert.notEqual(other.pair,pair);
  const otherHost=new URL((await setup('viewer',{pair:other.pair})).url);
  assert.equal((await setup('usage',{pair:other.pair})).stats.requests,0);
  const result=await post(otherHost.origin+'/analyze',other.pair,{model:'deepseek-flash',context:ctx,question:'分析'});
  assert.equal(result.status,200);
  assert.equal(received.length,4);assert.equal(received.at(-1).thinking.type,'enabled');
  assert.equal(received.at(-1).max_tokens,8192);
});
