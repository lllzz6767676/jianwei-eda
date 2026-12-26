'use strict';
// Load the single shipped entry. Only UI, events, configuration
// and local buses are adapted. Document data and selection come from the editor.
const fs=require('node:fs'),assert=require('node:assert/strict'),zip=require('jszip');
const {inCopy}=require('./verify-pair-host.cjs'),{hash,version}=require('./pair-fixtures.cjs');
async function test(eda,boot){
  const notices=[],handlers={},views=[],frames=[];
  const paused=()=>new Promise(ok=>setTimeout(ok,85));
  const wait=async(f,why)=>{for(let i=0;i<160;i++){const v=f();if(v)return v;await paused();}throw Error(why+' '+notices.slice(-2).join(' / '));};
  const events=new Proxy({},{get:()=>()=>true});
  const files=[];
  const adapter={
    sys_FileSystem:{saveFile:async(blob,name)=>{files.push({name,text:await blob.text()});return true;}},
    sys_IFrame:{openIFrame:(url,w,h,id)=>{frames.push(id);return true;},closeIFrame:()=>true,showIFrame:()=>true},
    sys_MessageBus:{
      subscribe:(name,fn)=>{handlers[name]=fn;return {cancel:()=>{delete handlers[name];}};},
      publish:(name,v)=>{if(handlers[name])handlers[name](v);else {views.push(v);if(v.notice||v.text||v.message)notices.push(v.notice||v.text||v.message);}}
    },
    sys_Storage:{getExtensionUserConfig:()=>undefined,setExtensionUserConfig:()=>true},
    sys_Dialog:{showInformationMessage:v=>notices.push(v)},sys_Window:{},
    dmt_Event:events,pcb_Event:events,sch_Event:events
  };
  const api=new Proxy(eda,{get:(host,name)=>name in adapter?adapter[name]:host[name]});
  const noNet=()=>{throw Error('禁止联网');};
  const sch=(function(eda,fetch){/*ENTRY_SCH*/
    return edaEsbuildExportName;})(api,noNet);
  if((await eda.dmt_Project.getCurrentProjectInfo()).uuid!==boot.project)throw Error('项目不匹配');
  // Read the editor primitives directly. A cached card can look right even
  // if the canvas selection or a footprint position changed unexpectedly.
  const activate=async id=>{
    const tab=await eda.dmt_EditorControl.openDocument(id);
    if(!tab||!await eda.dmt_EditorControl.waitForDocumentReady(tab))throw Error('图页未就绪');
  };
  const geometry=async()=>{
    if((await eda.dmt_Pcb.getCurrentPcbInfo())?.uuid!==boot.pcb)throw Error('当前板图不匹配');
    const parts=(await eda.pcb_PrimitiveComponent.getAll()).map(p=>[p.getState_PrimitiveId(),
      p.getState_Designator(),p.getState_X(),p.getState_Y(),p.getState_Rotation(),p.getState_Layer()]).sort();
    const lines=(await eda.pcb_PrimitiveLine.getAll()).map(l=>[l.getState_PrimitiveId(),
      l.getState_StartX(),l.getState_StartY(),l.getState_EndX(),l.getState_EndY(),l.getState_Net()]).sort();
    return {parts,lines};
  };
  await activate(boot.pcb);
  const baseline=await geometry();
  if(!baseline.parts.length||!baseline.lines.length)throw Error('板图基线为空');
  const checkGeometry=async step=>{
    const now=await geometry();
    for(const key of ['parts','lines'])if(JSON.stringify(now[key])!==JSON.stringify(baseline[key]))
      throw Error(step+' 时板图发生变化 '+key);
  };
  await activate(boot.page);
  const read=async()=>JSON.parse(await(await eda.sch_ManufactureData.getNetlistFile('pair','JLCEDA')).text());
  const raw=await read(),part=(await eda.sch_PrimitiveComponent.getAll()).find(p=>p.getState_Designator()==='R13');
  await eda.sch_SelectControl.clearSelected();
  await eda.sch_SelectControl.doSelectPrimitives([part.getState_PrimitiveId()]);
  await sch.openReader();
  const original=await wait(()=>views.find(v=>v.card?.title?.includes('R13')),'选中元件');
  const request=handlers['schematic-reader:request'];
  const uid=part.getState_UniqueId();
  const on=original.pinData?.nets.filter(n=>n.endpoints.some(e=>e.componentId===uid&&e.pin==='1'));
  if(original.pinData?.key!=='component:'+uid||on?.length!==1)throw Error('选区缺少逐脚网表');
  const point={id:uid,pin:'1',net:on[0].id};
  await request({action:'pair',selectionKey:original.selectionKey,point:{...point,net:point.net+'-stale'}});
  await wait(()=>notices.some(n=>n.includes('引脚或接线已经变化')),'未拒绝已变更的接线');
  request({action:'pair',selectionKey:original.selectionKey,point});
  const d=await wait(()=>views.find(v=>v.pairData)?.pairData,'读取配对');
  if(d.point?.id!==uid||d.point.pin!=='1'||d.point.net!==point.net)throw Error('逐脚复核没有带入原脚号和网络');
  if(!d.joint)throw Error(d.error);
  if(d.key!=='component:'+part.getState_UniqueId())throw Error('原理图选择没有传递至复核');
  const {source,time,revision}=d.joint;
  const target={id:part.getState_UniqueId(),pin:'1'};
  request({action:'pair',expected:{source,revision:'EXPIRED',target,time}});
  await wait(()=>notices.some(n=>n.includes('已撤回')),'未拒绝过期版本');
  if((await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid!==boot.page)throw Error('错误版本应恢复原页');
  request({action:'pair',expected:{source,revision,target,time}});
  await wait(()=>notices.some(n=>n.includes('已定位到对应焊盘')),'打开板图');
  const selected=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId();
  if(selected.length!==1)throw Error('板图选区不唯一');
  if(handlers['schematic-reader:request']||!handlers['jianwei-pcb:request'])throw Error('原理图未自动切换到 PCB');
  const sync=await wait(()=>views.find(v=>v.type==='sync'),'板图同步');
  const view=await wait(()=>views.find(v=>v.type==='focus'&&v.target.pad===selected[0]),'PCB 焊盘选区未传递');
  await checkGeometry('焊盘定位');
  handlers['jianwei-pcb:request']({type:'save',token:sync.token});
  const report=await wait(()=>files.find(f=>f.name==='见微-PCB复核.txt'),'PCB 复核文件');
  const loose=sync.board.parts.filter(p=>p.standalone).length;
  const total=baseline.parts.length+' 件'+(loose?' + '+loose+' 个独立焊盘':'');
  if(sync.board.parts.length!==baseline.parts.length+loose||!report.text.split('\n')[1].startsWith(total+' · ')||
    !['见微 PCB 点读','布局顺序','R13'].every(t=>report.text.includes(t)))throw Error('PCB 复核内容与实际板图不符');
  handlers['jianwei-pcb:request']({type:'reverse',pad:view.target.pad,token:sync.token});
  const result=await wait(()=>notices.find(n=>n.includes('已选中元件')),'反查失败');
  const end=await eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId();
  if(handlers['jianwei-pcb:request']||!handlers['schematic-reader:request']||
    !views.slice(views.indexOf(view)).some(v=>v.card?.title?.includes('R13')))throw Error('未自动回到 R13');
  if(!views.slice(views.indexOf(view)).some(v=>v.pinData?.key==='component:'+uid&&v.pinData.pin===target.pin))
    throw Error('PCB 返回后未保留原理图脚号');
  if(JSON.stringify(raw)!==JSON.stringify(await read()))throw Error('反查后网表变化');
  const go=handlers['jianwei-workspace:request'];
  const footprint=sync.board.parts.find(p=>p.uid===target.id&&p.ref==='R13');
  if(!footprint)throw Error('缺少 R13 封装');
  const scan=async side=>{
    const seq='health-'+side;
    go({action:'inspect',seq});
    const reply=await wait(()=>views.find(v=>v.seq===seq),'联合体检没有完成');
    if(reply.error||!reply.data)throw Error(reply.error||'联合体检未返回图板');
    const {joint,drawing}=reply.data;
    if(joint.source.project!==boot.project||joint.source.pcb!==boot.pcb||!drawing.components.length||!drawing.nets.length)
      throw Error('体检返回的板组或网表不符');
    if((await eda.dmt_SelectControl.getCurrentDocumentInfo())?.uuid!==(side==='sch'?boot.page:boot.pcb))
      throw Error('体检未回到起始文档');
    return {components:drawing.components.length,nets:drawing.nets.length,revision:joint.revision};
  };
  const health=await scan('sch');
  const rounds=10;
  for(let i=1;i<=rounds;i++){
    const start=views.length;
    go({action:'switch',side:'pcb'});
    await wait(()=>views.slice(start).some(v=>v.type==='focus'&&v.target.id===footprint.id),'面板切换未带入 R13');
    if(i===1&&JSON.stringify(await scan('pcb'))!==JSON.stringify(health))throw Error('两侧体检的图板快照不一致');
    await checkGeometry('第 '+i+' 轮');
    const back=views.length;
    go({action:'switch',side:'sch'});
    await wait(()=>views.slice(back).some(v=>v.side==='sch'&&!v.busy)&&handlers['schematic-reader:request']&&
      views.slice(back).some(v=>v.card?.title?.includes('R13')),'面板未返回 R13');
    if((await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid!==boot.page||
      JSON.stringify(raw)!==JSON.stringify(await read()))throw Error('第 '+i+' 轮原理图或网表变化');
  }
  let samples;
  if(boot.capture){
    const ask=handlers['schematic-reader:request'];
    await ask({action:'plan-scan'});
    const plan=await wait(()=>views.find(v=>v.planning),'装配清单');
    await ask({action:'guide'});
    const guide=await wait(()=>views.find(v=>v.guideData),'导读');
    samples={original,pairData:d,sync,focus:view,health:views.find(v=>v.seq==='health-sch').data,plan,guide,report};
  }
  await sch.closePcb();
  if(Object.keys(handlers).length)throw Error('关闭后仍有活动订阅');
  return {frames,staleDenied:true,pinReading:true,pinReturned:true,stalePinDenied:true,selected,focus:view.target,result,returned:end.includes(part.getState_PrimitiveId()),
    pageUnchanged:(await eda.dmt_Schematic.getCurrentSchematicPageInfo()).uuid===boot.page,
    netlistUnchanged:true,tabRoundTrip:true,rounds,geometryUnchanged:true,health,
    parts:baseline.parts.length,loose,lines:baseline.lines.length,reportLength:report.text.length,samples};
}
async function run(){
  const esc=process.argv[3]==='esc';
  const names=[process.argv[2]||'build/dist/schematic-reader_v'+version+'.eext'];
  const entry=await (await zip.loadAsync(fs.readFileSync(names[0]),{checkCRC32:true})).file('dist/index.js').async('string');
  const fn=test.toString().replace('/*ENTRY_SCH*/',()=>entry);
  const capture=process.argv[4];
  if(capture)fs.mkdirSync(capture);
  const r=await inCopy((invoke,boot)=>invoke('packagePair','return ('+fn+')(eda,'+JSON.stringify({...boot,capture:!!capture})+');'),{folderProject:esc?'esc':'stm32'});
  assert(r.returned&&r.pageUnchanged&&r.netlistUnchanged&&r.result.includes('R13.1'));
  assert.deepEqual(r.frames,['reader-panel']);
  const {samples,...checks}=r;
  const result={...checks,packages:names.map(file=>({file,sha256:hash(fs.readFileSync(file))})),adapter:'UI, file destination, events, storage and bus only. No global installation.'};
  if(capture)fs.writeFileSync(capture+'/views.json',JSON.stringify(samples),{flag:'wx'});
  fs.writeFileSync(capture?capture+'/host.json':'build/host/package-pair-v'+version+(esc?'-esc':'')+'.json',JSON.stringify(result,null,2)+'\n');console.log(result);
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
