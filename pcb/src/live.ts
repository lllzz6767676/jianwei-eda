import {parseBoard,padWidth,polygonSize,assemblyState,clockRating,type Pad,type Part,type Board} from './model';
import {type Identity,type Joint,type TargetPin,type Drawing,asDrawing,identical,matchPin} from './pair';
import {readWithin} from './read-timeout';
import {importedPassive} from './imported-label';

export async function readPairDrawing(name:string):Promise<Drawing>{
  const file=await eda.sch_ManufactureData.getNetlistFile(name,'JLCEDA' as ESYS_NetlistType);
  if(!file)throw Error('未读到原理图网表，请在 EDA 中检查原理图。');
  const text=await file.text();
  try{
    const raw=JSON.parse(text.replace(/^\uFEFF/,''));
    if(!raw?.components||typeof raw.components!=='object'||Array.isArray(raw.components))throw SyntaxError();
    return asDrawing(raw);
  }catch(e){
    if(e instanceof SyntaxError||e instanceof TypeError)throw Error('原理图网表格式不完整，请重新打开图页后再试。');
    throw e;
  }
}

export async function component(c:IPCB_PrimitiveComponent):Promise<Part>{
  const props=c.getState_OtherProperty()||{},id=c.getState_PrimitiveId();
  let pins:IPCB_PrimitiveComponentPad[]|undefined;
  try{pins=await c.getAllPins();}catch{pins=await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(id);}
  const pads:Pad[]=(pins||[]).map(a=>{
    const shape=a.getState_Pad(),hole=a.getState_Hole();
    // On 4.1.128 even a single-layer polygon with hole:null in the
    // footprint may report a synthetic ROUND hole. Check the pad's layer.
    const layer=a.getState_Layer?.();
    const drill=layer===1||layer===2?0:Number(hole?.[1])||0;
    const poly=shape?.[0]==='POLYGON'?polygonSize(shape[1]):undefined;
    const width=poly?.w||Number(shape?.[1])||12,h=poly?.h||Number(shape?.[2])||width;
    const expansion=a.getState_SolderMaskAndPasteMaskExpansion?.();
    const paste=c.getState_Layer()===2?expansion?.bottomPasteMask:expansion?.topPasteMask;
    return {id:a.getState_PrimitiveId(),num:a.getState_PadNumber(),x:a.getState_X(),y:a.getState_Y(),angle:poly?0:a.getState_Rotation(),
      net:a.getState_Net()||'',w:padWidth(shape?.[0]||'',width,h,drill),h,drill,rect:shape?.[0]==='RECT',
      pasteDisabled:typeof paste==='number'&&paste<=-Math.min(width,h)/2};
  });
  const ref=c.getState_Designator()||id,origin=props['Origin Footprint'];
  const name=origin?c.getState_Name?.()?.trim():'';
  const model=c.getState_ManufacturerId()||c.getState_Component()?.name||
    (name&&!name.startsWith('=')&&!/^[RC]\d/i.test(ref)?name:'');
  return {id,uid:c.getState_UniqueId?.(),ref,layer:c.getState_Layer(),angle:c.getState_Rotation(),
    assembly:assemblyState(props,c.getState_AddIntoBom?.()),
    x:c.getState_X(),y:c.getState_Y(),locked:c.getState_PrimitiveLock(),model,ratedHz:clockRating(model,props['LCSC Part Name']),
    value:String(props.Value||importedPassive(ref,name,origin)||props['LCSC Part Name']||''),footprint:c.getState_Footprint()?.name||'',pads};
}

