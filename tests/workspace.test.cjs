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

function healthFixture(t,side='pcb'){
  const f=fixture(t,side),replies=[];
  const item={props:{Designator:'R13',Value:'1k'},pinInfoMap:{1:{net:'VCC'}}};
  eda.sch_ManufactureData={getNetlistFile:async()=>({text:async()=>JSON.stringify({components:{uid:item}})})};
  const sub=eda.sys_MessageBus.subscribe(bus+'health',r=>replies.push(r));
  t.after(()=>sub.cancel());
  async function request(m={action:'inspect'}){
    const seq='q'+replies.length;
    f.send(bus+'request',{seq,...m});
    await until(()=>replies.some(r=>r.seq===seq));
    return replies.find(r=>r.seq===seq);
  }
  return {...f,request,item};
}
test('从 PCB 联合体检还原原页，同页定位后点读卡跟随真实焊盘',async t=>{
  const f=healthFixture(t);
  await f.app.open('pcb');
  const {data}=await f.request();
  assert.equal(data.drawing.components[0].value,'1k');
  assert.deepEqual(f.opened,['other','pcb']);
  assert.equal(f.latest(bus).side,'pcb');
  assert.equal(f.latest(bus).busy,false);
  const selected=[];
  Object.assign(eda.pcb_SelectControl,{clearSelected:async()=>true,doSelectPrimitives:async ids=>{selected.push(...ids);return true;}});
  eda.dmt_EditorControl.zoomTo=async()=>true;
  f.views.length=0;
  const response=await f.request({action:'locate',side:'pcb',revision:data.joint.revision,target:{id:'uid',pin:'1'}});
  assert.match(response.located,/R13\.1/);assert.deepEqual(selected,['a1']);
  assert.equal(f.latest(pcb).target.pad,'a1');assert.equal(f.listeners.size,4);
});
test('从原理图联合体检后还原当前页，改值后拒绝旧报告定位',async t=>{
  const f=healthFixture(t,'sch');
  await f.app.open('sch');
  const {data}=await f.request();
  assert.deepEqual(f.opened,['pcb','sch']);
  assert.equal(f.latest(bus).side,'sch');
  f.item.props.Value='33k';
  const response=await f.request({action:'locate',side:'pcb',revision:data.joint.revision,target:{id:'uid',pin:'1'}});
  assert.match(response.error,/已变化/);assert.equal(f.latest(bus).side,'sch');
  assert.equal(f.latest(bus).busy,false);assert(f.state().schActive);
});
test('网表读取失败恢复起始 PCB，手动切换后不抢回页面',async t=>{
  const f=healthFixture(t);
  await f.app.open('pcb');
  eda.sch_ManufactureData.getNetlistFile=async()=>undefined;
  assert.match((await f.request()).error,/网表/);
  assert.deepEqual(f.opened,['other','pcb']);
  eda.sch_ManufactureData.getNetlistFile=async()=>{f.change('home');return;};
  assert.match((await f.request()).error,/切页/);
  assert.deepEqual(f.opened,['other','pcb','other']);
  assert.equal(f.latest(bus).side,undefined);
  assert.equal(f.latest(bus).busy,false);
});

test('打开后立即关闭，不会在菜单回执超时后重新弹出窗口',async t=>{
  const f=fixture(t);
  await Promise.all([f.app.open('sch'),f.app.close()]);
  assert.equal(f.frames.length,0);
  assert.equal(f.state().exists,false);
  assert.equal(f.listeners.size,0);
  await f.app.open('sch');
  assert(f.state().schActive);
});

test('临时切页后读不到活动文档也能解除忙碌，下一次可继续核对',async t=>{
  const f=fixture(t);
  await f.app.open('sch');
  const api=eda.dmt_SelectControl,read=api.getCurrentDocumentInfo;
  await f.app.navigate(async()=>{
    api.getCurrentDocumentInfo=async()=>{api.getCurrentDocumentInfo=read;throw Error('当前页暂不可用');};
  });
  assert.equal(f.latest(bus).busy,false);
  assert.match(f.latest(bus).message,/暂不可用/);
  await f.app.navigate(async()=>'再次核对成功');
  assert.equal(f.latest(bus).message,'再次核对成功');
});

