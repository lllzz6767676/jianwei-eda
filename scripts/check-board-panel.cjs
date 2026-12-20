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
    await b.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`
      window.requests=[];
      window.listeners={};
      window.modelReads=[];
      window.settings={primary:'A',scope:'selected'};
      window.eda={
        sys_MessageBus:{publish:(t,r)=>requests.push(r),subscribe:(t,cb)=>{
          listeners[t]=cb;
          if(t==='schematic-reader:view')window.view=cb;
          return {cancel(){delete listeners[t];}};
        }},
        sys_Storage:{getExtensionUserConfig:()=>settings},
        sys_ClientUrl:{request:async (url,method,body,{headers})=>{
          modelReads.push([new URL(url).pathname,method,body,headers.Authorization]);
          if (headers.Authorization==='Bearer expired') return Response.json({}, {status:401});
          return Response.json({models:[{id:'A',label:'A',service:'测试',local:true}]});
        }}
      };`});
    await b.cdp('Page.navigate',{url:pathToFileURL(path.join(directory,'index.html')).href});
    await until(()=>b.evaluate(()=>typeof window.view==='function'),'正式包 iframe');
    await b.evaluate(()=>{
      listeners['jianwei-workspace:view']({side:'sch',document:'p1',busy:false});
      view({mode:'both',hint:'请选择元件'});
    });
    assert(await b.evaluate(()=>!document.querySelector('dialog[open]')&&!modelReads.length));
    await b.evaluate(()=>document.querySelector('#jw-ai-open').click());
    assert.deepEqual(await b.evaluate(()=>[!!document.querySelector('input[name=pair]'),modelReads.length,
      document.querySelector('#ask button[type=submit]').disabled]),[false,0,true]);
    await b.evaluate(()=>{settings.pair='expired';});
    await until(()=>b.evaluate(()=>document.querySelector('.ask-connection').textContent.includes('连接已过期')),'失效的连接');
    await b.evaluate(()=>{settings.pair='new-session';});
    await until(()=>b.evaluate(()=>!document.querySelector('#ask button[type=submit]').disabled),'在已打开的点读窗口自动恢复');
    assert.deepEqual(await b.evaluate(()=>modelReads),[
      ['/models','POST','{}','Bearer expired'],['/models','POST','{}','Bearer new-session']
    ]);
    assert(!await b.evaluate(()=>document.querySelector('#ask').innerHTML.includes('new-session')));
    await enterOffline(b.evaluate);
    const guide=await b.evaluate(({components,nets})=>{
      const count=requests.length;
      document.querySelector('#guide-open').click();
      view({mode:'both',guideData:{components,nets}});
      const d=document.querySelector('dialog.jw-guide[open]');
      d.querySelector('.jw-route button').click();
      const info=[requests.slice(count).map(x=>x.action),d.querySelector('.jw-object b').textContent.length>0,
        !!d.querySelector('.jw-locate'),d.scrollWidth<=d.clientWidth+1];
      d.querySelector('.jw-close').click();
      return info;
    },{components,nets});
    assert.deepEqual(guide,[['guide'],true,false,true]);
    const live=require('./pair-fixtures.cjs').paired('stm32',Date.now()).j;
    const checkPair=await b.evaluate(({components,nets,joint})=>{
      document.querySelector('#pair-open').click();
      const first=requests.at(-1).action;
      const send=()=>view({mode:'both',pairData:{title:'P',page:'P1',components,nets,joint,key:'component:gge11'}});
      send();
      const el=document.querySelector('dialog.jw-trial[open]');
      const narrow=el.scrollWidth<=el.clientWidth+1;
      el.querySelector('#trial-jump').click();
      const expected=requests.at(-1).expected;
      send();view({mode:'both',invalidateReview:true});
      return [first,narrow,expected.target.pin,expected.target.id,expected.revision===joint.revision,
        !document.querySelector('dialog.jw-trial[open]')];
    },{components,nets,joint:{...live,origin:'live'}});
    assert.deepEqual(checkPair,['pair',true,'1','gge11',true,true]);
    const swap=await b.evaluate(board=>{
      const send=listeners['jianwei-workspace:view'],pcb=listeners['jianwei-pcb:view'];
      const main=document.querySelector('main.reader'),host=document.querySelector('#jw-pcb');
      const pad=board.parts.find(p=>p.ref==='R13').pads.find(p=>p.num==='1');
      document.querySelector('[data-side=pcb]').click();
      const request=requests.at(-1);
      send({side:'sch',document:'p1',busy:true});
      const blocked=main.inert&&document.querySelector('[data-side=pcb]').disabled;
      send({side:'pcb',document:'board',busy:false});
      pcb({type:'sync',token:'active',board,expert:true,first:true});
      pcb({type:'focus',token:'active',target:{pad:pad.id,net:pad.net}});
      const reverse=host.shadowRoot.querySelector('#reverse');
      const ready=main.hidden&&!host.hidden&&!reverse.hidden&&reverse.textContent.includes('R13.1');
      reverse.click();
      const back=requests.at(-1);
      send({side:'sch',document:'p1',busy:false});
      document.querySelector('#jw-ai-open').click();
      const active=!!document.querySelector('dialog.reader-start[open]');
      send({side:'pcb',document:'board',busy:false});
      const closed=!document.querySelector('dialog[open]');
      send({side:'sch',document:'p1',busy:false});
      return [request,blocked,ready,back.type,back.token,back.pad===pad.id,active,closed,host.hidden&&!main.hidden];
    },live.board);
    assert.deepEqual(swap,[{action:'switch',side:'pcb'},true,true,'reverse','active',true,true,true,true]);
    const check=async(editable,action)=>b.evaluate(({components,nets,editable,action})=>{
      document.querySelector('#board-open').click();
      const scanned=requests.at(-1).action;
      view({mode:'both',planning:{token:'scan',components,nets,entries:[],catalog:[],quotes:[],editable,label:'样板'}});
      const panel=document.querySelector('.jw-board');
      const del=panel.querySelector('.jw-danger');
      const trim=panel.querySelector('.jw-trim');
      trim.open=true;
      trim.querySelector('[name=omit]').value='电源灯';
      trim.querySelector('[name=keep]').value='R14';
      const before=requests.length;
      trim.querySelector('.tw-run').click();
      if(!trim.querySelector('.tw-output').textContent.includes('R13、LED2')||!del.disabled||before!==requests.length)throw Error('预演结果异常或改动了已选项');
      trim.open=false;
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
    const navigation=await b.evaluate(({components,nets})=>{
      document.querySelector('#board-open').click();
      view({mode:'both',planning:{token:'navigation',components,nets,entries:[],catalog:[],quotes:[],editable:[],label:'单板'}});
      const panel=document.querySelector('.jw-board'),tabs=[...panel.querySelectorAll('.jw-tabs button')];
      const steps=[];
      for(let i=0;i<10;i++){
        for(const tab of tabs){
          tab.click();
          steps.push(panel.querySelectorAll('.jw-tabs [aria-pressed=true]').length===1&&tab.getAttribute('aria-pressed')==='true'&&
            panel.querySelectorAll('.jw-scroll > section:not([hidden])').length===1);
        }
      }
      const result={steps,tabs:tabs.map(t=>t.textContent),stale:!!panel.querySelector('.bom-tab,.bt-tab,.bom-open,.bt-open')};
      panel.querySelector('.jw-close').click();return result;
    },{components,nets});
    assert.deepEqual(navigation.tabs,['功能清单','改版复核','采购对比']);
    assert.ok(navigation.steps.every(Boolean)&&!navigation.stale);
    await until(()=>b.evaluate(()=>!document.querySelector('.jw-board')),'退出面板');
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
    console.log('已核对正式包面板。390 px 下保存与删除分开，同页定位、两项条件、恢复消息、30 次切换、上版导入与只读复核单导出均通过。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1;});
