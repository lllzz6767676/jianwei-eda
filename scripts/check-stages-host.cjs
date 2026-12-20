'use strict';
// Re-open an isolated copy of a previously imported UNO target. The CLI keeps
// folder projects in sync, so never open a user's original project here.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const crypto=require('node:crypto'),zip=require('jszip');
const run=require('node:util').promisify(require('node:child_process').execFile);
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const version=require('../extension.json').version;
const base=path.resolve('build','host','jw212','eda');
async function cli(...args){
  let out;
  try{out=(await run(process.env.READER_EDA||'lceda-pro.exe',args,{timeout:102000,maxBuffer:24000000,windowsHide:true})).stdout;}
  catch(e){out=e.stdout;if(!out?.trim().startsWith('{'))throw Error(e.code+' '+args[0]);}
  const r=JSON.parse(out);
  if(!r.ok)throw Error(r.error?.message||args[0]);
  return r.value;
}
async function main(){
  const source=fs.readdirSync(base).filter(n=>n.startsWith('arduino-eagle-')).map(n=>path.join(base,n))
    .find(f=>fs.existsSync(path.join(f,'rn4-on-fragment.json'))&&fs.existsSync(path.join(f,'jlc-native-uno.json')));
  assert(source,'先运行 check-native-release-uno.cjs 导入公开工程');
  const project='Arduino-UNO-Rev3-original',old=path.join(source,'fixture',project);
  const dir=fs.mkdtempSync(path.join(base,'check-')),dest=path.join(dir,project),doc=path.join(dest,project+'.eprj3');
  fs.cpSync(old,dest,{recursive:true,errorOnExist:true,force:false});
  const app=fs.readFileSync('build/dist/schematic-reader_v'+version+'.eext');
  const pack=await zip.loadAsync(app,{checkCRC32:true}),manifest=JSON.parse(await pack.file('extension.json').async('string'));
  const entry=await pack.file(manifest.entry.replace(/^\.\//,'')+'.js').async('string');
  const oldSessions=await cli('session','list');
  assert(['HALF_OFFLINE','OFFLINE'].includes((await cli('mode','query')).mode));
  const {sessionId}=await cli('open','--path',doc,'--headless','true');
  assert(sessionId&&!oldSessions.some(s=>s.sessionId===sessionId));
  const owned=async()=>{const s=(await cli('session','list')).find(x=>x.sessionId===sessionId);
    return s?.origin==='cli'&&s.headless&&(!s.path||path.resolve(s.path).startsWith(dir+path.sep));};
  async function invoke(file,code){
    const f=path.join(dir,file+'.js');
    fs.writeFileSync(f,code);
    return cli('invoke','--session',sessionId,'--code-file',f,'--timeout','70000');
  }
  try{
    assert(await owned());
    const inspect=async n=>invoke('state'+n,
      'const p=await eda.dmt_Project.getCurrentProjectInfo(),s=await eda.dmt_Schematic.getCurrentSchematicPageInfo();'+
      'return {projectId:p?.uuid,pageId:s?.uuid,editor:eda.sys_Environment.getEditorCurrentVersion(),verifyStages:true};');
    let boot=await inspect(0);
    for(let i=1;i<=8&&!boot.projectId;i++){
      await new Promise(r=>setTimeout(r,2000));
      boot=await inspect('load'+i);
    }
    console.log('isolated editor',boot.editor,!!boot.projectId,!!boot.pageId);
    if(!boot.pageId)boot=await invoke('open',[
      'const project=await eda.dmt_Project.getCurrentProjectInfo();if(!project?.uuid)throw Error("没有打开测试副本");',
      'let pages=[];for(let n=0;n<45;n++){pages=await eda.dmt_Schematic.getAllSchematicPagesInfo();if(pages.length)break;await new Promise(r=>setTimeout(r,550));}',
      'if(!pages.length)throw Error("工程已打开，当前工程仍无原理图页");const page=pages[0];',
      'await eda.dmt_EditorControl.openDocument(page.uuid);',
      'return {projectId:project.uuid,pageId:page.uuid,editor:eda.sys_Environment.getEditorCurrentVersion(),verifyStages:true};'
    ].join('\n'));
    await new Promise(r=>setTimeout(r,2800));
    let loaded=await inspect(1);
    for(let i=2;i<12&&!loaded.pageId;i++){
      await new Promise(r=>setTimeout(r,900));
      loaded=await inspect(i);
    }
    assert(loaded.projectId&&loaded.pageId&&loaded.pageId===boot.pageId,'未打开公开图页');
    console.log('UNO page ready');
    if(process.argv.includes('--reader')){
      const out=path.resolve('build/host/jw214/reader');
      fs.mkdirSync(out,{recursive:true});
      const capture=require('esbuild').buildSync({entryPoints:['src/capture-project.ts'],bundle:true,globalName:'readerExport',format:'iife',platform:'browser',minify:true,write:false}).outputFiles[0].text;
      const data=await invoke('snapshot',capture+'\nconst current=await eda.dmt_Schematic.getCurrentSchematicPageInfo();'+
        'const ix=await readerExport.readSchematicNetlist();const page=await readerExport.capturePage(current,ix);'+
        'return {page,components:[...ix.components.values()],nets:[...ix.nets.values()]};');
      assert.equal(data.components.length,116);assert.equal(data.nets.length,62);
      assert(data.page.svg&&data.page.componentIds&&data.page.wireIds);
      fs.writeFileSync(path.join(out,'snapshot.json'),JSON.stringify(data));
      console.log('UNO editor snapshot',data.page.svg.length,Object.keys(data.page.componentIds).length,Object.keys(data.page.wireIds).length);
      return;
    }
    if(process.argv.includes('--assembly'))boot.verifyAssembly=true;
    const harness=fs.readFileSync('scripts/check-native-release-entry.js','utf8')
      .replace('__NATIVE_FIXTURE__',()=>JSON.stringify(boot)).replace('__NATIVE_VIEWER__','null')
      .replace('__NATIVE_PHASE__','"uno"').replace('__NATIVE_PACKAGE_ENTRY__',()=>entry);
    const result=await invoke('stages',harness);
    assert.equal(result.extensionNetworkRequests,0);
    const proof={editor:boot.editor,plugin:manifest.version,sha256:hash(app),entrySha256:hash(entry),result};
    fs.writeFileSync(path.join(dir,'capture.json'),JSON.stringify(proof,null,2));
    if(boot.verifyAssembly){
      const out=path.resolve('build/host/jw214');
      fs.mkdirSync(out,{recursive:true});
      fs.writeFileSync(path.join(out,'host.json'),JSON.stringify(proof,null,2));
      const svg=await invoke('drawing',"const f=await eda.sch_ManufactureData.getSvgFile('Jianwei');return await f.text();");
      fs.writeFileSync(path.join(out,'uno.svg'),svg);
      console.log('host guards',result.guard,svg.length);
    }
    console.log(boot.editor,manifest.version,hash(app),'UNO U5 / T1 / RN4 / ON, extensionNetworkRequests',result.extensionNetworkRequests);
  }finally{
    if(await owned())await cli('session','close','--session',sessionId,'--destroy');
    const after=await cli('session','list');
    assert(!after.some(s=>s.sessionId===sessionId&&s.status==='alive'));
    assert(oldSessions.filter(s=>s.status==='alive').every(s=>after.some(t=>t.sessionId===s.sessionId&&t.status==='alive')));
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
