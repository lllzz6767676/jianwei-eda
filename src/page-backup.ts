import type { RemovalSnapshot } from './removal';

/** Only the extension host receives the page source. The iframe gets labels
 * and counts. Never append this record to a prompt, HTML export or BOM. */
interface Storage {
  read(key:string):unknown;
  write(key:string,value:string|null):Promise<boolean>;
}
export interface PageIdentity { scope:string; page:string }
export interface BackupLabel { token:string; refs:string[]; created:string; ready:boolean }
interface RecordData extends PageIdentity {
  source:string; ids:string[]; refs:string[]; created:string; token:string;
  netlist:string; after?:string; afterNetlist?:string;
}
interface Entry {type:string; body:Record<string,unknown>}
function records(text:string) {
  const result=new Map<string,Entry>();
  for(const line of text.trim().split(/\r?\n/).slice(1)){
    if(!line)continue;
    const pos=line.indexOf('||');
    if (pos<1)throw Error('无法识别图页记录。');
    const header=JSON.parse(line.slice(0,pos)), body=JSON.parse(line.slice(pos+2).replace(/\|$/,''));
    if(!header.id || !header.type || header.type==='DOCHEAD'|| !body || typeof body!=='object' || result.has(header.id))
      throw Error('图页记录缺少唯一标识，无法安全恢复。');
    result.set(header.id,{type:header.type,body});
  }
  return result;
}
export function pageBody(source:string,page:string){
  if(typeof source!=='string' || source.length<50)throw Error('未读到图页备份。');
  const end=source.indexOf('\n');
  const header=source.slice(0,end).trim().replace(/\|$/,'').split('||');
  if(end<1||header.length!==2 || JSON.parse(header[0]).type!=='DOCHEAD')throw Error('当前图页格式不支持备份。');
  const data=JSON.parse(header[1]);
  if(data.docType!=='SCH_PAGE'||data.uuid!==page||!page)throw Error('备份与当前图页不一致。');
  // The client id and timestamp in DOCHEAD are generated on every export.
  const body=source.slice(end+1);
  if(!body.trim() || /"type":"DOCHEAD"}/.test(body))throw Error('图页内容不完整。');
  return body;
}
function unchangedOutsideTargets(before:string,after:string,ids:string[]){
  const a=records(before),b=records(after), targets=new Set(ids);
  if(!ids.length||targets.size!==ids.length||ids.some(id=>a.get(id)?.type!=='COMPONENT'||b.has(id)))return false;
  // EDA 4.1 may drop a zero-length wire marker when its attached symbol is
  // deleted. Permit only a completely removed group with no actual segments.
  const markers=new Set<string>();
  for(const [id,wire] of a){
    if(wire.type!=='WIRE'||b.has(id))continue;
    const lines=[...a].filter(([,o])=>o.type==='LINE'&&o.body.lineGroup===id);
    if(!lines.length||!lines.every(([key,{body:d}])=>!b.has(key)&&Number.isFinite(d.startX)&&
        Number.isFinite(d.startY)&&d.startX===d.endX&&d.startY===d.endY))return false;
    markers.add(id);
    for(const [key] of lines)markers.add(key);
  }
  for(const [id,item] of a){
    const next=b.get(id);
    if(!next) {
      const parent=String(item.body.parentId);
      if(!targets.has(id)&&!markers.has(id)&&!(item.type==='ATTR'&&
          (targets.has(parent)||markers.has(parent)&&item.body.key==='NET')))return false;
    } else {
      // Host reassigns drawing tickets and zIndex after removing a symbol.
      if(item.type!==next.type || JSON.stringify({...item.body,zIndex:undefined})!==JSON.stringify({...next.body,zIndex:undefined}))return false;
    }
  }
  return [...b.keys()].every(id=>a.has(id));
}
export function geometryMatches(before:string,after:string) {
  const layout=(source:string)=>[...records(source)].filter(([,o])=>o.type!=='ATTR').map(([id,o])=>
    JSON.stringify([id,o.type,{...o.body,zIndex:undefined,attrs:undefined}])).sort();
  // Import may add hidden attribute records. Check geometry and electrical
  // identity independently, never claim byte-for-byte document restoration.
  return JSON.stringify(layout(before))===JSON.stringify(layout(after));
}
export function netlistProof(snapshot:RemovalSnapshot){
  const list=(map:Map<string,unknown>)=>[...map].sort(([a],[b])=>a<b?-1:a>b?1:0);
  return JSON.stringify([list(snapshot.live),list(snapshot.components),list(snapshot.specifications),list(snapshot.pins)]);
}

