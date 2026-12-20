'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {openDirect}=require('../model/native-adapter.cjs');
const {ids,focus}=require('../model/board-focus.cjs');
const {CircuitIndex}=require('../build/test/src/circuit');
const {boardConflicts}=require('../build/test/src/board-check');
const core=require('../build/test/src/model-core');
const base='https://api.siliconflow.cn/v1';
const ctx={scope:'board',audience:'beginner',truncated:false,netCount:3,componentCount:4,
 target:'整板',traces:[],anchors:[],components:['VR2 TRIMPOT','JP8 JUMPER NC_TRACE','U5 ADC','J2 HEADER'],
 nets:['N$4 = JP8.2, VR2.2(WIPER)','A1 = JP8.1, U5.5(AIN1), J2.1','GND = VR2.1, J2.2'].map((line,i)=>({id:'N'+(i+1),line}))};
function simulate(models,baseURL=base,reject){
 const bodies=[];
 const transport=async(url,opt)=>{
   if(!opt.body)return Response.json({data:models.map(id=>({id}))});
   const b=JSON.parse(opt.body);bodies.push(b);
   if(reject&&Object.hasOwn(b,reject))return Response.json({error:{param:reject,message:'unsupported'}},{status:422});
   return Response.json({model:b.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer:'转动旋钮会改变中间脚的电压。它经 JP8 送到 A1。',citations:['N1','N2']})}}]});
 };
 const adapter=openDirect({currentOnly:false,provider:'siliconflow',base:baseURL,key:'mock-secret'},core,transport,()=> 'stub');
 return {adapter,bodies};
}
test('整图精读只展示实际可用的型号，保留原默认和器件阅读成本',async()=>{
 a.deepEqual(ids,require('../scripts/cloud-217/models.json').map(m=>m.id));
 const old=require('../scripts/cloud-216/gateway-history.json').map(m=>m.id);
 const {adapter,bodies}=simulate([...ids,...old]);
 const {defaultModel,models}=await adapter.list();
 a.equal(defaultModel,old[0]);
 a.deepEqual(models.filter(m=>m.label.endsWith('整图精读')).map(m=>m.id),ids);
 const tips=new Set();
 for(const id of [...old,...ids]){
   await adapter.analyze(id,ctx,'说明旋钮原理',false);
   const b=bodies.at(-1);a.equal(b.model,id);
   a.equal(b.enable_thinking,ids.includes(id));
   a(!JSON.stringify(b).includes('mock-secret'));
   if(ids.includes(id)){
     a(b.thinking_budget>=1024 && b.max_tokens-b.thinking_budget>=2048);
     a.match(b.messages[1].content,/JP8\.2 接|接 JP8\.2/);
     a.match(b.messages[0].content,/高中生/);tips.add(b.messages[0].content);
     await adapter.analyze(id,{...ctx,audience:'engineer'},'核对接线',false);
     a.match(bodies.at(-1).messages[0].content,/逐对写全/);
     await adapter.analyze(id,{...ctx,scope:'component',target:'VR2'},'说明旋钮原理',false);
     a.equal(bodies.at(-1).enable_thinking,false);
     a(!bodies.at(-1).thinking_budget);
   }
 }
 a.equal(tips.size,4);
 a.equal(bodies.length,old.length+ids.length*3);
 const choice=simulate([old[0],ids[1]],'https://gateway.example.com/v1');
 a.equal((await choice.adapter.list()).models.length,2);
 await choice.adapter.analyze(ids[1],ctx,'读图',false);
 a(!choice.bodies[0].thinking_budget);
 for(const mode of ['fast','deep']){
   const cfg={base,model:ids[0],boardReader:true,protocol:'chat',profile:'siliconflow',siliconFlowMode:mode};
   a.equal(focus(cfg,ctx),cfg);
 }
});
test('仅明确拒绝的选项降级。禁用推理时不能遗留预算，也不能影响另一型号',async()=>{
 for(const opt of ['enable_thinking','thinking_budget']){
   const {adapter,bodies}=simulate(ids,base,opt);
   await adapter.list();
   for(const model of [ids[0],ids[0],ids[2]])await adapter.analyze(model,ctx,'读图',false);
   a.equal(bodies.length,5);
   for(const i of [0,3])a(bodies[i].thinking_budget);
   for(const i of [1,2,4]){
     a(!Object.hasOwn(bodies[i],'thinking_budget'));
     a.equal(bodies[i].enable_thinking,opt==='thinking_budget'?true:undefined);
   }
 }
});
test('改线后重新查两端，省略端点或重复网名时不按缺失报警',()=>{
 a(boardConflicts(ctx,'N$4→JP8.1→JP8.2').length);
 a(boardConflicts(ctx,'JP8.1 直连 N$4').length);
 for(const ok of ['N$4→JP8.2→JP8.1','如果 N$4→JP8.1，就需要再查。','经过 JP8 到 A1。'])
   a.deepEqual(boardConflicts(ctx,ok),[]);
 const c=structuredClone(ctx);
 c.nets[0].line='N$4 = JP8.1, VR2.2(WIPER)';c.nets[1].line='A1 = JP8.2, U5.5(AIN1), J2.1';
 a.deepEqual(boardConflicts(c,'N$4→JP8.1→JP8.2'),[]);
 a(boardConflicts(c,'N$4→JP8.2').length);
 c.truncated=true;a.deepEqual(boardConflicts(c,'N$4→JP8.2'),[]);
 c.truncated=false;c.nets[2].line='A1 = J3.2';a.deepEqual(boardConflicts(c,'N$4→JP8.2'),[]);
});
test('只在器件与引脚均有证据时标记故障方向、推测型号和常通断言',()=>{
 const n={...ctx,components:['U8 DRV8833','Q7 MOSFET-P','X8 PCM510XA'],
  nets:['FAIL = U8.3(NFAULT), J2.1','AUDIO = X8.6(OUTL), J2.2','GND = Q7.1(G)'].map((line,i)=>({id:'N'+(i+1),line}))};
 for(const bad of ['给驱动芯片 U8 发方向、休眠和故障信号。','Q7.1(G)接地使P管常通。','核心为 PCM5102 解码板。'])a(boardConflicts(n,bad).length,bad);
 for(const good of ['故障信号由 U8 输出。','仅凭栅极接地不能确定导通。','具体型号可能是 PCM5102。'])a.deepEqual(boardConflicts(n,good),[]);
 a.deepEqual(boardConflicts({...n,components:['X8 PCM5102']},'核心为 PCM5102 解码板。'),[]);
});
test('整图按物理排阻的独立电阻配对，缺失资料时不靠相邻脚号猜测',()=>{
 const pack={id:'pack',ref:'R88',value:'220',resistorSections:[{name:'A',pins:['1','4']},{name:'B',pins:['2','3']}]};
 const nets=['p','q','r','s'].map((name,i)=>({id:name,name,endpoints:[{componentId:'pack',pin:String(i+1)}]}));
 const make=()=>core.makeAnalysisContext(new CircuitIndex([pack],nets),'board');
 const rows=make().traces.join(' ');
 a.match(rows,/R88\.1 \/ R88\.4/);a.match(rows,/R88\.2 \/ R88\.3/);
 nets[1].endpoints[0].pin='1';
 a(!make().traces.length);
 delete pack.resistorSections;a(!make().traces.length);
});
test('分清双运放的具体接法与整颗器件的类型，软静音的检查限定到有证据的引脚',()=>{
 const {readingConflicts}=require('../build/test/src/reading-check');
 const {parseNativeJlcNetlist}=require('../build/test/src/native-netlist');
 const uno=require('../examples/uno-rev3/original.netlist.json');
 const c=core.makeAnalysisContext(parseNativeJlcNetlist(JSON.stringify(uno)),'component','U5');
 a(readingConflicts(c,'U5 是一颗双路比较器。').length);
 a(readingConflicts(c,'这颗芯片是两路独立的电压比较器。').length);
 a.deepEqual(readingConflicts(c,'U5 是双运放。A 路用作比较器。B 路输出跟着输入变。'),[]);
 a.deepEqual(readingConflicts({...c,components:[]},'U5 是双路比较器。'),[]);
 const audio={...ctx,components:['X9 PCM510XA'],nets:[
  {id:'N1',line:'OUT = X9.3(OUTL), J4.1'},{id:'N2',line:'MUTE = X9.17(XSMT), R1.2'},{id:'N3',line:'VCC = R1.1, X9.1'}]};
 a(boardConflicts(audio,'XSMT 静音控制，拉低以解除静音。').length);
 a.deepEqual(boardConflicts(audio,'XSMT 拉低会进入静音，拉高解除静音。'),[]);
 a.deepEqual(boardConflicts({...audio,components:['X9 DAC']},'XSMT 拉低以解除静音。'),[]);
});

