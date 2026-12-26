'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const {CircuitIndex}=require('../build/test/src/circuit');
const {activePoints,loopStudy}=require('../build/test/src/active-solver');
const {study}=require('../build/test/src/active-reading');
const {activePacket,checkActive}=require('../build/test/src/active-ai');
const {graph}=require('../build/test/src/pin-reading');
const {userChannel,manualTemplate}=require('../build/test/src/manual-channel');
const {validAnalysisContext}=require('../build/test/src/analysis');
const v=(a,value)=>({id:'V'+a,type:'V',a,b:null,value});
const r=(id,a,b,value)=>({id,type:'R',a,b,value});
const amp={id:'op',plus:'p',minus:'m',out:'o',gain:100000,low:.05,high:4.9};
const eq=(x,y,t=1e-7)=>assert(Math.abs(x-y)<t,x+' != '+y);
function setup(parts,groups,ref,pin,options){
 const ix=new CircuitIndex(parts.map(([ref,model,footprint,value,extra])=>({ref,id:ref,model,footprint,value,...extra})),
   groups.map(([name,contacts,id])=>({name,id:id||name,endpoints:contacts.split(' ').map(a=>{
     const [componentId,pin,pinName]=a.split(':');return {componentId,pin,pinName};
   })})));
 const g=graph(ix),p=ix.components.get(ref);
 return {ix,g,p,s:study(g,p,pin,options)};
}
test('非反相反馈与有限增益，输出限幅和差分残差独立自检',()=>{
 for(let i=1;i<=42;i++){
   const f=17*i*i,z=230+i,cmd=.019*i;
   const net=[r('f','o','m',f),r('z','m',null,z)];
   const a=activePoints([...net,v('p',cmd)],[amp]);
   assert(a.ok);assert.equal(a.points.length,1);assert.equal(a.unresolved,0);
   const gain=1/(1/amp.gain+z/(f+z));
   eq(a.points[0].dc.nodes.get('o'),Math.min(amp.high,Math.max(amp.low,gain*cmd)));
   eq(loopStudy(net,amp,'p').gain,gain);
   assert(a.points[0].voltageError<=1e-7);
 }
});
test('再生反馈保留三个直流候选，反相输入扫描及两级级联',()=>{
 const net=[r('f','o','p',22e3),r('t','p','ref',1e3),v('ref',1)];
 const a=activePoints([...net,v('m',1.05)],[amp]);
 assert(a.ok);assert.equal(a.points.length,3);
 const l=loopStudy(net,amp,'m');assert(l.regenerative&&l.input===-1&&l.atLow<l.atHigh);
 const b=activePoints([v('p',.93)],[{...amp,minus:'o'},{...amp,id:'b',plus:'o',minus:'k',out:'k'}]);
 assert(b.ok);assert.equal(b.points.length,1);
 eq(b.points[0].dc.nodes.get('k'),.93/(1+1e-5)**2);
});
test('沟道方向、工作区、反偏和缺失驱动的拒算',()=>{
 const m={id:'device',d:'d',g:'g',s:null,type:'NMOS',threshold:1,beta:.2,lambda:0};
 const parts=[v('u',5),r('pull','u','d',1000)];
 for(const [x,region] of [[.95,'截止'],[1.1,'饱和区'],[3,'三极区']]){
   const y=activePoints([...parts,v('g',x)],[],[m]);assert(y.ok,y.message);
   const p=y.points[0];assert.equal(p.fets[0].region,region);assert(p.currentError<=1e-12);
   eq((5-p.dc.nodes.get('d'))/1000,p.fets[0].amps,1e-10);
 }
 for(const z of [[v('d',-1),v('g',0)],parts,[...parts,v('g',3),v('g',4)]]){
   assert.equal(activePoints(z,[],[m]).ok,false);
 }
 assert(!activePoints(parts,[],[{...m,beta:NaN}]).ok);
 assert(!activePoints([v('p',1)],Array(5).fill(amp)).ok);
});
test('引脚表匹配与实际工作网络绑定，任意改名、改变阻值和调节电流',()=>{
 for(let i=0;i<45;i++){
   const a='IC'+(51+i),b='R'+(317+i),c='R'+(65+i),rt=220+i,rb=330+2*i;
   const {s}=setup([[a,'LM1117-ADJ','SOT-223'],[b,rt+''],[c,rb+'']],
     [['外侧'+i,a+':2:OUT '+b+':2'],['中点'+i,a+':1:ADJ '+b+':1 '+c+':2'],['GND',c+':1'],['6V',a+':3:VIN']],a,'1');
   assert(!s.warning,s.warning);
   for(const [j,t] of [rt,rt*1.1].entries())eq(s.metric.values[j],1.25*(1+rb/t)+60e-6*rb);
 }
});
function reg({model='LM1117',pkg='SOT223',pin='ADJ',other={},extra='',load=0,value}={}){
 return setup([['IC37',model,pkg,value,other],['R91','1k'],['R92','1k'],['J22','source']],
   [['tap','IC37:1:'+pin+' R91:1 R92:1'+extra],['foo','IC37:2 R91:2'],['in','IC37:3'],['GND','R92:2']],'IC37','1',{load});
}
test('不因库名、相似后缀、错误脚名、冲突封装、额外驱动或超载而误算',()=>{
 for(const conf of [{model:'LM1117-3.3'},{model:'XLM1117'},{pkg:'DFN8'},{pin:'GND'},{value:'LM1117-5.0'},
   {other:{symbolConflict:'冲突'}},{other:{excluded:'dnp'}},{extra:' J22:1'},{load:800}])
   assert(!reg(conf).s?.metric,JSON.stringify(conf));
});
test('用户手册通道绑定非数字脚号和专有模型，不允许跨元件或缺页',()=>{
 const {ix,g,p}=setup([['U45','OPA-CUSTOM','BOX5'],['R81','10k'],['R31','3k'],['J2','input']],
   [['GND','U45:E:VSS R31:1'],['return','U45:C:IN- R81:1 R31:2'],['edge','U45:D:OUT R81:2'],
    ['unused supply label','U45:A:VDD'],['drive','U45:B:IN+ J2:8']],'U45','C');
 const x={...JSON.parse(manualTemplate(p)),document:'示例',page:9,plus:'B',minus:'C',output:'D',supply:'A',ground:'E',
   supplyV:4,cmMinV:0,cmMaxV:3.8,gain:9999,lowV:.2,highV:3.7};
 const bind=(o={})=>userChannel(g,p,'C',JSON.stringify({...x,...o}));
 const out=study(g,p,'C',{drive:.7},bind());
 assert(!out.warning,out.warning);
 eq(out.metric.values[0],.7/(1/9999+3/13));
 assert(!study(g,ix.components.get('J2'),'C',{},bind()));
 for(const item of [{page:null},{model:'X'},{plus:'C'},{plus:'D',output:'B'},{gain:0},{lowV:4},{ground:'Z'}])assert.throws(()=>bind(item));
});
test('两路独立驱动的双运放按通道分开，跨通道脚名冲突停算',()=>{
 const read=pin=>setup([['U18','LMV358','SOIC-8'],['J2','stimulus']],
   [['vcc','U18:8:VCC'],['GND','U18:4:GND'],['buffer','U18:7:2OUT U18:6:2IN-'],['command','U18:5:'+pin+' J2:1']],'U18','5',{drive:1.25});
 const a=read('2IN+').s;
 assert(!a.warning,a.warning);eq(a.metric.values[0],1.25/1.00001);
 assert(read('1IN+').s.warning);
});
test('设定电阻并联、边界以及两个干扰支路，不能凭网名声称恒流',()=>{
 const calc=(r,other='')=>setup([['U99','MCP73832','SOT23-5'],['R20',r],['R21','10k'],['J4','']],
   [['X','U99:5:PROG R20:1'+other],['GND','U99:2 R20:2 R21:2'],['supply','U99:4'],['source','U99:3']],'U99','5').s;
 eq(calc('10k',' R21:1').metric.values[0],200);
 assert(calc('67k').metric);assert(calc('2k').metric);
 for(const r of ['68k','1k','0','DNP'])assert(!calc(r).metric);
 assert(!calc('10k',' J4:1').metric);
});
test('源极接地的开关和固定栅极的双侧网络独立推演',()=>{
 const m=setup([['Q52','2N7002','SOT23'],['R37','1k']],
   [['GND','Q52:2:S'],['drain','Q52:3:D R37:1'],['5V','R37:2'],['ctrl','Q52:1:G']],'Q52','3').s;
 assert(!m.warning,m.warning);assert(m.metric.values[0]<.1);eq(m.metric.values[1],5);
});
test('有源盲题不泄露求解值，错单位、反向、未知引用与手册外断言被隔离',()=>{
 const {ix,s}=reg(),packet=activePacket(ix,s,false);
 assert(validAnalysisContext(packet.context));
 const [a,b]=s.metric.values;
 assert(!packet.preview.includes(String(a))&&!packet.preview.includes(String(b)));
 const answer=(x=a,y=b)=>'【A|'+x+'|'+y+'】调节脚流出电流会抬高设定值。';
 const check=(answer,citations=packet.required)=>checkActive(packet,{answer,citations}).issues.length;
 assert.equal(check(answer()),0);assert(check(answer(),['N1']));assert(check(answer(b,a)));
 for(const bad of [answer(a*1000),answer('2 V'),answer('NaN'),answer()+'板上已经实测正常。',answer()+'【A|1|2】'])
   assert(check(bad),bad);
});
