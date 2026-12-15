// Only inspect local bytes. Never send credentials to a scanner or include matches in errors.
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { createHash } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const JSZip = require('jszip');
const root = resolve(__dirname, '..');
const privateFile = /(?:^|[/\\])(?:\.env(?:\..+)?|local-model\.json|[^/\\]+\.(?:dpapi|pfx|pem|key))$/i;
const credential = /(?<![a-zA-Z0-9])(?:(?:pk|sk|sk-proj|sk-ant-api\d+)-[\w-]{30,}|gh[pousr]_[A-Za-z0-9_]{32,}|github_pat_[\w]{35,}|AIza[\w-]{34,})/g;
// The original cloud-evaluation test deliberately contains a public, nonfunctional sentinel.
// Exempt only the exact fixture in this test. Configured secrets always take precedence.
function suspicious(text, name) {
  for (const [match] of text.matchAll(credential)) {
    if (/(?:^|\/)tests\/cloud-evaluation\.test\.cjs$/.test(name) &&
        createHash('sha256').update(match).digest('hex') === '6c157f08c495fd3cdbab41fef0713dc5e312f9289a62a1371037132b7569441b') continue;
    return true;
  }
  return false;
}

function createScanner(env = process.env) {
  const values = new Set(Object.entries(env)
    .filter(([name, value]) => /(?:_API_KEY|^GITHUB_TOKEN|^GH_TOKEN)$/i.test(name) && value?.trim().length >= 12)
    .map(([, value]) => value.trim()));
  const secrets = [...values].flatMap(key => {
    const buf = Buffer.from(key);
    return [buf, Buffer.from(key, 'utf16le'), Buffer.from(buf.toString('base64').replace(/=+$/, '')), Buffer.from(buf.toString('hex'))];
  });
  function sensitive(bytes, name = '') {
    if (secrets.some(value => bytes.includes(value))) return true;
    const text = bytes.toString('latin1');
    return suspicious(text, name) || ((text.includes('p\x00k\x00-') || text.includes('s\x00k\x00-')) &&
      suspicious(bytes.toString('utf16le'), name));
  }
  let files = 0;
  async function inspect(name, bytes, depth = 0) {
    const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
    if (sensitive(Buffer.from(name)) || sensitive(data, name)) throw Error('发现疑似密钥，已中止打包。匹配内容已隐藏。');
    if (/(?:^|[/\\])问题记录[/\\]仅本机(?:[/\\]|$)/.test(name)) throw Error('检测到仅供本机复核的反馈资料，已中止打包。');
    if (privateFile.test(name)) throw Error('检测到私密配置文件，已中止打包。');
    files++;
    if (data.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4])) || /\.(?:eext|zip)$/i.test(name)) {
      if (depth >= 8) throw Error('嵌套文件过深，无法完成发布检查。');
      let zip;
      try { zip = await JSZip.loadAsync(data, { checkCRC32: true }); }
      catch { throw Error('无法校验压缩包，已中止打包。'); }
      for (const item of Object.values(zip.files)) {
        if (!item.dir) await inspect(item.unsafeOriginalName || item.name, await item.async('nodebuffer'), depth + 1);
      }
    }
  }
  return { inspect, count: () => files };
}

// Inspect the exact commit and its ancestors before generating a bundle. Use one Git process
// and keep at most one uncompressed Git object at a time.
async function checkHistory(rev = 'HEAD', scanner = createScanner()) {
  const git = args => execFileSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: root, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
  const objects = git(['rev-list', '--objects', rev]).toString('utf8').trim().split('\n');
  const ids = objects.map(line => line.split(' ', 1)[0]);
  const child = spawn('git', ['cat-file', '--batch'], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const exited = once(child, 'close');
  child.stdin.on('error', () => {}); // an early close is checked by the stream length and exit code below
  child.stdin.end(ids.join('\n') + '\n');
  let i = 0, header = '', data, offset = 0;
  try {
    for await (const chunk of child.stdout) {
      let at = 0;
      while (at < chunk.length) {
        if (!data) {
          const newline = chunk.indexOf(10, at);
          if (newline < 0) { header += chunk.toString('ascii', at); break; }
          const [oid,, length] = (header + chunk.toString('ascii', at, newline)).split(' ');
          if (oid !== ids[i] || !/^\d+$/.test(length)) throw Error('无法核对 Git 历史对象。');
          header = ''; offset = 0; data = Buffer.allocUnsafe(Number(length)); at = newline + 1;
        }
        const n = chunk.copy(data, offset, at, at + Math.min(data.length - offset, chunk.length - at));
        offset += n; at += n;
        if (offset === data.length && at < chunk.length) {
          if (chunk[at++] !== 10) throw Error('Git 历史数据不完整。');
          try { await scanner.inspect(objects[i].slice(ids[i].length + 1), data); }
          catch (error) { throw Error('Git 对象 ' + ids[i].slice(0, 12) + ' · ' + error.message); }
          i++; data = undefined;
        }
      }
    }
    if ((await exited)[0] !== 0 || i !== ids.length || data || header) throw Error('Git 历史检查未完成。');
    return i;
  } finally { if (child.exitCode === null) child.kill(); }
}
module.exports = { createScanner, checkHistory };
if (require.main === module) (async () => {
  const scanner = createScanner();
  const n = await checkHistory('HEAD', scanner);
  for (const name of process.argv.slice(2)) await scanner.inspect(name, await readFile(name));
  console.log('发布前检查通过 · Git 对象 ' + n + ' · 含压缩包内共检查 ' + scanner.count() + ' 项。');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
