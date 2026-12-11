const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createBridge} = require('../model/bridge.cjs');
const {createViewer} = require('../scripts/quickstart-viewer.cjs');
const {pairEda,startServer,loadDrawing} = require('../scripts/quickstart.cjs');
const {loadCore} = require('../scripts/model.cjs');
const manifest = require('../extension.json');

test('一键入口仅给本机发起的一次性票据配对，原图下载不含凭证',async t=>{
  const board = '<p>fixture drawing</p>';
  const viewer = createViewer(board), {server,token} = createBridge({viewer:viewer.handle,list:async()=>({models:[]})});
  t.after(()=>server.close());
  const occupied = require('node:http').createServer();
  await new Promise(resolve=>occupied.listen(0,'127.0.0.1',resolve));t.after(()=>occupied.close());
  const port = await startServer(server,occupied.address().port);assert.notEqual(port,occupied.address().port);
  const entry = new URL(viewer.entry(port)), origin=entry.origin, ticket=entry.hash.slice(1);
  assert(!entry.href.includes(token));
  const page = await fetch(entry);
  assert.equal(page.status,200);assert.equal(page.headers.get('cache-control'),'no-store');
  const shell=await page.text();assert(!shell.includes(ticket) && !shell.includes(token));
  const exchange = (from,pass)=>fetch(origin+'/start/pair',{method:'POST',headers:{Origin:from,Authorization:'Bearer '+pass}});
  assert.equal((await exchange('https://example.org',ticket)).status,403);
  assert.equal((await exchange(origin,'invalid')).status,403);
  const wrongHost=await new Promise((resolve,reject)=>{
    require('node:http').get(origin+'/start/',{headers:{Host:'example.org'}},r=>{r.resume();resolve(r.statusCode);}).on('error',reject);
  });
  assert.equal(wrongHost,403);
  const result=await exchange(origin,ticket);
  assert.equal(result.headers.get('access-control-allow-origin'),null);
  const auth=await result.json();assert.equal(auth.pair,token);
  assert.equal((await exchange(origin,ticket)).status,403);
  assert.equal(await (await fetch(origin+auth.drawingPath)).text(),board);
  assert.equal((await fetch(origin+'/models',{method:'POST'})).status,401);
  assert.equal((await fetch(origin+'/models',{method:'POST',headers:{Authorization:'Bearer '+auth.pair}})).status,200);
});

test('EDA 配对保留模型与范围，只经标准输入写入启用的见微扩展',async()=>{
  const crypto=require('node:crypto'),pair=crypto.randomBytes(16).toString('hex');
  const prefs={primary:'A',second:'B',scope:'board',feature:true};
  let called=0;
  const run=async(exe,args,source)=>{
    assert(!args.join(' ').includes(pair));
    if(args[0]==='session')return [{status:'alive',sessionId:'1',headless:true},{status:'alive',sessionId:'2'}];
    assert(args.includes('2'));
    if(args[0]==='functions')return [{uuid:manifest.uuid,isEnable:true,isAllowExternalInteractions:true}];
    called++;assert(args.includes(manifest.uuid));assert.deepEqual(args.slice(-2),['--code-file','-']);
    const eda={sys_Storage:{getExtensionUserConfig:()=>prefs,setExtensionUserConfig:(key,value)=>Object.assign(prefs,value)}};
    const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
    return new AsyncFunction('eda',source)(eda);
  };
  assert(await pairEda('test',pair,{models:[{id:'A'},{id:'B'}],defaultModel:'B'},run));
  assert.equal(called,1);assert.deepEqual(prefs,{primary:'A',second:'B',scope:'board',feature:true,pair});
});

test('自己的 JLCEDA 网表走发行版模板，保留器件和电气连接',async()=>{
  const core=await loadCore();
  const html=await loadDrawing(core,'examples/assembly-options.netlist.json');
  const board=JSON.parse(html.match(/id="project-data">([\s\S]*?)<\/script>/)[1]).schematics[0];
  assert(board.components.some(p=>p.ref==='R2'));assert(board.nets.length>0);
});
