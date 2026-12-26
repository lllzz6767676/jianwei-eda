import {CircuitIndex,type Component,type Net} from './circuit';
import type {Point} from './pin-reading';
import {parseNativeJlcNetlist} from './native-netlist';
import type {Board} from '../pcb/src/model';
import {auditPhysical,type Physical} from './lab-contacts';

export function pcbData(b:Board){
 return {format:'jianwei-pcb-1',standalone:b.parts.filter(p=>p.standalone||!p.ref).reduce((s,p)=>s+p.pads.length,0),parts:b.parts.filter(p=>p.ref&&!p.standalone).map(p=>({ref:p.ref,
  pads:p.pads.map(({num,net,x,y,w,h,angle})=>({num,net,x,y,w,h,angle}))})),
  tracks:b.tracks.map(({a,b,layer,net,width,arc})=>({a,b,layer,net,width,arc}))};
}
export function diagramData(ix:CircuitIndex,at:Point){
 return {format:'jianwei-sch-1',components:[...ix.components.values()].map(({productUrl,...rest})=>rest),
   nets:[...ix.nets.values()],at:{id:at.id,pin:at.pin,net:at.net}};
}
export function saveHandoff(ix:CircuitIndex,p:Point,b?:Board){
 const a=document.createElement('a');
 a.download=b?'jianwei-pcb.json':'jianwei-sch.json';
 a.href=URL.createObjectURL(new Blob([JSON.stringify(b?pcbData(b):diagramData(ix,p))],{type:'application/json'}));
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
const check=(ok:unknown)=>{if(!ok)throw Error('工程数据不完整、重复或超出离线页范围。请重新导出同一版原理图与 PCB。');};
const str=(s:unknown)=>typeof s==='string'&&s.length<=512&&!/[\x00-\x08\x0b-\x1f]/.test(s);
const pos=(v:number)=>Number.isFinite(v)&&Math.abs(v)<1e7;
export function contactList(board:{parts:{ref:string;pads:{num:string;net:string}[]}[]},missing?:[string,string]){
 const owners=new Set<string>(),contacts:Physical[]=[];
 let repeats=0;
 for(const part of board.parts){
  if(!part.ref||owners.has(part.ref))throw Error('PCB 位号缺失或重复，不能合并焊盘。');
  owners.add(part.ref);
  const local=new Map<string,string>();
  for(const pad of part.pads){
   if(!pad.num&&!pad.net)continue;
   if(!pad.num||local.has(pad.num)&&local.get(pad.num)!==pad.net)
    throw Error(part.ref+'.'+pad.num+' 缺少脚号或同号焊盘网络不同。');
   if(local.has(pad.num)){if(pad.net)repeats++;continue;}
   local.set(pad.num,pad.net);
   if(pad.net&&(!missing||part.ref!==missing[0]||pad.num!==missing[1]))contacts.push([part.ref,pad.num,pad.net]);
  }
 }
 return {contacts,repeats};
}
export async function readHandoff(files:File[]){
 if(files.length<1||files.length>2||files.some(f=>f.size>16*1024*1024))throw Error('请选择一份图纸数据，可同时选择一份 PCB 数据，每份不超过 16 MiB。');
 let board:ReturnType<typeof pcbData>|undefined,at:Point|undefined,ix:CircuitIndex|undefined;
 let sch='',pcb='';
 for(const file of files){
  const raw=await file.arrayBuffer(),text=new TextDecoder().decode(raw);
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),v=>v.toString(16).padStart(2,'0')).join('');
  const o=JSON.parse(text);
  if(o.format==='jianwei-pcb-1'){
   check(!board);pcb=sha;
   const b:ReturnType<typeof pcbData>=o;
   check(Number.isInteger(b.standalone)&&b.standalone>=0);
   check(Array.isArray(b.parts)&&Array.isArray(b.tracks)&&b.tracks.length<=24000&&b.parts.length<=4000);
   let count=0;
   for(const part of b.parts){
    check(str(part.ref)&&Array.isArray(part.pads));
    for(const p of part.pads){check(str(p.num)&&str(p.net)&&[p.x,p.y,p.w,p.h,p.angle].every(pos));count++;}
   }
   for(const t of b.tracks)check(str(t.net)&&[t.layer,t.width,t.a.x,t.a.y,t.b.x,t.b.y,t.arc].every(pos));
   check(count>0&&count<=12000);
   board=b;
  }else{
   check(!ix);sch=sha;
   if(o.format==='jianwei-sch-1'){
    const cs:Component[]=o.components,ns:Net[]=o.nets;
    check(Array.isArray(cs)&&Array.isArray(ns));
    const owners=new Set(cs.map(p=>p.id));
    check(owners.size===cs.length&&new Set(ns.map(n=>n.id)).size===ns.length);
    for(const p of cs){
     check(p.ref&&p.id&&str(p.ref)&&str(p.id)&&str(p.model)&&Object.entries(p).every(([k,v])=>
      k==='resistorSections'||['bareTestPad','boardFootprint'].includes(k)||typeof v==='string'&&v.length<65536));
     if(p.resistorSections)check(Array.isArray(p.resistorSections)&&p.resistorSections.every(s=>str(s.name)&&Array.isArray(s.pins)&&s.pins.length===2&&s.pins.every(str)));
    }
    for(const n of ns)check(n.id&&str(n.name)&&str(n.id)&&(!n.scope||str(n.scope))&&Array.isArray(n.endpoints)&&n.endpoints.every(e=>owners.has(e.componentId)&&str(e.pin)&&(!e.pinName||str(e.pinName))));
    ix=new CircuitIndex(cs,ns);at=o.at;
   }else ix=parseNativeJlcNetlist(text);
  }
 }
 if(!ix)throw Error('还缺原理图。请同时选中原理图点读数据或嘉立创专业版 JSON 网表。');
 const nets=[...ix.nets.values()],components=[...ix.components.values()];
 const pins=nets.flatMap(n=>n.endpoints.map(e=>({id:e.componentId,pin:e.pin,net:n.id})));
 check(pins.length&&pins.length<=12000&&components.length<=4000);
 const chosen=pins.find(x=>x.id===at?.id&&x.pin===at?.pin&&x.net===at?.net)??pins.find(x=>x.pin&&ix!.components.has(x.id));
 if(!chosen)throw Error('没有可读的元件脚号。');
 if(board){
  const checkBoard=auditPhysical(ix,contactList(board).contacts);
  if(![...checkBoard.results.values()].some(r=>r.match&&!r.grouped))throw Error('图板没有可确认对应的网络，拒绝混用。');
 }
 return {components,nets,source:{project:sch+'-'+pcb,sch,pcb},board:board??{parts:[],tracks:[]},ref:ix.components.get(chosen.id)!.ref,pin:chosen.pin};
}

