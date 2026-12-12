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
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(url=>!url.startsWith('file:')),[]);
    console.log('已核对正式包面板。390 px 下保存与删除分开，同页定位、两项条件和恢复消息均通过。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1;});
