const test=require('node:test');
const assert=require('node:assert/strict');
const {RouteIndex,SnapCursor,dimmedSilk}=require('../build/check/follow');
const {Study}=require('../build/check/study');
const {netTip}=require('../build/check/tips');

const board={parts:[{id:'c5',pads:[
  {id:'p',net:'NRST',x:1701.5,y:-300},
  {id:'q',net:'OSC_OUT',x:1701.5,y:-100},
  {id:'g',net:'GND',x:1658.5,y:-100},
  {id:'empty',net:'',x:0,y:0}]}],
  tracks:[{id:'t',net:'OSC_IN',a:{x:1700.1,y:180.1},b:{x:1850,y:330},arc:0}],
  vias:[{id:'v',x:4110,y:-270,net:'SWCLK'}]};
const routes=new RouteIndex(board);
const read=(primitiveId,primitiveType='Pad')=>({primitiveId,primitiveType});
const hit=id=>async()=>read(id);
const reset={x:1701.46,y:-300},xtal={x:1701.46,y:-100};

test('点元件读布局，点带网络的焊盘优先读走线，空脚退回元件',()=>{
  assert.deepEqual(routes.selected(read('c5','Component')),{id:'c5'});
  assert.deepEqual(routes.selected({...read('p'),parentComponentPrimitiveId:'c5'}),{net:'NRST'});
  assert.deepEqual(routes.selected(read('empty')),{id:'c5'});
  assert.equal(routes.selected(read('other')),undefined);
});
test('4.1.128 实机坐标 · 点击 USB 走线覆盖的焊盘中心能区分同网 6、8 脚和相邻 7 脚',()=>{
  const sample=require('../examples/stm32.json'),idx=new RouteIndex(sample);
  for(const [id,y,pad] of [['e809',50,'e33e42'],['e559',10,'e33e44'],['e613',30,'e33e43']]){
    assert.equal(idx.padAtTrack(read(id,'Track'),{x:1325,y}),pad);
  }
  const track=read('e809','Track');
  assert.equal(idx.padAtTrack(track,{x:1310,y:50}),'e33e42');
  assert.equal(idx.padAtTrack(track,{x:1325,y:40}),undefined);
  assert.equal(idx.padAtTrack(track,{x:1325,y:10}),undefined);
  assert.equal(idx.padAtTrack(track,{x:1300,y:50}),undefined);
  assert.equal(idx.padAtTrack({...track,net:'GND'},{x:1325,y:50}),undefined);
  assert.deepEqual(idx.selected(track),{net:'USB_D+_PA12'});
});
test('单击过线、背面走线或有歧义的焊盘保留整网，通孔允许跨面',()=>{
  const p={id:'pin',x:0,y:0,w:15,h:24,net:'VBUS',angle:45,drill:0};
  const t={id:'line',net:'VBUS',a:{x:0,y:0},b:{x:40,y:0},layer:1};
  const match=(pins,track)=>new RouteIndex({parts:[{id:'part',pads:pins,layer:1}],tracks:[track],vias:[]})
    .padAtTrack(read('line','Track'),{x:0,y:0});
  assert.equal(match([p],{...t,a:{x:-20,y:0}}),undefined);
  assert.equal(match([p],{...t,layer:2}),undefined);
  assert.equal(match([{...p,drill:6}],{...t,layer:2}),'pin');
  assert.equal(match([p,{...p,id:'alt'}],t),undefined);
  assert.equal(match([{...p,net:'GND'}],t),undefined);
});
test('从焊盘吸附到拖线，不因经过别的焊盘或静止重复切换',async()=>{
  const cursor=new SnapCursor(routes);
  assert.equal(await cursor.sample(reset,hit('p'),0),'NRST');
  assert.equal(await cursor.sample(reset,async()=>assert.fail('静止应跳过命中查询'),80),undefined);
  assert.equal(await cursor.sample({x:1700,y:-100},hit('q'),200),undefined);
  assert.equal(await cursor.sample({x:1700,y:-100},hit('q'),650),undefined);
  assert.equal(await cursor.sample(undefined,hit('p'),760),undefined);
  assert.equal(await cursor.sample({x:1658.54,y:-100},hit('g'),880),'GND');
});
test('实测坐标回归 · NRST 经过同轴的 OSC_OUT 保持原提示，取消后在该处起线可切换',async()=>{
  let live=true,checks=0;
  const cursor=new SnapCursor(routes,async()=>{checks++;return live});
  assert.equal(await cursor.sample(reset,hit('p'),0),'NRST');
  assert.equal(await cursor.sample(xtal,hit('q'),700),undefined);
  assert.equal(await cursor.sample(xtal,hit('q'),1050),undefined);
  live=false;
  await cursor.sample({x:1830,y:-350},hit('nothing'),1600);
  assert.equal(await cursor.sample(xtal,hit('q'),1700),'OSC_OUT');
  assert.equal(checks,2);
  const uncertain=new SnapCursor(routes);
  await uncertain.sample(reset,hit('p'),0);
  assert.equal(await uncertain.sample(xtal,hit('q'),1000),undefined);
});
test('续接线段和过孔，拒绝仅擦过线边、延长线和网名不符的命中',async()=>{
  const cursor=new SnapCursor(routes);
  assert.equal(await cursor.sample({x:1775.0958,y:255.0958},hit('t'),0),'OSC_IN');
  assert.equal(routes.snapped({x:1775,y:257},read('t')),undefined);
  assert.equal(routes.snapped({x:1875,y:355},read('t')),undefined);
  assert.equal(routes.snapped(reset,{...read('p'),net:'GND'}),undefined);
  const via={x:4110,y:-270};
  assert.equal(await cursor.sample(via,hit('v'),100),undefined);
  assert.equal(await cursor.sample(via,hit('v'),165),'SWCLK');
  cursor.reset();
  assert.equal(await cursor.sample(via,hit('v'),850),undefined);
});
test('落线回读 Track ID，混合批次不猜网络，差分成对落线优先保留起线网络',()=>{
  const a=read('t','Track'),b=read('v','Via');
  assert.equal(routes.committed([a,a]),'OSC_IN');
  assert.equal(routes.committed([b]),'SWCLK');
  assert.equal(routes.committed([a,b]),undefined);
  assert.equal(routes.committed([a,b],'SWCLK'),'SWCLK');
  assert.equal(routes.committed([{...a,net:'NRST'}]),undefined);
  assert.equal(routes.committed([read('void','Line')]),undefined);
  assert.equal(routes.committed([read('c5','Component')]),undefined);
  assert.equal(routes.committed([{...read('new','Arc'),net:'NRST'}]),'NRST');
});
test('丝印明暗只辅助排除误切，样本不足或颜色不明不下结论',()=>{
  const swatch=(r,g,b,n=50)=>new Uint8ClampedArray(Array(n).fill([r,g,b,255]).flat());
  assert.equal(dimmedSilk(swatch(63,51,0),'#ffcc00'),true);
  assert.equal(dimmedSilk(swatch(255,204,0),'#FFCC00'),false);
  assert.equal(dimmedSilk(swatch(63,51,0,2),'#ffcc00'),undefined);
  assert.equal(dimmedSilk(swatch(0,0,0),'#000000'),undefined);
  assert.equal(dimmedSilk(swatch(20,10,80),'none'),undefined);
});
test('同类不同线分别显示实际引脚、配对网络和避让对象',()=>{
  const s=new Study(require('../blank.cjs')),tip=name=>netTip(s,s.nets.get(name));
  assert.match(tip('NRST').how,/U1 的 7 脚.*C5\.2.*另一端就近接地/);
  assert.match(tip('OSC_IN').how,/5 脚.*X1\.1.*C11/);
  assert.match(tip('OSC_OUT').how,/6 脚.*X1\.3.*C12/);
  assert.match(tip('USB_D+_PA12').how,/U1\.33.*USB_D-_PA11/);
  assert.match(tip('USB_D-_PA11').how,/U1\.32.*USB_D\+_PA12/);
  assert.match(tip('PA14/SWCLK').how,/H5\.2.*U1\.37/);
  assert.match(tip('PA9/USART1_TX').avoid,/RX/);
  assert.match(tip('PA10/USART1_RX').avoid,/TX/);
  assert.notEqual(tip('PA1').how,tip('PA2').how);
});

