const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startBrowser, until } = require('./browser-test.cjs');
const root = path.resolve(__dirname, '..');
const fps = 6;

async function main() {
  const target = path.join(root, 'competition/见微-工程点读演示.mp4');
  const stage = target + '.tmp.mp4';
  const browser = await startBrowser();
  const encoder = spawn('ffmpeg', ['-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),
    '-vcodec','mjpeg','-i','pipe:0','-c:v','libx264','-preset','fast','-crf','21','-pix_fmt','yuv420p','-movflags','+faststart',stage],
  { stdio:['pipe','ignore','inherit'], windowsHide:true });
  const finished = once(encoder,'close');
  let frames = 0;
  const timeline = [];
  async function capture(seconds) {
    const { data } = await browser.cdp('Page.captureScreenshot',{format:'jpeg',quality:90});
    const image = Buffer.from(data,'base64');
    for (let i = 0; i < Math.max(1,Math.round(seconds * fps)); i++) {
      if (!encoder.stdin.write(image)) await once(encoder.stdin,'drain');
      frames++;
    }
  }
  async function caption(text) {
    timeline.push({ seconds: Number((frames / fps).toFixed(2)), text });
    await browser.evaluate(text => {
      let note = document.getElementById('recording-caption');
      if (!note) {
        note = document.createElement('div'); note.id='recording-caption';
        Object.assign(note.style,{ position:'fixed',bottom:'0',left:'0',right:'0',padding:'13px 22px',background:'#122f2d',
          color:'white',font:'600 19px/1.5 system-ui,sans-serif',zIndex:9999,pointerEvents:'none' });
        document.body.append(note);
        const pointer=document.createElement('i');pointer.id='recording-pointer';
        Object.assign(pointer.style,{position:'fixed',display:'none',width:'18px',height:'18px',borderRadius:'50%',border:'3px solid #e58e15',
          transform:'translate(-50%,-50%)',pointerEvents:'none',zIndex:9998});document.body.append(pointer);
        const css=document.createElement('style');css.textContent='aside{max-height:calc(100vh - 195px)} #drawing{max-height:calc(100vh - 260px)}';document.head.append(css);
      }
      note.textContent=text;
    },text);
  }
  const go = async name => {
    const url = pathToFileURL(path.join(root,'build/dist',name)).href;
    await browser.cdp('Page.navigate',{url});
    await until(()=>browser.evaluate(url=>location.href===url && document.querySelector('#object-picker')?.options.length>0,url),'点读文件');
  };
  async function click(selector) {
    const point = await browser.evaluate(selector=>{
      const node=document.querySelector(selector);
      if (!node) throw Error('找不到 ' + selector);
      node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      const bounds=node.getBoundingClientRect();
      const x=bounds.x+bounds.width/2,y=bounds.y+bounds.height/2;
      const pointer=document.getElementById('recording-pointer');
      Object.assign(pointer.style,{display:'block',left:x+'px',top:y+'px'});
      return {x,y};
    },selector);
    await browser.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await capture(.32);
    for(const type of ['mousePressed','mouseReleased']) await browser.cdp('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
  }
  async function value(name,text) {
    await click('.calculation input[name="'+name+'"]');
    await browser.cdp('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
    await browser.cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
    await browser.cdp('Input.insertText',{text});
  }
  async function show(selector,expected) {
    const text = await browser.evaluate(selector=>{
      const node=document.querySelector(selector);
      node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      return node.innerText ?? node.textContent;
    },selector);
    assert.match(text,expected);
  }
  try {
    await browser.cdp('Page.enable'); await browser.cdp('Network.enable');
    await browser.cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
    await browser.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await go('见微-按钮复位.html');
    await caption('初次装板，先点图上的 C8，看少焊一颗会影响什么。');
    await capture(2);
    await click('#drawing [data-key="component:gge3"]');
    await show('#selection .reading',/电容|重启/); await capture(3);
    await caption('工程师沿引脚复核。10 kΩ 和 100 nF 来自网表，先得到 1 ms 的时间常数。');
    await click('#mode [data-mode="engineer"]'); await click('#selection .calculation summary');
    await show('#selection .calculation output',/1 ms/); await capture(4);
    await caption('把 1.65 V 作为演示阈值，算得约 0.693 ms。实际设计要查芯片的释放阈值。');
    await value('threshold','1.65'); await show('.calculation output',/0\.69315 ms/); await capture(4);
    await caption('把阈值改成供电电压 3.3 V，页面会指出按当前模型无法到达。');
    await value('threshold','3.3'); await show('.calculation output',/无法到达/); await capture(3);
    await go('见微-状态指示灯.html');
    await caption('换一份网表。R3 原接 STAT_EN，电路可用这个输出控制 D3。');
    await click('#drawing [data-key="component:gge2"]'); await show('#selection',/STAT_EN/); await capture(3);
    await go('见微-指示灯改接.html');
    await caption('只改 R3 的一个引脚到固定电源。点读随接线更新，焊盘留空会让灯支路断开。');
    await show('#selection .reading',/电源指示|有没有电/); await capture(4);
    await caption('同一问题的四份 API 原文已保存在文件中。展开 Kimi，可以看到它把哪条线认错了。');
    await click('#records .record-group > summary');
    const row = await browser.evaluate(()=>[...document.querySelectorAll('#records .record-answer > summary')].findIndex(x=>x.textContent.includes('Kimi')));
    assert(row>=0);
    const selector='#records .record-answer:nth-of-type('+(row+1)+')';
    await click(selector+' > summary'); await show(selector+' .record-note',/U2\.1.*没有 N4/); await capture(6);
    await go('见微-原理图点读示例.html');
    await caption('从嘉立创 EDA 的导出菜单保存整张图纸，同事用浏览器打开这一个文件就能点读。');
    await capture(3);
    await click('#drawing [data-key="component:gge12"]'); await show('#selection .part-title',/R14/); await capture(3);
    assert.deepEqual(browser.errors,[]);
    assert(browser.loading.every(url=>/^(file:|data:|about:|blob:)/.test(url)));
    encoder.stdin.end();
    const [code]=await finished;
    if(code!==0)throw Error('视频编码失败 '+code);
    await fs.rename(stage,target);
    console.log(JSON.stringify({file:path.relative(root,target),seconds:frames/fps,timeline},null,2));
  } finally {
    encoder.stdin.end();
    if(encoder.exitCode===null)encoder.kill();
    await browser.close(); await fs.rm(stage,{force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
