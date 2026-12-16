const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const {version}=require('../extension.json');
async function main(){
  const b=await startBrowser();
  const click=selector=>b.evaluate(s=>document.querySelector(s).click(),selector);
  const file='build/dist/v'+version+'/jianwei-assembly-demo.html';
  try {
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    for (const width of [1360,390]){
      await b.cdp('Emulation.setDeviceMetricsOverride',{width,height:912,mobile:false,deviceScaleFactor:1});
      await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve(file)).href+'?w='+width});
      await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'启动');
      await enterOffline(b.evaluate);
      for(const [part,expected] of [['f1','VDD_5V'],['r8','EXT_IO'],['r2','LED_A']]) {
        const result=await b.evaluate(id=>{
          const q=s=>document.querySelector(s),picker=q('#object-picker');
          picker.value='component:'+id;
          picker.dispatchEvent(new Event('change',{bubbles:true}));
          const box=q('#path-impact');
          box.open=true;
          const button=box.querySelector('button');
          button.click();
          box.scrollIntoView({block:'center'});
          return {text:box.innerText,pressed:button.getAttribute('aria-pressed'),
            parts:document.querySelectorAll('.branch-part').length,nets:document.querySelectorAll('.branch-wire').length,
            overflow:box.scrollWidth-box.clientWidth,page:document.documentElement.scrollWidth-innerWidth};
        },part);
        assert.equal(result.pressed,'true');assert(result.text.includes(expected),result.text);
        assert(result.parts>=2&&result.nets>=2,JSON.stringify(result));
        assert(result.overflow<=1&&result.page<=1,JSON.stringify(result));
        if(part==='f1'&&process.argv.includes('--screenshots')){
          const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
          fs.mkdirSync('build/host/qa-260',{recursive:true});
          fs.writeFileSync('build/host/qa-260/paths-'+width+'.png',Buffer.from(shot.data,'base64'));
        }
        await click('#path-impact button');
        assert.equal(await b.evaluate(()=>document.querySelector('#path-impact button').getAttribute('aria-pressed')),'false');
      }
      await click('#board-open');
      await click('.jw-trim summary');
      const res=await b.evaluate(()=>{
        const q=s=>document.querySelector(s);
        q('.jw-trim [name=omit]').value='F1';
        q('.jw-trim [name=keep]').value='U1';
        q('.tw-run').click();
        const box=q('#trim-path-impact');
        const value={open:box?.open,text:box?.textContent,selected:document.querySelectorAll('.jw-chosen').length};
        q('.jw-trim [name=omit]').dispatchEvent(new Event('input',{bubbles:true}));
        return {...value,cleared:!q('#trim-path-impact')};
      });
      assert(res.open&&res.cleared&&res.selected===0,JSON.stringify(res));
      assert.match(res.text,/涉及保留项.*供电.*J1.*U1.*未找到替代路径/);
      console.log(width,'供电、灯、接口高亮，保留项与清空通过');
    }
    assert.deepEqual(b.errors,[]);
  }finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
