const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createBridge} = require('../model/bridge.cjs');
const {createViewer} = require('../scripts/quickstart-viewer.cjs');
const {createPageReader} = require('../scripts/quickstart-pages.cjs');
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
  assert(await pairEda('test',pair,run));
  assert.equal(called,1);assert.deepEqual(prefs,{primary:'A',second:'B',scope:'board',feature:true,pair});
});

test('首次启动没有预读模型列表，自动配对只写入本轮服务配对码',async()=>{
  const pair='fixture-local-session';
  let prefs;
  const run=async(exe,args,source)=>{
    if(args[0]==='session')return [{status:'alive',sessionId:'one'}];
    if(args[0]==='functions')return [{uuid:manifest.uuid,isEnable:true,isAllowExternalInteractions:true}];
    assert(!args.join(' ').includes(pair));
    const eda={sys_Storage:{getExtensionUserConfig:()=>prefs,setExtensionUserConfig:(key,value)=>{prefs=value;}}};
    return new (Object.getPrototypeOf(async function(){}).constructor)('eda',source)(eda);
  };
  assert(await pairEda('test',pair,run));
  assert.deepEqual(prefs,{pair});
});

test('自己的 JLCEDA 网表走发行版模板，保留器件和电气连接',async()=>{
  const core=await loadCore();
  const html=await loadDrawing(core,'examples/assembly-options.netlist.json');
  const board=JSON.parse(html.match(/id="project-data">([\s\S]*?)<\/script>/)[1]).schematics[0];
  assert(board.components.some(p=>p.ref==='R2'));assert(board.nets.length>0);
  assert.throws(()=>core.netlistProject('{"components":{}}','blank.json'), /没有带位号/);
  assert.throws(()=>core.netlistProject('{"components":{"a":{"ref":"R4"}}}','a.json'), /缺少引脚/);
  const source=await require('node:fs/promises').readFile('examples/assembly-options.netlist.json','utf8');
  const project=core.netlistProject('\uFEFF'+source,'前级.netlist.json');
  assert.equal(project.title,'前级');
  assert.deepEqual(JSON.parse(JSON.stringify(project.schematics[0].nets)),board.nets);
  const escaped=core.projectHtml('<!--PROJECT_JSON-->',{...project,title:'</script><script>bad()</script>'});
  assert(!escaped.includes('<script>'));
});

test('读取 EDA 需同源、已配对且目标仍有效，不公开内部错误',async t=>{
  let calls=0;
  const editor={
    pages:async()=>{calls++;return [];},
    capture:async id=>{ if(id.startsWith('a')) throw Error('private file path');return null; },
  };
  const viewer=createViewer('fixture',editor);
  const {server,token}=createBridge({viewer:viewer.handle});
  t.after(()=>server.close());
  const entry=new URL(viewer.entry(await startServer(server,0)));
  const post=(route,bearer=token,Origin=entry.origin)=>fetch(entry.origin+'/start/'+route,
    {method:'POST',headers:{Origin,Authorization:'Bearer '+bearer}});
  assert.equal((await post('pages',entry.hash.slice(1))).status,403);
  assert.equal((await post('pages',token,'https://example.org')).status,403);
  assert.equal((await post('capture/user-supplied-command')).status,404);
  assert.equal(calls,0);
  const response=await post('pages');
  assert.equal(response.headers.get('access-control-allow-origin'),null);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),[]);
  assert.equal(calls,1);
  assert.equal((await post('capture/'+'b'.repeat(32))).status,409);
  const failed=await post('capture/'+'a'.repeat(32));
  assert.equal(failed.status,503);assert(!(await failed.text()).includes('private'));
});

test('EDA 图页只读当前窗口，跳过后台与故障窗口，切页时丢弃旧网表',async()=>{
  const netlist=await require('node:fs/promises').readFile('examples/assembly-options.netlist.json','utf8');
  let pageId='page-a',tabId=pageId,switchDuringRead=false,rewire=false,reads=0;
  const eda={
    dmt_Project:{getCurrentProjectInfo:()=>({uuid:'project-1',friendlyName:'我的图'})},
    dmt_Schematic:{getCurrentSchematicPageInfo:()=>({uuid:pageId,parentSchematicUuid:'sheet',name:'P1'})},
    dmt_SelectControl:{getCurrentDocumentInfo:()=>({uuid:tabId,parentProjectUuid:'project-1'})},
    sch_ManufactureData:{
      getNetlistFile:()=>({text:()=>{
        reads++;
        if(switchDuringRead)tabId=pageId='other';
        return rewire && reads%2===0 ? netlist.replace('STAT_EN','SHARED') : netlist;
      }}),
      getSvgFile:()=>undefined,
    },
  };
  const run=async(exe,args,source)=>{
    if(args[0]==='session')return [
      {sessionId:'hidden',status:'alive',headless:true},{sessionId:'closed',status:'closed'},
      {sessionId:'broken',status:'alive'},{sessionId:'ok',status:'alive'},
    ];
    if(args.includes('broken'))throw Error('window closed');
    assert.equal(args[2],'ok');
    assert.deepEqual(args.slice(-2),['--code-file','-']);
    const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
    return new AsyncFunction('eda',source)(eda);
  };
  const reader=createPageReader(()=> 'eda',run);
  tabId='pcb';assert.deepEqual(await reader.pages(),[]);
  tabId=pageId;
  const pages=await reader.pages();
  assert.equal(pages.length,1);
  assert.deepEqual(Object.keys(pages[0]).sort(),['id','page','title']);
  const snap=await reader.capture(pages[0].id);
  assert.equal(snap.title,'我的图');
  assert.equal(snap.schematics[0].pages[0].id,pageId);
  assert(snap.schematics[0].components.some(c=>c.ref==='R2'));
  assert.equal(await reader.capture(pages[0].id),null);
  const old=(await reader.pages())[0].id;
  pageId=tabId='page-b';
  assert.equal(await reader.capture(old),null);assert.equal(reads,2);
  rewire=true;
  assert.equal(await reader.capture((await reader.pages())[0].id),null);assert.equal(reads,4);
  switchDuringRead=true;
  assert.equal(await reader.capture((await reader.pages())[0].id),null);assert.equal(reads,5);
});
