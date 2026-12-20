'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {openDirect,models,targetFor,qwenBase,qwenWorkspace,excluded}=require('../model/native-adapter.cjs');
const {config,profiles,requestFor}=require('../model/providers.cjs');
const {settings,connection}=require('../windows/api/connection.cjs');
const core=require('../build/test/src/model-core');
const ids={deepseek:'deepseek-flash',siliconflow:'deepseek-ai/DeepSeek-V4.1-Flash',qwen:'qwen4-max',zhipu:'glm-5.4',moonshot:'kimi-k3.1-pro'};
const old=['deepseek-pro','deepseek-ai/DeepSeek-V4-Pro','glm-5.3','Qwen/Qwen3.6-27B','kimi-k2.6','XingChenAGI/Xing4.1-Preview','meituan-longcat/LongCat-2.0'];
const ctx={scope:'board',audience:'beginner',truncated:false,netCount:2,componentCount:3,
 target:'整板',traces:[],anchors:[],components:['U9 CONTROLLER','R8 220','JP9 HEADER'],
 nets:['PWM2 = U9.2, R8.1','OUT = R8.2, JP9.1'].map((line,i)=>({id:'N'+(i+1),line}))};
test('传感器地址与量程分开复核，不误拦通信和正常的量程说明',()=>{
 const {boardConflicts}=require('../build/test/src/board-check');
 const nets=['SDA/PICO = J5.3, U2.2','SCL/SCK = J5.4, U2.12','ADR/POCI = U2.1, ADR.2'].map((line,i)=>({line,id:'N'+(i+1)}));
 const board={...ctx,components:['ADR JUMPER','U2 ACCEL','J5 HEADER'],netCount:nets.length,nets};
 for(const s of ['U2 的测量还受地址跳线 ADR、片选跳线 !CS! 和 I2C 跳线的接法约束。','地址跳线 ADR 直接改变量程。']){
   a.match(boardConflicts(board,s).join(),/选择控制器访问芯片的地址/);
   a.deepEqual(boardConflicts({...board,truncated:true},s),[]);
 }
 for(const s of ['地址跳线 ADR 决定控制器用哪个地址通信，量程由软件设置。','量程不受地址跳线影响。','ADR 不会改变量程。','检查地址跳线 ADR 是否影响控制器读取数值。'])a.deepEqual(boardConflicts(board,s),[]);
});
test('四线通信口只凭共用电源线不能把主控取电写成事实',()=>{
 const {boardConflicts}=require('../build/test/src/board-check');
 const nets=['SDA/PICO = J5.3, U2.2','SCL/SCK = J5.4, U2.12','3.3V = U2.1, J5.2','GND = U2.3, J5.1'].map((line,i)=>({line,id:'N'+(i+1)}));
 const board={...ctx,components:['U2 ACCEL','J5 HEADER'],netCount:nets.length,nets};
 a.match(boardConflicts(board,'控制器经 J5 取电和接地后，用数据线读取。').join(),/供电方向/);
 for(const s of ['控制器经 J5 读数据。','主控从 J5 取电的可能性待查。','若控制器从 J5 取电，请检查电压。'])a.deepEqual(boardConflicts(board,s),[]);
});
const answer='芯片 U9 发出脉冲。信号经过电阻 R8 到达 JP9。';
const key='fixture-only-218';
function fixture(provider){
 const base=provider==='qwen'?qwenBase('ws-demo'):profiles[provider][1],id=ids[provider];
 const state={rows:[...old,...Object.values(ids)].map(id=>({id})),calls:[],reported:id};
 const transport=async (url,opt)=>{
   a.equal(opt.headers.Authorization,'Bearer '+key);a.equal(opt.redirect,'error');
   if(!opt.body){
     a.equal(url,base+'/models'+(provider==='siliconflow'?'?type=text&sub_type=chat':''));
     return Response.json({data:state.rows});
   }
   a(!opt.body.includes(key));a.equal(url,base+'/chat/completions');
   const body=JSON.parse(opt.body);state.calls.push(body);a.equal(body.model,id);
   return Response.json({model:state.reported,choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer,citations:['N1','N2']})}}]});
 };
 const client=openDirect({provider,base,key},core,transport,()=> 'fixture');
 return {state,client,id};
}
test('四家固定型号和两个 DeepSeek 入口，停用型号不会混进通用云端列表',async()=>{
 a.deepEqual(models.map(m=>m.provider),['deepseek','qwen','zhipu','moonshot']);
 for(const value of ['Xing4.1-Preview','XingChenAGI/Xing4.1-Preview','meituan-longcat/LongCat-2.0','LongCat-2.0'])a(excluded(value));
 const client=openDirect({provider:'custom',base:'https://mock.example/v1',key},core,
   async()=>Response.json({data:[{id:'LongCat-2.0'},{id:'Xing4.1-Preview'},{id:'fixture'}]}),()=> 'fixture');
 a.deepEqual((await client.list()).models.map(m=>m.id),['fixture']);
});
for(const [provider,id] of Object.entries(ids)){
 test(provider+' 只选目标型号，入门与工程师按平台发送各自参数',async()=>{
   const {state,client}=fixture(provider);
   const list=await client.list();
   a.equal(list.defaultModel,id);a.deepEqual(list.models.map(m=>m.id),[id]);
   a.equal(list.models[0].label,targetFor(provider).name);
   for(const audience of ['beginner','engineer']){
     const out=await client.analyze(id,{...ctx,audience},'舵机是怎样控制的？',false);
     a.equal(out.answer,answer);a.equal(out.reportedModel,id);
     const b=state.calls.at(-1),simple=audience==='beginner';
     a.match(b.messages[0].content,simple?/升高后保持多久/:/逐对写全/);
     if(provider==='qwen'){a.equal(b.enable_thinking,!simple);a.equal(b.response_format?.type,simple?'json_object':undefined);}
     if(provider==='deepseek')a.equal(b.thinking.type,'disabled');
     if(provider==='siliconflow')a.equal(b.thinking_budget,simple?1536:3072);
     if(provider==='zhipu')a.equal(b.thinking.type,'enabled');
     if(provider==='moonshot')a.equal(b.reasoning_effort,simple?'low':'high');
     if(provider!=='moonshot')a.equal(b.reasoning_effort,undefined);
     if(!['qwen','siliconflow'].includes(provider))a.equal(b.enable_thinking,undefined);
   }
   a.equal(state.calls.length,2);
   a.throws(()=>requestFor({...config({provider,currentOnly:true},{READER_API_KEY:key}),model:old[0]},'',''),/只使用/);
   const s=settings({provider,key});
   const {catalog}=connection(s,async()=>Response.json({data:[{id},{id:old[0]}]}));
   a.deepEqual((await catalog.list()).models.map(m=>m.id),[id]);
 });
 test(provider+' 列表变动立即清空旧授权，返回旧型号或空型号时拒绝且不自动重发',async()=>{
   const {state,client}=fixture(provider);await client.list();
   for(const name of [old[0],undefined]){
     state.reported=name;
     await a.rejects(client.analyze(id,ctx,'请说明',false),/未注明型号/);
   }
   await a.rejects(client.analyze(old[0],ctx,'请说明',false),/模型列表/);
   state.rows=[{id,available:false},{id:old[0]}];
   await a.rejects(client.list(),/未切换/);
   await a.rejects(client.analyze(id,ctx,'请说明',false),/模型列表/);
   a.equal(state.calls.length,2);
 });
}
test('平台专属密钥不能借给其它域名或厂家，百炼只接受合法工作空间',()=>{
 for(const provider of Object.keys(ids)){
   const name=profiles[provider][2],env={[name]:key};
   const cfg=config({provider,currentOnly:true},env);
   a.equal(cfg.key,key);a.equal(cfg.model,ids[provider]);
   a.throws(()=>config({provider,currentOnly:true,base:'https://elsewhere.example/v1'},env),/密钥/);
   a.throws(()=>config({provider:provider==='moonshot'?'qwen':'moonshot',currentOnly:true},env),/密钥/);
 }
 for(const v of ['unknown.com','x@abc','aa/..','sk-example','foo?bar','----','a'.repeat(64)])a.throws(()=>qwenBase(v));
 a.throws(()=>qwenWorkspace('https://ws-demo.cn-beijing.maas.aliyuncs.com.evil.example/compatible-mode/v1'));
 a.equal(qwenWorkspace(qwenBase('ws-test')),'ws-test');
 a.equal(config({provider:'qwen',currentOnly:true},{DASHSCOPE_API_KEY:key,DASHSCOPE_WORKSPACE_ID:'ws-test'}).base,qwenBase('ws-test'));
});
