const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {startBrowser,until}=require('./browser-test.cjs');
async function main(){
  const b=await startBrowser(),preview=process.argv.includes('--preview');
  const file=preview?'build/host/qa-252/review.html':'build/dist/v2.5.2/jianwei-model-review.html';
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve(file)).href});
    await until(()=>b.evaluate(()=>document.querySelectorAll('#rows tr').length===8),'题组加载');
    for(const width of [390,768,1360]){
      await b.cdp('Emulation.setDeviceMetricsOverride',{width,height:925,deviceScaleFactor:1,mobile:false});
      const result=await b.evaluate(()=>{
        const $=s=>document.getElementById(s);
        const {problems,models}=JSON.parse($('records').textContent);
        const bad=[];
        let checked=0;
        for(const group of ['A','B']){
          $('set'+group).click();
          const rows=problems.filter(p=>p.id[0]===group);
          if($('problem').length!==rows.length||!$('prev').disabled)bad.push(group);
          for(const q of rows){
            if($('wires').childElementCount!==q.inputs.length||$('problem').value!==q.id||!$('title').textContent.includes(q.feature))bad.push(q.id);
            for(const mode of ['basic','tech']){
              $(mode).click();
              $('connections').open=mode==='basic';
              for(const model of models){
                [...document.querySelectorAll('.model')].find(b=>b.textContent===model.name).click();
                const reply=model.responses[q.id]?.answer?.[mode==='tech'?'engineer':'beginner'];
                if(model.responses[q.id]?.answer?.pins?.length && !$('wires').textContent)bad.push('no wires');
                if(reply&&reply!==$('answer').textContent)bad.push(model.name+' '+q.id);
                if(document.documentElement.scrollWidth>window.innerWidth+1)bad.push('overflow '+q.id);
                checked++;
              }
            }
            $('next').click();
          }
          if(!$('next').disabled)bad.push('next');
          $('prev').click();
          if($('problem').value!==rows.at(-2).id)bad.push('prev');
        }
        $('setB').click();
        [...document.querySelectorAll('.model')].find(b=>b.textContent.includes('LongCat')).click();
        return {bad:bad.slice(0,8),checked};
      });
      assert.deepEqual(result.bad,[]);
      assert.equal(result.checked,496);
      if(preview){
        const screen=await b.cdp('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync('build/host/qa-252/review-'+width+'.png',Buffer.from(screen.data,'base64'));
      }
    }
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(url=>!/^(file:|data:|blob:|about:)/.test(url)),[]);
    console.log('离线模型对照页已验证，31 题 × 8 个模型 × 2 个模式 × 3 种宽度。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.message.slice(0,260));process.exitCode=1;});
