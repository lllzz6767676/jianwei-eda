const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {startBrowser,until}=require('./browser-test.cjs');
async function main(){
 const file='build/dist/v2.6.0/jianwei-review.html';
 const b=await startBrowser();
 try{
  await b.cdp('Network.enable');
  await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve(file)).href});
  await until(()=>b.evaluate(()=>document.querySelectorAll('#list button').length===50),'清单未显示');
  for(const width of [1360,390]){
    await b.cdp('Emulation.setDeviceMetricsOverride',{width,height:912,deviceScaleFactor:1,mobile:false});
    const result=await b.evaluate(()=>{
      const $=id=>document.getElementById(id),records=JSON.parse($('data').textContent),bad=[];
      let checked=0;
      for(const [k,group] of ['hold','dev'].entries()) {
        $(group).click();
        const data=records[k];
        if(!$('score').textContent.includes(data.summary.matches+' / 50'))bad.push('count');
        for(const [i,row] of data.rows.entries()){
          $('list').children[i].click();
          for(const [j,key] of ['old','init','now'].entries()){
            $(key).click();
            const v=row.versions[j];
            if($('tech').textContent!==v.engineer||$('plain').textContent!==v.beginner||
             $('evidence').children.length!==v.evidence.length||$('source').getAttribute('href')!==row.source||
             $('checks').firstChild.textContent!==(v.pass?'联合通过':'未通过')||document.documentElement.scrollWidth>innerWidth+1)bad.push([i,j]);
            checked++;
          }
        }
        $('prev').click();if(!$('heading').textContent.startsWith('49'))bad.push('prev');
        $('next').click();if(!$('heading').textContent.startsWith('50'))bad.push('next');
        for(const kind of ['miss','gain','pass','route']){
          $('filter').value=kind;$('filter').dispatchEvent(new Event('change'));
          const n=data.rows.filter(x=>kind==='route'?x.paths.examples.length:kind==='miss'?!x.versions[2].pass:kind==='pass'?x.versions[2].pass:x.versions[2].pass&&!x.versions[0].pass).length;
          if(kind==='route'&&n>0&&!$('impact').textContent.includes('假设留空'))bad.push('route');
          if($('list').children.length!==n)bad.push([kind,n]);
        }
        $('search').value='@NO_MATCH@';$('search').dispatchEvent(new Event('input'));
        if(!$('card').hidden||$('empty').hidden)bad.push('empty');
      }
      $('hold').click();$('list').children[9].click();window.scrollTo(0,0);
      return {bad,checked};
    });
    assert.deepEqual(result.bad,[]);assert.equal(result.checked,300);
    console.log(width,result.checked,'份讲解及引脚、分组、筛选和翻页通过');
    if(process.argv.includes('--screenshots')){
      const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
      fs.mkdirSync('build/host/qa-260',{recursive:true});
      fs.writeFileSync('build/host/qa-260/review-'+width+'.png',Buffer.from(shot.data,'base64'));
    }
  }
  assert.deepEqual(b.errors,[]);
 } finally {await b.close()}
}
main().catch(e=>{console.error(e.message.slice(0,320));process.exitCode=1});
