import {borderPiece,joinBorders,type BorderPiece} from './outline';
import {importedPassive} from './imported-label';
// All internal distances are mil, positive Y is up, angles are degrees CCW.
export type Point = {x:number; y:number};
export type Box = {left:number; right:number; top:number; bottom:number};
export type Pose = Point & {angle:number};
export type Pad = Pose & {id:string; num:string; net:string; w:number; h:number; drill:number;rect?:boolean;roundTest?:boolean;pasteDisabled?:boolean};
export type Part = Pose & {
  id:string; uid?:string; ref:string; model:string; value:string; footprint:string;
  layer:number; locked:boolean; pads:Pad[];
  assembly?:'excluded'|'dnp'; ratedHz?:number;
  standalone?:'pad'|'test';
};
export function frequency(value:unknown){
  const m=String(value??'').trim().match(/^(\d+(?:\.\d+)?)\s*([km]?)hz\b/i);
  if(!m||!Number.isFinite(+m[1])||+m[1]<=0)return;
  return Math.round(+m[1]*(/^m$/i.test(m[2])?1e6:m[2]?1e3:1));
}
export function clockRating(model:string,partName:unknown,libraryValue?:unknown){
  return frequency(partName)??frequency(libraryValue)??(/^Q13FC13500005$/i.test(model.trim())?32768:undefined);
}
export function clockConflict(p:Part){
  const hz=frequency(p.value),rated=p.ratedHz;
  if(!hz||!rated||Math.abs(hz-rated)<=Math.max(hz,rated)*.001)return;
  const label=(x:number)=>x>=1e6?x/1e6+' MHz':x>=1e3?x/1e3+' kHz':x+' Hz';
  return p.ref+' 标注 '+label(hz)+'，器件资料为 '+label(rated)+'。核对料号、装配表和振荡引脚，再确定负载电容。';
}
export function assemblyState(props:Record<string,unknown>,inBom?:boolean):Part['assembly']{
  if(['DNP','DNI','Do Not Populate','不贴装'].some(k=>/^(?:1|yes|true|是|dnp|dni)$/i.test(String(props[k])))||
    ['Default Assembly','Name','Value'].some(k=>/^(?:DNP\b|DNI\b|不贴装|默认不贴|不装配)/i.test(String(props[k]))))return 'dnp';
  if(inBom===false||/^(?:no|false|0|否)$/i.test(String(props['Add into BOM'])))return 'excluded';
}
export type Track = {id:string; net:string; layer:number; width:number; a:Point; b:Point; arc:number};
export type Via = Point & {id:string; net:string; diameter:number; drill:number};
export type Width = {min:number; def:number; max:number};
export type Outline = Box & {polygon:Point[]; radius:number; exact:boolean;openPath?:Point[]};
export type Board = {
  key:string; name:string; parts:Part[]; tracks:Track[]; vias:Via[]; layers:number[];
  outline?:Outline; keepouts:(Box&{padId?:string})[]; pours:string[]; pairs:string[][];
  copperAreas?:{layer:number;net:string}[];
  widths:[string,Width][]; warnings:string[];
};
export const toMM=(mil:number)=>mil*.0254;
// In desktop 4.1.128, getState_Pad can mix a metric first axis with
// a mil second axis on drilled ellipses / slots. Only correct impossible
// widths when the converted width is consistent with the drill and height.
export function padWidth(kind:string,w:number,h:number,drill:number){
  const converted=w/.0254;
  return (kind==='ELLIPSE'||kind==='OVAL')&&w>0&&w<drill&&converted>=drill&&converted<=h*1.02
    ? converted : w;
}
export const mm=(mil:number)=>+toMM(mil).toFixed(2)+' mm';
export const widthText=(mil:number)=>+mil.toFixed(2)+' mil（'+ +toMM(mil).toFixed(3)+' mm）';
export const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
// Grid-routed lines may terminate off centre. Only rectangular pads with
// known dimensions get the extra tolerance, bounded by the inscribed disk.
export function atPadEnd(p:Point,pin:Pad){
  const limit=pin.rect?Math.min(4,Math.min(pin.w,pin.h)/4):.15;
  return dist(p,pin)<limit;
}
export const mid=(b:Box)=>({x:(b.left+b.right)/2,y:(b.top+b.bottom)/2});
export const dx=(b:Box)=>b.right-b.left, dy=(b:Box)=>b.top-b.bottom;
export const expand=(r:Box,v:number):Box=>({left:r.left-v,right:r.right+v,bottom:r.bottom-v,top:r.top+v});
export const intersects=(a:Box,b:Box)=>a.left<b.right&&a.right>b.left&&a.bottom<b.top&&a.top>b.bottom;
export const angle=(a:number)=>((a%360)+360)%360;
export const label=(p:Part)=>[p.ref,p.value||p.model||p.footprint].join(' · ').slice(0,85);
export function bounds(points:Point[]):Box {
  const box={left:Infinity,bottom:Infinity,right:-Infinity,top:-Infinity};
  for(const p of points){
    box.left=Math.min(box.left,p.x);box.bottom=Math.min(box.bottom,p.y);
    box.right=Math.max(box.right,p.x);box.top=Math.max(box.top,p.y);
  }
  return box;
}
export function rotate(p:Point,a:number):Point {
  const rad=a*Math.PI/180, c=Math.cos(rad),s=Math.sin(rad);
  return {x:c*p.x-s*p.y,y:s*p.x+c*p.y};
}
export const add=(p:Point,q:Point)=>({x:p.x+q.x,y:p.y+q.y});
export const offset=(p:Point,q:Point)=>({x:p.x-q.x,y:p.y-q.y});
export function relocate(p:Part,pos:Pose):Part {
  const delta=pos.angle-p.angle;
  return {...p,x:pos.x,y:pos.y,angle:angle(pos.angle),pads:p.pads.map(pin=>({
    ...pin,...add(pos,rotate(offset(pin,p),delta)),angle:angle(pin.angle+delta)
  }))};
}
export function padBox(p:Pad):Box {
  const a=p.angle*Math.PI/180,c=Math.abs(Math.cos(a))/2,s=Math.abs(Math.sin(a))/2;
  const x=c*p.w+s*p.h,y=c*p.h+s*p.w;
  return {left:p.x-x,right:p.x+x,bottom:p.y-y,top:p.y+y};
}
// This envelope includes exposed pads. It is not a mechanical courtyard.
export function envelope(p:Part):Box {
  const r=expand({left:p.x,right:p.x,bottom:p.y,top:p.y},p.pads.length?6:30);
  for(const pin of p.pads){
    const b=padBox(pin);
    r.left=Math.min(r.left,b.left);r.right=Math.max(r.right,b.right);
    r.top=Math.max(r.top,b.top);r.bottom=Math.min(r.bottom,b.bottom);
  }
  return r;
}
export function inside(o:Outline,pt:Point){
  if(pt.x<o.left||pt.x>o.right||pt.y>o.top||pt.y<o.bottom)return false;
  if(!o.polygon.length){
    const r=o.radius;
    return Math.hypot(Math.max(0,o.left+r-pt.x,pt.x-o.right+r),Math.max(0,o.bottom+r-pt.y,pt.y-o.top+r))<=r+.0001;
  }
  let hit=false;
  for(let i=0,j=o.polygon.length-1;i<o.polygon.length;j=i++){
    const a=o.polygon[i],b=o.polygon[j];
    if((a.y>pt.y)!==(b.y>pt.y)&&pt.x<(b.x-a.x)*(pt.y-a.y)/(b.y-a.y)+a.x)hit=!hit;
  }
  return hit;
}
export function fits(o:Outline,b:Box){
  return [b.left,b.right].every(x=>[b.top,b.bottom].every(y=>inside(o,{x,y})));
}
export const wireLength=(t:Track)=>{
  const rad=Math.abs(t.arc)*Math.PI/180;
  return dist(t.a,t.b)*(rad?rad/(2*Math.sin(rad/2)):1);
};

