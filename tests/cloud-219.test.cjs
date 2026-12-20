'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {config,requestFor}=require('../model/providers.cjs');
const {gateway,openDirect,targetFor}=require('../model/native-adapter.cjs');
const {settings,connection}=require('../windows/api/connection.cjs');
const core=require('../build/test/src/model-core');
const base='https://api.siliconflow.cn/v1',key='fictional-sf-only-test';
const ids=['deepseek-ai/DeepSeek-V4.1-Flash','Qwen/Qwen3.8-27B','zai-org/GLM-5.3-Flash','moonshotai/Kimi-K2.7-Code'];
const unselected=['deepseek-ai/DeepSeek-V4-Pro','Qwen/Qwen3.6-27B','zai-org/GLM-5.3','Pro/moonshotai/Kimi-K2.6','XingChenAGI/Xing4.1-Preview','meituan-longcat/LongCat-2.0','qwen4-max','glm-5.4','kimi-k3.1-pro'];
const provider='siliconflow';
const context={scope:'board',audience:'beginner',truncated:false,netCount:3,componentCount:4,
 target:'整板',traces:[],anchors:[],components:['VR8 TRIMPOT','JP6 JUMPER NC_TRACE','U2 ADC','J4 HEADER'],
 nets:['N$5 = JP6.2, VR8.2(WIPER)','A2 = JP6.1, U2.5(AIN2), J4.1','GND = VR8.1, J4.2'].map((line,i)=>({id:'N'+(i+1),line}))};
function harness(){
 const state={calls:[],rows:[...unselected,...[...ids].reverse(),ids[0]].map(id=>({id}))};
 const send=async(url,opts)=>{
   a.equal(opts.headers.Authorization,'Bearer '+key);
   if(!opts.body){a.equal(url,base+'/models?type=text&sub_type=chat');return Response.json({data:state.rows});}
   a.equal(url,base+'/chat/completions');
   const b=JSON.parse(opts.body);state.calls.push(b);
   return Response.json({model:state.reported||b.model,choices:[{finish_reason:'stop',
     message:{content:JSON.stringify({answer:'转动 VR8 改变电压。经过 JP6 送到 A2。',citations:['N1','N2']})}}]});
 };
 const client=openDirect({provider,key,base},core,send,()=> 'fixture');
 return {client,state,send};
}
test('硅基流动四家只显示本次核实的型号，屏蔽其他版本、非本平台别名和停用厂商',async()=>{
 const {client,send}=harness();
 a.deepEqual(gateway.map(m=>m.id),ids);
 for(const entry of [client,connection(settings({provider,key}),send).catalog]){
   const list=await entry.list();
   a.deepEqual(list.models.map(m=>m.id),ids);
   a.deepEqual(list.models.map(m=>m.label),gateway.map(m=>m.name));
   a.equal(list.defaultModel,ids[0]);
 }
 for(const model of unselected){
   a.throws(()=>config({provider,model,currentOnly:true},{SILICONFLOW_API_KEY:key}),/只使用|停用/);
   await a.rejects(client.analyze(model,context,'读图',false),/模型列表/);
 }
});
test('账号只列出两家时跳过其他型号，不回落到同厂商的旧款',async()=>{
 const {state,client}=harness();await client.list();
 state.rows=[{id:ids[3]},{id:ids[2]},{id:ids[1],active:false},...unselected.map(id=>({id}))];
 const list=await client.list();a.deepEqual(list.models.map(m=>m.id),ids.slice(2));
 a.equal(list.defaultModel,ids[2]);
 await a.rejects(client.analyze(ids[0],context,'读图',false),/模型列表/);
 state.rows=unselected.map(id=>({id}));await a.rejects(client.list(),/未切换/);
 await a.rejects(client.analyze(ids[2],context,'读图',false),/模型列表/);a.equal(state.calls.length,0);
});
test('硅基流动四家按实际选择生成不同读图提示，响应型号不符一律停止',async()=>{
 const {state,client}=harness();await client.list();
 const prompts=new Set();
 for(const model of ids){
   const row=targetFor(provider,model);
   const cfg=config({provider,model,currentOnly:true},{SILICONFLOW_API_KEY:key});
   a.equal(requestFor(cfg,'','').body.model,model);
   const result=await client.analyze(model,context,'从旋钮讲到主控',false);
   a.equal(result.reportedModel,model);
   const b=state.calls.at(-1);a.equal(b.model,model);a.equal(b.thinking_budget,row.boardBudget/2);
   a.match(b.messages[0].content,/原始通道名/);prompts.add(b.messages[0].content);
   a.equal(b.thinking,undefined);a.equal(b.reasoning_effort,undefined);
 }
 a.equal(prompts.size,4);
 state.reported=ids[1];await a.rejects(client.analyze(ids[2],context,'读图',false),/不一致/);
 a.equal(state.calls.length,5);
});
