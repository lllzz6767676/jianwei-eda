import { assemblyScope } from './assembly-store';
import { readSchematicNetlist } from './capture-project';
import { PageBackups, pageBody, type PageIdentity } from './page-backup';
import { removalSnapshot, confirmRemoval, type RemovalPreview } from './removal';

const backups=new PageBackups({
  read:key=>eda.sys_Storage.getExtensionUserConfig(key),
  write:(key,value)=>eda.sys_Storage.setExtensionUserConfig(key,value)
});

export async function pageIdentity():Promise<PageIdentity>{
  const page=await eda.dmt_Schematic.getCurrentSchematicPageInfo();
  const sch=await eda.dmt_Schematic.getCurrentSchematicInfo();
  if(!page?.uuid||!sch?.uuid||!sch.parentProjectUuid||page.parentSchematicUuid!==sch.uuid)
    throw Error('请先打开要操作的原理图图页。');
  return {scope:assemblyScope(sch.parentProjectUuid,sch.uuid),page:page.uuid};
}

export function recoveryFor(p:PageIdentity) {
  try{return backups.describe(p);} catch{return undefined;}
}

export function guardedPage(p:PageIdentity,valid:()=>boolean) {
  async function check(){
    const live=await pageIdentity();
    if(live.scope!==p.scope||live.page!==p.page||!valid())throw Error('工程、图页或选中对象已变化，请回到原图重新选择。');
  }
  async function capture(){
    await check();
    const [index,parts]=await Promise.all([readSchematicNetlist(),eda.sch_PrimitiveComponent.getAll()]);
    await check();
    return {index,parts:parts.map(part=>({id:part.getState_PrimitiveId(),unique:part.getState_UniqueId()||'',ref:part.getState_Designator()||''}))};
  }
  async function read(){
    await check();
    const source=await eda.sys_FileManager.getDocumentSource();
    await check();
    if(!source)throw Error('无法读取当前原理图源码，未执行写入。');
    pageBody(source,p.page);
    return source;
  }
  async function inspect(){
    const {index,parts}=await capture();
    return removalSnapshot(index,parts);
  }
  return {check,capture,read,inspect};
}
type Capture=Awaited<ReturnType<ReturnType<typeof guardedPage>['capture']>>;
const ask=(text:string,title:string,button:string)=>new Promise<boolean>(resolve=>
  eda.sys_Dialog.showConfirmationMessage(text,title,button,'取消',ok=>resolve(ok===true)));

export async function removeFromPage(p:PageIdentity,active:()=>boolean,selected:()=>boolean,
  preview:(c:Capture)=>RemovalPreview,single:boolean){
  const host=guardedPage(p,active);
  let previous='',before:ReturnType<typeof removalSnapshot>,saved='';
  let verified:ReturnType<typeof removalSnapshot>|undefined;
  const assertSelected=()=>{if(!selected())throw Error('选择已变更，请重新选择要删除的器件。');};
  const read=async()=>{
    const source=await host.read();
    if(previous&&pageBody(previous,p.page)!==pageBody(source,p.page))throw Error('确认期间图页发生变化，删除已停止。');
    previous=source;
    const current=await host.capture();
    assertSelected();
    before=removalSnapshot(current.index,current.parts);
    return preview(current);
  };
  const notice=await confirmRemoval(read,row=>{
    const refs=row.targets.map(t=>t.ref).join('、');
    return ask('将从当前原理图删除 '+refs+'。\n'+row.feature+'。\n'+row.loss+
      '\n保留导线和 PCB。确认后在扩展配置中备份本图页，替换本页上一次备份。','确认删除'+(single?'元件':'功能'),'确认删除 '+refs);
  },ids=>eda.sch_PrimitiveComponent.delete(ids),host.inspect,async ids=>{
    try {saved=await backups.prepare(p,previous,before,ids);}
    catch(e){throw Error('删除已停止。'+(e instanceof Error?e.message:'无法核实图页备份。'));}
    const current=await host.read();
    assertSelected();
    if(pageBody(current,p.page)!==pageBody(previous,p.page)||backups.exportSource(p,saved)!==previous)
      throw Error('备份期间图页或备份已修改，未执行删除。');
  },snapshot=>{verified=snapshot;});
  if(!saved)return notice;
  if(!verified)return notice+' 删除前的备份仅供导出核对。';
  try{
    // The canvas and exported netlist can settle on different ticks.
    let latest=await host.read();
    for(const delay of [80,180,300]) {
      if(pageBody(latest,p.page)!==pageBody(previous,p.page))break;
      await new Promise(r=>setTimeout(r,delay)); latest=await host.read();
    }
    await backups.seal(p,saved,latest,verified);
    return notice+' 已备份本页，可恢复上次删除。';
  } catch {
    return '删除后未能确认图元仅按计划变化。已保留删除前备份，仅供导出。请核对原图，暂勿同步 PCB。'+
      (notice.includes('未发现计划外变化')?'':notice);
  }
}

export async function recoverPage(action:'restore'|'backup-file',token:string,active:()=>boolean){
  const p=await pageIdentity(),host=guardedPage(p,active);
  if(action==='backup-file'){
    const source=backups.exportSource(p,token);
    await host.check();
    await eda.sys_FileSystem.saveFile(new Blob([source],{type:'text/plain;charset=utf-8'}),'见微-删除前图页-'+p.page.replace(/[^\w-]/g,'')+'.esch2');
    return '已请求保存删除前的图页源码。文件包含图纸信息，请妥善保管。';
  }
  return backups.restore(p,token,{read:host.read,inspect:host.inspect,
    confirm:refs=>ask('将用删除前的图页备份恢复 '+refs.join('、')+'。只恢复当前原理图图页，PCB 不变。','恢复上次删除','确认恢复'),
    write:source=>eda.sys_FileManager.setDocumentSource(source)});
}