type Row={type:string;id:string;d:Record<string,any>};
function key(s:string):any[]{
  if(!s?.startsWith('['))return [];
  try{const k=JSON.parse(s);return Array.isArray(k)?k:[];}catch{return [];}
}
const okay=(...values:unknown[])=>values.every(Number.isFinite);
const str=(s:unknown)=>typeof s==='string'?s:'';
function readPath(path:unknown):Outline|undefined{
  if(!Array.isArray(path))return;
  if(Array.isArray(path[0]))return readPath(path[0]);
  if(path[0]==='R'){
    const [,x,y,w,h,rot=0,r=0]=path;
    if(!okay(x,y,w,h,r,rot)||w<=0||h<=0)return;
    const radius=Math.max(0,Math.min(r,w/2,h/2));
    if(!angle(rot))return {left:x,right:x+w,bottom:y-h,top:y,radius,polygon:[],exact:true};
    // The first vertex is the pivot. Width and height are local to that vertex.
    const corners=[{x:0,y:0},{x:w,y:0},{x:w,y:-h},{x:0,y:-h}].map(q=>add({x,y},rotate(q,rot)));
    const axis=angle(rot)%90===0;
    return {...bounds(corners),radius,polygon:axis?[]:corners,exact:axis};
  }
  const points:Point[]=[];
  let simple=true;
  for(let i=0;i<path.length;){
    const x=path[i++];
    if(x==='L'||x==='Z')continue;
    if(x==='ARC'){simple=false;i++;continue;}
    if(!okay(x,path[i]))return;
    points.push({x,y:path[i++]});
  }
  if(points.length<3)return;
  return {...bounds(points),polygon:points,radius:0,exact:simple&&(path.at(-1)==='Z'||dist(points[0],points.at(-1)!)<.01)};
}

