'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {pointPacket,answerIssue}=require('../build/test/src/point-answer');

function drawing(near=false){
 const parts=[
  {ref:'R21',value:'68',model:'R'},
  {ref:'T7',model:'N-MOSFET'},
  {ref:'R88',value:'47k',model:'R'},
  {ref:'J9',model:'connector'},
  {ref:'D2',model:'LED'},
  {ref:'V7',model:'private-rail-neighbour'},
 ].map((x,i)=>({...x,id:'private-id-'+i,description:'unrelated note',productUrl:'https://example.invalid'}));
 const end=(i,n,name)=>({componentId:parts[i].id,pin:String(n),pinName:name});
 const wires=[
  ['CTL_A',[end(0,1),end(1,1,'G')]],
  ['CTL_B',[end(0,2),end(3,1)]],
  ['GND',[end(1,2,'S'),end(2,2),end(5,1)]],
  ['RETURN',[end(1,3,'D'),end(4,2,'K')]],
  ['VCC',[end(4,1,'A'),end(5,2)]],
 ].map(([name,endpoints],i)=>({id:'net-id-'+i,name,endpoints}));
 wires[near?0:1].endpoints.push(end(2,1));
 const focus=(i=0,expert=false)=>({ix:new CircuitIndex(parts,wires),key:'component:'+parts[i].id,expert});
 return {parts,wires,focus};
}
const reply=(answer,citations=['N1','N2'])=>({answer,citations,groundStatus:'linked'});
test('同一位号换接下拉端，只有真实控制路径可以决定所在侧',()=>{
 const a=pointPacket(drawing(true).focus()),b=pointPacket(drawing(false).focus());
 assert(a.gateR&&b.gateR);
 const fet=pointPacket(drawing(false).focus(1,false));
 assert.match(fet.question,/CTL_B 经 R21 到 CTL_A/);
 assert.match(answerIssue(fet,reply('T7.1 接 CTL_A，CTL_A 经 R21 到栅极，控制导通。',fet.context.nets.map(n=>n.id))),/控制方向/);
 assert.match(a.context.anchors.join(' '),/R88 接栅极侧/);
 assert.match(b.context.anchors.join(' '),/R88 在输入侧 CTL_B/);
 assert.deepEqual(b.gateLinks,[{near:'CTL_A',far:'CTL_B',ref:'R21'}]);
 assert.doesNotMatch(JSON.stringify(b.context),/private-|unrelated note|example\.invalid|V7|RETURN/);
 assert.equal(answerIssue(b,reply('R21.1 接 CTL_A，R21.2 接 CTL_B，控制信号从 CTL_B 经 R21 到 T7 栅极。')),'');
 for(const text of ['栅极控制 LED 的负载电流经 R21。','CTL_A 经 R21 到 T7 栅极。','栅极同网的 T7.1 接 CTL_B。','栅极还连 T7.9。']){
  assert(answerIssue(b,reply('R21.1 接 CTL_A，R21.2 接 CTL_B，'+text)),text);
 }
});
test('阻值、引用、警告和身份冲突不能被有效脚号掩盖',()=>{
 const d=drawing(),p=pointPacket(d.focus(2,true));
 const a='R88.1 接 CTL_B，R88.2 接 GND，无人驱动时有下拉作用。';
 assert.equal(answerIssue(p,reply(a)),'');
 assert(answerIssue(p,reply(a+'提供低阻参考。')));
 for(const phrase of ['不构成低阻通路。','不会形成低阻通路。','不能提供低阻参考。']){
  assert.equal(answerIssue(p,reply(a+phrase)),'');
  assert(answerIssue(p,reply(a+phrase+'这里提供确定的低阻参考。')));
 }
 assert(answerIssue(p,reply(a,['N1'])));
 assert(answerIssue(p,reply(a,['N1','N1','N2'])));
 assert(answerIssue(p,{...reply(a),warnings:['冲突']}));
 d.parts.push({...d.parts[0],id:'duplicate'});
 assert.equal(pointPacket(d.focus()),undefined);
 d.parts.pop();
 d.parts[0].symbolConflict='unmatched';
 assert.equal(pointPacket(d.focus()),undefined);
 d.parts[0].symbolConflict=undefined;d.parts[0].excluded='dnp';
 assert.equal(pointPacket(d.focus()),undefined);
});
test('点脚限定到本脚本网络，重复归属或敏感网名不发送；零欧不得作为限流依据',()=>{
 const d=drawing(),pin={id:d.parts[0].id,pin:'2',net:d.wires[1].id};
 const p=pointPacket({...d.focus(),pin});
 assert.equal(p.context.target,'R21.2');
 assert.match(p.context.nets[0].line,/^CTL_B = R21\.2/);
 assert.equal(pointPacket({...d.focus(),pin:{...pin,net:d.wires[0].id}}),undefined);
 assert.equal(pointPacket({...d.focus(),pin:{...pin,pin:'3'}}),undefined);
 d.parts[0].value='0';
 assert.equal(pointPacket(d.focus()).gateLinks.length,0);
 d.wires[2].endpoints.push(d.wires[1].endpoints[0]);
 assert.equal(pointPacket({...d.focus(),pin}),undefined);
 d.wires[2].endpoints.pop();
 d.wires[1].name='https://example.invalid/private';
 assert.equal(pointPacket(d.focus()),undefined);
});
test('同网信号不会绕行偏置电阻，带脚名、缩写、换位号也能识别',()=>{
 const d=drawing(true);
 d.wires[0].endpoints.push({componentId:d.parts[3].id,pin:'P42',pinName:'GATE'});
 const p=pointPacket(d.focus(3,true));
 const a='J9.P42 接 CTL_A，J9.1 接 CTL_B。';
 const cites=p.context.nets.map(x=>x.id);
 assert.equal(answerIssue(p,reply(a+'J9.P42 经 R88 接 GND。',cites)),'');
 for(const wrong of ['P42(GATE) 经 R88 接 CTL_A','J9.P42 经 R88 的 47k 端接 T7.1','CTL_A 通过 R88 连到 T7.1']){
  assert.match(answerIssue(p,reply(a+wrong,cites)),/同网端点/);
 }
});
test('两种阅读深度、网络与 PCB 均独立构造请求，局部数据不带文件信息',()=>{
 const d=drawing(),a=pointPacket(d.focus()),b=pointPacket(d.focus(0,true));
 assert.equal(a.context.audience,'beginner');assert.equal(b.context.audience,'engineer');
 assert.notEqual(a.question,b.question);
 const q=pointPacket({...d.focus(),key:'net:'+d.wires[1].id,pcb:true});
 assert.equal(q.context.scope,'net');assert.equal(q.context.target,'CTL_B');
 assert.match(q.question,/PCB/);
 assert.doesNotMatch(JSON.stringify(q.context),/private-rail-neighbour/);
 const grounded='R21.2 接 CTL_B，连接器和电阻这一端同网。';
 assert.equal(answerIssue(q,reply(grounded,['N1'])),'');
 assert(answerIssue(q,reply(grounded+'这里接着 T7 栅极。',['N1'])));
 assert(answerIssue(q,reply(grounded+'信号经 R21 到 CTL_A。',['N1','N2'])));
 assert(answerIssue(q,reply(grounded+'CTL_B 是开关的控制脚。',['N1'])));
 assert(answerIssue(q,reply(grounded+'R21.2 接 T7.1。',['N1','N2','N3'])));
 assert.equal(pointPacket({...d.focus(),key:'net:missing'}),undefined);
 assert.equal(pointPacket({...d.focus(),key:'component:infer-from-ref'}),undefined);
});
