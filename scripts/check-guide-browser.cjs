'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const {version}=require('../extension.json');
const dest='build/host/qa-'+version.replaceAll('.','');
async function main(){
  fs.mkdirSync(dest,{recursive:true});
  const b=await startBrowser();
  const capture=async file=>fs.writeFileSync(dest+'/'+file+'.png',Buffer.from((await b.cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
  try{
    for(const width of [1480,390,320]){
      await b.cdp('Emulation.setDeviceMetricsOverride',{width,height:width>600?940:780,deviceScaleFactor:1,mobile:false});
      await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+version+'/jianwei-learn.html')).href});
      await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'启动');
      await enterOffline(b.evaluate);
      const out=await b.evaluate(()=>{
        const hit=document.querySelector('#drawing [data-key="component:r2"]');
        hit.dispatchEvent(new MouseEvent('click',{bubbles:true}));
        const read=()=>document.querySelector('#selection .jw-math output').value;
        const before=read(),[a,c]=document.querySelectorAll('#selection input[type=range]');
        a.value='200';a.dispatchEvent(new Event('input')); const up=read();
        document.querySelector('#selection .jw-math button').click(); const reset=read();
        c.value='200';c.dispatchEvent(new Event('input')); const down=read();
        document.querySelector('#selection .jw-math button').click();
        return {before,up,reset,down,sw:document.documentElement.scrollWidth};
      });
      assert.match(out.before,/15\.75%/);assert.equal(out.reset,out.before);assert.match(out.up,/8\.55%/);assert.match(out.down,/27\.22%/);
      assert(out.sw<=width+1,'页面有横向溢出 '+JSON.stringify(out));
      if(width===1480)await capture('lesson');
      const first=await b.evaluate(()=>{
        document.querySelector('#guide-open').click();
        const d=document.querySelector('.jw-guide');
        return {tree:d.querySelector('.jw-tree').textContent,title:d.querySelector('.jw-route b').textContent,sw:d.scrollWidth,cw:d.clientWidth,steps:d.querySelectorAll('.jw-tabs button').length};
      });
      assert.match(first.tree,/12V.*U1.*5V.*U2.VDD.*U3.VDD/);assert.match(first.title,/12V.*U1.*\+5V/);assert.equal(first.steps,4);assert(first.sw<=first.cw+1);
      if(width===1480)await capture('power');
      const result=await b.evaluate(()=>{
        const d=document.querySelector('.jw-guide'),q=s=>d.querySelector(s);
        const tabs=d.querySelectorAll('.jw-tabs button');
        tabs[2].click();
        const bus=q('.jw-route').textContent;
        q('[data-target="component:u3"]').click();
        const peer=q('.jw-object b').textContent;
        tabs[3].click();
        q('.jw-route [data-target="component:r3"]').click();
        const mode=q('.jw-gbar select');mode.value='beginner';mode.dispatchEvent(new Event('change'));
        const chosen=q('.jw-object b').textContent;
        const titles=[...d.querySelectorAll('.jw-focus h3')].map(e=>e.textContent);
        return {bus,peer,chosen,titles,sw:q('.jw-focus').scrollWidth,cw:q('.jw-focus').clientWidth};
      });
      assert.match(result.bus,/SDA.*SCL.*U3/);assert.match(result.peer,/U3/);
      assert.match(result.chosen,/R3/);assert(!result.titles.includes('接线与判断'));
      assert(result.sw<=result.cw+1,JSON.stringify(result));
      await capture('guide-'+width);
      const finish=await b.evaluate(()=>{
        document.querySelector('.jw-locate').click();
        const result=document.querySelector('#object-picker').value;
        document.querySelector('#selection .jw-lesson [data-target="component:r2"]').click();
        return [result,document.querySelector('#object-picker').value,!!document.querySelector('.jw-guide[open]')];
      });
      assert.deepEqual(finish,['component:r3','component:r2',false]);
      console.log(width+'px 反馈分压、滑动与复位、供电导读、I²C 同线追踪、切换入门、定位回图通过');
    }
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await b.cdp('Emulation.setDeviceMetricsOverride',{width:1340,height:890,deviceScaleFactor:1,mobile:false});
    for(const name of ['field','uno']){
      await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+version+'/jianwei-'+name+'-demo.html')).href});
      await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'实际原理图离线打开');
      await enterOffline(b.evaluate);
      const found=await b.evaluate(name=>{
        document.querySelector('#guide-open').click();
        const d=document.querySelector('dialog.jw-guide[open]'),query=s=>d.querySelector(s);
        const tabs=d.querySelectorAll('.jw-tabs button');
        [...tabs].find(p=>p.textContent.includes('信号路径')).click();
        const route=query('.jw-route').textContent;
        if(name==='field'){
          query('[data-target="component:J2"]').click();
          query('.jw-locate').click();
          return [route,document.querySelector('#object-picker').value];
        }
        query('.jw-filter').value='RESET';
        query('.jw-filter').dispatchEvent(new Event('input'));
        const choice=[...d.querySelectorAll('.jw-list button')].find(b=>b.textContent.includes('控制与状态'));
        choice.click();
        const text=query('.jw-route').textContent;
        query('.jw-close').click();
        return [route,text];
      },name);
      if(name==='field'){
        assert.match(found[0],/I²C.*U1.*SDA.*SCL.*J2.*J3/);
        assert.equal(found[1],'component:J2');
      }else{
        assert.match(found[0],/USB.*RD\+.*RD-/);
        assert.match(found[1],/RESET/);
      }
      console.log(name+' 真实图纸断网追线通过');
    }
    assert.deepEqual(b.errors,[]);
  }finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
