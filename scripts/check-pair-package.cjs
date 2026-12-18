'use strict';
// Load the exact entries from both archives. Only UI, events, configuration
// and local buses are adapted. Document data and selection come from the editor.
const fs=require('node:fs'),assert=require('node:assert/strict'),zip=require('jszip');
const {inCopy}=require('./verify-pair-host.cjs'),{hash,version}=require('./pair-fixtures.cjs');
async function test(eda,boot){
  const notices=[],handlers={},views=[],frames=[];
  const paused=()=>new Promise(ok=>setTimeout(ok,85));
  const wait=async(f,why)=>{for(let i=0;i<160;i++){const v=f();if(v)return v;await paused();}throw Error(why+' '+notices.slice(-2).join(' / '));};
  const events=new Proxy({},{get:()=>()=>true});
  const adapter={
    sys_IFrame:{openIFrame:(url,w,h,id)=>{frames.push(id);return true;},closeIFrame:()=>true,showIFrame:()=>true},
    sys_MessageBus:{
      subscribe:(name,fn)=>{handlers[name]=fn;return {cancel:()=>{delete handlers[name];}};},
      publish:(name,v)=>{if(handlers[name])handlers[name](v);else {views.push(v);if(v.notice||v.text)notices.push(v.notice||v.text);}}
    },
    sys_Storage:{getExtensionUserConfig:()=>undefined,setExtensionUserConfig:()=>true},
    sys_Dialog:{showInformationMessage:v=>notices.push(v)},sys_Window:{},
    dmt_Event:events,pcb_Event:events,sch_Event:events
  };
  const api=new Proxy(eda,{get:(host,name)=>name in adapter?adapter[name]:host[name]});
  const noNet=()=>{throw Error('禁止联网');};
  const sch=(function(eda,fetch){/*ENTRY_SCH*/
    return edaEsbuildExportName;})(api,noNet);
  const pcb=(function(eda,fetch){/*ENTRY_PCB*/
    return edaEsbuildExportName;})(api,noNet);
  if((await eda.dmt_Project.getCurrentProjectInfo()).uuid!==boot.project)throw Error('项目不匹配');
  const read=async()=>JSON.parse(await(await eda.sch_ManufactureData.getNetlistFile('pair','JLCEDA')).text());
  const raw=await read(),part=(await eda.sch_PrimitiveComponent.getAll()).find(p=>p.getState_Designator()==='R13');
  await eda.sch_SelectControl.clearSelected();
  await eda.sch_SelectControl.doSelectPrimitives([part.getState_PrimitiveId()]);
  await sch.openReader();
  const original=await wait(()=>views.find(v=>v.card?.title?.includes('R13')),'选中元件');
  const request=handlers['schematic-reader:request'];
  request({action:'pair',selectionKey:original.selectionKey});
  const d=await wait(()=>views.find(v=>v.pairData)?.pairData,'读取配对');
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
  await pcb.openPcb();
  const sync=await wait(()=>views.find(v=>v.type==='sync'),'板图同步');
  const view=await wait(()=>views.find(v=>v.type==='focus'&&v.target.pad===selected[0]),'PCB 焊盘选区未传递');
  handlers['jianwei-pcb:request']({type:'reverse',pad:view.target.pad,token:sync.token});
  const result=await wait(()=>notices.find(n=>n.includes('已选中元件')),'反查失败');
  const end=await eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId();
  return {frames,staleDenied:true,selected,focus:view.target,result,returned:end.includes(part.getState_PrimitiveId()),
    pageUnchanged:(await eda.dmt_Schematic.getCurrentSchematicPageInfo()).uuid===boot.page,
    netlistUnchanged:JSON.stringify(raw)===JSON.stringify(await read())};
}
async function run(){
  const names=['build/dist/schematic-reader_v'+version+'.eext','pcb/dist/jianwei-pcb_v'+require('../pcb/extension.json').version+'.eext'];
  const entries=await Promise.all(names.map(async f=>(await zip.loadAsync(fs.readFileSync(f))).file('dist/index.js').async('string')));
  const fn=test.toString().replace('/*ENTRY_SCH*/',()=>entries[0]).replace('/*ENTRY_PCB*/',()=>entries[1]);
  const r=await inCopy((invoke,boot)=>invoke('packagePair','return ('+fn+')(eda,'+JSON.stringify(boot)+');'));
  assert(r.returned&&r.pageUnchanged&&r.netlistUnchanged&&r.result.includes('R13.1'));
  const result={...r,packages:names.map(file=>({file,sha256:hash(fs.readFileSync(file))})),adapter:'UI, events, storage and bus only. No global installation.'};
  fs.writeFileSync('build/host/qa-2110/package-pair.json',JSON.stringify(result,null,2)+'\n');console.log(result);
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
