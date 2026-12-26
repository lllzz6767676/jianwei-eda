'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {atlas}=require('../build/test/src/functional-map');
const {statesFor,reached}=require('../build/test/src/switch-path');
const {omissionPacket}=require('../build/test/src/omit-review');
const {componentCard}=require('../build/test/src/reader');
const {enrichCard}=require('../build/test/src/component-route');
function make(items){
 const nets=new Map(),components=[];
 for(const [ref,props,connections] of items){
  components.push({id:ref,model:'',ref,...props});
  for(const [pin,id,pinName] of connections){
   if(!nets.has(id))nets.set(id,{id,name:id,endpoints:[]});
   nets.get(id).endpoints.push({componentId:ref,pinName,pin});
  }
 }
 return new CircuitIndex(components,[...nets.values()]);
}
function switchIx(edit=()=>{},opt={}){
 const pads=['1S1','1S2','1S3','D1','GND','D2','2S3','2S2','2S1','2IN','VCC','1IN'];
 const ps=pads.map((name,i)=>[String(i+1),name==='GND'?'GND':name==='VCC'?'3.3V':'path'+(i+1),name]);
 edit(ps);
 return make([['U42',{model:'STG3856QTR',footprint:'QFN12L',...opt},ps],['J14',{},ps.map(([p,n])=>['K'+p,n])]]);
}
const sw=ix=>atlas(ix).stages.find(s=>s.selector)?.selector;
test('换位号、脚号前缀及网名后，仍按 1IN / 2IN 的位序选通，互斥支路无共同解',()=>{
 const ix=switchIx(),m=sw(ix);
 assert(m);assert.deepEqual(m.controls.map(p=>p.pin),['12','10']);
 const at=n=>m.data.find(p=>p.pin===String(n));
 assert.equal(m.rows[0].links.length,0);
 for(let i=0;i<3;i++)for(let j=0;j<3;j++){
  assert.deepEqual(statesFor(m,[[at(4),at(i+1)],[at(6),at(9-j)]]),i===j?[['01','10','11'][i]]:[]);
 }
 assert(!reached(m,m.rows[1],at(4)).some(p=>p.pin==='K2'));
 const c=ix.components.get('U42'),r=enrichCard(ix,'component:U42',componentCard(ix,c));
 assert.notEqual(r.beginner,r.engineer);assert(r.engineer.includes('11'));
});
test('同网控制脚排除异值组合，脚序、型号、封装、电源或装配冲突均不得给出开关表',()=>{
 const tied=sw(switchIx(p=>p[9][1]=p[11][1]));
 assert.deepEqual(tied.rows.filter(r=>!r.excluded).map(r=>r.bits),['00','11']);
 for(const ix of [switchIx(p=>p[8][2]='2S3'),switchIx(p=>p.pop()),switchIx(p=>p[10][1]='5V'),
  switchIx(undefined,{model:'STG3856QTRXXX'}),switchIx(undefined,{footprint:'QFN16'}),switchIx(undefined,{excluded:true})]){
  assert.equal(sw(ix),undefined);
 }
});
function series(opt={}){
 return make([['R42',{value:'10k',...opt},[['1','GND'],['2','SET_A']]],
  ['U23',{},[['11','SET_A','PROG']]],['C34',{value:'2u'},[['1','GND'],['2','VDD']]]]);
}
const accepted={answer:'R42.2 所在 SET_A 会失去经 R42 接地的支路。查 U23.11 的其他偏置通路。',citations:['N1','N2'],groundStatus:'linked'};
test('删减核对不传无关公共电源邻居，拒绝漏引、多引、冲突、越界端点和危险断言',()=>{
 const p=omissionPacket(series(),'R42');
 assert(p);assert(!p.preview.includes('C34'));assert(p.preview.includes('U23.11'));
 assert.equal(p.check(accepted),accepted.answer);
 for(const patch of [{citations:['N1']},{citations:['N1','N1']},{citations:['N1','N2','N3']},
   {citations:[]},{groundStatus:'unverified'},{warnings:['警告']},{error:'失效'},{answer:'R42 可以删。'}])
  assert(!p.check({...accepted,...patch}));
 for(const line of ['R42.1 接 SET_A。','U23.11(PROG) 位于 GND。','R42 两焊盘间应开路。','可安全删除。','保证不影响充电。','测两端电阻。','查 U23.12 的电压。','查 R420.2。','建议跨接。']){
  assert(!p.check({...accepted,answer:accepted.answer+line}),line);
 }
 assert(p.check({...accepted,answer:accepted.answer+'先断电并放电，测焊盘间电阻。'}));
 assert.match(p.question,/"citations":\["N1","N2"\],"answer":/);
 for(const line of ['R42.2 与 U23.11(PROG) 之间经 R42 的路径消失。','R42.2—U23.11(PROG) 断开。','U23.11(PROG) 到 R42.2 断开。','断电放电后测 R42.2 与 U23.11 焊盘间通断，确认该支路断开。']){
  assert.match(p.problem({...accepted,answer:accepted.answer+line}),/同网焊盘/);
 }
 assert.equal(p.problem({...accepted,answer:accepted.answer+'U23.11 和 R42.2 之间的铜线保留。'}),'');
 assert.equal(p.context.nets[0].line.split(' · ')[0],'GND');
 for(const line of ['N1 失去 R42.2','N2（SET_A）失去 U23.11','N3 失去 R42.1','N2 失 R42.1']){
  assert.match(p.problem({...accepted,answer:accepted.answer+line}),/移除端点/);
 }
 assert(!omissionPacket(series({excluded:true}),'R42'));
 assert(!omissionPacket(series({symbolConflict:true}),'R42'));
});
test('无电气网络的定位标记和单脚器件给出不同讲解，不虚构工作电平',()=>{
 const ix=make([['X17',{model:'FIDUCIAL'},[]],['TP18',{},[['1','JTAG']]],['U8',{},[['33','JTAG']]]]);
 for(const ref of ['X17','TP18']){
  const c=ix.components.get(ref),r=enrichCard(ix,'component:'+ref,componentCard(ix,c));
  assert.notEqual(r.beginner,r.engineer);assert(!r.engineer.includes('3.3V'));
 }
});
test('原理图选区 Pin 对应器件 ComponentPin，跨越 160 个符号仍核验唯一归属和脚号',async()=>{
 const {readSelection}=require('../build/test/src/selection');
 const pin=(type='Pin',num='A4',nc=false)=>({getState_PrimitiveType:()=>type,getState_PrimitiveId:()=> 'opaque',
  getState_PinNumber:()=>num,getState_NoConnected:()=>nc});
 const part=(ref,children=[])=>({getState_PrimitiveType:()=> 'Component',getState_PrimitiveId:()=>ref,
  getState_Designator:()=>ref,getState_UniqueId:()=>ref,getState_ComponentType:()=> 'part',getAllPins:async()=>children});
 const pool=Array.from({length:180},(_,i)=>part('P'+i));
 const extra=Array(210).fill({getState_ComponentType:()=> 'netflag'});
 const own=part('MC7',[pin('ComponentPin')]);
 const run=(selected,tail,current)=>readSelection({selected:async()=>selected,parts:async()=>[...extra,...pool,...tail],current},'page');
 assert.deepEqual(await run([pin()],[own]),{kind:'component',id:'MC7',ref:'MC7',sheetId:'page',pin:'A4'});
 for(const tail of [[],[own,part('MC8',[pin()])],[part('MC8',[pin('ComponentPin','A4',true)])],[part('MC8',[pin('ComponentPin','A44')])]]){
  assert.equal(await run([pin()],tail),undefined);
 }
 assert(!await run([pin(),part('MC8')],[own]));assert(!await run([pin()],[own],()=>false));
});
test('仅在控制脚和开关供电域一致时解释上下拉，零欧或异电源不套用',()=>{
 const examine=(net,value)=>{
  const ix=switchIx(),nets=structuredClone([...ix.nets.values()]),cs=structuredClone([...ix.components.values()]);
  const c={id:'R22',ref:'R22',value,model:''};
  if(!nets.some(n=>n.name===net))nets.push({name:net,id:net,endpoints:[]});
  nets.find(n=>n.name==='path10').endpoints.push({componentId:c.id,pin:'1'});
  nets.find(n=>n.name===net).endpoints.push({componentId:c.id,pin:'2'});
  const changed=new CircuitIndex([...cs,c],nets);
  return enrichCard(changed,'component:R22',componentCard(changed,c)).engineer;
 };
 assert.match(examine('3.3V','33k'),/第 2 个选择位.+上拉.+01、11/);
 assert.match(examine('GND','39k'),/下拉.+00、10/);
 assert.doesNotMatch(examine('5V','33k'),/第 2 个选择位/);
 assert.doesNotMatch(examine('3.3V','0R'),/第 2 个选择位/);
});