export class PageBackups {
  constructor(private storage:Storage){}
  private key(p:PageIdentity){return 'jianwei-before-v2-'+encodeURIComponent(JSON.stringify([p.scope,p.page]));}
  private parse(p:PageIdentity,raw=this.storage.read(this.key(p))){
    if(typeof raw!=='string'||!raw)return;
    try{
      const item:RecordData=JSON.parse(raw);
      const proof=JSON.parse(item.netlist);
      const live=new Map(proof[0]);
      if(item.scope===p.scope&&item.page===p.page&&typeof item.token==='string'&&item.token&&
        Array.isArray(item.ids)&&item.ids.length&&new Set(item.ids).size===item.ids.length&&
        Array.isArray(item.refs)&&item.refs.length===item.ids.length&&Array.isArray(proof)&&proof.length===4&&
        proof.every(Array.isArray)&&item.ids.every((id,i)=>typeof id==='string'&&!!id&&typeof item.refs[i]==='string'&&
        !!item.refs[i]&&live.get(id)===item.refs[i]))return item;
    }catch{/* Do not display raw document fragments from corrupt storage. */}
    throw Error('备份损坏或与当前原理图不符。');
  }
  private async persist(item:RecordData) {
    const key=this.key(item), data=JSON.stringify(item);
    if(!await this.storage.write(key,data)||this.storage.read(key)!==data)throw Error('无法写入并回读图页备份。');
  }
  describe(p:PageIdentity):BackupLabel|undefined {
    const item=this.parse(p);
    if(item)return {token:item.token,refs:item.refs,created:item.created,ready:!!item.after};
  }
  async prepare(p:PageIdentity, source:string, snapshot:RemovalSnapshot, ids:string[]){
    pageBody(source,p.page);
    const lines=records(source);
    if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!snapshot.live.has(id)||lines.get(id)?.type!=='COMPONENT'))
      throw Error('无法从备份唯一定位准备删除的器件。');
    const item:RecordData={...p,source,netlist:netlistProof(snapshot),ids,refs:ids.map(id=>snapshot.live.get(id)!),
      created:new Date().toISOString(),token:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)};
    await this.persist(item);
    return item.token;
  }
  async seal(p:PageIdentity,token:string,after:string,verified?:RemovalSnapshot) {
    const item=this.parse(p);
    if(!item||item.token!==token||item.after)throw Error('备份已变更。');
    pageBody(after,p.page);
    if(!unchangedOutsideTargets(item.source,after,item.ids))throw Error('删除期间存在其他图元变化，不能自动恢复。');
    await this.persist({...item,after,afterNetlist:verified&&netlistProof(verified)});
  }
  exportSource(p:PageIdentity,token:string) {
    const item=this.parse(p);
    if(!item||item.token!==token)throw Error('当前图页没有这份备份。');
    pageBody(item.source,p.page);
    return item.source;
  }
  async restore(p:PageIdentity,token:string,host:{
    read:()=>Promise<string>;
    confirm:(refs:string[])=>Promise<boolean>;
    write:(source:string)=>Promise<boolean>;
    inspect:()=>Promise<RemovalSnapshot>;
  }) {
    const raw=this.storage.read(this.key(p));
    const item=this.parse(p,raw);
    if(!item?.after || item.token!==token)throw Error('当前图页没有可直接恢复的备份。');
    const after=pageBody(item.after,p.page);
    pageBody(item.source,p.page);
    if(!unchangedOutsideTargets(item.source,item.after,item.ids))throw Error('备份不符合删除清单。');
    const check=async()=>{
      // The page body does not include other sheets sharing this netlist.
      // Backups from earlier releases only contain the original proof.
      if(item.afterNetlist!==undefined&&netlistProof(await host.inspect())!==item.afterNetlist)
        throw Error('删除后原理图接线已变化，已停止恢复。可导出备份另行核对。');
      const now=await host.read();
      if(this.storage.read(this.key(p))!==raw||pageBody(now,p.page)!==after)
        throw Error('删除后图页已修改，已停止恢复以保留后续编辑。可导出备份另行核对。');
    };
    await check();
    if(!await host.confirm(item.refs))return '已取消恢复。';
    await check();
    try{
      if(!await host.write(item.source))throw Error('未确认写入');
      for(const delay of [80,150,320,600,900]){
        await new Promise(resolve=>setTimeout(resolve,delay));
        const now=await host.read();
        pageBody(now,p.page);
        if(!geometryMatches(item.source,now) || netlistProof(await host.inspect())!==item.netlist)continue;
        let cleared=false;
        try {
          if(this.storage.read(this.key(p))===raw)cleared=await this.storage.write(this.key(p),null);
        }catch { /* Retain the verified result even if preference cleanup failed. */ }
        return '已恢复 '+item.refs.join('、')+'。已核对器件、接线和图元位置。'+(cleared?'':'备份仍保留在扩展配置中。');
      }
    } catch { /* A failed host write can still change the page. Never retry it. */ }
    throw Error('恢复后未能核对全部器件、接线和图元位置。请检查原图，暂勿继续编辑或同步 PCB。');
  }
}
