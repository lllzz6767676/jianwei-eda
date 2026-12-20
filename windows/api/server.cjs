const fs=require('node:fs');
const path=require('node:path');
const {randomBytes,timingSafeEqual}=require('node:crypto');
const {createServer}=require('node:http');
const {createViewer}=require('../../scripts/quickstart-viewer.cjs');
const {createPageReader}=require('../../scripts/quickstart-pages.cjs');
const {loadCore,createModelBridge}=require('../../scripts/model.cjs');
const {pairEda,edaCommand,runningEditor,openBrowser,loadDrawing}=require('../../scripts/quickstart.cjs');
const {presets,settings,label,connection,discoveryError,vault}=require('./connection.cjs');

function listen(server,port){
  return new Promise((resolve,reject)=>{
    const fail=err=>reject(err);
    server.once('error',fail);
    server.listen(port,'127.0.0.1',()=>{
      server.removeListener('error',fail);
      resolve(server.address().port);
    });
  });
}
async function stop(server){
  if(!server?.listening)return;
  const done=new Promise(resolve=>server.close(resolve));
  server.closeAllConnections();
  await done;
}

async function start(options={}){
  const storage=options.storage||vault(path.join(process.env.LOCALAPPDATA,'Jianwei-API'));
  const find=options.editor||runningEditor;
  const pair=options.pair||pairEda;
  const port=options.port??4186;
  const main=fs.readFileSync(path.join(__dirname,'index.html'));
  const code=fs.readFileSync(path.join(__dirname,'app.js'));
  const secret=randomBytes(24).toString('hex');
  const expected=Buffer.from('Bearer '+secret);
  let session,origin,busy=false;
  function state(){
    if(!session)return null;
    return {...session.info,count:session.count,models:session.models,pair:session.token};
  }
  async function remembered(){
    try{const s=await storage.read();return s?label(s):null;}
    catch{return {invalid:true};}
  }
  async function act(action,input){
    if(action==='info')return {presets,saved:await remembered(),session:state()};
    if(action==='forget'){
      try{await storage.clear();return {ok:true};}catch{return {error:'清除记录失败，请检查当前用户目录。'};}
    }
    if(action==='disconnect'){
      if(!session||input.pair!==session.token)return {error:'连接已更换，请重新打开配置页。'};
      await stop(session?.server);
      session=undefined;
      return {ok:true};
    }
    if(action==='usage'){
      if(!session?.info.deepSeekMode||input.pair!==session.token)return {error:'连接已更换，请重新打开配置页。'};
      return {stats:session.usage()};
    }
    if(action==='pair'||action==='viewer'){
      if(!session||input.pair!==session.token)return {error:'连接已更换，请重新打开配置页。'};
      if(action==='viewer')return {url:session.viewer.entry(session.port)};
      try{const exe=await find();return {paired:Boolean(exe&&await pair(exe,session.token))};}
      catch{return {paired:false};}
    }
    if(action!=='connect'&&action!=='restore')return {error:'操作不受支持。'};
    if(session)return {error:'已有正在使用的连接。请先断开再切换平台。'};
    let s;
    if(action==='restore'){
      try{s=await storage.read();}catch{}
      if(!s||JSON.stringify(label(s))!==JSON.stringify(input.saved))return {error:'保存的平台或地址有变化，请重新填写。'};
    }else{
      try{s=settings(input);}catch(e){return {error:e.message};}
    }
    const {cfg,catalog}=connection(s,options.transport,true);
    let choices;
    try{choices=await catalog.list();}catch(e){return {error:discoveryError(e)};}
    if(!choices.models.length)return {error:'平台未返回可选的对话模型。请检查账号权限或先在本机安装模型。'};
    cfg.model=choices.defaultModel;
    const core=await loadCore();
    const viewer=createViewer(await loadDrawing(core),createPageReader(find,edaCommand));
    const {server,token,usage}=createModelBridge(core,cfg,catalog,viewer.handle,options.transport);
    let actual;
    try{actual=await listen(server,port);}catch(e){
      return {error:e.code==='EADDRINUSE'?'本机 4186 端口已被占用。请关闭旧的见微问答窗口，再点一次连接。':'未能启动本机服务，请检查本机端口。'};
    }
    session={server,token,viewer,usage,port:actual,info:label(s),count:choices.models.length,
      models:choices.models.map(m=>m.label)};
    let warning='';
    if(action==='connect'&&input.remember===true){
      try{await storage.save(s);}catch{warning='本次连接已开启，但本机未能保存新配置。';}
    }
    return {session:state(),saved:await remembered(),warning};
  }
  const setup=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const send=(status,data,type='application/json')=>{
      if(!res.destroyed)res.writeHead(status,{'Content-Type':type+'; charset=utf-8'}).end(type==='application/json'?JSON.stringify(data):data);
    };
    if(!origin||'http://'+req.headers.host!==origin)return send(403,{});
    if(req.method==='GET'&&req.url==='/')return send(200,main,'text/html');
    if(req.method==='GET'&&req.url==='/app.js')return send(200,code,'text/javascript');
    const auth=Buffer.from(req.headers.authorization||'');
    if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json'||
       auth.length!==expected.length||!timingSafeEqual(auth,expected))return send(403,{});
    let body='',size=0;
    req.setEncoding('utf8');
    try{
      for await(const part of req){
        size+=Buffer.byteLength(part);
        if(size>12000)return send(413,{error:'输入过长。'});
        body+=part;
      }
      const data=JSON.parse(body);
      if(!data||typeof data!=='object')return send(400,{});
      if(req.url==='/viewer'||req.url==='/usage')return send(200,await act(req.url.slice(1),data));
      if(busy)return send(200,{error:'正在处理上一次操作，请稍候。'});
      busy=true;
      try{send(200,await act(req.url.slice(1),data));}finally{busy=false;}
    }catch{send(500,{error:'配置未完成，请检查文件是否完整解压，再重新启动。'});}
  });
  setup.requestTimeout=20000;
  origin='http://127.0.0.1:'+await listen(setup,0);
  return {address:origin+'/#'+secret,close:async()=>{await stop(setup);await stop(session?.server);}};
}
if(require.main===module){
  start().then(async setup=>{
    if(process.argv.includes('--check-only')){
      await loadCore();
      await setup.close();
      console.log('见微 API 配置助手已就绪。');
      return;
    }
    const show=()=>openBrowser(setup.address);
    console.log('请在自动打开的浏览器里选择平台。保留本窗口，按回车重新打开配置页，按 Ctrl+C 退出。');
    show();
    require('node:readline').createInterface({input:process.stdin}).on('line',show);
  }).catch(()=>{console.error('启动失败，请完整解压软件包后重试。');process.exitCode=1;});
}
module.exports={start};