// PCB polygon paths are in document coordinates. Footprint paths are in
// footprint coordinates. Their vertices already include the pad's rotation.
// Use a bounding box only for linear outlines. It does not establish contact.
export function polygonSize(path:unknown){
  if(!Array.isArray(path)||Array.isArray(path[0])||path.includes('ARC'))return;
  const b=readPath(path);
  if(!b?.exact||dx(b)<=0||dy(b)<=0)return;
  return {w:dx(b),h:dy(b)};
}

// Folder projects contain library documents before the PCB. The live editor sends
// only the PCB document, so the native adapter supplies already-transformed pads.
export function parseBoard(text:string,name:string,live?:Part[],identity?:string):Board{
  if(text.length>48*1024*1024)throw Error('板图超过 48 MB，请使用较小的单板文件。');
  const footprints=new Map<string,Row[]>(),devices=new Map<string,Record<string,any>>();
  const footprintNames=new Map<string,string>();
  const latest=new Map<string,{ticket:number;row:Row}>();
  let rows:Row[]=[],kind='',uuid='',boardId='';
  const warnings=new Set<string>();
  const warn=(s:string)=>warnings.add(s);
  for(const raw of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
    if(!raw.trim())continue;
    const sep=raw.indexOf('||');
    if(sep===-1)throw Error('无法解析板图，请选择文件夹工程 pcb 目录的 .epcb2 文件。');
    const h=JSON.parse(raw.slice(0,sep)), type=h.type, id=str(h.id);
    if(!['DOCHEAD','META','PAD','NET','LAYER','LAYER_FILL','RULE','RULE_SELECTOR','COMPONENT','ATTR','PAD_NET','LINE','ARC','VIA','POLY','REGION','POUR','FILL'].includes(type))continue;
    const value=raw.slice(sep+2).replace(/\|\s*$/,'').trim();
    const d=value?JSON.parse(value):null;
    if(type==='DOCHEAD'){
      kind=d.docType;uuid=d.uuid;
      if(kind==='PCB'){if(boardId)throw Error('请一次打开一个 PCB。');boardId=uuid||name;}
      if(kind==='FOOTPRINT')footprints.set(uuid,[]);
    }else if(kind==='FOOTPRINT'&&type==='META'&&d)footprintNames.set(uuid,str(d.title));
    else if(kind==='FOOTPRINT'&&type==='PAD'&&d)footprints.get(uuid)!.push({type,id,d});
    else if(kind==='DEVICE'&&type==='META'&&d)devices.set(uuid,d);
    else if(kind==='PCB'){
      if(!id){if(d)rows.push({type,id,d});continue;}
      const key=type+'\0'+id,ticket=Number(h.ticket)||0;
      if((latest.get(key)?.ticket??-1)<=ticket)latest.set(key,{ticket,row:{type,id,d}});
    }
  }
  for(const {row} of latest.values())if(row.d)rows.push(row);
  if(!boardId||identity&&boardId!==identity)throw Error('板图身份不一致，请切回 PCB 后重新分析。');
  const board:Board={key:boardId,name,parts:[],layers:[],tracks:[],vias:[],widths:[],pours:[],pairs:[],keepouts:[],warnings:[]};
  const attrs=new Map<string,Map<string,string>>(),padNets=new Map<string,string>(),rules=new Map<string,Width>();
  const netRules=new Map<string,string>(),pairs=new Map<string,string[]>(),edges:BorderPiece[]=[],outlines:Outline[]=[];
  let defaultRule='',incomplete=false;
  const edge=(path:unknown,width:unknown)=>{
    if(Array.isArray(path)&&Array.isArray(path[0])){
      for(const sub of path)if(Array.isArray(sub)&&!Array.isArray(sub[0]))edge(sub,width);else incomplete=true;
      return;
    }
    if(Array.isArray(path)&&path[0]==='R'){
      const rect=readPath(path);if(rect)outlines.push(rect);else incomplete=true;
      return;
    }
    const piece=borderPiece(path,width);
    if(piece)edges.push(piece);else incomplete=true;
  };
  for(const {type,id,d} of rows){
    if(!d)continue;
    const k=key(id),net=str(d.netName);
    if(type==='ATTR'){
      if(!attrs.has(d.parentId))attrs.set(d.parentId,new Map());
      attrs.get(d.parentId)!.set(d.key,str(d.value));
    }else if(type==='PAD_NET')padNets.set(k[1]+'/'+k[3],str(d.padNet));
    else if(type==='LAYER'&&d.use&&[1,2,...Array.from({length:32},(_,i)=>i+15)].includes(k[1]))board.layers.push(k[1]);
    else if(type==='NET'&&d.differentialName){
      const group=pairs.get(d.differentialName)||[];group.push(k[1]);pairs.set(d.differentialName,group);
    }else if(type==='RULE'&&k[1]==='TRACK'){
      const c=d.ruleContext?.track?.content?.[0];
      if(c&&okay(c.stroMin,c.stroDef,c.stroMax)){
        rules.set(k[2],{min:c.stroMin,def:c.stroDef,max:c.stroMax});
        if(d.ruleState==='DEFAULT')defaultRule=k[2];
      }
    }else if(type==='RULE_SELECTOR'&&k[1]?.[0]==='NET'&&d.ruleKeyValue?.TRACK)netRules.set(k[1][1],d.ruleKeyValue.TRACK);
    else if(type==='LINE'||type==='ARC'){
      if(!okay(d.startX,d.startY,d.endX,d.endY,d.width,d.layerId)||type==='ARC'&&(!okay(d.angle)||Math.abs(d.angle)>=360)){warn('部分线段无法读取。');continue;}
      const t={id,net,layer:d.layerId,width:d.width,a:{x:d.startX,y:d.startY},b:{x:d.endX,y:d.endY},arc:type==='ARC'?d.angle:0};
      if(t.layer===11)edge([t.a.x,t.a.y,...(t.arc?['ARC',t.arc]:['L']),t.b.x,t.b.y],t.width);
      else if(t.layer===1||t.layer===2||t.layer>=15&&t.layer<=46)board.tracks.push(t);
    }else if(type==='VIA'&&okay(d.centerX,d.centerY,d.viaDiameter,d.holeDiameter)){
      board.vias.push({id,net,x:d.centerX,y:d.centerY,diameter:d.viaDiameter,drill:d.holeDiameter});
    }else if(type==='POLY'&&(d.layerId===11||d.polyType==='BOARD_OUTLINE')){
      edge(d.path,d.width);
    }else if(type==='REGION'&&d.regionType==='PROHIBIT'){
      const bans=Array.isArray(d.prohibitType)?d.prohibitType:[];
      if(!bans.length||bans.some((t:string)=>t!=='COPPER'&&t!=='LINE'&&t!=='VIA')){
        const b=readPath(d.path);
        if(b)board.keepouts.push(b);else incomplete=true;
      }
      if(bans.includes('COPPER'))warn('存在禁铺铜区，回流请在 EDA 重铺后核对。');
    }else if(type==='PAD'&&okay(d.centerX,d.centerY)){
      const r=Math.max(d.defaultPad?.width||0,d.defaultPad?.height||0,d.hole?.width||0,16)/2;
      board.keepouts.push({...expand({left:d.centerX,right:d.centerX,top:d.centerY,bottom:d.centerY},r),padId:id});
    }else if(type==='POUR'&&net){
      board.pours.push(net);
      if(okay(d.layerId))(board.copperAreas??=[]).push({layer:d.layerId,net});
    }else if(type==='LAYER_FILL'&&Array.isArray(d.fill)){
      // Layer names are user labels. Use the explicit copper assignment only.
      const names=new Set<string>();
      for(const item of d.fill)if(item?.layerId===k[1]&&str(item.netName))names.add(item.netName);
      for(const name of names)(board.copperAreas??=[]).push({layer:k[1],net:name});
    }
  }
  if(edges.length){
    const joined=joinBorders(edges);
    for(const loop of joined.loops)outlines.push({...bounds(loop.polygon),...loop,radius:0});
    // Some boards rely on a cutout supplied by the connector footprint.
    // Only retain the extent of a single long run, never draw a closing segment.
    if(joined.open.length===1&&!incomplete){
      const openPath=joined.open[0],box=bounds(openPath);
      const span=dx(box)+dy(box);
      const length=openPath.reduce((d,q,i)=>d+(i?dist(openPath[i-1],q):0),0);
      if(edges.length>=3&&Math.min(dx(box),dy(box))>0&&length>=1.75*span&&dist(openPath[0],openPath.at(-1)!)<=.12*span){
        outlines.push({...box,polygon:[],radius:0,exact:false,openPath});
      }
    }
    if(joined.incomplete)incomplete=true;
  }
  const outline=outlines.sort((a,b)=>dx(b)*dy(b)-dx(a)*dy(a))[0];
  if(outline&&dx(outline)>0&&dy(outline)>0){
    board.outline=outline;
    board.keepouts.push(...outlines.slice(1));
    if(incomplete||outlines.length>1)outline.exact=false;
    if(outline.openPath)warn('板框未闭合，仅按可见轮廓的外接范围预览。核对封装开槽及缺口，暂不判断越界。');
    else if(!outline.exact)warn('板框含曲线、开槽或未识别边界，位置仅作预览。');
  }else warn('未读到闭合板框。先在板框层画外形，再重新分析。');
  board.pairs=[...pairs.values()].filter(n=>n.length===2);
  if(rules.has(defaultRule))board.widths.push(['',rules.get(defaultRule)!]);
  for(const [net,r] of netRules)if(rules.has(r))board.widths.push([net,rules.get(r)!]);
  if(live){
    const ids=new Set(rows.filter(r=>r.type==='COMPONENT').map(r=>r.id));
    if(ids.size!==live.length||live.some(p=>!ids.has(p.id)))throw Error('元件清单正在变化，请稍后重新分析。');
    board.parts=live.slice();
  }
  else for(const {type,id,d} of rows){
    if(type!=='COMPONENT')continue;
    const props=attrs.get(id),device=devices.get(props?.get('Device')||'');
    const info=device?.attributes||{};
    // An instance may inherit the exact footprint UUID from its DEVICE.
    // Keep any explicit instance override, even if its local library entry is missing.
    const fp=props?.get('Footprint')??str(d.attrs?.Footprint||info.Footprint);
    const given=props?.get('Name')?.trim()||'';
    const passive=importedPassive(props?.get('Designator')||'',given,props?.get('Origin Footprint')||info['Origin Footprint'])||
      (/^\d+(?:\.\d+)?\s*(?:[pnumkMμµ]?[FHΩ]|[Rr])$/u.test(given)?given:'');
    const p:Part={id,uid:str(d.attrs?.['Unique ID']),ref:props?.get('Designator')||id,x:d.x,y:d.y,angle:d.angle||0,layer:d.layerId,locked:!!d.locked,
      model:str(info['Manufacturer Part']||d.attrs?.['Manufacturer Part']||device?.title||d.attrs?.DeviceName),
      value:str(props?.get('Value')||d.attrs?.Value||passive||d.attrs?.Comment||info.Value||info['LCSC Part Name']),
      assembly:assemblyState({...info,...d.attrs,...Object.fromEntries(props||[])}),
      footprint:footprintNames.get(fp)||str(d.attrs?.Footprint||info['Supplier Footprint']),pads:[]};
    p.ratedHz=clockRating(p.model,info['LCSC Part Name'],info.Value);
    for(const pad of footprints.get(fp)||[]){
      const q=pad.d,shape=q.defaultPad;
      if(!okay(q.centerX,q.centerY))continue;
      const sign=p.layer===2?-1:1;
      const poly=shape?.padType==='POLYGON'?polygonSize(shape.path):undefined;
      p.pads.push({...add(p,rotate({x:q.centerX,y:sign*q.centerY},p.angle)),angle:poly?p.angle:p.angle+sign*(q.padAngle||0),
        id:id+pad.id,num:String(q.num),net:padNets.get(id+'/'+pad.id)||'',w:poly?.w||shape?.width||12,h:poly?.h||shape?.height||12,drill:q.hole?.width||0,
        rect:shape?.padType==='RECT'||shape?.shape==='RECT'||shape?.type==='RECT',
        pasteDisabled:(q.layerId===2?q.bottomPasteExpansion:q.topPasteExpansion)<=-Math.min(shape?.width||12,shape?.height||12)/2});
    }
    board.parts.push(p);
  }
  // Free pads live directly in the PCB document. Their numbers often repeat.
  // Keep the native primitive ID for selection and never invent a schematic UID.
  const independent=rows.filter(r=>r.type==='PAD'&&r.id&&r.d&&okay(r.d.centerX,r.d.centerY)&&[1,2,12].includes(r.d.layerId));
  independent.sort((a,b)=>a.id.localeCompare(b.id));
  for(const [index,{id,d}] of independent.entries()){
    const shape=d.defaultPad;
    if(!shape)continue;
    const test=d.padType==='TEST';
    const rect=shape.padType==='RECT';
    const poly=shape.padType==='POLYGON'?readPath(shape.path):undefined;
    const x=d.centerX,y=d.centerY,angle=d.padAngle||0;
    const w=shape.width||(poly?dx(poly):0),h=shape.height||(poly?dy(poly):0);
    if(!(w>0&&h>0)){warn('部分独立焊盘缺少可用外形，仅保留占位。');continue;}
    const drill=d.hole?.width||0,num=d.num==null?'':String(d.num);
    const ref=(test?'测试点':'独立焊盘')+' '+(num||'未编号')+' #'+(index+1);
    const roundTest=test&&!drill&&shape.padType==='ELLIPSE'&&w===h&&!d.padOffsetX&&!d.padOffsetY&&!d.specialPad?.length;
    const pad:Pad={id,num,net:str(d.netName),x,y,angle,w,h,drill,rect,roundTest};
    board.parts.push({id,ref,model:'',footprint:'',value:'',x,y,angle,layer:d.layerId,locked:!!d.locked,
      standalone:test?'test':'pad',pads:[pad]});
  }
  if(!board.parts.length)throw Error('当前 PCB 没有元件，请先从原理图更新 PCB。');
  if(board.parts.some(p=>!okay(p.x,p.y,p.angle)||p.pads.some(a=>!okay(a.x,a.y,a.w,a.h,a.angle))))throw Error('有焊盘或元件坐标异常，已停止位置推荐。');
  if(!board.parts.some(p=>p.pads.length))throw Error('缺少封装焊盘数据，请从 EDA 中开启 PCB 点读，或选择带封装的 .epcb2。');
  if(board.parts.some(p=>!p.pads.length))warn('部分器件缺少焊盘，不能核对其接线和占用。');
  if(!board.parts.some(p=>p.pads.some(a=>a.net)))warn('没有焊盘网络，需先从原理图同步接线。');
  board.warnings=[...warnings];return board;
}
