'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{dir,hash,version}=require('./pair-fixtures.cjs');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const {execFileSync}=require('node:child_process');
const zip=require('jszip');
const qa='build/host/qa-2110/',out=dir+'/evidence/';
const load=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const sha=f=>hash(fs.readFileSync(f));
const write=(name,data)=>fs.writeFileSync(out+name+'.json',JSON.stringify(data,null,2)+'\n');
async function run(){
  const samples=load(qa+'sample.json');
  const unchanged=samples.every(x=>sha(x.Path)===x.Hash.toLowerCase());
  assert(unchanged&&samples.length);
  const pair=load(qa+'package-pair.json'),live=load(qa+'roundtrip.json'),c=load(qa+'capabilities.json');
  assert(c.padSelect&&c.returned&&c.highlight&&c.clear&&c.publicBus&&c.netlistUnchanged);
  assert(live.back.ref===live.ref&&live.originalUnchanged&&live.priorSessionsPreserved);
  assert(pair.packages.every(x=>sha(x.file)===x.sha256)&&pair.netlistUnchanged&&pair.returned&&pair.staleDenied);
  const copies=fs.readdirSync(qa+'native').map(n=>qa+'native/'+n+'/native-acceptance.json').filter(f=>fs.existsSync(f));
  const native=copies.map(load).find(v=>v.packageSha256===pair.packages[0].sha256&&Object.keys(v.steps).length===7&&Object.values(v.steps).every(x=>!x.error));
  assert(native&&native.existingSessionsPreserved&&native.sourceSha256===sha(native.sourcePath));
  write('package-pair',pair);write('roundtrip',live);
  write('client',{version:c.version,publicBusInSameContext:c.publicBus,select:c.padSelect,zoom:c.locate,highlight:c.highlight,clear:c.clear,returned:c.returned,
    undo:c.undo,boardViaParentBoardUuid:c.sameBoard,boardIdentity:'dmt_Board.getAllBoardsInfo + parentProjectUuid + schematic.uuid + pcb.uuid',
    packageSha256:native.packageSha256,sourceSha256:native.sourceSha256,steps:Object.keys(native.steps),scope:native.scope,priorSessionsPreserved:native.existingSessionsPreserved,
    originalSampleFiles:samples.length,unchanged});
  const checks={};
  for(const name of ['base','base-pcb','tests','pcb']){
    const log=fs.readFileSync(qa+name+'.log','utf8');
    const number=s=>Number(log.match(new RegExp(s+' (\\d+)\\s','i'))?.[1]);
    const result={pass:number('ℹ pass'),fail:number('ℹ fail'),skipped:number('ℹ skipped')};
    if(!result.pass)result.pass=Number(log.match(/(?:^|\s)pass (\d+)\s/m)?.[1]);
    assert(result.pass>0&&result.fail===0&&result.skipped===0,name);checks[name]=result;
  }
  const first=load('competition/pair-v2.11.0/first.json'),replay=fs.readFileSync(qa+'replay.log','utf8');
  assert(first.passed&&first.frozenSha256===sha('competition/pair-v2.11.0/frozen.json'));
  assert.deepEqual(JSON.parse(replay.slice(replay.indexOf('{'))),first);
  const clean=load(qa+'clean-replay.json');
  assert(clean.matches&&clean.originalManifest===first.frozenSha256&&clean.neverBuiltOrLoaded.length===5);
  write('clean-replay',clean);
  const adapters=load(out+'adapters.json'),movie=load(out+'recording.json');
  assert(adapters.results.length===19&&adapters.results.every(r=>r.cases.length===6));
  assert(movie.viewer===sha(dir+'/jianwei-review-lab.html'));
  const media=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=width,height,duration,nb_frames','-of','json',dir+'/jianwei-90s.mp4'],{windowsHide:true})).streams[0];
  assert.equal(Number(media.duration),90);
  assert.equal(fs.readFileSync(dir+'/trials/results.csv','utf8').trim().split(/\r?\n/).length,1);
  const browser=await startBrowser(),ev=browser.evaluate;
  try{
    await browser.cdp('Network.enable');await browser.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    for(const [k,ref,other] of [['A','R1','I2C.3'],['B','R14','I2C.1']]){
      await browser.cdp('Page.navigate',{url:pathToFileURL(path.resolve(dir+'/trials/'+k+'.html')).href});
      await until(()=>ev(()=>!!document.querySelector('dialog.reader-start[open]')),'practice '+k);
      await enterOffline(ev);
      const s=await ev(id=>{
        const p=document.querySelector('#object-picker');p.value='component:'+id;p.dispatchEvent(new Event('change'));
        document.querySelector('#pair-open').click();
        const n=document.querySelector('#trial-pin');n.value='2';n.dispatchEvent(new Event('change'));
        document.querySelector('#trial-proof').open=true;
        const d=document.querySelector('.jw-trial');return [d.textContent,!!d.querySelector('svg')];
      },ref);
      assert(s[1]&&s[0].includes(other)&&s[0].includes(ref+'.2')&&s[0].includes('N$5'));
    }
    assert.deepEqual(browser.errors,[]);assert(!browser.loading.some(u=>/^https?:/.test(u)));
  }finally{await browser.close();}
  for(const f of ['package-pair.json','roundtrip.json','client.json','browser.json','adapters.json']){
    assert(!/([a-z]:\\|\/Users\/|Bearer )/i.test(fs.readFileSync(out+f,'utf8')),f);
  }
  const archives=pair.packages.map(p=>p.file);
  const direct=await zip.loadAsync(fs.readFileSync(archives[0]),{checkCRC32:true});
  const market=await zip.loadAsync(fs.readFileSync('build/dist/marketplace/schematic-reader_v'+version+'.eext'),{checkCRC32:true});
  for(const [name,file] of Object.entries(direct.files))if(name.startsWith('iframe/')||name.startsWith('dist/')||name.startsWith('viewer/'))
    assert((await file.async('nodebuffer')).equals(await market.file(name).async('nodebuffer')));
  const helper=await zip.loadAsync(fs.readFileSync(dir+'/jianwei-api.zip'),{checkCRC32:true});
  assert.equal(hash(await helper.file(path.basename(archives[0])).async('nodebuffer')),pair.packages[0].sha256);
  write('verification',{version,checks,matchedFirstRun:first.passed,unchanged,files:samples.length,realPaidModels:0,humans:0,
    offlinePracticePages:2,mockTransportCases:114,marketRuntimeMatches:true,helperMatches:true,video:media});
  console.log(checks,'original files unchanged',samples.length,'practice pages valid, video, archives and first run verified');
}
run().catch(e=>{console.error(e.stack.slice(0,600));process.exitCode=1;});
