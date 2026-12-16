'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {startBrowser,until}=require('./browser-test.cjs');
const {pathToFileURL}=require('node:url');
async function main(){
  const preview=process.argv.includes('--preview'),file=preview?'build/host/qa-282/review-sample.html':'build/dist/v2.8.2/jianwei-review.html';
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
          $('round'+g).click();
          const s=d.summary;
          if(!$('count').textContent.endsWith((s.complete?s.assisted:s.paired)+' / 50')||
            $('score').textContent!==(s.complete?s.assisted*2+'%':'未齐')||
            !$('baseCount').textContent.endsWith(s.offline+' / 50')||
            $('ds').textContent!==s.deepseek+' / '+s.answered[0]||$('glm').textContent!==s.glm+' / '+s.answered[1]||
            $('both').textContent!==s.bothPass+' / '+s.paired||$('pending').hidden!==s.complete)errors.push('stats');
          if($('grid').children.length!==50||$('grid').querySelectorAll('.missing').length!==50-s.paired)errors.push('grid');
          const retried=d.items.filter(x=>x.paired&&x.votes.some(v=>v.retry)).length;
          if($('original').hidden!==(s.originalPairs===50)||s.originalPairs+retried!==s.paired||
            !$('note').textContent.includes('其中 '+s.verified+' 题'))errors.push('replay');
          if(/null|NaN|undefined/.test(document.body.innerText))errors.push('unavailable');
          for(const [i,r] of d.items.entries()){
            $('list').children[i].click();
            if($('heading').textContent!==r.model||$('source').getAttribute('href')!==r.url)errors.push('title');
            const options=[r.final,r.local,...r.votes,r.old,...(r.newer?[r.newer]:[])];
            if(options.length!==$('tabs').childElementCount)errors.push('tabs');
            for(const [k,c] of options.entries()){
              $('tabs').children[k].click();
              const reply=c.model?c.answer:c;
              if($('plain').textContent!==(reply?.beginner||'无可用的完整原文')||$('tech').textContent!==(reply?.engineer||'无可用的完整原文')||
                $('pass').textContent!==(!reply?'未收到':c.pass?'本项通过':'本项未通过')||JSON.stringify([...$('evidence').children].map(el=>el.textContent))!==JSON.stringify(c.evidence||[])||
                document.documentElement.scrollWidth>innerWidth+1)errors.push([g,i,k]);
              const wires=c.citations||[];
              if($('raw').hidden!==(wires.length===0)||$('citations').childElementCount!==wires.length||
                 wires.some((w,j)=>{
                   const el=$('citations').children[j];
                   return !el.textContent.includes(r.ref+'.'+w.pin+' → '+w.net)||!el.textContent.includes(w.actual)||
                     el.classList.contains('wrong')===w.match;
                 }))errors.push([g,i,k,'citations']);
              n++;
            }
          }
          $('prev').click();
          if(!$('ref').textContent.includes('T49'))errors.push('previous');
          $('next').click();if(!$('next').disabled)errors.push('next');
          for(const [filter,opt] of [['pins',r=>r.votes.some(v=>v.citations.some(c=>!c.match))],['missing',r=>!r.paired],['miss',r=>r.paired&&!r.pass],['gain',r=>r.pass&&!r.local.pass],['local',r=>!r.local.pass],['fresh',r=>r.fresh],['retry',r=>r.votes.some(v=>v.retry)],['both',r=>r.votes.every(v=>v.pass)],
             ['warn',r=>r.paired&&r.decision.status!=='agree']]){
            $('filter').value=filter;$('filter').dispatchEvent(new Event('change'));
            if($('list').childElementCount!==d.items.filter(opt).length)errors.push(filter);
          }
          $('search').value='zzxx-nonexistent-999';$('search').dispatchEvent(new Event('input'));
          if($('empty').hidden||!$('card').hidden)errors.push('empty');
        }
        $('round0').click();
        $('grid').children[9].click();$('tabs').children[3].click();
        if($('citations').querySelectorAll('li.wrong').length!==2||
           !$('citations').textContent.includes('IC1.9 → N9')||!$('citations').textContent.includes('IC1.6 接 D-'))errors.push('raw wrong reference');
        $('grid').children[42].click();
        if(!$('ref').textContent.includes('T43'))errors.push('grid selection');
        $('round0').click();
        window.scrollTo(0,0);
        return {errors:errors.slice(0,8),checked:n,score:$('score').textContent,expected:db[0].summary.assisted*2+'%'};
      });
      assert.deepEqual(report.errors,[]);assert.equal(report.score,report.expected);assert.equal(report.checked,850);
      console.log(width,report.checked,'份讲解及网络证据、翻页与筛选通过');
      if(process.argv.includes('--screenshots')){
        fs.mkdirSync('build/host/qa-282',{recursive:true});
        const img=await b.cdp('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync('build/host/qa-282/review-'+width+'.png',Buffer.from(img.data,'base64'));
      }
    }
    assert.deepEqual(b.errors,[]);
  }finally{await b.close();}
}
main().catch(e=>{console.error(e.stack.slice(0,430));process.exitCode=1;});
