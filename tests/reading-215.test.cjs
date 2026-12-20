'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const core=require('../build/test/src/model-core');
const {parseNativeJlcNetlist}=require('../build/test/src/native-netlist');
const {termsFor}=require('../build/test/src/reading-terms');
const {familyOf,readingStyle,organizeWiring}=require('../model/reading-style.cjs');
const {openDirect}=require('../model/native-adapter.cjs');
const {readReply}=require('../model/providers.cjs');
const models=require('../scripts/cloud-216/gateway-history.json');
const board=require('../examples/uno-rev3/original.netlist.json');
const parse=data=>parseNativeJlcNetlist(JSON.stringify(data));
const ix=parse(board);
const ctx=ref=>core.makeAnalysisContext(ix,'component',ref);
const rn=ctx('RN4'),op=ctx('U5');
const answer='这两节电阻两端分别接在相同的两根线上，所以是并联，总电阻是 500 欧。';
const key='local-test-only',server='https://api.siliconflow.cn/v1';
function client(fn){
 return openDirect({currentOnly:false,provider:'siliconflow',key,base:server},core,async(url,options)=>{
   if(url.endsWith('/models?type=text&sub_type=chat'))return Response.json({data:models});
   a.equal(url,server+'/chat/completions');
   return fn(JSON.parse(options.body));
 },()=> 'test');
}
const content=JSON.stringify({answer,citations:['N1','N6']});
const ok=(text=content,reason='stop')=>Response.json({choices:[{finish_reason:reason,message:{content:text}}]});

