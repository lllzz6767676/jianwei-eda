'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const JSZip=require('jszip');
const {startBrowser,until,enterOffline}=require('./browser-test.cjs');
const {version}=require('../extension.json');
const {amp,mos}=require('./stage-examples.cjs');
const {CircuitIndex}=require('../build/test/src/circuit');
const {componentCard}=require('../build/test/src/reader');
const {firstRoutes}=require('../build/test/src/board-guide');
const {makeAnalysisContext}=require('../build/test/src/analysis');
const scratch=path.resolve('build','host','jw'+version.replaceAll('.',''),'browser');
const html=path.resolve('build','dist','v'+version,'jianwei-stages.html');
const url=f=>pathToFileURL(f).href;
async function main(){
  fs.mkdirSync(scratch,{recursive:true});
  const b=await startBrowser(), e=b.evaluate;
  const click=s=>e(s=>{const n=document.querySelector(s); if(!n)throw Error(s);n.click();},s);
  const select=(s,v)=>e((s,v)=>{const n=document.querySelector(s);n.value=v;n.dispatchEvent(new Event('change',{bubbles:true}));},s,v);
  const txt=s=>e(s=>document.querySelector(s).textContent,s);
  // Check rendered controls from the exports and the shipped iframe, including the CSS cascade.
  const primary='rgb(24, 144, 255)',selected='rgb(230, 247, 255)';
  const style=(s,property='backgroundColor')=>e((s,p)=>getComputedStyle(document.querySelector(s))[p],s,property);
  const checkTab=async selector=>{
    assert.equal(await style(selector),selected,selector);
    assert((await style(selector,'boxShadow')).includes(primary),selector+' underline');
  };
  const viewport=(width,height)=>b.cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1});
  const shot=async name=>{
    await new Promise(r=>setTimeout(r,170));
    const shot=await b.cdp('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(scratch,name+'.png'),Buffer.from(shot.data,'base64'));
  };
  const fit=async selector=>{
    const overflow=await e(s=>[...document.querySelectorAll(s)].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2)
      .map(n=>[n.id||n.className||n.nodeName,n.scrollWidth,n.clientWidth]),selector);
    assert.deepEqual(overflow,[]);
  };
  const query=q=>e(q=>{const n=document.querySelector('dialog[open] .jw-filter');n.value=q;n.dispatchEvent(new Event('input'));},q);
  const point=id=>e(id=>document.querySelector('#drawing [data-key="component:'+id+'"]').dispatchEvent(new MouseEvent('click',{bubbles:true})),id);
  const role='#selection .jw-role',out='#selection .jw-bench output',btn='#selection .jw-choices button';
  const d='dialog.jw-guide[open] ';
  try{
    await b.cdp('Page.enable');
    await b.cdp('Network.enable');
    await b.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await viewport(1440,900);
    await b.cdp('Page.navigate',{url:url(html)});
    await until(()=>e(()=>!!document.querySelector('dialog.reader-start[open]')),'demo start');
    await enterOffline(b.evaluate);
    assert.equal(await style('#guide-open'),primary);
    await checkTab('#mode [aria-pressed=true]');
    assert.equal(await txt(role),'电源切换控制与信号缓冲');
    await select('#page-picker','1');
    assert.match(await txt(role),/SCL 双向电平转换/);
    assert.match(await txt(out),/关断/);
    await click(btn+':nth-child(2)');assert.match(await txt(out),/SCL_H 拉低/);
    await click(btn+':last-child');assert.match(await txt(out),/体二极管/);
    await shot('shift');
    await point('r2');assert.match(await txt(role),/漏极侧上拉电阻/);
    await point('q2');assert.match(await txt(role),/SDA 双向电平转换/);
    await click('#mode [data-mode=engineer]');assert.match(await txt('#selection'),/R3、R4/);
    await click('#mode [data-mode=beginner]');
    console.log('I²C 电平转换、双向拉低、配对信号及上拉追踪通过');
    await select('#page-picker','2');
    await shot('amp');
    assert.equal(await txt(role),'负反馈电阻');
    assert.match(await txt(out),/3 倍.*30 mV/);
    await click(btn+':nth-child(2)');
    assert.match(await txt(out),/5 倍.*3.979 kHz.*50 mV/);
    await e(()=>document.querySelector('.jw-bench').scrollIntoView({block:'center'}));
    await shot('bench');
    await click(btn+':first-child'); assert.match(await txt(out),/3 倍/);
    await point('c2');assert.equal(await txt(role),'对地滤波电容');
    await click(btn+':nth-child(2)');assert.match(await txt(out),/200 µs.*795.8 Hz/);
    await click('#mode [data-mode=engineer]');await point('r2');
    assert.match(await txt('#selection'),/R2\/R1 = 3/);
    await click('#guide-open');
    await e(()=>[...document.querySelectorAll('.jw-tabs button')].find(n=>n.textContent.includes('信号路径')).click());
    assert.match(await txt(d+'.jw-route'),/SENSE.*U1.IN\+.*U1.OUT.*R3.*U2.ADC1/s);
    assert.match(await txt(d+'.jw-chain output'),/AMP_OUT 30 mV.*U2.ADC1 30 mV/);
    await click(d+'.jw-chain button:last-child');
    assert.match(await txt(d+'.jw-chain output'),/保留约 15.7%/);
    await shot('route');
    await query('U1.2');assert.equal(await e(()=>document.querySelectorAll('.jw-guide[open] .jw-list button').length),1);
    await e(()=>document.querySelector('.jw-filter').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true})));
    assert.match(await txt(d+'.jw-object b'),/FB_A/);
    await query('负反馈电阻');assert.match(await txt(d+'.jw-list'),/R2.*负反馈电阻/);
    await query('r2');
    await e(()=>document.querySelector('dialog[open] .jw-filter').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true})));
    assert.match(await txt(d+'.jw-object b'),/R2/);
    await click(d+'.jw-locate');
    assert.equal(await e(()=>document.querySelector('#object-picker').value),'component:r2');
    await click('#pair-open');
    await select('#trial-part','r2');
    await e(()=>document.querySelector('#trial-ohms').value='40k');await click('#trial-value');
    assert.match(await txt('dialog.jw-trial[open]'),/增益 3 倍.*增益 5 倍/);
    await click('#trial-omit');
    assert.match(await txt('dialog.jw-trial[open]'),/断开这条直流负反馈.*停用原计算/);
    await shot('withdraw');
    await click('#trial-reset');await e(()=>document.querySelector('dialog.jw-trial[open]').close());
    await select('#page-picker','3');await click('#mode [data-mode=beginner]');
    assert.match(await txt(out),/-2 倍.*下降约 20 mV/);await shot('inverse');
    for(const i of [2,3]){
      await select('#page-picker',String(i+2));
      assert.match(await txt(out),/栅源电压趋向零/);
      await click(btn+(i===2?':nth-child(2)':':first-child'));
      assert.match(await txt(out),/充分导通.*R6/);
      await shot('switch'+i);
      await point('r5');assert.equal(await txt(role),i===2?'栅源下拉电阻':'栅源上拉电阻');
    }
    await select('#page-picker','0');
    assert.equal(await txt(role),'电源切换控制与信号缓冲');
    assert.equal(await e(()=>document.querySelectorAll('#drawing [data-key="component:U5"]').length),2);
    assert.match(await txt(out),/不能断言开关状态/);
    await click(btn+':first-child');assert.match(await txt(out),/低于.*GATE_CMD.*导通/);
    await click(btn+':last-child');assert.match(await txt(out),/高于.*GATE_CMD.*关断/);
    await point('T1');assert.match(await txt(role),/P 沟道开关/);
    await click('#selection [data-target="component:U5"]');assert.equal(await txt(role),'电源切换控制与信号缓冲');
    await shot('uno');
    console.log('UNO 双通道、反查、低于、接近和高于等压点通过');
    console.log('离线导读、信号链、图上点选、跨模式追线、两种增益、两种开关、预演与复位通过');
    const archive=await JSZip.loadAsync(fs.readFileSync('build/dist/schematic-reader_v'+version+'.eext'),{checkCRC32:true});
    for(const file of ['index.html','panel.js','theme.css','questions.css','panel.css','assembly.css']){
      const s=await archive.file('iframe/'+file).async('string');
      fs.writeFileSync(path.join(scratch,file),file==='index.html'?s.replaceAll('"/iframe/','"./'):s);
    }
    await b.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+function(){
      window.sent=[];
      window.eda={sys_MessageBus:{subscribe:(topic,cb)=>{
        if(topic==='schematic-reader:view')window.receive=cb;
        if(topic==='jianwei-workspace:view')window.workspace=cb;
        if(topic==='jianwei-workspace:health')window.health=cb;
        return {cancel(){}};
      },publish:(_,msg)=>window.sent.push(msg)},
        sys_Storage:{getExtensionUserConfig:k=>undefined,setExtensionUserConfig:async()=>true}};
    }.toString()+')()'});
    await viewport(390,650);
    await b.cdp('Page.navigate',{url:url(path.join(scratch,'index.html'))});
    await until(()=>e(()=>typeof window.receive==='function'),'packaged panel');
    const data=amp(),ix=new CircuitIndex(data.components,data.nets);
    const view={card:componentCard(ix,ix.components.get('r2')),mode:'beginner',overview:firstRoutes(ix),analysis:{
      selected:makeAnalysisContext(ix,'component','r2'),board:makeAnalysisContext(ix,'board')}};
    await e(()=>{
      window.workspace({side:'sch',document:'p1',busy:false});
      window.receive({mode:'beginner',hint:'读取超时',retryRead:true});
    });
    await click('.jw-retry');
    assert.deepEqual(await e(()=>[sent.at(-1).action,document.querySelector('.jw-retry').disabled]),['retry-read',true]);
    await e(v=>window.receive(v),view);
    assert(await e(()=>!document.querySelector('.jw-retry')));
    assert(await e(()=>!document.querySelector('dialog[open]')));
    await click('#jw-ai-open');
    await shot('welcome');
    assert.equal(await style('.reader-start .questions > summary'),'rgb(85, 136, 255)');
    assert.equal(await style('.jw-offline-open button'),primary);
    assert.equal(await style('.jw-offline-open button','borderRadius'),'2px');
    assert(await e(()=>document.querySelector('[name=offline]').getBoundingClientRect().top<document.querySelector('[name=apiSecret]').getBoundingClientRect().top));
    await click('[name=offline]');
    assert(await e(()=>!document.querySelector('dialog.reader-start[open]')));
    await shot('native');
    await checkTab('.mode [aria-pressed=true]');
    assert.equal(await style(role),selected);
    assert.equal(await style(role,'borderLeftColor'),primary);
    assert.equal(await style('#guide-open'),primary);
    const guideCenter=await e(()=>{
      const {x,y,width,height}=document.getElementById('guide-open').getBoundingClientRect();
      return {x:x+width/2,y:y+height/2};
    });
    await b.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...guideCenter});
    await until(async()=>await style('#guide-open')==='rgb(64, 169, 255)','guide hover');
    await b.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:0,y:0});
    console.log('离线页与安装包的 EDA 蓝、选中底色、页签下划线、悬停色和启动栏通过');
    assert.equal(await txt(role),'负反馈电阻');
    await click(btn+':nth-child(2)');assert.match(await txt(out),/5 倍/);
    await click('#guide-open');assert(await e(()=>sent.some(x=>x.action==='guide')));
    for(const width of [390,320]){
      await viewport(width,650);
      await fit('html,body,#selection,.jw-stage,.jw-bench');
      await e(data=>window.receive({guideData:{...data,key:'component:r2'},mode:'beginner'}),data);
      await e(()=>document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown',{key:'/',cancelable:true})));
      assert(await e(()=>document.activeElement.classList.contains('jw-filter')));
      await query('U1.2');
      assert.match(await txt(d+'.jw-list'),/FB_A/);
      await shot('search'+width);
      await click(d+'.jw-list button');
      assert.match(await txt(d+'.jw-object b'),/FB_A/);
      await query('U1.IN-');await click(d+'.jw-list button');assert.match(await txt(d+'.jw-object b'),/FB_A/);
      await query('不存在的网');assert.match(await txt(d+'.jw-list'),/没有匹配/);
      await e(()=>document.querySelector('dialog[open] .jw-filter').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true})));
      assert.equal(await e(()=>document.querySelector('dialog[open] .jw-filter').value),'');
      await fit('dialog[open],dialog[open] .jw-body,dialog[open] .jw-focus,dialog[open] .jw-side');
      await e(()=>document.querySelector('dialog.jw-guide[open]').close());
    }
    const {d:drawing,j:joint}=require('./pair-fixtures.cjs').paired('stm32');
    const report={drawing,joint};
    const reply=async data=>e(data=>window.health({seq:sent.at(-1).seq,data}),data);
    await click('#jw-health-open');
    assert.equal(await e(()=>sent.at(-1).action),'inspect');
    await e(()=>window.health({seq:'old',error:'过期回调'}));
    assert.doesNotMatch(await txt('#jh-msg'),/过期回调/);
    await reply(report);
    assert.match(await txt('#jh-stats'),/51\/51/);
    for(const width of [396,320,300]){
      await viewport(width,680);
      await fit('html,body,#jw-workspace,#jw-health,#jh-filters,#jh-items,.jh-body,.jh-nav');
    }
    await click('#jh-text');
    assert.match(await e(()=>document.querySelector('#jh-paper textarea').value),/USB1\.13/);
    await click('#jh-text');
    const search=word=>e(w=>{
      const input=document.getElementById('jh-query');input.value=w;input.dispatchEvent(new Event('input'));
    },word);
    await search('USB1.13');
    assert.match(await txt('#jh-items'),/同网焊盘/);
    assert.equal(await e(()=>document.querySelectorAll('#jh-items .jh-nav').length),0);
    await search('');
    await click('#jh-again');await reply(report);
    assert.match(await txt('#jh-delta'),/新增 0.*变化 0.*未再出现 0/);
    await click('.jh-nav button:last-child');
    const jump=await e(()=>sent.at(-1));
    assert.equal(jump.action,'locate');assert.equal(jump.side,'pcb');
    assert.equal(jump.revision,joint.revision);
    await e(seq=>window.health({seq,error:'接线已变化'}),jump.seq);
    assert(await e(()=>document.querySelector('.jh-nav button').disabled));
    assert(await e(()=>document.querySelector('#jh-text').hidden));
    const large=structuredClone(report);
    large.joint.board.warnings.push(...Array.from({length:1200},(_,i)=>'复核测试项 '+i));
    await click('#jh-again');await reply(large);
    assert.equal(await e(()=>document.querySelectorAll('#jh-items details').length),50);
    await click('.jh-more');
    assert.equal(await e(()=>document.querySelectorAll('#jh-items details').length),100);
    await search('复核测试项 1199');
    assert.equal(await e(()=>document.querySelectorAll('#jh-items details').length),1);
    await click('#jh-text');
    assert(await e(()=>['复核测试项 1199','USB1.13'].every(s=>document.querySelector('#jh-paper textarea').value.includes(s))));
    console.log('读取失败可重试，1200 条附加提示分批显示，搜索和报告保留全部结果');
    await click('#jh-again');
    await e(()=>window.workspace({side:'pcb',document:'pcb2',busy:false}));
    await reply(report);
    assert(await e(()=>document.querySelector('#jw-health').hidden&&!document.querySelector('#jw-pcb').hidden));
    console.log('联合体检的重复脚号、搜索、报告、复查、定位、跨页旧回调与窄面板通过');
    assert.deepEqual(b.errors,[]);
    console.log('已检查安装包内面板，390 和 320 像素模拟 EDA 消息、搜索脚号及引脚名、空结果和键盘操作通过');
  } finally {await b.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