test('单位和电源的误解需要器件证据，正常接通和正确单位不提示',()=>{
 const pot={...ctx,components:['VR2 10k TRIMPOT']};
 a(boardConflicts(pot,'十千瓦旋钮能改变电压。').length);
 a.deepEqual(boardConflicts(pot,'十千欧旋钮能改变电压。'),[]);
 const sw={...ctx,components:['Q8 MOSFET-P'],nets:[
  {id:'N1',line:'POWER = Q8.3(D), J9.1'},{id:'N2',line:'5.0V = Q8.2(S), J8.1'},{id:'N3',line:'GND = Q8.1(G)'}]};
 a(boardConflicts(sw,'电流经过 Q8 转成板上 5 V。').length);
 a.deepEqual(boardConflicts(sw,'电源从 J9 经过 Q8 接到 5.0V 线。'),[]);
 a.deepEqual(boardConflicts({...sw,components:['Q8 DC-DC']},'电源由 Q8 转成 5 V。'),[]);
});

test('同一型号在改名图上沿用相同的阅读方式，工程师版不夹带入门要求',async()=>{
 const {adapter,bodies}=simulate(ids);
 const view={...ctx,nets:ctx.nets.map(n=>({...n,line:n.line.replace('VR2','VR12')}))};
 await adapter.list();
 for(const model of ids){
   await adapter.analyze(model,view,'读一下旋钮',false);
   const b=bodies.at(-1);
   a.equal(b.messages[0].content.includes('电位器阻值里的 k'),[ids[1],ids[2]].includes(model));
   await adapter.analyze(model,{...view,audience:'engineer'},'核对接线',false);
   const e=bodies.at(-1);
   a(!e.messages[0].content.includes('电位器阻值里的 k'));
   a.equal(e.thinking_budget,b.thinking_budget*2);
 }
});