test('六个模型 ID 分别选择读图策略，不在独立请求里塞入计算结果',()=>{
 const selected=models.map(m=>familyOf({model:m.id}));
 a.deepEqual(selected,['deepseek','qwen','glm','kimi','xing','longcat']);
 a.equal(familyOf({model:'Pro/Qwen/Qwen3.8-27B'}),'qwen');
 a.equal(familyOf({model:'local/unknown'}),'general');
 a.equal(new Set(models.map(m=>readingStyle({model:m.id},rn))).size,6);
 for(const {id:model} of models){
   const input=organizeWiring({model},rn,core.analysisQuery(rn,'接哪里？'));
   a.match(input,/RN4\.3.*RN4\.6/);
   a.doesNotMatch(input,/500 Ω|保留整个 RN4/);
   const u=organizeWiring({model},op,core.analysisQuery(op,'芯片作用？'));
   a.match(u,/A 路 正输入 U5\.3/);
   a.match(u,/B 路 正输入 U5\.5/);
   a.doesNotMatch(u,/6\.6 V/);
 }
});
test('按网络和实际引脚复核并联、单位、计算式和反例',()=>{
 a(core.validAnalysisContext(rn));
 const verify=text=>core.reviewAnalysis(rn,text,['N1','N6']);
 for(const t of [answer,'总电阻 = 1KΩ ÷ 2 = 0.5KΩ（500Ω）。','两节电阻不是串联，它们并联，等效 0.5 kΩ。',
   '两节电阻并联后再与灯串联。','从 +5V 的 RN4.3 接到 N$3 的 RN4.6，另一节从 +5V 的 RN4.4 接到 N$3 的 RN4.5。']) a.deepEqual(verify(t),[],t);
 for(const t of ['两只电阻串联，总电阻是 2 千欧。','并联，等效电阻为 1 kΩ。','A 节串在 RN4.1 → RN4.2 之间。','RN4.3 接 N$3。'])a(verify(t).length,t);
 const wrong=structuredClone(rn);
 wrong.readingCheck.channels.sections[0].nets[0]='N999';a(!core.validAnalysisContext(wrong));
 const modified=structuredClone(board);
 modified.components.RN4.pinInfoMap[5].net='elsewhere';
 const other=core.makeAnalysisContext(parse(modified),'component','RN4');
 a(!core.reviewAnalysis(other,'两只电阻串联。',['N1']).some(x=>x.includes('500 Ω')));
});
test('电阻数值来自当前图，断开反馈后不沿用原来的判断',()=>{
 const b=structuredClone(board);
 b.components.U5.pinInfoMap[6].net='TEST_ONLY';
 const altered=core.makeAnalysisContext(parse(b),'component','U5');
 a(!altered.readingCheck?.follower);
 const warnings=(text,q='')=>core.reviewAnalysis(op,text,['N1','N3'],q);
 a(warnings('B 路输出接回负输入端，构成了反相器。').length);
 a(warnings('A 路同相端接 SCK。').length);
 a(warnings('RN1.1 与 RN1.2(1) 是 10K 上拉到 VIN。').length);
 a.deepEqual(warnings('RN1.1 与 RN1.2 同在分压中点。'),[]);
 a(warnings('两边相等时 VIN 约为 9.9 V。').length);
 a(warnings('两只 10 千欧电阻并联后，再与上端电阻分压。').length);
 a.deepEqual(warnings('B 路输出接回负输入端，不会把信号反相。两边相等时 VIN 约为 6.6 V。'),[]);
 const q='两边输入电压相等时 VIN 多少伏？';
 a(warnings('两边电压相等时输出接近 0 V。',q).some(s=>s.includes('6.6 V')));
 a.deepEqual(warnings('按图上电阻和电源的标称值算，VIN 约为 6.6 伏。',q),[]);
 a.deepEqual(warnings('两输入相等时 VIN ≈ 3.3V × (10k+10k)/10k = 6.6V。',q),[]);
});
test('拒绝的参数只在本次连接的同一模型中省略，刷新后恢复',async()=>{
 const sent=[];
 const c=client(body=>{
   sent.push(body);
   if(sent.length===1)return Response.json({error:{message:'unsupported enable_thinking'}},{status:400});
   return ok();
 });
 await c.list();
 const run=i=>c.analyze(models[i].id,rn,'怎样接线？',false);
 const result=await run(0);
 a.equal(result.groundStatus,'linked');
 a.equal(result.attempts.length,2);
 await run(0);await run(1);await c.list();await run(0);
 a.deepEqual(sent.map(b=>b.enable_thinking),[false,undefined,undefined,false,false]);
});
test('截断、错误 JSON、无返回、限流和密钥错误都不自动发起第二次付费生成',async()=>{
 for(const stub of [()=>ok(content,'length'),()=>ok('','length'),()=>ok('not json'),()=>ok(''),()=>new Response(null,{status:401}),()=>new Response(null,{status:429})]){
   let count=0;
   const c=client(()=>{count++;return stub();});
   await c.list();await a.rejects(c.analyze(models[1].id,rn,'怎样接线？',false));
   a.equal(count,1);
 }
});
test('收到矛盾答案时，保留可检查的原文并阻止替换本机讲解',async()=>{
 const wrong='电源灯的两只电阻串联，总阻值为 2K欧姆。';
 const c=client(()=>ok(JSON.stringify({answer:wrong,citations:['N1','N6']})));
 await c.list();
 const r=await c.analyze(models[1].id,rn,'一共多少欧？',true);
 a.equal(r.groundStatus,'unverified');a.equal(r.answer,wrong);
 a.match(r.warnings.join(' '),/500 Ω/);
 a.equal(r.cardSummary,undefined);
 a.equal(r.attempts.length,1);
});
test('并联题要有两端的依据和数值，不能前后矛盾或抄一份网表',()=>{
 const q='电源灯 ON 前面的两节电阻合起来多少欧？用中文说明。';
 const check=(text,ids=['N1','N6'])=>core.reviewAnalysis(rn,text,ids,q);
 a(check('它们合起来相当于 1K 欧姆电阻。并联后 1K 欧姆 / 2 = 0.5K 欧姆。').length);
 a(check('N1 +5V = RN4.3(1), RN4.4(1)').length);
 a(check('它们是并联，阻值为每只的二分之一。').length);
 a(check('它们并不是直接并联的。两只电阻并联后是 500 欧。').length);
 a(check(answer,['N1']).some(s=>s.includes('两端')));
 a(check('这两节并联后为 500 欧，因为它们都连在地线（N$3）。').length);
 a.deepEqual(check('并联后是 500 欧。N$3 接灯的正极，负极接地。'),[]);
 a.deepEqual(check(answer),[]);
 a.deepEqual(check('这两节并联，合起来相当于一只 0.5 千欧电阻。'),[]);
 a.deepEqual(core.reviewAnalysis(rn,'改接后需要重新检查网络。',['N1'],'如果改接 ON，电阻多少欧？'),[]);
});

