const views=[], frames=[],subs=new Map(),events=new Map();
const real=eda, errors=[];
const shim={
 dmt_Pcb:real.dmt_Pcb,sys_FileManager:real.sys_FileManager,pcb_PrimitiveComponent:real.pcb_PrimitiveComponent,pcb_Document:real.pcb_Document,
 pcb_SelectControl:real.pcb_SelectControl,pcb_Net:real.pcb_Net,
 sys_IFrame:{openIFrame:(...args)=>{frames.push(args[0]);return true},closeIFrame:()=>true,openIFrameToPanel:()=>false},
 sys_MessageBus:{publish:(topic,o)=>views.push(o),subscribe:(t,fn)=>{subs.set(t,fn);return {cancel(){subs.delete(t)}}}},
 sys_Dialog:{showInformationMessage:m=>errors.push(m)},sys_Storage:{getExtensionUserConfig:()=>false,setExtensionUserConfig:()=>true},
 pcb_Event:{
 addMouseEventListener:(n,t,f)=>events.set(n,f),addPrimitiveEventListener:(n,t,f)=>events.set(n,f),addNetEventListener:(n,t,f)=>events.set(n,f),
 removeEventListener:id=>events.delete(id),isEventListenerAlreadyExist:id=>events.has(id)}
};
const load=(function(eda){__HOST__
return edaEsbuildExportName})(shim);
const start=Date.now();
await load.openPcb();
const view=views.find(v=>v.type==='sync');
const send=m=>subs.get("jianwei-pcb:request")(m);
const wait=async(fn)=>{for(let i=0;i<140&&!fn();i++)await new Promise(r=>setTimeout(r,100))};
const get=()=>views.map(v=>v.type==='sync'?{count:v.board.parts.length,pads:v.board.parts.flatMap(p=>p.pads).length,tracks:v.board.tracks.length,outline:v.board.outline,undo:v.undo,op:v.operation}:v);
if(!view)throw Error(JSON.stringify({errors,states:get()}));
const p=view.board.parts.find(p=>p.ref==='C5');
events.get('jianwei-pcb-coach-mouse')('selected',[{primitiveId:p.id}]);
await wait(()=>views.some(v=>v.type==='focus'));
const check=(test,why)=>{if(!test)throw Error(why+' '+JSON.stringify(get()).slice(-750))};
check(views.at(-1).target?.id===p.id,'选择未命中');
const pins=view.board.parts.find(p=>p.ref==='J1').pads;
check(pins.length===20&&pins.every(a=>a.w>70&&a.w<72&&a.w>a.drill),'排针焊盘单位异常');
const pad=p.pads.find(a=>a.net==='NRST');
events.get('jianwei-pcb-coach-mouse')('selected',[{primitiveId:pad.id,primitiveType:'Pad',parentComponentPrimitiveId:p.id}]);
await wait(()=>views.at(-1).target?.net==='NRST');
check(views.at(-1).target?.net==='NRST'&&views.at(-1).target?.pad===pad.id,'焊盘未跳转到复位网络');
const resetPin=view.board.parts.find(p=>p.ref==='U1').pads.find(a=>a.net==='NRST');
events.get('jianwei-pcb-coach-mouse')('selected',[{primitiveId:resetPin.id,primitiveType:'Pad'}]);
await wait(()=>views.at(-1).target?.pad===resetPin.id);
check(views.at(-1).target?.net==='NRST'&&views.at(-1).target?.pad===resetPin.id,'同网换脚未切换');
const empty=view.board.parts.find(p=>p.ref==='USB1').pads.find(a=>!a.net);
events.get('jianwei-pcb-coach-mouse')('selected',[{primitiveId:empty.id,primitiveType:'Pad'}]);
await wait(()=>views.at(-1).target?.pad===empty.id);
check(views.at(-1).target?.pad===empty.id&&!views.at(-1).target.net,'空脚套用了上一条网络');
send({type:'locate',token:view.token,target:{id:p.id,pad:pad.id,net:pad.net}});
let selected=[];
for(let i=0;i<25;i++){
  await new Promise(r=>setTimeout(r,70));
  selected=await real.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId();
  if(selected.length===1&&selected[0]===pad.id)break;
}
check(selected.length===1&&selected[0]===pad.id,'未唯一定位 C5.2');
await new Promise(r=>setTimeout(r,300));
events.get('jianwei-pcb-coach-net')('selected',[{net:'USB_D+_PA12'}]);
await wait(()=>views.at(-1).target?.net==='USB_D+_PA12');
check(views.at(-1).target?.net==='USB_D+_PA12','选中整网未跳转');
if(view.board.tracks.length){
  const line=view.board.tracks.find(t=>t.net==='OSC_IN');
  events.get('jianwei-pcb-coach-mouse')('selected',[{primitiveId:line.id,net:line.net}]);
  await wait(()=>views.at(-1).target?.net===line.net);
  check(views.at(-1).target?.net===line.net,'走线未命中');
  const fresh=view.board.tracks.find(t=>t.net==='OSC_OUT');
  events.get('jianwei-pcb-coach-edit')('add',[{primitiveType:'Track',primitiveId:fresh.id}]);
  await wait(()=>views.at(-1).target?.net==='OSC_OUT'&&views.at(-1).token!==view.token);
  check(views.at(-1).target?.net==='OSC_OUT','未按落线 ID 核对网络');
}
// Obsolete panels must be unable to mutate a board after an upgrade.
const mark=views.length;
// Each export assigns a new client, time and export version, even on two
// consecutive read-only calls. Keep every other field and every PCB record.
const snapshot=async()=>{
  const rows=(await real.sys_FileManager.getDocumentSource()).split(/\r?\n/);
  const header=JSON.parse(rows[0].split('||')[1].replace(/\|$/,''));
  check(header.docType==='PCB','错误的文档');
  for(const key of ['client','updateTime','version'])delete header[key];
  rows[0]=JSON.stringify(header);
  return rows.join('\n');
};
const before=await snapshot();
const token=views.at(-1).token;
send({type:'place',token,id:p.id,pose:{x:p.x,y:p.y,angle:p.angle}});
send({type:'undo',token});
await new Promise(r=>setTimeout(r,300));
check(views.length===mark,'不应响应旧的编辑指令');
check(await snapshot()===before,'点读改变了板图');
await load.closePcb();
check(!events.size&&!subs.size,'事件未释放');
return {states:get(),errors,selected,located:p.ref+'.'+pad.num,ms:Date.now()-start};