export async function identity(side:'sch'|'pcb'){
  const project=await eda.dmt_Project.getCurrentProjectInfo();
  const current=side==='sch'?await eda.dmt_Schematic.getCurrentSchematicInfo():await eda.dmt_Pcb.getCurrentPcbInfo();
  if(!project||!current||current.parentProjectUuid!==project.uuid)throw Error('当前工程未就绪。');
  const boards=(await eda.dmt_Board.getAllBoardsInfo()).filter(b=>b.parentProjectUuid===project.uuid);
  // Some imported 4.1 folder projects list the sole schematic separately
  // from its board. Never infer a pair from names or choose among documents.
  const only=boards[0];
  if(boards.length===1&&!only.schematic&&only.pcb?.uuid&&only.pcb.parentProjectUuid===project.uuid){
    const [drawings,pcbs]=await Promise.all([eda.dmt_Schematic.getAllSchematicsInfo(),eda.dmt_Pcb.getAllPcbsInfo()]);
    const s=drawings[0],p=pcbs[0];
    if(drawings.length===1&&pcbs.length===1&&s.parentProjectUuid===project.uuid&&p.parentProjectUuid===project.uuid&&
      p.uuid===only.pcb.uuid&&p.parentBoardName===only.name&&(!s.parentBoardName||s.parentBoardName===only.name))
      boards[0]={...only,schematic:s};
  }
  const rows=boards.filter(b=>(side==='sch'?b.schematic?.uuid:b.pcb?.uuid)===current.uuid&&b.schematic?.uuid&&b.pcb?.uuid);
  if(!rows.length&&boards.length===1&&(side==='sch'?only.schematic?.uuid:only.pcb?.uuid)===current.uuid){
    const counterparts=side==='sch'?await eda.dmt_Pcb?.getAllPcbsInfo?.():await eda.dmt_Schematic?.getAllSchematicsInfo?.();
    if(Array.isArray(counterparts)&&!counterparts.some(doc=>doc.parentProjectUuid===project.uuid))
      throw Error(side==='sch'?'当前工程没有 PCB 文档。请在同一板组中加入对应 PCB 后重读。':'当前工程没有原理图。请在同一板组中加入对应原理图后重读。');
  }
  if(rows.length!==1)throw Error('板组不唯一或缺少对应文档，请先在工程里核对板组。');
  const b=rows[0];
  return {key:{project:project.uuid,sch:b.schematic.uuid,pcb:b.pcb.uuid},title:(project.name||'当前工程')+' / '+b.name,
    pages:b.schematic.page};
}
export async function openDoc(id:string){
  const tab=await eda.dmt_EditorControl.openDocument(id);
  const reason='目标图页未就绪，请手动打开后重试。';
  if(!tab||!await readWithin(eda.dmt_EditorControl.waitForDocumentReady(tab,10000),10500,reason))throw Error(reason);
  return tab;
}
async function ensure(side:'sch'|'pcb',key:Identity){
  if(!identical((await identity(side)).key,key))throw Error('工程或板组已切换，已停止本次定位。');
}
export async function boardRead(key:Identity){
  await ensure('pcb',key);
  const raw=await eda.sys_FileManager.getDocumentSource();
  if(!raw)throw Error('未读到板图。');
  const parts:Part[]=[],items=await eda.pcb_PrimitiveComponent.getAll();
  for(let n=0;n<items.length;n+=12)parts.push(...await Promise.all(items.slice(n,n+12).map(component)));
  const board=parseBoard(raw,'PCB',parts,key.pcb);
  await ensure('pcb',key);
  const second=await eda.sys_FileManager.getDocumentSource();
  if(!second)throw Error('板图已切换。');
  // Host serialization also includes editor metadata. Re-read the pads
  // and compare the electrical and geometry fields, not the serialized file.
  if(second!==raw){
    const again:Part[]=[],items=await eda.pcb_PrimitiveComponent.getAll();
    for(let n=0;n<items.length;n+=12)again.push(...await Promise.all(items.slice(n,n+12).map(component)));
    const empty={components:[],nets:[]};
    if(witness(empty,parseBoard(second,'PCB',again,key.pcb))!==witness(empty,board))throw Error('读取期间 PCB 接线或位置已变化。');
    await ensure('pcb',key);
  }
  return board;
}
export function witness(d:Drawing,b:Board){
  const order=(rows:unknown[])=>rows.map(x=>JSON.stringify(x)).sort();
  const text=JSON.stringify([order(d.components),order(d.nets.map(n=>[n.id,n.name,order(n.endpoints)])),
    order(b.parts.map(p=>[p.id,p.uid,p.ref,p.x,p.y,p.angle,p.footprint,p.layer,p.value,p.model,p.assembly,order(p.pads)])),
    order(b.tracks),order(b.vias),order(b.layers),order(b.copperAreas||[]),b.outline,order(b.pairs),order(b.widths)]);
  let a=2166136261,b2=5381;
  for(let i=0;i<text.length;i++){
    a=Math.imul(a^text.charCodeAt(i),16777619);b2=Math.imul(33,b2)^text.charCodeAt(i);
  }
  return (a>>>0).toString(16)+'-'+(b2>>>0).toString(16);
}
// Acknowledgement and the selection snapshot can arrive in different editor
// ticks. Never reissue a selection while waiting for the host to catch up.
export async function focusPad(pad:Pad,tab:string,key:Identity,valid:()=>boolean){
  async function guard(){
    if(!valid())throw Error('选区已切换，已停止定位。');
    await ensure('pcb',key);
    if(!valid())throw Error('选区已切换，已停止定位。');
  }
  await guard();
  await eda.pcb_SelectControl.clearSelected();
  await guard();
  if(!await eda.pcb_SelectControl.doSelectPrimitives([pad.id]))throw Error('焊盘未能选中。');
  for(const delay of [0,30,60,100,150,220,300]){
    if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    await guard();
    const ids=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId();
    if(ids.length!==1||ids[0]!==pad.id)continue;
    await guard();
    // Desktop 4.1.128 accepts zoomToRegion but can fit the entire board.
    // Its zoomTo uses the PCB centre in mils and a scale of 1 for 100%.
    const scale=Math.max(3,Math.min(36,850/Math.max(pad.w,pad.h,1)));
    const {x,y}=pad,editor=eda.dmt_EditorControl;
    if(typeof editor.zoomTo==='function'&&[x,y,scale].every(Number.isFinite)){
      if(await editor.zoomTo(x,y,scale,tab))return;
      await guard();
    }
    if(!await editor.zoomToSelectedPrimitives(tab))throw Error('焊盘已选中，请在 PCB 页手动查看。');
    return;
  }
  throw Error('未确认唯一的目标焊盘。请在 PCB 页核对选区，或返回原理图重试。');
}

