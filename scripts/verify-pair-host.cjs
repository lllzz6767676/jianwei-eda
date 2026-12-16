'use strict';
// Only operate on a new CLI window, importing the public fixture to an empty directory.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {promisify}=require('node:util'),run=promisify(require('node:child_process').execFile);
const hash=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const original='upstream/Hardware/ProPrj_stm32_2025-12-13.epro';
const parent=path.resolve('build/host/qa-2110');
async function cli(...args){
  let out;
  try{out=(await run(process.env.READER_EDA||'lceda-pro.exe',args,{windowsHide:true,maxBuffer:24000000,timeout:110000})).stdout;}
  catch(e){out=e.stdout;if(!out?.trim().startsWith('{'))throw Error(e.code+' '+args[0]);}
  const v=JSON.parse(out);
  if(!v.ok)throw Error(v.error?.message||args[0]);
  return v.value;
}
async function inCopy(check){
  fs.mkdirSync(parent,{recursive:true});
  const dir=fs.mkdtempSync(path.join(parent,'paired-')),folder=path.join(dir,'copy');
  fs.mkdirSync(folder);
  const mode=(await cli('mode','query')).mode;
  assert(['HALF_OFFLINE','OFFLINE'].includes(mode));
  const before=await cli('session','list'),src=fs.readFileSync(original);
  const {sessionId}=await cli('open','--headless','true');
  assert(sessionId&&!before.some(row=>row.sessionId===sessionId));
  const owned=async()=>{const s=(await cli('session','list')).find(row=>row.sessionId===sessionId);
    return s?.origin==='cli'&&s.headless&&(!s.path||path.resolve(s.path).startsWith(dir+path.sep));};
  assert(await owned());
  async function invoke(name,code){
    const file=path.join(dir,name+'.js');
    fs.writeFileSync(file,code);
    return cli('invoke','--session',sessionId,'--code-file',file,'--timeout','80000');
  }
  let result;
  try{
    const boot=await invoke('open',[
      'if(await eda.dmt_Project.getCurrentProjectInfo())throw Error("会话不为空");',
      'const f=new File([Uint8Array.from(atob("'+src.toString('base64')+'"),c=>c.charCodeAt(0))],"PairReview.epro");',
      'const item=await eda.sys_FileManager.importProjectByProjectFile(f,"JLCEDA Pro",undefined,{operation:"Offline Client Local Path",folderPath:'+JSON.stringify(folder.replaceAll('\\','/'))+'});',
      'if(!item?.uuid||!await eda.dmt_Project.openProject(item.uuid))throw Error("本地导入失败");',
      'await eda.dmt_Project.waitForReady(item.uuid,14000);',
      'if((await eda.dmt_Project.getCurrentProjectInfo())?.uuid!==item.uuid)throw Error("副本未打开");',
      'const page=(await eda.dmt_Schematic.getAllSchematicPagesInfo()).find(p=>p.name==="P1");',
      'const pcbs=await eda.dmt_Pcb.getAllPcbsInfo();if(pcbs.length!==1)throw Error("请核对板数");',
      'const tab=await eda.dmt_EditorControl.openDocument(page.uuid);if(!await eda.dmt_EditorControl.waitForDocumentReady(tab))throw Error("P1 未打开");',
      'return {project:item.uuid,page:page.uuid,pcb:pcbs[0].uuid,version:eda.sys_Environment.getEditorCurrentVersion()};'
    ].join('\n'));
    result={source:original,mode,version:boot.version,sha256:hash(src),...await check(invoke,boot,dir)};
  }finally{
    if(await owned())await cli('session','close','--session',sessionId,'--destroy');
    const alive=(await cli('session','list')).filter(s=>s.status==='alive');
    assert(!alive.some(s=>s.sessionId===sessionId));
    assert(before.filter(s=>s.status==='alive').every(s=>alive.some(item=>item.sessionId===s.sessionId)),'先前会话列表变化');
    assert.equal(hash(src),hash(fs.readFileSync(original)));
  }
  return {...result,priorSessionsPreserved:true,originalUnchanged:true};
}
async function probe(invoke,boot){
  const body=async function(eda,ctx){
    const out={};
    const tryIt=async(key,f)=>{try{out[key]=(await f())??'void';}catch(e){out[key]=String(e.message||e).slice(0,90);}};
    const open=async id=>{const tab=await eda.dmt_EditorControl.openDocument(id);return !!tab&&await eda.dmt_EditorControl.waitForDocumentReady(tab);};
    const sch=await eda.dmt_Schematic.getCurrentSchematicInfo();
    const get=async()=>JSON.parse(await (await eda.sch_ManufactureData.getNetlistFile('pair','JLCEDA')).text());
    const before=await get();
    const item=(await eda.sch_PrimitiveComponent.getAll()).find(x=>x.getState_Designator()==='R13');
    const info=Object.values(before.components).find(c=>c.props.Designator==='R13');
    out.schKey=item.getState_UniqueId?.();out.netKey=info.props['Unique ID'];
    out.schFields=Object.keys(sch);
    await tryIt('selectSch',async()=>eda.sch_SelectControl.doSelectPrimitives([item.getState_PrimitiveId()]));
    await tryIt('cross',async()=>eda.sch_SelectControl.doCrossProbeSelect([],['R13_1'],[],true,true));
    await tryIt('publicBus',async()=>{
      const bus=eda.sys_MessageBus,topic='jw-probe-'+Date.now();let seen=false;
      const task=bus.subscribePublic(topic,v=>seen=v===1);bus.publishPublic(topic,1);
      await new Promise(r=>setTimeout(r,120));task?.cancel();return seen;
    });
    out.undo=[typeof eda.sch_Document.undo,typeof eda.pcb_Document.undo,typeof eda.dmt_EditorControl.undo];
    out.boardOpen=await open(ctx.pcb);
    const pcb=await eda.dmt_Pcb.getCurrentPcbInfo();
    out.pcbFields=Object.keys(pcb);
    out.sameBoard=!!sch.parentBoardUuid&&sch.parentBoardUuid===pcb.parentBoardUuid;
    const part=(await eda.pcb_PrimitiveComponent.getAll()).find(x=>x.getState_Designator()==='R13');
    const pad=(await part.getAllPins()).find(p=>String(p.getState_PadNumber())==='1');
    out.pcbKey=part.getState_UniqueId?.();out.net=pad.getState_Net();out.padId=pad.getState_PrimitiveId();
    await tryIt('crossPCB',async()=>eda.pcb_SelectControl.doCrossProbeSelect([],['R13_1'],[],true,true));
    await tryIt('padSelect',async()=>eda.pcb_SelectControl.doSelectPrimitives([pad.getState_PrimitiveId()]));
    await tryIt('selected',async()=>eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId());
    await tryIt('locate',async()=>!!await eda.dmt_EditorControl.zoomToSelectedPrimitives());
    await tryIt('highlight',()=>eda.pcb_Net.highlightNet(pad.getState_Net()));
    await tryIt('clear',()=>eda.pcb_Net.unhighlightNet(pad.getState_Net()));
    await tryIt('back',()=>open(ctx.page));
    out.returned=(await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid===ctx.page;
    out.netlistUnchanged=JSON.stringify(await get())===JSON.stringify(before);
    return out;
  };
  return invoke('probe','return ('+body.toString()+')(eda,'+JSON.stringify(boot)+');');
}
module.exports={inCopy,probe};
if(require.main===module)inCopy(probe).then(r=>{
  fs.writeFileSync(path.join(parent,'capabilities.json'),JSON.stringify(r,null,2));console.log(r);
}).catch(e=>{console.error(e.message);process.exitCode=1;});
