const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { parseArgs } = require('node:util');
const { config } = require('../model/providers.cjs');
const { createViewer } = require('./quickstart-viewer.cjs');
const { createPageReader } = require('./quickstart-pages.cjs');
const manifest = require('../extension.json');
const root = path.resolve(__dirname, '..');

function edaCommand(exe, args, input, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const child = execFile(exe, args, {windowsHide:true, timeout, maxBuffer:96*1024*1024, encoding:'utf8'}, (error, stdout) => {
      if (error) return reject(Error('EDA CLI 未就绪'));
      try {
        const result = JSON.parse(stdout.replace(/^\uFEFF/, ''));
        if (!result.ok) throw Error();
        resolve(result.value);
      } catch { reject(Error('EDA CLI 未返回有效结果')); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

async function pairEda(exe, pair, run = edaCommand) {
  const sessions = await run(exe, ['session','list']);
  for (const session of sessions.filter(s => s.status === 'alive' && !s.headless)) {
    const extensions = await run(exe, ['functions','--session',session.sessionId]);
    const reader = extensions.find(e => e.uuid === manifest.uuid);
    if (!reader?.isEnable || !reader.isAllowExternalInteractions) continue;
    const pref = 'jianwei-analysis-entry-v1';
    // The extension validates its saved choices after reading /models. A normal
    // launch has no discovery result yet. Only send the session code via stdin.
    const source = [
      'const pref=' + JSON.stringify(pref) + ',pair=' + JSON.stringify(pair) + ';',
      'const old=eda.sys_Storage.getExtensionUserConfig(pref)||{};',
      'await eda.sys_Storage.setExtensionUserConfig(pref,{...old,pair});',
      'return eda.sys_Storage.getExtensionUserConfig(pref)?.pair===pair;',
    ].join('\n');
    if (await run(exe, ['invoke','--session',session.sessionId,'--ext-uuid',manifest.uuid,'--timeout','8000','--code-file','-'],source) === true) return true;
  }
  return false;
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const failed = err => { server.removeListener('listening', ready); reject(err); };
    const ready = () => { server.removeListener('error', failed); resolve(server.address().port); };
    server.once('error', failed); server.once('listening', ready);
    server.listen(port, '127.0.0.1');
  });
}
async function startServer(server, preferredPort = 4186) {
  try { return await listen(server, preferredPort); }
  catch (error) { if (error.code !== 'EADDRINUSE') throw error; return listen(server, 0); }
}
async function loadDrawing(core, netlist) {
  if (!netlist) return fs.readFile(path.join(root,'build/dist/v'+manifest.version+'/jianwei-assembly-demo.html'),'utf8');
  const project = core.netlistProject(await fs.readFile(netlist,'utf8'),path.basename(netlist));
  let template;
  try { template = await fs.readFile(path.join(root,'dist/project-template.html'),'utf8'); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    template = await (await require('jszip').loadAsync(await fs.readFile(path.join(root,'build/dist/schematic-reader_v'+manifest.version+'.eext'))))
      .file('viewer/project.html').async('string');
  }
  return core.projectHtml(template,project);
}
function openBrowser(url) {
  const [program, ...args] = process.platform === 'win32' ? ['rundll32.exe','url.dll,FileProtocolHandler',url]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  const child = spawn(program,args,{windowsHide:true,stdio:'ignore'});
  child.on('error', () => console.error('系统浏览器未能打开，请检查默认浏览器，再在此窗口按回车。'));
  child.unref();
}
function runningEditor() {
  if (process.platform !== 'win32') return;
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process -Name lceda-pro -ErrorAction SilentlyContinue | Where-Object Path | Select-Object -First 1 -ExpandProperty Path";
  return new Promise(resolve => execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,timeout:5000,encoding:'utf8'}, (_error,stdout) => resolve(stdout.trim() || undefined)));
}

async function main(argv = process.argv.slice(2)) {
  const { loadCore, modelCatalog } = require('./model.cjs');
  const {values} = parseArgs({args:argv, options:{netlist:{type:'string'},eda:{type:'string'},'check-only':{type:'boolean'}}});
  const env = {SILICONFLOW_API_KEY:process.env.SILICONFLOW_API_KEY};
  delete process.env.SILICONFLOW_API_KEY;
  if (!env.SILICONFLOW_API_KEY) throw Error('没有收到硅基流动国内站密钥，请从一键配置命令启动。');
  const cfg = config({provider:'siliconflow',currentOnly:true,base:'https://api.siliconflow.cn/v1',protocol:'chat'},env);
  const catalog = modelCatalog(cfg, {});
  const choices = values['check-only'] ? await catalog.list() : undefined;
  if (choices && (!choices.defaultModel || !choices.models.length)) throw Error('当前密钥没有可用的对话模型。');
  const core = await loadCore();
  if (values['check-only']) {
    createViewer(await loadDrawing(core, values.netlist));
    console.log('已读取 '+choices.models.length+' 个可用模型，点读页面已就绪。');
    return;
  }
  await serveReader(core, cfg, {catalog, eda:values.eda, netlist:values.netlist, launchViewer:true});
}

async function serveReader(core, cfg, {catalog, eda, netlist, launchViewer = false} = {}) {
  const executable = () => eda || process.env.READER_EDA || runningEditor();
  const viewer = createViewer(await loadDrawing(core, netlist), createPageReader(executable, edaCommand));
  const {server, token} = require('./model.cjs').createModelBridge(core,cfg,catalog,viewer.handle);
  let port;
  try { port = launchViewer ? await startServer(server) : await listen(server, 4186); }
  catch { throw Error('无法启动见微服务，请检查本机 4186 端口。'); }
  const launch = () => openBrowser(viewer.entry(port));
  if (launchViewer) launch();
  console.log('模型服务 ' + new URL(cfg.base).host + ' 已启动。按回车打开浏览器点读，Ctrl+C 结束服务。');
  if (process.stdin.isTTY) readline.createInterface({input:process.stdin}).on('line',launch);
  if (port !== 4186) {
    console.log('4186 端口已有服务；本次浏览器使用独立端口。若要给 EDA 换用本次密钥，关闭旧问答服务后重启本命令。');
  } else {
    console.log('首次使用时，请导入下方扩展并勾选「允许外部交互」。\n'+path.join(root,'build/dist/schematic-reader_v'+manifest.version+'.eext'));
    let busy = false, warned = false;
    const check = async () => {
      if (busy) return; busy = true;
      try {
        const exe = await executable();
        if (exe && await pairEda(exe, token)) {
          clearInterval(timer);
          console.log('EDA 已连接。打开原理图，从「高级 → 见微 → 开启点读」进入，点「AI 点读 → 配置助手」。');
          return;
        }
        if (exe && !warned) {
          console.log('等待 EDA 连接。请检查见微扩展是否启用并允许外部交互，稍后会自动重试。');
          warned = true;
        }
      } catch {
        if (!warned) console.log('EDA 连接未成功。请检查客户端和扩展权限，稍后会自动重试。');
        warned = true;
      }
      finally { busy = false; }
    };
    const timer = setInterval(check,15000);timer.unref();void check();
  }
}
if (require.main === module) main().catch(error => { console.error(error.message);process.exitCode=1; });
module.exports = { edaCommand, pairEda, startServer, serveReader, loadDrawing, openBrowser, runningEditor };
