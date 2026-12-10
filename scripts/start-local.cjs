const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const root = path.resolve(__dirname, '..');
const model = process.argv[2] || process.env.READER_MODEL || 'qwen2.5:7b';
const api = 'http://127.0.0.1:11434';

async function installed() {
  try {
    const r = await fetch(api + '/api/tags', { signal: AbortSignal.timeout(1500) });
    if (r.ok) return (await r.json()).models.map(item => item.name);
  } catch { /* A portable installation may need starting. */ }
}

function run(cmd, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, options);
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(signal === 'SIGINT' ? 0 : code ?? 1));
  });
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('请安装 Node.js 22 或更高版本。');
  const localPath = path.join(root, 'build', 'local-model.json');
  const local = fs.existsSync(localPath) ? JSON.parse(fs.readFileSync(localPath, 'utf8').replace(/^\uFEFF/, '')) : {};
  const standard = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe');
  const exe = process.env.READER_OLLAMA_EXE || local.executable || (standard && fs.existsSync(standard) ? standard : 'ollama');
  const env = { ...process.env, OLLAMA_HOST: '127.0.0.1:11434' };
  if (local.models && !env.OLLAMA_MODELS) env.OLLAMA_MODELS = local.models;
  let owned;
  try {
    let names = await installed();
    if (!names) {
      console.log('正在启动本机 Ollama…');
      owned = spawn(exe, ['serve'], { env, cwd: root, stdio: 'ignore', windowsHide: true });
      let failure;
      owned.on('error', e => { failure = e; });
      for (let i = 0; i < 30 && !names; i++) {
        await delay(500);
        names = await installed();
        if (!names && (failure || owned.exitCode !== null)) throw new Error('无法启动 Ollama。请安装 Ollama，或设置 READER_OLLAMA_EXE 指向可执行文件。');
      }
      if (!names) throw new Error('本机 Ollama 没有在 11434 端口就绪。');
    }
    if (!names.includes(model) && !names.includes(model + ':latest')) {
      console.log('首次使用，正在下载 ' + model);
      if (await run(exe, ['pull', model], { env, cwd: root, stdio: 'inherit', windowsHide: true })) throw new Error('未能下载模型。');
    }
    const args = [path.join(root, 'scripts', 'model.cjs'), 'serve', '--provider', 'ollama', '--base', api, '--protocol', 'ollama', '--model', model];
    process.exitCode = await run(process.execPath, args, { env, cwd: root, stdio: 'inherit', windowsHide: true });
  } finally { if (owned && owned.exitCode === null) owned.kill(); }
}

main().catch(e => { console.error(e.message); process.exitCode = 1; });
