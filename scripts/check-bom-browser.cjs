// Test the file and exported HTML paths with no network or model service.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const JSZip=require('jszip');
const {pathToFileURL}=require('node:url');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const ver=require('../extension.json').version;
const xlsx='upstream/Fabrication/BOM_Board1_1_PCB1_1_2025-12-13.xlsx';
async function main(){
  const b=await startBrowser();
  const viewport=(width,height)=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  const click=selector=>b.evaluate(s=>document.querySelector(s).click(),selector);
  const shown=()=>b.evaluate(()=>document.querySelector('.bom-tab').innerText);
  const refs=()=>b.evaluate(()=>[...document.querySelectorAll('.bom-row')].map(r=>r.dataset.ref));
  const fits=()=>b.evaluate(()=>[...document.querySelectorAll('.jw-board,.jw-top,.jw-tabs,.jw-scroll,.bom-tab,.bom-row')].every(e=>e.scrollWidth<=e.clientWidth+1));
  const file=(name,bytes)=>b.evaluate(({name,base64})=>{
    const f=document.querySelector('.bom-tab input[type=file]');
    const t=new DataTransfer();
    t.items.add(new File([Uint8Array.from(atob(base64),s=>s.charCodeAt(0))],name));
    f.files=t.files;f.dispatchEvent(new Event('change'));
  },{name,base64:Buffer.from(bytes).toString('base64')});
  const capture=async label=>{
    if(!process.argv.includes('--screenshots'))return;
    const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
    await fs.mkdir('build/host',{recursive:true});
    await fs.writeFile('build/host/bom-'+label+'.png',Buffer.from(shot.data,'base64'));
  };
  try{
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await viewport(1240,930);
    await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve('build/dist/v'+ver+'/jianwei-handbook-demo.html')).href});
    await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'启动');
    await enterOffline(b.evaluate);
    await click('#board-open');await click('.bom-open');
    const book=await fs.readFile(xlsx);
    await file('公开样板.xlsx',book);
    await until(async()=>!(await shown()).includes('正在读取'),'原始工作簿');
    assert.match(await shown(),/36 个相符/);
    const original=await fs.readFile('examples/bom-v220/original.csv');
    const exported=async()=>b.evaluate(async()=>{
      window.csvText='';
      const orig=URL.createObjectURL,anchor=HTMLAnchorElement.prototype.click;
      let saved;
      URL.createObjectURL=blob=>{saved=blob;return 'blob:test';};
      HTMLAnchorElement.prototype.click=()=>{};
      try{document.querySelector('.bom-export').click();return await saved.text();}
      finally{URL.createObjectURL=orig;HTMLAnchorElement.prototype.click=anchor;}
    });
    const excelReport=await exported();
    await file('原表.csv',original);
    await until(async()=>(await shown()).includes('原表.csv · 18'),'CSV');
    assert.equal(await exported(),excelReport);
    await click('.jw-tabs button:first-child');
    const base='.jw-feature[data-refs*="R13"] ';
    await click(base+'[data-goal=omit]');await click(base+'[name=noDebug]');
    await click('.bom-open');assert.match(await shown(),/36 个相符/);
    await click('.jw-tabs button:first-child');await click(base+'[name=noAcceptance]');await click('.bom-open');
    assert.deepEqual(await refs(),['R13','LED2']);
    await click('.bom-swapped');
    assert.deepEqual(await refs(),['R13','R14']);
    assert.match(await shown(),/计划保留，清单里缺这个位号/);
    assert.match(await shown(),/计划不装，清单仍要装/);
    assert.match(await shown(),/C11702 用量都是 1 个。清单第 13 行列了 R13，方案要保留的是 R14/);
    assert.ok(await fits());
    await capture('mismatch');
    await viewport(390,720);
    assert.ok(await fits());await capture('mobile');
    await click('.bom-row[data-ref=R14] .bom-jump');
    assert.match(await b.evaluate(()=>document.querySelector('.jw-feature.rv-target details[open]').innerText),/PC13/);
    await click('.bom-open');
    assert.deepEqual(await refs(),['R13','R14']);
    await click('.bom-planned');
    assert.match(await shown(),/36 个相符/);assert.ok(await fits());
    await file('错误.csv','位号,数量\nR14,10\n');
    await until(async()=>(await shown()).includes('未完成核对'),'无效表格');
    assert.deepEqual(await refs(),[]);
    assert.ok(await b.evaluate(()=>document.querySelector('.bom-export').disabled));
    for(const [member,modify,expect] of [
      ['xl/workbook.xml',s=>s.replace('</sheets>','<sheet name="two" sheetId="2" r:id="rId99"/></sheets>'),/单独保存/],
      ['xl/worksheets/sheet1.xml',s=>s.replace('<v>','<f>1+1</f><v>'),/含公式/],
      ['xl/worksheets/sheet1.xml',s=>s.replace('<row ','<row hidden="1" '),/隐藏行/],
    ]){
      const archive=await JSZip.loadAsync(book);
      archive.file(member,modify(await archive.file(member).async('string')));
      await file('异常.xlsx',await archive.generateAsync({type:'nodebuffer'}));
      await until(async()=>!(await shown()).includes('正在读取'),'异常工作簿');
      assert.match(await shown(),expect);
    }
    await file('损坏.xlsx','无效工作簿');await until(async()=>(await shown()).includes('未完成核对'),'损坏文件');
    await b.evaluate(()=>{
      const old=File.prototype.arrayBuffer;
      File.prototype.arrayBuffer=async function(){if(this.name==='慢.csv')await new Promise(r=>setTimeout(r,300));return old.call(this);};
    });
    await file('慢.csv',original);await click('.bom-planned');
    await new Promise(r=>setTimeout(r,380));
    assert.match(await shown(),/修正位号 · 18 行/);
    await click('.bom-clear');assert.deepEqual(await refs(),[]);
    const sensitive='BOM-LOCAL-'+Date.now();
    await file(sensitive+'.csv',original.toString('utf8').replace('C11702',sensitive));
    await until(async()=>(await shown()).includes(sensitive+'.csv · 18'),'本机清单');
    assert.ok((await exported()).includes(sensitive));
    const privateData=await b.evaluate(async marker=>{
      const orig=URL.createObjectURL,anchor=HTMLAnchorElement.prototype.click;
      let saved;
      URL.createObjectURL=blob=>{saved=blob;return 'blob:test';};
      HTMLAnchorElement.prototype.click=()=>{};
      try{
        document.querySelector('.jw-tabs button:first-child').click();
        document.querySelector('.jw-foot .jw-primary').click();
        document.querySelector('#save-plan').click();
        return (await saved.text()).includes(marker);
      }finally{URL.createObjectURL=orig;HTMLAnchorElement.prototype.click=anchor;}
    },sensitive);
    assert.equal(privateData,false,'用户 BOM 文件名或内容被保存到 HTML');
    const native=process.argv.indexOf('--native');
    if(native>=0){
      const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex');
      const directory=path.resolve(process.argv[native+1]);
      const record=JSON.parse(await fs.readFile(path.join(directory,'native-acceptance.json'),'utf8'));
      assert.equal(record.release,ver);
      assert.equal(record.packageSha256,hash(await fs.readFile('build/dist/schematic-reader_v'+ver+'.eext')));
      assert.equal(record.revision.change.field,'R14.2');
      const checks=[];
      for(const key of ['original','exported']){
        const name=key==='original'?'original-export.html':'offline-export.html';
        const hostFile=path.join(directory,name);
        assert.equal(hash(await fs.readFile(hostFile)),record[key].sha256);
        await b.cdp('Page.navigate',{url:pathToFileURL(hostFile).href});
        await until(()=>b.evaluate(()=>!!document.querySelector('dialog.reader-start[open]')),'原生导出');
        await enterOffline(b.evaluate);
        await click('#board-open');await click('.bom-open');
        assert.ok(await b.evaluate(()=>!document.querySelector('.bom-examples')));
        await file('原始清单.xlsx',book);
        await until(async()=>!(await shown()).includes('正在读取'),'宿主导出后读取原工作簿');
        assert.match(await shown(),/36 个相符/);
        const rows=(await exported()).trim().split('\r\n');
        const r14=rows.find(l=>l.startsWith('"R14",'));
        const net=key==='original'?'PC13':'3V3';
        assert.ok(r14?.includes(net),r14);
        assert.equal(rows.length,37);
        checks.push({file:name,sha256:record[key].sha256,matched:36,signal:net,r14});
      }
      if(process.argv.includes('--save')){
        const evidence={version:ver,scope:'在断网 Edge 中打开原生工程改线前后分别导出的 HTML，读取同一张原始 XLSX。装配位和物料相同，R14 对应的功能不同。',app:record.appVersion,
          packageSha256:record.packageSha256,workbook:xlsx,workbookSha256:hash(book),checks};
        await fs.writeFile('competition/bom-native-v'+ver+'.json',JSON.stringify(evidence,null,2)+'\n');
      }
      console.log('宿主导出的两份图读入同一工作簿，均为 36 位相符，R14 功能从 PC13 状态指示切换为 3V3 电源指示。');
    }
    assert.deepEqual(b.errors,[]);
    assert.deepEqual(b.loading.filter(link=>! /^(file:|data:|blob:|about:)/.test(link)),[]);
    console.log('Edge 离线核对通过。原 XLSX 与 CSV 导出逐字相同，18 行 36 位；方案改变、等量错位、回看 PC13、390 px、5 类异常和慢请求均已复核。');
  }finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
