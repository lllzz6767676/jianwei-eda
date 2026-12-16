const {startBrowser,until}=require('./browser-test.cjs');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const {version}=require('../extension.json');
const now=require('../competition/locked-v'+version+'.json'),prev=require('../competition/locked-v2.4.0.json');
async function main(){
  const b=await startBrowser();
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await b.cdp('Page.navigate',{url:pathToFileURL(resolve('build/dist/v'+version+'/jianwei-cases.html')).href});
    await until(()=>b.evaluate(()=>document.querySelectorAll('nav button').length===7),'七张样板');
    for(const width of [1280,390,320]){
      await b.cdp('Emulation.setDeviceMetricsOverride',{width,height:970,mobile:false,deviceScaleFactor:1});
      for(let n=0;n<7;++n)for(const mode of ['beginner','engineer']){
        const item=await b.evaluate(([n,mode])=>{
          document.querySelectorAll('nav button')[n].click();
          document.querySelector('[data-mode='+mode+']').click();
          const get=id=>document.getElementById(id).textContent;
          document.querySelector('details').open=n>0;
          return {source:document.querySelector('#origin').href,prior:get('old'),current:get('new'),next:get('after'),
            wire:get('wire'),fits:document.documentElement.scrollWidth<=innerWidth+1};
        },[n,mode]);
        const k=now.checks.findIndex(r=>r.source===item.source);assert(k>=0);
        const r=now.checks[k];
        assert.equal(item.prior,prev.checks[k].response[mode]);
        assert.equal(item.current,r.response[mode]);
        assert.equal(item.next,mode==='engineer'?r.revision.afterEngineer:r.revision.afterBeginner);
        assert(item.wire.includes(r.revision.from));assert(item.fits,width+'px '+n);
        if(n===0&&mode==='beginner'&&process.argv.includes('--screenshots')){
          const img=await b.cdp('Page.captureScreenshot',{format:'png'});
          await fs.mkdir('build/host/qa-v241',{recursive:true});
          await fs.writeFile('build/host/qa-v241/cases-'+width+'.png',Buffer.from(img.data,'base64'));
        }
      }
    }
    assert.deepEqual(b.errors,[]);assert.deepEqual(b.loading.filter(url=>!/^(file:|data:|blob:|about:)/.test(url)),[]);
    console.log('已逐字核对 7 张图 × 2 种讲解 × 3 种宽度，断网时无外部请求。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.message.slice(0,130));process.exitCode=1;});
