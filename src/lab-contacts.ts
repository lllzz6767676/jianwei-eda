import type {CircuitIndex} from './circuit';
import type {Point} from './pin-reading';
export type Physical=[string,string,string];
const boardFootprints=new WeakMap<Physical[],Map<string,string>>();
function xmlFile(text:string){
  if(/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(text))throw Error('不能读取含自定义实体的文件。');
  // EAGLE files typically have a reference to eagle.dtd. Never resolve it.
  const xml=new DOMParser().parseFromString(text.replace(/<!DOCTYPE[^>]*>/i,''),'application/xml');
  if(xml.querySelector('parsererror'))throw Error('无法解析 EAGLE XML。');
  return xml;
}
export function parseBoard(text:string):Physical[]{
  const doc=xmlFile(text);
  const contacts=doc.querySelectorAll('eagle > drawing > board > signals > signal > contactref');
  if(!contacts.length)throw Error('请选择 EAGLE XML 格式的 .brd 原始文件。');
  const packages=new Map<string,string>();
  for(const e of doc.querySelectorAll('eagle > drawing > board > elements > element')){
    const ref=e.getAttribute('name'),name=e.getAttribute('package');
    if(!ref||!name||packages.has(ref))throw Error('原板位号重复或封装缺失，请核实板文件。');
    packages.set(ref,name);
  }
  const rows:Physical[]=Array.from(contacts,e=>[e.getAttribute('element')||'',e.getAttribute('pad')||'',e.parentElement!.getAttribute('name')||'']);
  boardFootprints.set(rows,packages);
  return rows;
}
const key=(r:string,p:string)=>JSON.stringify([r,p]);
type Group={pads:string[];footprint:string;signal:string;pinName:string};
// The original SCH is an independent witness. Never use the PCB to guess a
// missing pad or silently split the live editor net.
const witnesses=new WeakMap<Map<string,Group>,Map<string,Group>>();
type Partition={name:string;pads:string[];verified:boolean};
type Identity={match:boolean;grouped:boolean;name:string;reason:string;partitions?:Partition[];alias?:boolean};
// A contact count cannot identify the hidden pads. Reconstruct them from
// the schematic library's gate, package and pinref, never from the board.
export function schematicGroups(text:string){
  const sch=xmlFile(text).querySelector('eagle > drawing > schematic');
  if(!sch)throw Error('无法读取配套 .sch 原理图。');
  const index=new Map<string,Element>(),parts=new Map<string,Element>(),groups=new Map<string,Group>();
  const original=new Map<string,Group>(),seenParts=new Set<string>();
  witnesses.set(groups,original);
  const attr=(e:Element,n:string)=>e.getAttribute(n)||'';
  for(const device of sch.querySelectorAll(':scope > libraries > library > devicesets > deviceset > devices > device')){
    const ds=device.parentElement!.parentElement!,lib=ds.parentElement!.parentElement!;
    const k=JSON.stringify([attr(lib,'name'),attr(lib,'urn'),attr(ds,'name'),attr(device,'name')]);
    if(index.has(k))throw Error('原理图库中的器件定义不唯一。');
    index.set(k,device);
  }
  for(const p of sch.querySelectorAll(':scope > parts > part')){
    const ref=attr(p,'name'),device=index.get(JSON.stringify(['library','library_urn','deviceset','device'].map(n=>attr(p,n))));
    if(!ref||seenParts.has(ref))throw Error('位号重复，不能还原合并脚。');
    seenParts.add(ref);
    if(device)parts.set(ref,device);
  }
  for(const p of sch.querySelectorAll(':scope > sheets > sheet > nets > net > segment > pinref')){
    const ref=attr(p,'part'),pinName=attr(p,'pin'),device=parts.get(ref);
    if(!device)continue;
    const connections=[...device.querySelectorAll('connects > connect')].filter(c=>
      attr(c,'gate')===attr(p,'gate')&&attr(c,'pin')===pinName);
    if(connections.length!==1)continue;
    const pads=attr(connections[0],'pad').trim().split(/\s+/);
    if(!pads[0]||new Set(pads).size!==pads.length)continue;
    const signal=attr(p.parentElement!.parentElement!,'name');
    const group={pads,signal,footprint:attr(device,'package'),pinName};
    for(const raw of pads){
      const id=key(ref,raw);
      if(original.has(id))throw Error(ref+'.'+raw+' 在原图中存在多个归属。');
      original.set(id,group);
      if(pads.length===1)continue;
      const k=key(ref,raw+'*'+pads.length);
      if(groups.has(k))throw Error(ref+' 合并脚有多个归属。');
      groups.set(k,{pads,signal,footprint:attr(device,'package'),pinName});
    }
  }
  return groups;
}
export function compareContacts(ix:CircuitIndex,contacts:Physical[],mapping?:Map<string,Group>){
  const src=new Map<string,string>(),groups=new Map<string,Map<string,Set<string>>>();
  for(const [r,p,n] of contacts){
    if(!n||!p||!r||src.has(key(r,p)))throw Error('原板端点缺失或不唯一。');
    src.set(key(r,p),n);
    const net=groups.get(n)??new Map<string,Set<string>>(),pins=net.get(r)??new Set<string>();
    pins.add(p);net.set(r,pins);groups.set(n,net);
  }
  const results=new Map<string,Identity>();
  const witness=mapping&&witnesses.get(mapping);
  const packages=boardFootprints.get(contacts);
  const sizes=new Map<string,number>();
  if(witness)for(const p of witness.values())sizes.set(p.signal,(sizes.get(p.signal)||0)+1);
  const owners=new Map<string,string[]>();
  const used=new Set<string>();
  for(const n of ix.nets.values()){
    const actual=new Map<string,Set<string>>();
    const names=new Set<string>();
    let unknown=false,grouped=false;
    const conflicts:string[]=[];
    const linked=new Set<string>();
    const endpoints=n.endpoints.flatMap(e=>{
      const c=ix.components.get(e.componentId),group=c&&mapping?.get(key(c.ref,e.pin));
      if(c&&packages){
        const board=packages.get(c.ref);
        const source=group?.footprint||witness?.get(key(c.ref,e.pin))?.footprint||c.footprint;
        if(!board||source&&source!==board){
          unknown=true;conflicts.push(c.ref+' 的原图与原板封装不符');
        }
      }
      if(!group||group.footprint!==c?.footprint||group.pinName!==e.pinName||
         group.pads.some(p=>src.get(key(c.ref,p))!==group.signal)){
        if(group){
          unknown=true;
          conflicts.push(...group.pads.filter(p=>src.get(key(c!.ref,p))!==group.signal).map(p=>c!.ref+'.'+p+' 与原图不符'));
        }
        const k=key(c?.ref||'',e.pin),original=witness?.get(k);
        if(original&&(original.signal!==src.get(k)||!!original.footprint&&!!c?.footprint&&original.footprint!==c.footprint)){
          unknown=true;
          conflicts.push(c!.ref+'.'+e.pin+' 原图网络或封装不符');
        }
        if(original&&original.footprint&&original.footprint===c?.footprint&&
          original.signal===src.get(k)&&(!e.pinName||e.pinName===e.pin||e.pinName===original.pinName))linked.add(k);
        return [e];
      }
      for(const pin of group.pads)linked.add(key(c.ref,pin));
      return group.pads.map(pin=>({...e,pin}));
    });
    for(const e of endpoints){
      const ref=ix.components.get(e.componentId)?.ref||'';
      const m=/^(.+)\*(\d+)$/.exec(e.pin);
      const source=src.get(key(ref,m?m[1]:e.pin));
      if(!source){unknown=true;conflicts.push(ref+'.'+e.pin+' 缺焊盘');}else names.add(source);
      const pins=actual.get(ref)??new Set<string>();
      if(pins.has(e.pin))unknown=true;
      const k=key(ref,m?m[1]:e.pin);
      const ids=owners.get(k)||[];ids.push(n.id);owners.set(k,ids);
      pins.add(e.pin);actual.set(ref,pins);
    }
    const name=[...names][0]||'',original=groups.get(name);
    let reason='';
    let partitions:Partition[]|undefined;
    if(names.size>1){
      partitions=[...names].sort().map(signal=>{
        const pads:string[]=[];
        let complete=!!witness&&!unknown;
        for(const [ref,pins] of groups.get(signal)!)for(const pin of pins){
          if(!actual.get(ref)?.has(pin)||!linked.has(key(ref,pin)))complete=false;
          pads.push(ref+'.'+pin);
        }
        return {name:signal,pads:pads.sort(),verified:complete&&sizes.get(signal)===pads.length};
      });
      reason='同一网络包含原板不同信号的端点，可能发生并网 · '+partitions.map(p=>p.name+' ('+p.pads.length+')').join('、');
    }
    else if(!original||unknown)reason='存在原板未能对应的端点';
    else{
      if(original.size!==actual.size)reason='同网位号集合不同，可能发生拆网';
      for(const [ref,pins] of original){
        const list=actual.get(ref);
        if(!list){reason='原板同网的 '+ref+' 未在此网络找到';break;}
        let count=0;const found=new Set<string>();
        for(const pin of list){
          const m=/^(.+)\*(\d+)$/.exec(pin);
          const raw=m?m[1]:pin;
          if(!pins.has(raw)||found.has(raw))reason='同网脚号不一致';
          if(m){grouped=true;if(Number(m[2])<2)reason='合并脚计数不明';}
          count+=m?Number(m[2]):1;
          found.add(raw);
        }
        if(count!==pins.size)reason='原板同网的 '+ref+' 焊盘数不同';
      }
    }
    if(reason){
      for(const [ref,pins] of actual)for(const p of pins){
        const signal=src.get(key(ref,p));
        if(signal&&signal!==n.name)conflicts.push(ref+'.'+p+' 在 '+signal);
      }
      if(original)for(const [ref,pins] of original)for(const p of pins){
        if(!actual.get(ref)?.has(p))conflicts.push(ref+'.'+p+' 未在图中对应');
      }
      if(conflicts.length)reason+=' · '+conflicts.slice(0,5).join('、');
    }else used.add(name);
    results.set(n.id,{match:!reason,reason,grouped,name,...partitions?{partitions}:{},...!reason&&name!==n.name?{alias:true}:{}});
  }
  for(const [k,ids] of owners)if(ids.length>1){
    for(const id of ids){
      const row=results.get(id)!;
      row.match=false;row.reason='同一脚有多个图网归属 · '+JSON.parse(k).join('.');
      row.partitions?.forEach(p=>p.verified=false);
      used.delete(row.name);
    }
  }
  const unmatched=contacts.filter(([,,n])=>!used.has(n)).length;
  return {results,unmatched,count:contacts.length,contacts};
}
export function auditPhysical(ix:CircuitIndex,rows:Physical[],mapping?:Map<string,Group>){
 const result=compareContacts(ix,rows,mapping);
 // A renamed signal may be a legitimate import alias. A swapped name that
 // already exists on another schematic net needs explicit disambiguation.
 const names=new Set([...ix.nets.values()].map(n=>n.name));
 const claims=new Map<string,string[]>();
 for(const [id,r] of result.results){
  if(!r.match)continue;
  const net=ix.nets.get(id)!;
  const ids=claims.get(r.name)??[];ids.push(id);claims.set(r.name,ids);
  if(r.name!==net.name&&names.has(r.name)){
   r.match=false;r.reason='PCB 同名信号 '+r.name+' 已指向另一网络，核对文件版本';
  }
 }
 for(const ids of claims.values())if(ids.length>1)for(const id of ids){
  Object.assign(result.results.get(id)!,{match:false,reason:'多个图网指向同一组焊盘'});
 }
 const passing=new Set([...result.results.values()].filter(x=>x.match).map(x=>x.name));
 result.unmatched=rows.filter(([,,n])=>!passing.has(n)).length;
 return result;
}
const paired=new WeakMap<CircuitIndex,ReturnType<typeof compareContacts>>();
const invalid=new WeakMap<CircuitIndex,string>();
export const boardAudit=(ix:CircuitIndex)=>paired.get(ix);
// A good match at the clicked pin alone cannot validate a multi-net analysis.
export function unmatchedPath(ix:CircuitIndex,ids:string[]){
  const check=paired.get(ix);
  if(invalid.has(ix))return [invalid.get(ix)!];
  if(!check)return [];
  return [...new Set(ids)].filter(id=>!check.results.get(id)?.match||check.results.get(id)?.grouped)
    .map(id=>ix.nets.get(id)?.name||id);
}
export function boardGate(ix:CircuitIndex,at:Point,render:()=>void){
  const node=document.createElement('details'),summary=document.createElement('summary');
  node.className='jp-compare';node.append(summary);
  const a=paired.get(ix),check=a?.results.get(at.net);
  const blocked=invalid.has(ix)||!!a&&(!check?.match||!!check.grouped);
  summary.textContent=check?.grouped&&check.match?'合并脚待核对 · 请附上原始图纸':blocked?'图板接线存疑 · 暂停本脚推理':check?'本脚网络已核对 · '+check.name+(check.alias?'（异名同端点）':''):'用原始 PCB 核对导入接线';
  const msg=document.createElement('small'),file=document.createElement('input');
  file.type='file';file.multiple=true;file.accept='.brd,.sch';file.setAttribute('aria-label','选择 EAGLE 原板');file.style.maxWidth='100%';
  msg.textContent='选 EAGLE XML .brd 逐网核对。遇到合并脚，请同时选同版 .brd 和 .sch 还原焊盘。仅核对当前快照，不检查铜箔和装配。';
  if(a||invalid.has(ix)){
    const p=document.createElement('p');
    p.textContent=invalid.get(ix)||(check?.grouped&&check.match?'当前网络按合并脚的代表脚号和数量相符，仍需核对具体焊盘。':
      check?.partitions?'当前图网包含多组板端点，暂停推演。':blocked?(check?.reason||'端点信息缺失')+'。请核实图纸版本和导入转换。':'当前网络的端点集合相符。')+
      '全板 '+a?.count+' 个接点，其中 '+a?.unmatched+' 个所在网络未通过核对。';
    p.className=blocked?'jp-risk':'jp-check';node.open=blocked;
    const clear=document.createElement('button');
    clear.type='button';clear.textContent='移除本次比对';clear.onclick=()=>{paired.delete(ix);invalid.delete(ix);render();};
    node.append(p);
    const affected=[...a?.results||[]].filter(([,v])=>!v.match||v.grouped);
    if(a&&affected.length){
      const all=document.createElement('details'),caption=document.createElement('summary');
      caption.textContent='图板差异 · '+affected.length+' 个图网待核';all.append(caption);
      all.open=!!check?.partitions;
      for(const [id,v] of affected.sort(([x],[y])=>Number(y===at.net)-Number(x===at.net))){
        const line=document.createElement('p');
        line.textContent=(ix.nets.get(id)?.name||id)+'　'+(v.reason||'合并脚只核对了数量，需确认实际脚号');
        all.append(line);
        if(!v.partitions)continue;
        for(const bucket of v.partitions){
          const detail=document.createElement('details'),head=document.createElement('summary'),pins=document.createElement('p');
          head.textContent=bucket.name+' · '+bucket.pads.length+' 个板端点 · '+(bucket.verified?'原图与原板整网一致':'缺少独立原图佐证');
          pins.textContent=bucket.pads.join('、');detail.append(head,pins);all.append(detail);
        }
        const note=document.createElement('p');note.className='jp-risk';
        note.textContent=v.partitions.every(p=>p.verified)?
          '两份源文件支持分网。编辑器仍把它们合在一起，保持拦截。请在副本中检查电源符号和网络标签，修正后重新核对。':
          '暂按 PCB 分组列出。请同时附上同一版 .sch 与 .brd，核对封装和库脚映射。';
        all.append(note);
      }
      node.append(all);
    }
    node.append(clear);
  }
  file.onchange=async()=>{
    const files=Array.from(file.files??[]);if(!files.length)return;
    file.disabled=true;
    paired.delete(ix);
    invalid.set(ix,'正在读取另一份 PCB，已撤回上次核对。');
    const container=node.parentElement?.parentElement;
    render();
    const active=container?.querySelector('.jp-compare');
    try{
      if(files.some(f=>f.size>20*1024*1024))throw Error('每个文件限 20 MiB。');
      const boards=files.filter(f=>/\.brd$/i.test(f.name)),sch=files.filter(f=>/\.sch$/i.test(f.name));
      if(boards.length!==1||sch.length>1||boards.length+sch.length!==files.length)throw Error('请选择一份原板，可同时附上同版原理图。');
      const rows=parseBoard(await boards[0].text()),groups=sch.length?schematicGroups(await sch[0].text()):undefined;
      if(!active?.isConnected)return;
      paired.set(ix,auditPhysical(ix,rows,groups));invalid.delete(ix);render();
    }catch(e){
      if(!active?.isConnected)return;
      invalid.set(ix,(e instanceof Error?e.message:'读取失败。')+' 请重新选择配套原板。');render();
    }
    finally{file.disabled=false;}
  };
  node.append(msg,file);
  return {node,blocked,missing:(ids:string[])=>unmatchedPath(ix,ids)};
}
