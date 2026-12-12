// Offline functional test with synthetic receipts and measurements. No payment or hardware.
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const version=require('../extension.json').version;
async function main(){
  const b=await startBrowser();
  const sizing=(width,height)=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  const click=selector=>b.evaluate(s=>document.querySelector(s).click(),selector);
  const show=()=>b.evaluate(()=>document.querySelector('.bt-tab').innerText);
  const fill=(selector,values)=>b.evaluate((s,values)=>{
    const fields=document.querySelectorAll(s);
    if(fields.length!==values.length)throw Error(s+' has '+fields.length);
    fields.forEach((input,i)=>{input.value=values[i];input.dispatchEvent(new Event('input'));});
  },selector,values);
  const proof=(num,value)=>b.evaluate((i,v)=>{
    const field=document.querySelectorAll('.bt-proof input')[i],t=new DataTransfer();
    t.items.add(new File([v],'private-file-'+i+'.txt'));
    field.files=t.files;field.dispatchEvent(new Event('change'));
  },num,value);
  const widthFits=()=>b.evaluate(()=>[...document.querySelectorAll('.jw-board,.jw-top,.jw-tabs,.jw-scroll,.bt-tab,.bt-grid,.bt-proof')].every(e=>e.scrollWidth<=e.clientWidth+1));
  const capture=async name=>{
    if(!process.argv.includes('--screenshots'))return;
    const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
    await fs.mkdir('build/host',{recursive:true});
    await fs.writeFile('build/host/'+name+'.png',Buffer.from(shot.data,'base64'));
  };
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await sizing(1310,925);
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+version+'/jianwei-field-demo.html')).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'启动');
    await enterOffline(b.evaluate);
    await until(()=>b.evaluate(()=>!!document.querySelector('svg [data-key="component:J3"]')),'J3 原图');
    const count=await b.evaluate(()=>new Set([...document.querySelectorAll('svg [data-key^="component:"]')].map(n=>n.dataset.key)).size);
    assert.equal(count,17);
    for(const ref of ['J2','J3']){
      await b.evaluate(r=>document.querySelector('svg [data-key="component:'+r+'"]').dispatchEvent(new MouseEvent('click',{bubbles:true})),ref);
      assert.match(await b.evaluate(()=>document.body.innerText),ref==='J2'?/这个方案保留 J2/:/不装 J3/);
    }
    await capture('v230-TMP117');
    await click('#board-open');await click('.bt-open');
    assert.match(await show(),/先在功能清单/);
    await click('.jw-tabs button:first-child');
    const port='.jw-feature[data-refs="J3"] ';
    assert(!await b.evaluate(()=>!!document.querySelector('.jw-feature[data-refs="J2"] [data-goal=omit]')));
    await click(port+'[data-goal=omit]');
    for(const check of ['portAccessible','portIndependent','noDebug','noAcceptance']){
      assert.equal(await b.evaluate(()=>document.querySelectorAll('.jw-chosen').length),0);
      await click(port+'[name='+check+']');
    }
    assert.deepEqual(await b.evaluate(()=>[...document.querySelectorAll('.jw-chosen')].map(n=>n.dataset.refs)),['J3']);
    await capture('v230-port');
    await click('.bt-open');
    await until(()=>b.evaluate(()=>!document.querySelector('.bt-export').disabled),'方案摘要');
    assert.match(await show(),/J2 的供电/);
    await capture('v230-bench');
    await sizing(390,820);
    assert(await widthFits(),'390 px 溢出');
    await capture('v230-narrow');
    await sizing(1310,925);
    await fill('.bt-fields>.jw-feature:first-child .bt-grid label input',['A','1','1','5.25','3','0','B','1','1','5','3','0']);
    await fill('.bt-fields>.jw-feature:last-child > label input:not([type=checkbox])',['同条件模拟，仅用作软件测试']);
    const measure='.bt-measure input',values=['模拟读数','%','99','100','100','100'];
    await fill(measure,values);
    await b.evaluate(()=>document.querySelectorAll('.bt-fields input[type=checkbox]').forEach(x=>x.click()));
    assert.match(await show(),/差额待核/);
    await proof(0,'fixture-a');await proof(1,'fixture-a');await proof(2,'fixture-test');
    await until(async()=>((await show()).match(/SHA-256/g)||[]).length===3,'三份摘要');
    assert.match(await show(),/不能重复/);
    await proof(1,'fixture-b');
    await until(async()=>(await show()).includes('登记费用下降'),'差额');
    assert.match(await show(),/每板 0.2500 元/);
    const csv=await b.evaluate(async()=>{
      const url=URL.createObjectURL,action=HTMLAnchorElement.prototype.click;
      let blob;
      URL.createObjectURL=x=>{blob=x;return 'blob:test';};
      HTMLAnchorElement.prototype.click=()=>{};
      try{document.querySelector('.bt-export').click();return await blob.text();}
      finally{URL.createObjectURL=url;HTMLAnchorElement.prototype.click=action;}
    });
    assert.doesNotMatch(csv,/private-file|fixture-/);
    assert.equal(csv.match(/[a-f0-9]{64}/g).length,4);
    assert.match(csv,/登记费用下降/);
    await click('.jw-tabs button:first-child');await click('.jw-board .jw-primary');
    const html=await b.evaluate(async()=>{
      const url=URL.createObjectURL,action=HTMLAnchorElement.prototype.click;
      let blob;
      URL.createObjectURL=x=>{blob=x;return 'blob:test';};
      HTMLAnchorElement.prototype.click=()=>{};
      try{document.querySelector('#save-plan').click();return await blob.text();}
      finally{URL.createObjectURL=url;HTMLAnchorElement.prototype.click=action;}
    });
    const {verify}=require('./check-bench-record.cjs');
    const record={html,csv,before:Buffer.from('fixture-a'),after:Buffer.from('fixture-b'),log:Buffer.from('fixture-test')};
    assert.equal((await verify(record)).differenceCents,25);
    await assert.rejects(verify({...record,log:Buffer.from('different')}),/摘要不一致/);
    await assert.rejects(verify({...record,csv:csv.replace('5.25','4.25')}),/重算结果/);
    await assert.rejects(verify({...record,csv:csv.replace(/[0-9a-f]{64}/,'0'.repeat(64))}),/不匹配/);
    await click('#board-open');await click('.bt-open');
    await fill('.bt-fields>.jw-feature:first-child .bt-grid label input',['A','1','1','5.25','3','0','B','1','1','5','3','0']);
    await fill('.bt-fields>.jw-feature:last-child > label input:not([type=checkbox])',['同条件模拟，仅用作软件测试']);
    await b.evaluate(()=>document.querySelectorAll('.bt-fields input[type=checkbox]').forEach(x=>x.click()));
    await proof(0,'fixture-a');await proof(1,'fixture-b');
    await fill(measure,values);await proof(2,'fixture-test');
    await until(async()=>(await show()).includes('登记费用下降'),'复测起点');
    await fill(measure,[...values.slice(0,-1),'98']);
    assert.match(await show(),/实测超限/);assert.match(await show(),/差额待核/);
    await fill(measure,values);
    assert.match(await show(),/请重新选取/);
    await proof(2,'fixture-test');
    await until(async()=>(await show()).includes('登记费用下降'),'重新提供测试记录');
    await fill('.bt-fields>.jw-feature:first-child .bt-grid>div:last-child label:nth-of-type(4) input',['5.15']);
    assert.match(await show(),/差额待核/);
    await click('.jw-tabs button:first-child');
    await fill('.jw-board [aria-label="生产板数"]',['10']);
    await click('.bt-open');
    assert.match(await show(),/原记录已暂停/);
    assert(await b.evaluate(()=>document.querySelector('.bt-form').hidden));
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+version+'/jianwei-uno-demo.html')).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'UNO 启动');
    await enterOffline(b.evaluate);
    const card=await b.evaluate(()=>{
      const select=document.querySelector('#object-picker');
      select.value='component:U5';select.dispatchEvent(new Event('change'));
      return document.body.innerText;
    });
    assert.match(card,/RN1A.*RN1B.*6\.6 V.*RN2A.*跟随器/);
    assert.match(card,/不能为省一盏灯/);
    await capture('v230-uno');
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(link=>!/^(file:|data:|blob:|about:)/.test(link)),[]);
    console.log('离线 U5 两路点读、J3 四条件、窄屏、重复凭证、超限、编辑撤回、批量变更、CSV 和独立复算均通过。使用测试数据。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
