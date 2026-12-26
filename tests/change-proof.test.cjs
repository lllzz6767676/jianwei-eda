'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {prove,auditPhysical}=require('../build/test/src/change-proof');
const {parseQuestion,pointFor,evidence}=require('../build/test/src/proof-widget');
const {diagnosticPacket}=require('../build/test/src/transfer-ai');
const {drawing}=require('../build/test/src/rehearsal');
function make(opt={}){
 const a={id:'a',ref:'R83',value:'6k',model:''};
 const b={id:'b',ref:'R42',value:'3k',model:'',...opt.b};
 const j={id:'j',ref:'JP82',model:opt.model||'SMT JUMPER NC 3',footprint:'3PAD'};
 const u={id:'u',ref:'U7',model:'IO'},x={id:'x',ref:'J88',model:'header'};
 const net=(name,...pairs)=>({id:name,name,endpoints:pairs.map(t=>({componentId:t[0],pin:t.slice(1)}))});
 const nets=[net('LEFT','a1','u1','x1'),net('RIGHT','b1','u2','x2'),net('FA','a2','j1'),net('FBX','b2','j3'),
  net('VDD','j2','u3'),net('OTHER','x3','u4')];
 if(opt.split){nets[3]=net('VCC','b2','x4');nets.push(net('NC','j3'));}
 if(opt.alias)nets.push({...net('dupe','x5'),name:'RIGHT'});
 if(opt.duplicate)nets[1].endpoints.push({componentId:'a',pin:'1'});
 const ix=new CircuitIndex([a,b,j,u,x],nets),at={id:'a',pin:'1',net:'LEFT'};
 const plan={at,change:{type:'move',net:'RIGHT'}};
 const pads=nets.flatMap(n=>n.endpoints.map(t=>[ix.components.get(t.componentId).ref,t.pin,n.name]));
 return {ix,plan,pads};
}
test('renaming and unequal values, minimal single-pole interventions, restore original',()=>{
 const {ix,plan}=make(),raw=JSON.stringify(drawing(ix)),r=prove(ix,plan);
 assert.equal(r.sides[1].afterEq.ohms,2000);
 assert.equal(r.checks.filter(c=>c.state==='flip').length,4);
 assert.equal(r.checks[0].sides[1].afterEq.ohms,3000);
 assert.equal(r.checks[0].sides[0].beforeEq,undefined);
 assert.equal(r.checks[1].sides[1].afterEq.ohms,6000);
 assert.equal(JSON.stringify(drawing(ix)),raw);assert.deepEqual(prove(ix,plan),r);
});
test('wrong rail, unknown resistance and explicit DNP cannot produce a parallel value',()=>{
 for(const opt of [{split:true},{b:{value:'?'}},{b:{excluded:'dnp'}},{b:{excluded:'no-bom'}}]){
  const {ix,plan}=make(opt),p=prove(ix,plan);
  assert(!p.sides[1].afterEq||p.sides[1].afterEq.count===1);
  assert(!p.headline.includes('并联'));
 }
});
test('a change of an unrelated pin is tolerable, source-side missing or swapped pad retracts the result',()=>{
 const {ix,plan,pads}=make();
 for(const net of ['VDD','FBX','FA','RIGHT','LEFT','OTHER']){
  const contacts=pads.filter(p=>p[2]!==net);
  const result=prove(ix,plan,auditPhysical(ix,contacts));
  assert.equal(result.status,net==='OTHER'?'ready':'blocked');
  if(net!=='OTHER')assert(!result.headline&&!result.checks&&!result.volts);
 }
 const altered=pads.map(([r,p,n])=>[r,p,n==='FA'?'FBX':n==='FBX'?'FA':n]);
 assert.equal(prove(ix,plan,auditPhysical(ix,altered)).status,'blocked');
 const valid=auditPhysical(ix,pads);
 const p=prove(ix,plan,valid);
 assert.equal(p.status,'ready');assert(evidence(ix,p,undefined,{},valid).nets.every(n=>n.pads.length));
});
test('single verified question does not ignore additional instructions, unknown refs or duplicate names',()=>{
 const {ix,plan}=make();
 const q='把 R83 的第 1 脚从 LEFT 改到 RIGHT，原来的上拉还在吗？';
 assert.deepEqual(parseQuestion(ix,q),plan);
 for(const text of [q+'再改 J88',q.replace('R83','R1'),q.replace('LEFT','FA'),q.replace('RIGHT','BAD')])assert.throws(()=>parseQuestion(ix,text));
 assert.throws(()=>parseQuestion(make({alias:true}).ix,q));
 assert.throws(()=>prove(make({duplicate:true}).ix,plan));
});
test('assistant must name an actual flipping condition and cite exactly its paths',()=>{
 const {ix,plan}=make(),p=prove(ix,plan);
 const q=diagnosticPacket(p);
 const citations=q.context.nets.filter(n=>n.line.includes('JP82.')).map(n=>n.id);
 assert.equal(q.check({answer:'C1',citations}).issues.length,0);
 for(const bad of [{answer:'C77',citations},{answer:'C1',citations:['N999']},{answer:'C1',citations:[...citations,'N0']},
  {answer:'C1',citations,error:'bad'},{answer:'C1。一定失效',citations},{answer:'C1',citations,groundStatus:'unverified'}])
  assert(q.check(bad).issues.length);
 assert(!q.preview.includes('2000')&&!q.preview.includes('2 kΩ'));
});
test('a change of resistance with an input terminal that lacks a second end is not an actionable proof',()=>{
 const {ix,plan}=make();
 const broken=new CircuitIndex([...ix.components.values()], [...ix.nets.values()].map(n=>n.id==='FA'?{...n,endpoints:n.endpoints.filter(e=>e.componentId!=='a')}:n));
 assert.throws(()=>prove(broken,plan),/端点|引脚|两脚/);
});
test('three-way selector cannot be used as two simultaneously closed bridges',()=>{
 const {ix,plan}=make({model:'SPDT JUMPER switch select one'});
 const p=prove(ix,plan);assert(!p.headline.includes('并联')&&!p.checks.some(x=>x.state==='flip'));
});
test('changing the target cannot claim a flip based only on omitting an unrelated branch',()=>{
 const {ix}=make();
 const p=prove(ix,{at:pointFor(ix,'J88','1'),change:{type:'move',net:'RIGHT'}});
 assert.equal(p.checks.filter(c=>c.state==='flip').length,0);
});
test('values must remain unambiguous in the change request',()=>{
 const {ix,plan}=make();
 for(const ohms of ['1nF','NaN','0','6k','-2k','10k 22k'])assert.throws(()=>prove(ix,{at:plan.at,change:{type:'value',ohms}}));
});
test('time budget requires external bias knowledge and stays dimensionally consistent',()=>{
 const {riseBudget}=require('../build/test/src/pull-rise');
 const v={pf:'100',ns:'300',external:'0'};
 const a=riseBudget(2350,v),b=riseBudget(4700,v);
 assert(a.meets&&!b.meets);assert(Math.abs(a.time-199.114997)<.00001);
 assert.equal(b.time,2*a.time);assert.equal(a.limit,2*b.limit);
 assert.equal(riseBudget(4700,{...v,external:'4700'}).time,a.time);
 for(const external of ['','?','-2','Infinity','4k7','22V'])assert.throws(()=>riseBudget(4700,{...v,external}));
});
