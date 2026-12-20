'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {createWorkspace}=require('../build/test/src/workspace');
const bus='jianwei-workspace:',pcb='jianwei-pcb:';

async function until(read){
  for(let i=0;i<100;i++){
    if(read())return;
    await delay(15);
  }
  assert.fail('等待面板状态超时');
}
function fixture(t,initial='sch'){
  const listeners=new Map(),subscriptions=new Map(),views=[],frames=[],opened=[];
  const eventApi={
    addMouseEventListener:register,addPrimitiveEventListener:register,addNetEventListener:register,
    addEditorTabEventListener:register,removeEventListener:id=>listeners.delete(id),
    isEventListenerAlreadyExist:id=>listeners.has(id)
  };
  function register(id,type,callback){
    assert(!listeners.has(id),'重复监听 '+id);
    listeners.set(id,callback);
  }
  let current=initial,schActive=false,refreshes=0,exists=false,mode='beginner';
  const type={sch:1,other:1,pcb:3,home:-1};
  const pages=[{uuid:'other'},{uuid:'sch'}];
  const group={parentProjectUuid:'p',schematic:{uuid:'drawing',page:pages},pcb:{uuid:'pcb'}};
  const change=(side,notify=true)=>{current=side;if(notify)listeners.get('jianwei-workspace-tabs')?.('toggle');};
  function send(topic,data){
    if(topic.endsWith(':view'))views.push({topic,...data});
    for(const callback of [...subscriptions.get(topic)||[]])callback(data);
  }
  const pad={
    getState_Pad:()=>['RECT',10,10],getState_Hole:()=>null,getState_PrimitiveId:()=>'a1',
    getState_PadNumber:()=>'1',getState_X:()=>1,getState_Y:()=>2,getState_Rotation:()=>0,getState_Net:()=>'VCC'
  };
  const part={
    ...pad,getState_PrimitiveId:()=>'a',getState_UniqueId:()=>'uid',getState_Designator:()=>'R13',
    getState_Layer:()=>1,getState_PrimitiveLock:()=>false,getState_OtherProperty:()=>({}),
    getState_Footprint:()=>({name:'R0402'}),getState_ManufacturerId:()=>'1k',getAllPins:async()=>[pad]
  };
  const source='{"type":"DOCHEAD"}||{"docType":"PCB","uuid":"pcb"}|\n{"type":"COMPONENT","id":"a"}||{}|';
  global.eda={
    sys_MessageBus:{
      subscribe(topic,cb){
        if(!subscriptions.has(topic))subscriptions.set(topic,new Set());
        const callbacks=subscriptions.get(topic);
        callbacks.add(cb);return {cancel:()=>callbacks.delete(cb)};
      },publish:send
    },
    sys_IFrame:{
      openIFrame:async(url,w,h,id,options)=>{frames.push({id,options});exists=true;return true;},
      showIFrame:async()=>exists,closeIFrame:async()=>{exists=false;return true;}
    },
    sys_Dialog:{showInformationMessage:text=>assert.fail(text)},
    dmt_SelectControl:{getCurrentDocumentInfo:async()=>({uuid:current,tabId:current,documentType:type[current],parentProjectUuid:'p'})},
    dmt_Project:{getCurrentProjectInfo:()=>({uuid:'p'})},
    dmt_Schematic:{getCurrentSchematicInfo:()=>({uuid:'drawing',parentProjectUuid:'p'})},
    dmt_Pcb:{getCurrentPcbInfo:()=>current==='pcb'?{uuid:'pcb',parentProjectUuid:'p',name:'sample'}:undefined},
    dmt_Board:{getAllBoardsInfo:async()=>[group]},
    dmt_EditorControl:{waitForDocumentReady:async()=>true,openDocument:async id=>{opened.push(id);change(id);return id;}},
    dmt_Event:eventApi,pcb_Event:eventApi,pcb_PrimitiveComponent:{getAll:async()=>[part]},
    pcb_SelectControl:{getAllSelectedPrimitives_PrimitiveId:async()=>['a1']},
    sys_FileManager:{getDocumentSource:async()=>source}
  };
  const make=()=>createWorkspace({
    connect(){assert(!schActive);schActive=true;},stop(){schActive=false;},
    async refresh(){refreshes++;},async exportHtml(){change('other');await delay(125);change('sch');},
    mode:()=>mode,setMode:async value=>{mode=value;},part:()=>({uid:'uid',ref:'R13'})
  });
  const app=make();
  t.after(async()=>{if(exists)await app.close();delete global.eda;});
  return {app,make,send,views,frames,opened,change,listeners,subscriptions,
    latest:topic=>views.findLast(v=>v.topic===topic+'view'),state:()=>({schActive,refreshes,exists,mode})};
}
test('同一面板双向切换，优先回到刚读过的图页，导出期间不跟随临时页',async t=>{
  const f=fixture(t);
  await f.app.open('sch');
  await f.app.exportHtml();
  assert.equal(f.state().refreshes,1);
  f.send(bus+'request',{action:'switch',side:'pcb'});
  await until(()=>f.latest(pcb)?.target?.id==='a');
  assert.equal(f.state().schActive,false);
  assert.equal(f.listeners.size,4);
  f.send(pcb+'request',{type:'mode',expert:true});
  assert.equal(f.state().mode,'engineer');
  f.send(bus+'request',{action:'switch',side:'sch'});
  await until(()=>f.state().schActive);
  assert.deepEqual(f.opened,['pcb','sch']);
  assert.equal(f.listeners.size,1);
  assert.equal(f.frames.length,1);
});
test('面板加载晚于 PCB 读取，重放同一快照和真实焊盘选区，旧操作不会执行',async t=>{
  const f=fixture(t,'pcb');
  await f.app.open('pcb');
  const first=f.latest(pcb);
  assert.equal(first.target.pad,'a1');
  f.views.length=0;
  f.send(bus+'request',{action:'ready'});
  await until(()=>f.latest(pcb)?.target?.pad==='a1');
  assert.deepEqual(f.views.filter(v=>v.topic===pcb+'view').map(v=>[v.type,v.token]),
    [['sync',first.token],['focus',first.token]]);
  f.send(pcb+'request',{type:'reverse',token:'old',pad:'a1'});
  assert.match(f.latest(pcb).text,/板图已更新/);
  assert.deepEqual(f.opened,[]);
});
test('文件夹工程只在一板、一图、一份 PCB 且归属一致时补全缺失的板组关联',async t=>{
  const f=fixture(t);
  const board={name:'电调',parentProjectUuid:'p',pcb:{uuid:'pcb',parentProjectUuid:'p',parentBoardName:'电调'}};
  const drawing={uuid:'drawing',parentProjectUuid:'p',page:[{uuid:'sch'}]};
  eda.dmt_Board.getAllBoardsInfo=async()=>[board];
  eda.dmt_Schematic.getAllSchematicsInfo=async()=>[drawing];
  eda.dmt_Pcb.getAllPcbsInfo=async()=>[board.pcb];
  await f.app.open('sch');
  f.send(bus+'request',{action:'switch',side:'pcb'});
  await until(()=>f.latest(pcb)?.target?.id==='a');
  f.send(bus+'request',{action:'switch',side:'sch'});
  await until(()=>f.state().schActive);
  assert.deepEqual(f.opened,['pcb','sch']);
  const {identity}=require('../build/test/pcb/src/live');
  for(const [drawings,pcbs] of [
    [[drawing,{...drawing,uuid:'two'}],[board.pcb]],
    [[drawing],[board.pcb,{...board.pcb,uuid:'second'}]],
    [[{...drawing,parentBoardName:'other'}],[board.pcb]],
    [[{...drawing,parentProjectUuid:'other'}],[board.pcb]],
    [[drawing],[{...board.pcb,uuid:'replaced'}]],
  ]){
    eda.dmt_Schematic.getAllSchematicsInfo=async()=>drawings;
    eda.dmt_Pcb.getAllPcbsInfo=async()=>pcbs;
    await assert.rejects(identity('sch'),/板组不唯一/);
  }
});
test('快速切页、切到开始页和旧板延迟读取均不能覆盖当前原理图',async t=>{
  const f=fixture(t);
  await f.app.open('sch');
  let release;
  const source=eda.sys_FileManager.getDocumentSource;
  eda.sys_FileManager.getDocumentSource=()=>new Promise(r=>{release=()=>r(source());});
  f.change('pcb');
  await until(()=>!!release);
  f.change('sch');f.change('pcb');f.change('home');
  await until(()=>!f.latest(bus)?.side);
  assert.equal(f.listeners.size,1);
  f.change('sch');
  await until(()=>f.state().schActive);
  release();await delay(120);
  assert(!f.views.some(v=>v.type==='sync'));
  assert.equal(f.latest(bus).side,'sch');
});
test('编辑器漏发末次切页时，自动同步实际文档，关闭面板后停止核对',async t=>{
  const f=fixture(t);
  let reads=0;
  const info=eda.dmt_SelectControl.getCurrentDocumentInfo;
  eda.dmt_SelectControl.getCurrentDocumentInfo=async()=>{reads++;return info();};
  await f.app.open('sch');
  f.change('pcb',false);
  await until(()=>f.latest(pcb)?.target?.pad==='a1');
  assert.equal(f.latest(bus).side,'pcb');
  f.change('sch',false);
  await until(()=>f.state().schActive);
  assert.equal(f.latest(bus).side,'sch');
  await f.app.close();
  const count=reads;
  f.change('pcb',false);
  await delay(710);
  assert.equal(reads,count);
  assert.equal(f.listeners.size,0);
});
test('等待 PCB 就绪时已切回原理图，不能发布过期板图或反复开始加载',async t=>{
  const f=fixture(t);
  await f.app.open('sch');
  let release,waits=0;
  eda.dmt_EditorControl.waitForDocumentReady=async id=>{
    if(id==='pcb'){waits++;await new Promise(r=>{release=r;});}
    return true;
  };
  f.change('pcb');
  await until(()=>!!release);
  await delay(620);
  assert.equal(waits,1);
  f.change('sch',false);
  release();
  await until(()=>f.state().schActive);
  assert.equal(f.latest(bus).side,'sch');
  assert(!f.views.some(v=>v.topic===bus+'view'&&v.side==='pcb'));
});
test('板组不唯一时不跳转，多个菜单执行上下文共用一个窗口，关闭后无残余监听',async t=>{
  const f=fixture(t);
  await f.app.open('sch');
  eda.dmt_Board.getAllBoardsInfo=async()=>[];
  f.send(bus+'request',{action:'switch',side:'pcb'});
  await until(()=>f.latest(bus).message);
  assert.match(f.latest(bus).message,/板组不唯一/);
  assert.deepEqual(f.opened,[]);
  const second=f.make();
  await second.open('sch');
  assert.equal(f.frames.length,1);
  await second.close();
  assert.equal(f.state().exists,false);
  assert.equal(f.listeners.size,0);
  assert([...f.subscriptions.values()].every(set=>set.size===0));
  await f.app.open('sch');
  f.frames[0].options.buttonCallbackFn('close');
  assert.equal(f.state().schActive,true);
  await f.app.close();
  assert.equal(f.listeners.size,0);
});

test('扩展名称、图板菜单与升级标识保持一致',()=>{
  const manifest=require('../extension.json');
  assert.equal(manifest.displayName,'见微');
  assert.equal(manifest.name,'schematic-reader');
  assert.equal(manifest.uuid,'bd507936888e443db324bd5c52dc9af1');
  for(const side of ['sch','pcb'])assert.equal(manifest.headerMenus[side][0].title,'见微');
});
