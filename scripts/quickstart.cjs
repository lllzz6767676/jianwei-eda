const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { parseArgs } = require('node:util');
const { loadCore, modelCatalog, createModelBridge } = require('./model.cjs');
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

async function pairEda(exe, pair, choices, run = edaCommand) {
  const sessions = await run(exe, ['session','list']);
  for (const session of sessions.filter(s => s.status === 'alive' && !s.headless)) {
    const extensions = await run(exe, ['functions','--session',session.sessionId]);
    const reader = extensions.find(e => e.uuid === manifest.uuid);
    if (!reader?.isEnable || !reader.isAllowExternalInteractions) continue;
    const pref = 'jianwei-analysis-entry-v1';
    const ids = choices.models.map(m => m.id);
    // CLI stdin keeps even the temporary local pairing code out of process arguments.
    const source = [
      'const pref=' + JSON.stringify(pref) + ',pair=' + JSON.stringify(pair) + ',ids=' + JSON.stringify(ids) + ';',
      'const old=eda.sys_Storage.getExtensionUserConfig(pref)||{};',
      'const primary=ids.includes(old.primary)?old.primary:' + JSON.stringify(choices.defaultModel) + ';',
      'const second=old.second!==primary&&ids.includes(old.second)?old.second:"";',
      'await eda.sys_Storage.setExtensionUserConfig(pref,{...old,primary,second,scope:old.scope==="board"?"board":"selected",pair});',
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
  const child = spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'});
  child.on('error', () => console.error('系统浏览器未能打开，请检查 Windows 默认浏览器，再在此窗口按回车。'));
  child.unref();
}
function runningEditor() {
  const script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process -Name lceda-pro -ErrorAction SilentlyContinue | Where-Object Path | Select-Object -First 1 -ExpandProperty Path";
  return new Promise(resolve => execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],
    {windowsHide:true,timeout:5000,encoding:'utf8'}, (_error,stdout) => resolve(stdout.trim() || undefined)));
}

async function main(argv = process.argv.slice(2)) {
  const {values} = parseArgs({args:argv, options:{netlist:{type:'string'},eda:{type:'string'},'check-only':{type:'boolean'}}});
  const env = {SILICONFLOW_API_KEY:process.env.SILICONFLOW_API_KEY};
  delete process.env.SILICONFLOW_API_KEY;
  if (!env.SILICONFLOW_API_KEY) throw Error('没有收到硅基流动国内站密钥，请从一键配置命令启动。');
  const cfg = config({provider:'siliconflow',base:'https://api.siliconflow.cn/v1',protocol:'chat'},env);
  const catalog = modelCatalog(cfg, {});
  const choices = values['check-only'] ? await catalog.list() : undefined;
  if (choices && (!choices.defaultModel || !choices.models.length)) throw Error('当前密钥没有可用的对话模型。');
  const core = await loadCore();
  const executable = () => values.eda || runningEditor();
  const viewer = createViewer(await loadDrawing(core, values.netlist), createPageReader(executable, edaCommand));
  if (values['check-only']) { console.log('已读取 '+choices.models.length+' 个可用模型，点读页面已就绪。'); return; }
  const {server, token} = createModelBridge(core,cfg,catalog,viewer.handle);
  const port = await startServer(server);
  const launch = () => openBrowser(viewer.entry(port));
  launch();
  console.log('浏览器已自动配对。选择模型和分析方式，再点「开始」。按回车重新打开，Ctrl+C 结束本次服务。');
  if (process.stdin.isTTY) readline.createInterface({input:process.stdin}).on('line',launch);
  if (port !== 4186) {
    console.log('4186 端口已有服务；本次浏览器使用独立端口。若要给 EDA 换用本次密钥，关闭旧问答服务后重启本命令。');
  } else {
    console.log('在 EDA 首次使用时，导入此扩展并勾选「允许外部交互」：\n'+path.join(root,'build/dist/schematic-reader_v'+manifest.version+'.eext'));
    let busy = false;
    const check = async () => {
      if (busy) return; busy = true;
      try {
        const exe = await executable();
        if (exe && await pairEda(exe, token, choices)) {
          clearInterval(timer);
          console.log('EDA 已自动配对。打开原理图，从「高级 → 见微 · 原理图点读 → 开启点读」进入；已开的点读窗口请重开。');
        }
      } catch { /* The desktop app or extension may start after the browser. */ }
      finally { busy = false; }
    };
    const timer = setInterval(check,15000);timer.unref();void check();
  }
}
if (require.main === module) main().catch(error => { console.error(error.message);process.exitCode=1; });
module.exports = { edaCommand, pairEda, startServer, loadDrawing };
