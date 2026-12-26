import type {Board,Part,Pad} from './model';
import {assemblyExclusion} from './assembly-flags';

export interface Identity {project:string;sch:string;pcb:string}
export interface Joint {
  source:Identity;target:Identity;title:string;revision:string;time:number;
  origin:'live'|'snapshot';board:Board;
}
export interface TargetPin {id:string;pin:string}
export interface Contact {componentId:string;pin:string;pinName?:string}
export interface Drawing {
  components:{id:string;ref:string;sheetId?:string;excluded?:string;value?:string;model?:string}[];
  nets:{id:string;name:string;scope?:string;endpoints:Contact[]}[];
}
export interface Linked {
  part?:Part;pad?:Pad;net?:string;reason?:string;candidates:string[];
}
export function identical(a:Identity,b:Identity){
  return !!a&&!!b&&!!a.project&&!!a.sch&&!!a.pcb&&a.project===b.project&&a.sch===b.sch&&a.pcb===b.pcb;
}
// Identity is the unique ID in the JLC netlist and on the footprint.
// EAGLE imports additionally bind element names to a sealed source pair.
// Titles, reference text and net labels are never sufficient for a jump.
export function matchPin(d:Drawing,j:Joint,t:TargetPin,now=Date.now()):Linked{
  return inspectPin(d,j,t,now,false);
}
// An unpopulated peer can still have a copper pad. Verify its identity and
// complete net exactly as usual, but never grant a navigation target for it.
export function peerContactIssue(d:Drawing,j:Joint,t:TargetPin,now=Date.now()){
  return inspectPin(d,j,t,now,true).reason;
}
const contactKey=(id:string,pin:string)=>JSON.stringify([id,pin]);
// The first contact proves the board identity and the complete endpoint set.
// Check every other target for ambiguous footprints, pads, net assignments
// and population flags without repeating that full comparison per contact.
export function peerNetIssue(d:Drawing,j:Joint,wire:Drawing['nets'][number],now=Date.now()){
  const first=wire.endpoints[0];
  if(!first||!d.nets.includes(wire))return '目标网络缺失，请重新读取。';
  const proof=inspectPin(d,j,{id:first.componentId,pin:first.pin},now,true);
  if(proof.reason)return proof.reason;
  if(proof.net!==wire.id)return '目标网络不一致，请重新读取。';
  const owners=new Map(d.components.map(c=>[c.id,c]));
  const pins=new Set<string>(),uids=new Set<string>(),refs=new Set<string>();
  for(const e of wire.endpoints){
    const owner=owners.get(e.componentId);
    if(!e.componentId||!owner||owner.excluded&&owner.excluded!=='dnp')return '器件标记不装或不进 BOM，先核对装配状态。';
    if(!e.pin)return '脚号缺失，请查封装映射。';
    pins.add(contactKey(e.componentId,e.pin));uids.add(owner.id);refs.add(owner.ref);
  }
  for(const n of d.nets)if(n!==wire&&n.endpoints.some(e=>pins.has(contactKey(e.componentId,e.pin))))
    return '同一引脚对应多个网络，请核对两边网表。';
  const padIds=new Set<string>(),duplicates=new Set<string>(),selected=new Set<string>();
  const seenUids=new Set<string>(),seenRefs=new Set<string>();
  for(const p of j.board.parts){
    if((p.uid&&uids.has(p.uid))||refs.has(p.ref)){
      if(!p.uid||!uids.has(p.uid)||owners.get(p.uid)?.ref!==p.ref||seenUids.has(p.uid)||seenRefs.has(p.ref))
        return '唯一标识或位号冲突，核对重标号和图板同步。';
      seenUids.add(p.uid);seenRefs.add(p.ref);
    }
    for(const a of p.pads){
      if(padIds.has(a.id))duplicates.add(a.id);
      padIds.add(a.id);
      if(!p.uid||!pins.has(contactKey(p.uid,a.num)))continue;
      if(a.net!==wire.name||!a.id)return '引脚与 PCB 焊盘网络不同步，请核对两边网表。';
      selected.add(a.id);
    }
  }
  if(seenUids.size!==uids.size||selected.size!==pins.size||[...selected].some(id=>duplicates.has(id)))
    return '焊盘缺失或脚号对应多个焊盘，请查封装映射。';
}
function inspectPin(d:Drawing,j:Joint,t:TargetPin,now:number,peerOnly:boolean):Linked{
  const parts=j.board.parts,active=d.components.filter(p=>p.id===t.id),c=active[0];
  const related=parts.filter(p=>p.uid===t.id||c&&p.ref===c.ref);
  const fail=(reason:string):Linked=>({reason,candidates:related.slice(0,8).map(p=>p.ref+' · '+p.footprint+' / '+p.id)});
  if(!identical(j.source,j.target)||j.target.pcb!==j.board.key)return fail('工程或图板标识不同，请回到同一工程的板组。');
  if(!Number.isFinite(j.time)||!j.revision||j.time>now+3000||j.origin==='live'&&now-j.time>120000)
    return fail('快照已过期，请重新读取图板。');
  if(!t.id||active.length!==1||!c||c.excluded&&!(peerOnly&&c.excluded==='dnp'))
    return fail(c?.excluded?'器件标记不装或不进 BOM，先核对装配状态。':'图页或封装单元无法唯一确定。');
  if(related.length!==1||related[0].uid!==t.id||related[0].ref!==c.ref)return fail('唯一标识或位号冲突，核对重标号和图板同步。');
  const part=related[0],pads=part.pads.filter(p=>p.num===t.pin);
  if(!t.pin||pads.length!==1||parts.flatMap(p=>p.pads).filter(p=>p.id===pads[0].id).length!==1)
    return fail('焊盘缺失或脚号对应多个焊盘，请查封装映射。');
  const pad=pads[0];
  const own=d.nets.filter(n=>n.endpoints.some(e=>e.componentId===t.id&&e.pin===t.pin));
  const wire=own[0];
  if(own.length!==1||!wire?.name||wire.name!==pad.net)return fail('引脚与 PCB 焊盘网络不同步，请核对两边网表。');
  if(d.nets.filter(n=>n.name===wire.name).length!==1)return fail('存在同名跨页网络，请先区分电气范围。');
  // Compare only the selected net, including peers in both directions.
  // A disconnected peer or a second device using the same number is material.
  const key=contactKey;
  const expected=wire.endpoints.map(e=>key(e.componentId,e.pin)).sort();
  const actual:string[]=[];
  for(const p of parts)for(const a of p.pads)if(a.net===wire.name){
    // A native loose pad is a board primitive, not a schematic pin. Keep
    // it in the routing view without making it an owner or reverse target.
    if(p.standalone&&!p.uid&&!p.footprint&&p.pads.length===1&&p.id===a.id)continue;
    const owners=d.components.filter(q=>q.id===p.uid);
    if(!p.uid||owners.length!==1||owners[0].ref!==p.ref)return fail('同网对端身份冲突，请核对封装和位号。');
    actual.push(key(p.uid,a.num));
  }
  // Repeated physical tabs with one numbered electrical contact do not
  // invalidate the other endpoints. Never auto-pick one of the tabs itself.
  const unique=new Set(actual);
  if(unique.size<actual.length){
    for(const [i,k] of actual.entries())if(actual.indexOf(k)!==i){
      const [uid,num]=JSON.parse(k);
      const devices=parts.filter(p=>p.uid===uid);
      if(devices.length!==1||devices[0].pads.some(a=>a.num===num&&a.net!==wire.name))return fail('共用脚号存在冲突。');
    }
  }
  if(JSON.stringify(expected)!==JSON.stringify([...unique].sort()))return fail('两侧网络端点集合不一致，核对增删或漏接的焊盘。');
  return {part,pad,net:wire.id,candidates:[]};
}
export function fromPad(d:Drawing,j:Joint,padId:string){
  const hits=j.board.parts.flatMap(p=>p.pads.filter(a=>a.id===padId).map(a=>({id:p.uid||'',pin:a.num})));
  if(hits.length!==1)return {reason:'焊盘不唯一，无法反查。',candidates:[]};
  const target=hits[0],link=matchPin(d,j,target);
  return link.reason?link:{...link,target};
}
export function asDrawing(raw:any):Drawing{
  const components:Drawing['components']=[],map=new Map<string,Drawing['nets'][number]>();
  for(const [key,row] of Object.entries<any>(raw.components||{})){
    const props=row.props||{};
    if(!props.Designator)continue;
    const id=String(row.primitiveId||row.id||key);
    if(props['Unique ID']&&props['Unique ID']!==id)throw Error('网表记录与唯一标识不一致。');
    const excluded=assemblyExclusion(props);
    components.push({id,ref:String(props.Designator),sheetId:row.sheetId,excluded,
      value:props.Value?String(props.Value):undefined,model:props['Manufacturer Part']?String(props['Manufacturer Part']):undefined});
    for(const [k,p] of Object.entries<any>(row.pinInfoMap||{})){
      if(!p.net||typeof p.net!=='string')continue;
      const sheet=String(row.sheetId||row.pageUuid||props['Sheet UUID']||'').trim();
      const rawScope=String(p.netScope||'').trim();
      const scope=sheet&&/^(local|sheet)$/i.test(rawScope)?'sheet:'+sheet:rawScope;
      const netId=String(p.netId??'').trim()||(scope?scope+':'+p.net:p.net);
      const wire:Drawing['nets'][number]=map.get(netId)||{id:netId,name:p.net,endpoints:[]};
      if(wire.name!==p.net)throw Error('同一网表标识对应不同网名，请核对网络后重新读取。');
      if(wire.scope&&scope&&wire.scope!==scope)throw Error('同一网络标识的作用域冲突，请核对图页。');
      if(scope)wire.scope=scope;
      wire.endpoints.push({componentId:id,pin:String(p.number||k),pinName:p.name});
      map.set(netId,wire);
    }
  }
  return {components,nets:[...map.values()]};
}
