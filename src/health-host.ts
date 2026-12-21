import {identity,openDoc,boardRead,witness,focusPad,backToSch,readPairDrawing} from '../pcb/src/live';
import {identical,matchPin,type Drawing,type Joint,type TargetPin} from '../pcb/src/pair';
import {readWithin} from '../pcb/src/read-timeout';

export type Side='pcb'|'sch';
export interface HealthSnapshot {drawing:Drawing; joint:Joint}
export type HealthRequest={action:'inspect';seq:string} |
  {action:'locate';seq:string;side:Side;target:TargetPin;revision:string};
export type HealthReply={seq:string;data?:HealthSnapshot;error?:string;located?:string};

// The workspace owns navigation for both readers. Avoid walking the page list
// for a scan: the JLCEDA netlist already covers the associated schematic.
export async function inspectPair(from:Side,valid:()=>boolean,lastPage:string|undefined,
  previous?:Joint,request?:Extract<HealthRequest,{action:'locate'}>):Promise<HealthSnapshot|string>{
  const {key,title,pages}=await identity(from);
  const started=await eda.dmt_SelectControl.getCurrentDocumentInfo();
  const page=from==='sch'?started?.uuid:pages.find(p=>p.uuid===lastPage)?.uuid||pages[0]?.uuid;
  if(!started||!page||!pages.some(p=>p.uuid===page)||started.uuid!==(from==='pcb'?key.pcb:page))
    throw Error('没有可核对的原理图页，请检查板组。');
  const expire=()=>{
    if(!valid())throw Error('面板已关闭。');
    if(request&&(!previous||!identical(key,previous.source)||previous.revision!==request.revision))
      throw Error('体检已过期，请重新体检。');
  };
  async function check(side:Side){
    const active=await eda.dmt_SelectControl.getCurrentDocumentInfo();
    if(active?.uuid!==(side==='pcb'?key.pcb:page)||!identical(key,(await identity(side)).key))
      throw Error('当前图页或板组已变化，请重新体检。');
    expire();
  }
  let temporary='',stay=false;
  async function visit(id:string){
    expire();
    temporary=id===started!.uuid?'':id;
    return openDoc(id);
  }
  try{
    await check(from);
    if(from==='pcb')await visit(page);
    await check('sch');
    const drawing=await readWithin(readPairDrawing('jw-health'),18000,'网表读取超时，请重新体检。');
    if(!drawing.components.length)throw Error('网表没有可核对的元件，请检查图页。');
    await check('sch');
    const tab=await visit(key.pcb);
    await check('pcb');
    const board=await readWithin(boardRead(key),24000,'PCB 读取超时，请重新体检。');
    await check('pcb');
    const joint:Joint={source:key,target:key,title,origin:'live',time:Date.now(),board,revision:witness(drawing,board)};
    if(!request)return {drawing,joint};
    // A report may stay open. Only the freshly read document pair can be used for a jump.
    if(joint.revision!==request.revision)throw Error('网表、器件或走线已变化，请重新体检。');
    const link=matchPin(drawing,joint,request.target);
    if(!link.pad||!link.part)throw Error(link.reason||'目标不唯一，请重新体检。');
    if(request.side==='sch'){
      const found=await backToSch(board,link.pad.id,key.project,valid);
      stay=true;
      return '已定位原理图 '+found.ref+' · '+found.pin+' 脚';
    }
    await focusPad(link.pad,tab,key,valid);
    stay=true;
    return '已定位 '+link.part.ref+'.'+link.pad.num+' · '+link.pad.net;
  }finally{
    // Do not override a user's own switch to a different page during capture.
    if(!stay&&temporary&&valid()){
      const active=await eda.dmt_SelectControl.getCurrentDocumentInfo();
      if(active?.uuid===temporary&&active.parentProjectUuid===started.parentProjectUuid&&valid())
        await openDoc(started.uuid);
      else throw Error('切页已中断体检，请在目标图页重试。');
    }
  }
}