test('本机算式独立显示，换阻值时重算，改接问题不沿用原值',()=>{
 const {readingHints}=require('../build/test/src/reading-check');
 const q='电源灯前两节电阻合起来多少欧？';
 a.match(readingHints(rn,q)[0],/1000 ÷ 2 = 500 欧/);
 const changed=structuredClone(rn);
 changed.readingCheck.channels.ohms=2200;
 a.match(readingHints(changed,q)[0],/2200 ÷ 2 = 1100 欧/);
 a.deepEqual(readingHints(rn,'改接后电源灯前面的电阻总阻值会变吗？'),[]);
 a.deepEqual(readingHints(rn,'串口上接了多少欧？'),[]);
 a.match(readingHints(op,'A 路电压相等时 VIN 多少伏？B 路反相吗？').join(' '),/6.6 伏.*方向相同/);
 a.doesNotMatch(core.analysisQuery(rn,q),/500 欧/);
});
test('本地目录的每个型号可生成独立的 Ollama 请求，保留两端引脚并限制引用',async()=>{
 const {localProfile}=require('../model/local-reading.cjs');
 const all=Object.keys(require('../model/vendors.json'));
 const seen=[];
 const c=openDirect({provider:'ollama',base:'http://127.0.0.1:11434',key:''},core,async(url,opt)=>{
  if(url.endsWith('/api/tags'))return Response.json({models:all.map(name=>({name}))});
  const body=JSON.parse(opt.body);seen.push(body.model);
  const profile=localProfile({protocol:'ollama',model:body.model});
  a(profile,body.model);
  a.equal(body.options.num_predict,profile.limit);
  a.deepEqual(body.format.properties.citations.items.enum,rn.nets.map(n=>n.id));
  const q=body.messages[0].content;
  a(q.includes(profile.tip));
  for(const net of rn.nets)a(q.includes(net.line));
  a.doesNotMatch(q,/500 Ω|保留整个 RN4/);
  return Response.json({model:body.model,done:true,done_reason:'stop',message:{content}});
 },()=> 'local');
 await c.list();
 for(const model of all){
   const r=await c.analyze(model,rn,'电源灯 ON 前面两节电阻合起来多少欧？',false);
   a.equal(r.groundStatus,'linked',model);
 }
 a.deepEqual(seen,all);
 a.equal(localProfile({protocol:'ollama',model:'other'}),undefined);
 a.equal(localProfile({protocol:'chat',model:'qwen2.5:7b'}),undefined);
});

test('小模型提示按题目和接线选出同一颗灯旁的电阻，不代填答案',()=>{
 const {focusQuestion}=require('../scripts/focus-local-reading-215.cjs');
 const run=(c,q)=>focusQuestion(c,q,'图纸\n用户问题\n'+q);
 const input=run(rn,'电源灯 ON 前面的两节电阻合起来多少欧？');
 a.match(input,/C 电阻 1000 欧/);
 a.match(input,/D 电阻 1000 欧/);
 a.doesNotMatch(input,/A 电阻|500 欧/);
 a.doesNotMatch(run(rn,'串口线上有多少欧？'),/C 电阻/);
 const chips=run(op,'两边输入电压相等时 VIN 约多少伏？');
 a.match(chips,/比较 CMP 和 \+3V3/);
 a.doesNotMatch(chips,/6\.6/);
});
test('不同响应协议的截断标识都能识别',()=>{
 const cases=[
  ['gemini',{candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'partial'}]}}]}],
  ['anthropic',{stop_reason:'max_tokens',content:[{type:'text',text:'partial'}]}],
  ['responses',{status:'incomplete',output:[{type:'message',content:[{type:'output_text',text:'partial'}]}]}],
  ['ollama',{done_reason:'length',message:{content:'partial'}}],
  ['cohere',{finish_reason:'MAX_TOKENS',message:{content:[{type:'text',text:'partial'}]}}],
  ['chat',{choices:[{finish_reason:'length',message:{content:'partial'}}]}]
 ];
 for(const [protocol,data] of cases)a.equal(readReply(protocol,data).finishReason,'length');
});
test('入门版用具体接线讲原理，名词解释随当前阅读切换',()=>{
 const beginner=ref=>core.lookupCard(ix,'component:'+ref).beginner;
 a.match(beginner('RN4'),/并联.*500 Ω/);
 a.match(beginner('T1'),/电子开关.*控制脚叫栅极/);
 a.match(beginner('U5'),/一半.*6\.6 伏/);
 a(termsFor(beginner('T1')).some(x=>x.term==='栅极'));
 a(termsFor('SCL 和 SDA 是 I²C 总线上的两根线').some(x=>x.term==='I²C'));
 a.deepEqual(termsFor('灯亮了。'),[]);
});
