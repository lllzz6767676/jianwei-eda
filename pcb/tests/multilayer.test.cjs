const test=require('node:test'),assert=require('node:assert/strict');
const {parseBoard}=require('../build/check/model');
const {Study}=require('../build/check/study');
const {readPad,readPart}=require('../build/check/readout');
const {facts,validate,request,models}=require('../build/check/reviewer');
const {RouteIndex}=require('../build/check/follow');
const part=(ref,x,nets,model='')=>({
  id:ref,ref,x,y:200,layer:1,angle:0,locked:false,model,footprint:'',value:'',
  pads:nets.map((net,i)=>({id:ref+'.'+(i+1),num:String(i+1),net,x,y:200+i*24,w:16,h:16,drill:0,angle:0,rect:true}))
});
const board=parts=>({name:'test',key:'test',parts,tracks:[],vias:[],layers:[1,2,15,16],
  outline:{left:0,right:1200,top:1000,bottom:0,polygon:[],radius:0,exact:true},keepouts:[],pours:[],pairs:[],widths:[],warnings:[]});
const pad=(s,id)=>readPad(s,s.pads.get(id));
const atom=(type,id,b)=>JSON.stringify({type,id})+'||'+JSON.stringify(b)+'|';
test('单层多边形即使接口返回孔径也不是通孔，轮廓只计一次旋转',async()=>{
  const {component}=require('../build/check/live');
  const pin=layer=>({getState_Layer:()=>layer,getState_Pad:()=>['POLYGON',[20,30,'L',50,30,50,40,20,40,20,30]],
    getState_Hole:()=>['ROUND',6],getState_Rotation:()=>90,getState_X:()=>35,getState_Y:()=>35,
    getState_PrimitiveId:()=>'a'+layer,getState_PadNumber:()=>String(layer),getState_Net:()=>'N'});
  const p=await component({getState_OtherProperty:()=>({}),getState_PrimitiveId:()=>'x',getAllPins:async()=>[pin(1),pin(2),pin(12)],
    getState_ManufacturerId:()=>'chip',getState_Designator:()=>'U1',getState_Layer:()=>1,getState_X:()=>0,getState_Y:()=>0,
    getState_Rotation:()=>0,getState_PrimitiveLock:()=>false,getState_Footprint:()=>undefined});
  assert.deepEqual(p.pads.map(a=>a.drill),[0,0,6]);
  assert.deepEqual(p.pads.map(a=>[a.w,a.h,a.angle]),[[30,10,0],[30,10,0],[30,10,0]]);
});
test('独立焊盘保留真实选择 ID，重号、未编号与无网均可点，不抢占封装目标',()=>{
  const p=(id,x,net,num)=>atom('PAD',id,{layerId:1,num,centerX:x,centerY:200,padType:'TEST',netName:net,defaultPad:{padType:'RECT',width:10,height:10}});
  const raw=[atom('DOCHEAD','',{docType:'PCB',uuid:'t'}),atom('COMPONENT','J1',{x:200,y:200}),
    atom('COMPONENT','R9',{x:410,y:200}),p('t1',235,'N','1'),p('t2',251,'N','1'),p('t3',320,'')].join('\n');
  const l=[part('J1',200,['N']),part('R9',410,['N'])],b=parseBoard(raw,'test',l);
  assert.equal(l.length,2);assert.equal(b.parts.length,5);
  const s=new Study(b),i=new RouteIndex(b);
  const {partCount,report}=require('../build/check/coach');
  assert.equal(partCount(s),'2 件 + 3 个独立焊盘');
  assert.equal(partCount(s,new Set(['t1','J1'])),'1 件 + 1 个独立焊盘');
  assert.match(report(s),/\n2 件 \+ 3 个独立焊盘 · /);
  assert.notEqual(s.parts.get('t1').ref,s.parts.get('t2').ref);
  assert.equal(i.padOf({primitiveId:'t1',primitiveType:'Pad'}),'t1');
  assert.equal(i.padOf({primitiveId:'t1',net:'other'}),undefined);
  assert.equal(pad(s,'J1.1').peer.part.ref,'R9');
  assert.equal(pad(s,'t1').net.name,'N');
  assert.equal(pad(s,'t3').peer,undefined);
  assert.equal(readPart(s,s.parts.get('t2')).label,'独立测试点');
});
test('圆形独立测试点的偏心短线可选中，跨线、异层、偏出中心区和重叠时不误选',()=>{
  const make=(id,x)=>atom('PAD',id,{layerId:2,num:'TP',centerX:x,centerY:200,padType:'TEST',netName:'PG',defaultPad:{padType:'ELLIPSE',width:24,height:24}});
  const head=atom('DOCHEAD','',{docType:'PCB',uuid:'t'}),point={x:200,y:200};
  function select(a,b,layer=2,extra=''){
    const doc=parseBoard([head,make('tp',200),extra].join('\n'),'test');
    doc.tracks=[{id:'line',net:'PG',layer,a:{x:a,y:200},b:{x:b,y:200},width:10}];
    return new RouteIndex(doc).padAtTrack({primitiveId:'line',net:'PG'},point);
  }
  assert.equal(select(195,197),'tp');
  assert.equal(select(188,215),undefined);
  assert.equal(select(190,193),undefined);
  assert.equal(select(195,197,1),undefined);
  assert.equal(select(195,197,2,make('other',201)),undefined);
});
test('分压采样可以叫 VBAT，共享供电网仍按电源处理',()=>{
  const b=board([part('U1',75,['VBAT','VCC'],'AT32F415'),part('R1',160,['VCC','VBAT']),
    part('R2',210,['VBAT','GND']),part('C1',315,['VCC','GND'])]);
  const s=new Study(b);assert.equal(s.nets.get('VBAT').kind,'模拟');
  assert.match(pad(s,'U1.1').how,/分压/);
  assert.match(pad(s,'U1.1').placement,/下臂 R2.*参考地.*R2\.1 直距/);
  b.parts.push(part('J1',410,['VBAT']));
  assert.equal(new Study(b).nets.get('VBAT').kind,'供电');
});
test('取样串阻两端分网，必须有同一稳压器和电感输出佐证',()=>{
  const b=board([part('U9',50,['FB-5V','SW-5V','VIN'],'TPS54540'),part('L2',110,['SW-5V','5V']),
    part('R1',175,['5V','mid']),part('R2',240,['mid','GND']),part('R3',315,['mid','FB-5V'])]);
  const s=new Study(b);
  assert.match(pad(s,'U9.1').how,/经 R3 到 U9\.1/);
  assert.equal(pad(s,'U9.1').peer.part.ref,'R3');
  assert.match(pad(s,'U9.1').placement,/R1、R2、R3.*U9\.1 到 R3\.2 直距/);
  b.parts[1].pads[1].net='3V3';assert.equal(new Study(b).nets.get('FB-5V').divider,undefined);
});
test('桥臂自举和栅极各有回路，不能把同相直连电容说成串阻',()=>{
  const b=board([part('U1',100,['VB_A','VS_A','HO_A'],'FD6288'),part('C1',160,['VB_A','VS_A']),
    part('Q1',220,['VS_A','gateA','VCC']),part('Q2',280,['VS_A','GND']),part('R1',330,['HO_A','gateA'])]);
  const s=new Study(b),n=s.nets.get('VB_A');
  assert.equal(n.kind,'自举');assert.match(pad(s,'U1.3').how,/经 R1 到 Q1\.2/);
  const drive=facts(s,undefined,s.nets.get('HO_A'),s.pads.get('U1.3'));
  assert.match(pad(s,'U1.3').how,/沿 VS_A.*U1\.2.*浮动/);
  assert.match(pad(s,'U1.3').placement,/R1\.2 到 Q1\.2 直距/);
  const gate=verify=>JSON.stringify({check:'loop',evidence:'E3',why:'需要确认高侧栅极回路完整。',verify});
  assert.throws(()=>validate(gate('沿高侧源极直接返回电源地。'),drive),/浮动/);
  assert.throws(()=>validate(gate('沿栅极电阻追踪至源极，核对浮动端。'),drive),/浮动/);
  assert.equal(validate(gate('核对栅极串阻，再沿源极追踪至同相浮动端。'),drive).key,'loop');
  const f=facts(s,undefined,n,s.pads.get('U1.1'));
  const msg=(why,verify)=>JSON.stringify({check:'loop',evidence:'E3',why,verify});
  assert.equal(validate(msg('自举回路无串阻，需核对充放电路径。','检查电容两端的回流。'),f).key,'loop');
  assert.throws(()=>validate(msg('自举路径有串阻。','检查电容回流路径。'),f),/串阻/);
  assert.throws(()=>validate(msg('自举回路无串阻。','检查串联电阻的封装。'),f),/串阻/);
  b.parts[1].pads[1].net='VS_B';assert(!new Study(b).nets.get('VB_A').boot);
});
test('存储卡时钟多层线段和内层铜区只提示核对，不能代表跨分割或路径连通',()=>{
  const net='SDMMC1_CK',b=board([part('U1',100,[net],'STM32H743'),part('J1',350,[net])]);
  b.tracks=[1,15].map((layer,i)=>({id:'l'+i,net,layer,w:6,a:{x:100+140*i,y:200},b:{x:240+110*i,y:200}}));
  b.copperAreas=[{layer:15,net:'GND'},{layer:15,net:'3V3'}];
  const s=new Study(b),r=pad(s,'U1.1');
  assert.equal(r.net.kind,'时钟');assert.match(r.how,/命令线.*内层1.*分割/);
  assert.equal(r.route,undefined);
  const f=facts(s,undefined,r.net,s.pads.get('U1.1'));
  for(let i=0;i<models.length;i++){
    const q=JSON.stringify(request(i,f));assert.match(q,/存储卡时钟时序与换层回流/);assert.doesNotMatch(q,/SDMMC1|STM32H743/);
  }
  assert.throws(()=>validate(JSON.stringify({check:'digital',evidence:'E2',why:'时钟已经跨越了分割。',verify:'检查时钟的参考地。'}),f),/实际路径/);
});
test('采样脚显示实际滤波元件位置，不能单凭线长判定建立时间',()=>{
  const b=board([part('U1',100,['BAT_ADC'],'STM32F103'),part('R1',170,['VCC','BAT_ADC']),
    part('R2',210,['BAT_ADC','GND']),part('C1',315,['GND','BAT_ADC'])]);
  const s=new Study(b),end=s.pads.get('U1.1'),f=facts(s,undefined,s.nets.get('BAT_ADC'),end);
  assert.match(pad(s,'U1.1').placement,/滤波电容 C1.*源阻抗.*C1\.2 直距/);
  const msg=verify=>JSON.stringify({check:'analog',evidence:'E2',why:'滤波影响采样建立时间。',verify});
  assert.throws(()=>validate(msg('检查走线长度是否满足建立时间。'),f),/采样建立/);
  assert.throws(()=>validate(msg('检查分压中点是否直接接地。'),f),/采样中点/);
  assert.throws(()=>validate(msg('确认滤波电容无虚焊。'),f),/焊接质量/);
  assert.equal(validate(msg('按分压源阻抗和滤波电容核对采样建立时间。'),f).key,'analog');
});
test('仅归一化明确的模数转换术语，路径和链接仍拒绝',()=>{
  const f=[{text:'模拟节点接主控，需核对采样条件',tags:['analog']}];
  const msg=verify=>JSON.stringify({check:'analog',evidence:'E1',why:'分压采样易受干扰。',verify});
  assert.match(validate(msg('核对主控的a/d输入端。'),f).verify,/模数转换输入/);
  assert.throws(()=>validate(msg('核对路径foo/a/d输入端。'),f));
  assert.throws(()=>validate(msg('核对网址https://a/d转换。'),f));
});