test('联合体检网表挂起后自动释放面板，迟到的网表不能再次切页',async t=>{
  const f=healthFixture(t,'sch');
  await f.app.open('sch');
  const api=eda.sch_ManufactureData,read=api.getNetlistFile;
  let resume;
  api.getNetlistFile=()=>new Promise(resolve=>{resume=()=>resolve(read());});
  const timer=global.setTimeout;
  t.mock.method(global,'setTimeout',(fn,ms,...args)=>timer(fn,ms>=40000?45:ms,...args));
  const first=await f.request();
  assert.match(first.error,/超时/);
  assert.equal(f.latest(bus).busy,false);
  api.getNetlistFile=read;
  assert.ok((await f.request()).data);
  resume();
  await delay(50);
  assert.deepEqual(f.opened,['pcb','sch']);
  assert.equal(f.latest(bus).busy,false);
});

test('联合体检兼容带 BOM 的网表，格式错误时提供修复建议',async t=>{
  const f=healthFixture(t,'sch');
  await f.app.open('sch');
  let raw='\uFEFF'+JSON.stringify({components:{uid:f.item}});
  eda.sch_ManufactureData.getNetlistFile=async()=>({text:async()=>raw});
  assert.ok((await f.request()).data);
  raw='{"components":';
  assert.match((await f.request()).error,/网表.*重新/);
  assert.equal(f.latest(bus).busy,false);
});

test('PCB 读取期间连续重试，先前的失败不覆盖排队的最新结果',async t=>{
  const f=fixture(t,'pcb');
  await f.app.open('pcb');
  const source=eda.sys_FileManager.getDocumentSource;
  let rejectOld,reads=0;
  eda.sys_FileManager.getDocumentSource=async()=>{
    if(++reads===1)return new Promise((_,reject)=>{rejectOld=reject;});
    return source();
  };
  f.views.length=0;
  const refresh=()=>f.send(pcb+'request',{type:'refresh'});
  refresh();await until(()=>!!rejectOld);
  for(let n=0;n<25;n++)refresh();
  rejectOld(Error('旧板已关闭'));
  await until(()=>f.views.some(v=>v.type==='sync'));
  assert.equal(reads,2);
  assert.equal(f.views.filter(v=>v.type==='stale').length,0);
});

test('PCB 读取超时可以重试，之前的读取完成时不替换新版快照',async t=>{
  const f=fixture(t,'pcb');
  const source=eda.sys_FileManager.getDocumentSource,timer=global.setTimeout;
  let release;
  eda.sys_FileManager.getDocumentSource=()=>new Promise(r=>{release=()=>r(source());});
  t.mock.method(global,'setTimeout',(fn,ms,...args)=>timer(fn,ms===30000?40:ms,...args));
  await f.app.open('pcb');
  assert.equal(f.latest(pcb).type,'stale');
  assert.match(f.latest(pcb).text,/超时/);
  eda.sys_FileManager.getDocumentSource=source;
  f.send(pcb+'request',{type:'refresh'});
  await until(()=>f.latest(pcb)?.target?.pad==='a1');
  const before=f.latest(pcb).token;
  release();
  await delay(80);
  assert.equal(f.latest(pcb).token,before);
  assert.equal(f.views.filter(v=>v.type==='sync').length,1);
});

test('反查焊盘遍历多页时手动切页，不继续打开下一页、不操作用户选区',async t=>{
  const f=fixture(t,'pcb');
  await f.app.open('pcb');
  eda.dmt_Schematic.getCurrentSchematicPageInfo=async()=>({
    uuid:(await eda.dmt_SelectControl.getCurrentDocumentInfo()).uuid,parentSchematicUuid:'drawing'
  });
  eda.sch_PrimitiveComponent={getAll:async()=>{f.change('home');return [];}};
  f.send(pcb+'request',{type:'reverse',token:f.latest(pcb).token,pad:'a1'});
  await until(()=>!f.latest(bus).busy&&!f.latest(bus).side);
  assert.deepEqual(f.opened,['other']);
  assert.match(f.latest(bus).message,/切换/);
});
