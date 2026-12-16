'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {startBrowser,until}=require('./browser-test.cjs');
const {pathToFileURL}=require('node:url');
async function main(){
  const preview=process.argv.includes('--preview'),file=preview?'build/host/qa-270/review-sample.html':'build/dist/v2.7.0/jianwei-review.html';
  const b=await startBrowser();
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve(file)).href});
    await until(()=>b.evaluate(()=>document.querySelectorAll('#list button').length===50),'盲测清单');
    for(const width of [1360,390]){
      await b.cdp('Emulation.setDeviceMetricsOverride',{width,height:956,deviceScaleFactor:1,mobile:false});
      const report=await b.evaluate(()=>{
        const $=id=>document.getElementById(id);
        let n=0;const errors=[],db=JSON.parse($('data').textContent);
        for(const [g,d] of db.entries()){
          $(g?'study':'confirm').click();
          if($('count').textContent!==d.summary.assisted+' / 50 通过')errors.push('stats');
          if($('grid').children.length!==50)errors.push('grid');
          for(const [i,r] of d.items.entries()){
            $('list').children[i].click();
            if($('heading').textContent!==r.model||$('source').getAttribute('href')!==r.url)errors.push('title');
            const options=[r.local,...r.votes,r.old,...(r.newer?[r.newer]:[])];
            if(options.length!==$('tabs').childElementCount)errors.push('tabs');
            for(const [k,c] of options.entries()){
              $('tabs').children[k].click();
              const reply=c.model?c.answer:c;
              if($('plain').textContent!==(reply?.beginner||'无可用的完整原文')||$('tech').textContent!==(reply?.engineer||'无可用的完整原文')||
                $('pass').textContent!==(c.pass?'本项通过':'本项未通过')||JSON.stringify([...$('evidence').children].map(el=>el.textContent))!==JSON.stringify(c.evidence||[])||
                document.documentElement.scrollWidth>innerWidth+1)errors.push([g,i,k]);
              n++;
            }
          }
          $('prev').click();
          if(!$('ref').textContent.includes('T49'))errors.push('previous');
          $('next').click();if(!$('next').disabled)errors.push('next');
          for(const [filter,opt] of [['miss',r=>!r.pass],['gain',r=>r.pass&&!r.local.pass],['local',r=>!r.local.pass],['consult',r=>r.checked],
             ['warn',r=>r.decision&&r.decision.status!=='agree']]){
            $('filter').value=filter;$('filter').dispatchEvent(new Event('change'));
            if($('list').childElementCount!==d.items.filter(opt).length)errors.push(filter);
          }
          $('search').value='zzxx-nonexistent-999';$('search').dispatchEvent(new Event('input'));
          if($('empty').hidden||!$('card').hidden)errors.push('empty');
        }
        $('confirm').click();$('list').children[35].click();
        window.scrollTo(0,0);
        return {errors:errors.slice(0,8),checked:n,score:$('score').textContent};
      });
      assert.deepEqual(report.errors,[]);assert.equal(report.score,'90%');assert.equal(report.checked,422);
      console.log(width,report.checked,'份讲解及网络证据、翻页与筛选通过');
      if(process.argv.includes('--screenshots')){
        fs.mkdirSync('build/host/qa-270',{recursive:true});
        const img=await b.cdp('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync('build/host/qa-270/review-'+width+'.png',Buffer.from(img.data,'base64'));
      }
    }
    assert.deepEqual(b.errors,[]);
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.stack.slice(0,430));process.exitCode=1;});