export async function capturePair(d:Drawing,valid:()=>boolean,expected?:{source:Identity;revision:string;target:TargetPin;time:number}){
  const start=await eda.dmt_Schematic.getCurrentSchematicPageInfo(),{key,title}=await identity('sch');
  if(!start||start.parentSchematicUuid!==key.sch||!valid())throw Error('选区变化，请重读。');
  if(expected&&(!identical(expected.source,key)||!Number.isFinite(expected.time)||expected.time>Date.now()+3000||Date.now()-expected.time>120000))
    throw Error('工程或快照已变化，请重新读取。');
  let restorePage=true;
  try{
    const tab=await openDoc(key.pcb);
    if(!valid())throw Error('已取消过期操作。');
    const board=await boardRead(key);
    const joint:Joint={board,source:key,target:(await identity('pcb')).key,revision:witness(d,board),title,origin:'live',time:Date.now()};
    if(!valid())throw Error('已取消过期操作。');
    if(expected){
      if(expected.revision!==joint.revision)throw Error('图板已更新，旧定位与预演已撤回，请重新读取。');
      const link=matchPin(d,joint,expected.target);
      if(!link.pad)throw Error(link.reason);
      await ensure('pcb',key);
      if(!valid())throw Error('已取消过期操作。');
      await focusPad(link.pad,tab,key,valid);
      restorePage=false;
    }
    return joint;
  }finally{
    if(restorePage&&valid()){
      const active=await eda.dmt_Pcb.getCurrentPcbInfo();
      if(active?.uuid===key.pcb&&active.parentProjectUuid===key.project&&valid()){
        await openDoc(start.uuid);await ensure('sch',key);
      }
    }
  }
}
export async function backToSch(board:Board,padId:string,project:string,valid:()=>boolean){
  const {key,title,pages}=await identity('pcb');
  if(key.pcb!==board.key||project!==key.project||!valid())throw Error('板图已切换，请重新读取。');
  const part=board.parts.find(c=>c.pads.some(a=>a.id===padId)),pad=part?.pads.find(a=>a.id===padId);
  if(!part?.uid||!pad||!pad.net)throw Error('请点一个有网络和唯一标识的焊盘。');
  const empty={components:[],nets:[]},live=await boardRead(key);
  if(!valid()||witness(empty,board)!==witness(empty,live))throw Error('PCB 已变化，请重新分析并点焊盘。');
  const found:{page:string;primitive:string;x:number;y:number}[]=[];
  let opened='',done=false;
  async function checkOpened(){
    const live=await eda.dmt_Schematic.getCurrentSchematicPageInfo();
    if(!valid()||live?.uuid!==opened||live.parentSchematicUuid!==key.sch)
      throw Error('图页已切换，取消定位。');
  }
  try{
    for(const page of pages){
      if(opened)await checkOpened();
      if(!valid())throw Error('选区已变化。');
      opened=page.uuid;await openDoc(opened);
      await ensure('sch',key);
      await checkOpened();
      for(const p of await eda.sch_PrimitiveComponent.getAll()){
        if(p.getState_UniqueId?.()!==part.uid||p.getState_Designator()!==part.ref)continue;
        found.push({page:page.uuid,primitive:p.getState_PrimitiveId(),x:p.getState_X?.(),y:p.getState_Y?.()});
      }
    }
    if(found.length!==1)throw Error('图页或共封装单元不唯一，请手动核对位号和脚号。');
    const match=found[0];
    await checkOpened();
    if(opened!==match.page){opened=match.page;await openDoc(opened);await checkOpened();}
    const d=await readPairDrawing('pair');
    const j:Joint={source:key,target:key,title,board:live,revision:witness(d,live),time:Date.now(),origin:'live'};
    const linked=matchPin(d,j,{id:part.uid,pin:pad.num});
    if(!linked.pad)throw Error(linked.reason);
    await ensure('sch',key);
    await checkOpened();
    await eda.sch_SelectControl.clearSelected();
    await checkOpened();
    if(!await eda.sch_SelectControl.doSelectPrimitives([match.primitive]))throw Error('原理图元件未选中。');
    for(const delay of [0,40,80,160,320]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      await checkOpened();
      const selected=await eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId();
      if(selected.length===1&&selected[0]===match.primitive){done=true;break;}
      if(selected.length)break;
    }
    if(!done)throw Error('原理图选区尚未确认。');
    // On 4.1.128 fitting one 0402 can exceed 1600%. Keep its branch in view.
    // Unlike the PCB canvas, schematic zoomTo takes a percentage.
    const editor=eda.dmt_EditorControl;
    await checkOpened();
    if(![match.x,match.y].every(Number.isFinite)||!await editor.zoomTo?.(match.x,match.y,160)){
      await checkOpened();
      await editor.zoomToSelectedPrimitives();
    }
    return {ref:part.ref,pin:pad.num,net:pad.net,page:pages.find(p=>p.uuid===match.page)?.name||match.page,
      uid:part.uid,pageId:match.page,project:key.project};
  }finally{
    if(!done&&valid()&&opened){
      const currentProject=await eda.dmt_Project.getCurrentProjectInfo();
      const page=await eda.dmt_Schematic.getCurrentSchematicPageInfo();
      if(currentProject?.uuid===key.project&&page?.uuid===opened&&page.parentSchematicUuid===key.sch&&valid())await openDoc(key.pcb);
    }
  }
}