test('切换板图后忽略延迟的命中，关闭面板时释放监听和光标轮询',async()=>{
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
  const {name,version}=require('../extension.json');
  const pack=await require('jszip').loadAsync(fs.readFileSync(path.join(__dirname,'../dist',name+'_v'+version+'.eext')));
  const views=[],events=new Map(),timers=new Map();
  const add=(id,type,cb)=>events.set(id,cb);
  const api={removeEventListener:id=>events.delete(id),isEventListenerAlreadyExist:id=>events.has(id)};
  const part={getAllPins:async()=>[{
    getState_Pad:()=>['RECT',32,32],getState_Hole:()=>null,getState_PadNumber:()=>'2',
    getState_PrimitiveId:()=>'p',getState_Net:()=>'NRST',getState_Rotation:()=>0,
    getState_X:()=>1701.5,getState_Y:()=>-300
  }],getState_PrimitiveId:()=>'c5',getState_Designator:()=>'C5'};
  for(const prop of ['X','Y','Layer','Rotation'])part['getState_'+prop]=()=>0;
  for(const prop of ['PrimitiveLock','ManufacturerId','Footprint','Component','OtherProperty'])
    part['getState_'+prop]=()=>undefined;
  const row=(type,id,body)=>JSON.stringify({type,id})+'||'+JSON.stringify(body)+'|';
  const doc=[row('DOCHEAD','',{docType:'PCB',uuid:'pcb'}),row('COMPONENT','c5',{})].join('\n');
  let resolveHit;
  const eda={
    pcb_Event:{...api,addMouseEventListener:add,addNetEventListener:add,addPrimitiveEventListener:add},
    dmt_Event:{...api,addEditorTabEventListener:add},
    dmt_Pcb:{getCurrentPcbInfo:async()=>({uuid:'pcb',parentProjectUuid:'project',name:'board'})},
    sys_Storage:{getExtensionUserConfig:()=>false},
    sys_IFrame:{openIFrame:()=>true,closeIFrame:()=>true},
    sys_FileManager:{getDocumentSource:async()=>doc},pcb_PrimitiveComponent:{getAll:async()=>[part]},
    pcb_SelectControl:{getAllSelectedPrimitives:async()=>[],getCurrentMousePosition:async()=>reset},
    pcb_Document:{getPrimitiveAtPoint:()=>new Promise(done=>{resolveHit=done})},
    sys_MessageBus:{publish:(key,data)=>views.push(data),subscribe:()=>({cancel(){}})}
  };
  const src=await pack.file('dist/index.js').async('string');
  const menu=vm.runInNewContext(src+'\nedaEsbuildExportName',{eda,
    setTimeout:(fn,ms)=>{timers.set(fn,ms);return fn},clearTimeout:fn=>timers.delete(fn)});
  const run=ms=>{
    const fn=[...timers.keys()].find(fn=>timers.get(fn)===ms);
    assert(fn,'没有预期定时器 '+ms);timers.delete(fn);fn();
  };
  const opening=menu.openPcb();
  run(220);await opening;
  assert.equal(views.at(-1).type,'sync',views.at(-1).text);
  run(65);await new Promise(done=>setImmediate(done));
  events.get('jianwei-pcb-coach-tab')('toggle');
  resolveHit({getState_PrimitiveId:()=>'p',getState_Net:()=>'NRST'});
  await new Promise(done=>setImmediate(done));
  assert.equal(views.at(-1).type,'stale');
  assert(!views.some(m=>m.type==='focus'));
  await menu.closePcb();
  assert.equal(events.size+timers.size,0);
});
