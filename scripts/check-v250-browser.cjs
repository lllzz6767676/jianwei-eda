const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {startBrowser,until}=require('./browser-test.cjs');
const {file,records}=require('./check-v250.cjs');

async function main(){
  const b=await startBrowser();
  const expected=records();
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await b.cdp('Page.navigate',{url:pathToFileURL(resolve(file)).href});
    await until(()=>b.evaluate(()=>document.querySelectorAll('#item option').length===112),'缺少复核条目');
    for(const width of [1280,390,320]){
      await b.cdp('Emulation.setDeviceMetricsOverride',{width,height:860,mobile:false,deviceScaleFactor:1});
      for(const [k,rows] of expected.entries()){
        const contents=await b.evaluate(k=>{
          const id=name=>document.getElementById(name),get=name=>id(name).textContent;
          document.querySelectorAll('[data-tab]')[k].click();
          const values=[];
          for(const mode of ['beginner','engineer']){
            document.querySelector('[data-mode='+mode+']').click();
            for(let n=0;n<id('item').options.length;n++){
              id('item').selectedIndex=n;id('item').dispatchEvent(new Event('change'));
              const fit=document.documentElement.scrollWidth<=innerWidth+1;
              values.push([fit,get('intro'),id('diff').hidden?'':get('after'),id('older').hidden?'':get('before'),get('evidence')]);
            }
          }
          return values;
        },k);
        const truth=['beginner','engineer'].flatMap(mode=>rows.map(r=>[true,r[mode],r.after?.[mode]??'',r.before?.[mode]??'',r.evidence.join('')]));
        assert.equal(contents.length,truth.length);
        for(let n=0;n<truth.length;n++)assert.deepEqual(contents[n],truth[n],width+' / '+k+' / '+n);
      }
    }
    const lookup=await b.evaluate(()=>{
      document.querySelector('[data-tab="0"]').click();
      const search=document.getElementById('search');
      const set=q=>{search.value=q;search.dispatchEvent(new Event('input'))};
      set('DNP');
      const text=document.getElementById('meta').textContent;
      set('JW_EMPTY_SEARCH_NAME');
      const empty=document.querySelector('article').hidden;
      set('');
      document.getElementById('prev').click();
      const end=document.getElementById('item').selectedIndex;
      document.getElementById('next').click();
      return [text,empty,end,document.getElementById('item').selectedIndex];
    });
    assert.match(lookup[0],/R10/);
    assert.deepEqual(lookup.slice(1),[true,111,0]);
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(url=>!/^(file:|data:|blob:|about:)/.test(url)),[]);
    console.log('逐字核对 345 条页面记录 × 2 种讲解 × 3 档宽度，搜索、空结果、前后切换通过。无联网请求。');
  }finally{await b.close();}
}
main().catch(err=>{console.error(err.stack.slice(0,360));process.exitCode=1;});