test('直接相连的信号与对地下拉分开核对，实际串联和零起始通道不误判',()=>{
 const pir={...ctx,components:['U9 PIR','U7 MCU','R6 47k'],nets:[
   {id:'N1',line:'OUT = U9.OUT, U7.12, R6.2'},{id:'N2',line:'GND = R6.1, U7.14'},{id:'N3',line:'VCC = U7.1'}]};
 a(boardConflicts(pir,'探头 U9 输出经电阻 R6 传入主控 U7。').length);
 a.deepEqual(boardConflicts(pir,'U9 和 U7 间的线经电阻 R6 接到地。'),[]);
 const branch=structuredClone(pir);
 branch.nets[0].line='OUT = U9.OUT, R6.2';branch.nets[1].line='IN = R6.1, U7.12';
 a.deepEqual(boardConflicts(branch,'U9 经 R6 传入 U7。'),[]);
 const b=structuredClone(ctx);b.nets[2].line='A0 = U5.4(AIN0), J2.3';
 a(boardConflicts(b,'旋钮经 JP8 到芯片 U5 的第一路输入。').length);
 a.deepEqual(boardConflicts(b,'旋钮经 JP8 到芯片 U5 的第二路输入 A1。'),[]);
 const sw={...ctx,components:['Q2 MOSFET-P'],nets:[
   {id:'N1',line:'VIN = Q2.3(D), J9.1'},{id:'N2',line:'5.0V = Q2.2(S), J8.1'},{id:'N3',line:'GND = Q2.1(G)'}]};
 a(boardConflicts(sw,'电流经开关管 Q2 降压。').length);
 a.deepEqual(boardConflicts(sw,'不能凭标记判断 Q2 降压。'),[]);
});
