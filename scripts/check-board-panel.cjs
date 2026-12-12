// Run the packaged iframe with a deterministic message adapter. Native drawing
// reads and mutations are tested independently by check-native-release.cjs.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const JSZip=require('jszip');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const version=require('../extension.json').version;
async function main(){
  const root=path.resolve('build/dist');
  const zip=await JSZip.loadAsync(await fs.readFile(path.join(root,'schematic-reader_v'+version+'.eext')),{checkCRC32:true});
  const directory=path.resolve('build/host/verify-board-panel');
  await fs.mkdir(directory,{recursive:true});
  for(const f of ['index.html','theme.css','panel.css','assembly.css','questions.css','panel.js']){
    let value=await zip.file('iframe/'+f).async('string');
    if(f==='index.html')value=value.replaceAll('"/iframe/','"./');
    await fs.writeFile(path.join(directory,f),value);
  }
  const viewer=await fs.readFile(path.join(root,'v'+version,'jianwei-handbook-demo.html'),'utf8');
  const {components,nets}=JSON.parse(viewer.match(/id="project-data">([\s\S]*?)<\/script>/)[1]).schematics[0];
  const b=await startBrowser();
  try{
    await b.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:620,deviceScaleFactor:1,mobile:false});
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await b.cdp('Page.enable');
    await b.cdp('Page.addScriptToEvaluateOnNewDocument',{source:
      'window.requests=[];window.eda={sys_MessageBus:{publish:(t,r)=>requests.push(r),subscribe:(t,cb)=>{window.view=cb;return {cancel(){}}}}};'});
    await b.cdp('Page.navigate',{url:pathToFileURL(path.join(directory,'index.html')).href});
    await until(()=>b.evaluate(()=>typeof window.view==='function'),'正式包 iframe');
    await b.evaluate(()=>view({mode:'both',hint:'请选择元件'}));
    await enterOffline(b.evaluate);
    const check=async(editable,action)=>b.evaluate(({components,nets,editable,action})=>{
      document.querySelector('#board-open').click();
      const scanned=requests.at(-1).action;
      view({mode:'both',planning:{token:'scan',components,nets,entries:[],catalog:[],quotes:[],editable,label:'样板'}});
      const panel=document.querySelector('.jw-board');
      const del=panel.querySelector('.jw-danger');
      const card=panel.querySelector('[data-refs*="LED2"]');
      const states=[del.disabled];
      card.querySelector('[data-goal=omit]').click();
      card.querySelector('[name=noDebug]').click();states.push(del.disabled);
      card.querySelector('[name=noAcceptance]').click();states.push(del.disabled);
      const bounds=del.getBoundingClientRect();
      const fits=bounds.right<=innerWidth&&bounds.bottom<=innerHeight&&panel.scrollWidth<=panel.clientWidth+1;
      panel.querySelector(action).click();
      return {scanned,states,fits,request:requests.at(-1)};
    },{components,nets,editable,action});
    const missing=await check([],'.jw-primary');
    assert.equal(missing.scanned,'plan-scan');
    assert.deepEqual(missing.states,[true,true,true]);
    assert.equal(missing.request.action,'plan-save');
    await until(()=>b.evaluate(()=>!document.querySelector('.jw-board')),'应用方案');
    const ok=await check(components.map(c=>c.id),'.jw-danger');
    assert.ok(ok.fits);
    assert.deepEqual(ok.states,[true,true,false]);
    assert.equal(ok.request.action,'plan-delete');
    assert.equal(ok.request.token,'scan');
    assert.equal(ok.request.choices.length,1);
    assert.equal(ok.request.choices[0].intent.noAcceptance,true);
    const restore=await b.evaluate(()=>{
      view({mode:'both',recovery:{token:'backup',ready:true,refs:['R13','LED2'],created:new Date().toISOString()}});
      document.querySelector('#recovery button:last-child').click();
      return requests.at(-1);
    });
    assert.equal(restore.action,'restore');assert.equal(restore.token,'backup');
    await until(()=>b.evaluate(()=>!document.querySelector('.jw-board')),'等待退出删除面板');
    const book=await fs.readFile('upstream/Fabrication/BOM_Board1_1_PCB1_1_2025-12-13.xlsx');
    const loaded=await b.evaluate(({components,nets,data})=>{
      window.eda.sys_FileSystem={saveFile:async(file,name)=>{window.savedBOM={name,text:await file.text()};}};
      document.querySelector('#board-open').click();
      view({mode:'both',planning:{token:'audit',components,nets,entries:[],catalog:[],quotes:[],editable:components.map(c=>c.id),label:'单板'}});
      const card=document.querySelector('[data-refs*="R13"]');
      for(const sel of ['[data-goal=omit]','[name=noDebug]','[name=noAcceptance]'])card.querySelector(sel).click();
      document.querySelector('.bom-open').click();
      const picker=document.querySelector('.bom-tab input[type=file]'),t=new DataTransfer();
      t.items.add(new File([Uint8Array.from(atob(data),s=>s.charCodeAt(0))],'原始清单.xlsx'));
      picker.files=t.files;picker.dispatchEvent(new Event('change'));
      return requests.length;
    },{components,nets,data:book.toString('base64')});
    await until(()=>b.evaluate(()=>document.querySelectorAll('.bom-row').length===2),'原始 XLSX 对比方案');
    const audit=await b.evaluate(async()=>{
      document.querySelector('.bom-export').click();
      await new Promise(r=>setTimeout(r,25));
      const panel=document.querySelector('.jw-board');
      return {refs:[...panel.querySelectorAll('.bom-row')].map(r=>r.dataset.ref),...window.savedBOM,
        requests:requests.length,hidden:panel.querySelector('.jw-bottom').hidden,examples:!!panel.querySelector('.bom-examples'),
        fits:panel.scrollWidth<=panel.clientWidth+1&&panel.querySelector('.jw-tabs').scrollWidth<=panel.clientWidth};
    });
    assert.deepEqual(audit.refs,['R13','LED2']);
    assert.equal(audit.requests,loaded);
    assert.ok(audit.hidden&&audit.fits&&!audit.examples);
    assert.equal(audit.name,'见微-单板装配核对.csv');
    assert.match(audit.text,/计划不装，清单仍要装/);
    await b.evaluate(()=>document.querySelector('.jw-board .jw-close').click());
    await until(()=>b.evaluate(()=>!document.querySelector('.jw-board')),'关闭清单核对');
    const core=await require('./review-revision.cjs').load();
    const old=await fs.readFile('examples/uno-rev3/original.netlist.json','utf8');
    const {index}=core.readRevision(await fs.readFile('examples/uno-rev3/rewired.netlist.json','utf8'));
    const count=await b.evaluate(({components,nets,old})=>{
      window.eda.sys_FileSystem={saveFile:async(file,name)=>{window.report={name,text:await file.text()};}};
      document.querySelector('#board-open').click();
      view({mode:'both',planning:{token:'compare',components,nets,entries:[],catalog:[],quotes:[],editable:[],label:'改版'}});
      document.querySelector('.rv-open').click();
      const file=document.querySelector('.rv-tab input[type=file]');
      const data=new DataTransfer();
      data.items.add(new File([old],'上版.json',{type:'application/json'}));
      file.files=data.files;file.dispatchEvent(new Event('change'));
      return requests.length;
    },{components:[...index.components.values()],nets:[...index.nets.values()],old});
    await until(()=>b.evaluate(()=>!!document.querySelector('.rv-tab [data-kind=blocked]')),'上版网表复核');
    const report=await b.evaluate(async()=>{
      const pane=document.querySelector('.jw-board');
      const hidden=!pane.querySelector('.jw-foot').getClientRects().length;
      const fits=pane.scrollWidth<=pane.clientWidth+1;
      pane.querySelector('.rv-export').click();
      await new Promise(resolve=>setTimeout(resolve,80));
      pane.querySelector('[data-kind=blocked] [data-focus-after]').click();
      return {hidden,fits,ref:pane.querySelector('.rv-target')?.dataset.refs,requests:requests.length,...window.report};
    });
    assert.ok(report.hidden&&report.fits);
    assert.equal(report.ref,'ON');
    assert.equal(report.requests,count);
    assert.equal(report.name,'见微-改版复核.html');
    assert.match(report.text,/ON\.C/);assert.doesNotMatch(report.text,/<script\b/i);
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(url=>!url.startsWith('file:')),[]);
    console.log('已核对正式包面板。390 px 下保存与删除分开，同页定位、两项条件、恢复消息、只读 XLSX 与 CSV 导出、上版导入与只读复核单导出均通过。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1;});
