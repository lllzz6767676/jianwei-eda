// Attach listing assets to the desktop build. Preserve its executable bytes,
// settings namespace and version, and leave the tested desktop archive intact.
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const {createScanner} = require('./release-safety.cjs');

const root = path.resolve(__dirname, '..');
const manifest = require('../extension.json');
const homepage = 'https://github.com/lllzz6767676/jianwei-eda';
const archive = manifest.name + '_v' + manifest.version + '.eext';
const out = path.join(root, 'build/dist/marketplace', archive);
const sha = data => createHash('sha256').update(data).digest('hex');
const text = async file => (await fs.readFile(path.join(root, 'marketplace', file), 'utf8')).replace(/\r\n/g, '\n');
const opts = {date:new Date('2025-01-01T00:00:00Z'), createFolders:false};

// The store renders README.md from the EEXT. Keep its screenshots local to the
// package and never copy the entire image directory (it can contain drafts).
function screenshotFiles(readme) {
  const images = [];
  const body = readme.replace(/^\x60\x60\x60[^\n]*\n[\s\S]*?^\x60\x60\x60[ \t]*$/gm, '').replace(/<!--[\s\S]*?-->/g, '');
  for (const line of body.split('\n')) {
    if (!line.trimStart().startsWith('![')) continue;
    const match = /^!\[[^\]\n]+\]\((?:\.\/)?(images\/[a-z0-9][a-z0-9_-]*\.(?:png|gif))\)\s*$/.exec(line);
    assert(match, '演示图应使用单独一行的 Markdown 和包内相对路径 ' + line.slice(0, 48));
    images.push(match[1]);
  }
  assert(images.some(name => name !== 'images/logo.png'), '广场 README 缺少功能演示图或 GIF');
  return [...new Set(images)].filter(name => name !== 'images/logo.png');
}

async function loadScreenshots(readme) {
  const screenshots = new Map();
  for (const name of screenshotFiles(readme)) {
    const file = path.join(root, 'marketplace', name);
    assert((await fs.lstat(file)).isFile(), '演示图须为普通文件 ' + name);
    const data = await fs.readFile(file);
    if (name.endsWith('.png')) {
      assert(data.length >= 45 && data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
        && data.toString('ascii', 12, 16) === 'IHDR' && data.readUInt32BE(16) && data.readUInt32BE(20)
        && data.subarray(-12).toString('hex') === '0000000049454e44ae426082', '演示图 PNG 文件损坏 ' + name);
    } else {
      assert(data.length >= 14 && /^GIF8[79]a$/.test(data.toString('ascii', 0, 6))
        && data.readUInt16LE(6) && data.readUInt16LE(8) && data.at(-1) === 0x3b, '演示 GIF 文件损坏 ' + name);
    }
    screenshots.set(name, data);
  }
  return screenshots;
}

async function main() {
  const desktop = await fs.readFile(path.join(root, 'build/dist', archive));
  const original = await JSZip.loadAsync(desktop, {checkCRC32:true});
  const published = new JSZip();
  assert.deepEqual(JSON.parse(await original.file('extension.json').async('string')), manifest);
  assert.match(manifest.name, /^[a-z0-9-]{5,30}$/);
  assert.match(manifest.uuid, /^[a-z0-9]{32}$/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  const publicInfo = {
    ...manifest,
    description:manifest.description,
    homepage, bugs:homepage + '/issues',
    repository:{type:'github', url:homepage},
    images:{...manifest.images, logo:'./images/logo.png'},
  };
  for (const key of ['displayName','description','license','categories','entry']) assert.ok(publicInfo[key], key);
  const entry = publicInfo.entry.replace(/^\.\//,'').replace(/\.js$/,'') + '.js';
  assert(original.file(entry), entry);
  const logo = await fs.readFile(path.join(root, 'marketplace/images/logo.png'));
  assert.equal(logo.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
  assert(logo.length <= 5 * 1024 * 1024 && logo.readUInt32BE(16) === logo.readUInt32BE(20));
  const readme = await text('README.md'), changelog = await text('CHANGELOG.md');
  assert(readme.includes(manifest.headerMenus.sch[0].title));
  assert(changelog.includes('## ' + manifest.version + '\n'));
  const screenshots = await loadScreenshots(readme);
  published.file('extension.json', JSON.stringify(publicInfo,null,2) + '\n',opts);
  published.file('images/logo.png',logo,opts);
  for (const [name, data] of screenshots) published.file(name, data, opts);
  published.file('README.md',readme,opts);
  published.file('CHANGELOG.md',changelog,opts);
  const runtime = ['LICENSE','THIRD-PARTY-NOTICES.txt','dist/index.js','iframe/index.html',
    'iframe/theme.css','iframe/panel.css','iframe/assembly.css','iframe/questions.css',
    'iframe/panel.js','viewer/project.html'];
  assert.deepEqual(Object.keys(original.files).sort(), ['extension.json',...runtime].sort());
  for (const file of runtime) published.file(file,await original.file(file).async('nodebuffer'),opts);
  const bytes = await published.generateAsync({type:'nodebuffer', compression:'DEFLATE', compressionOptions:{level:9}});
  await createScanner().inspect(archive,bytes);
  const verified = await JSZip.loadAsync(bytes,{checkCRC32:true});
  const packedReadme = await verified.file('README.md').async('string');
  assert.equal(packedReadme, readme);
  for (const name of screenshotFiles(packedReadme)) {
    const image = verified.file(name);
    assert(image && (await image.async('nodebuffer')).equals(screenshots.get(name)), '缺失或不一致的演示图 ' + name);
  }
  for (const name of runtime) {
    assert((await verified.file(name).async('nodebuffer')).equals(await original.file(name).async('nodebuffer')), name);
  }
  for (const file of Object.values(verified.files)) {
    if (/\.(png|gif)$/.test(file.name)) continue;
    const body = await file.async('string');
    assert(!/(?:[A-Z]:[\\/](?:Users|Documents and Settings)[\\/]|立创比赛作品|(?<!\d)1[3-9]\d{9}(?!\d))/i.test(body), '检查潜在私人信息 '+file.name);
  }
  await fs.mkdir(path.dirname(out),{recursive:true});
  await fs.writeFile(out, bytes);
  console.log(path.relative(root,out),bytes.length,sha(bytes));
  console.log('已核对 README 演示图', screenshots.size, '张');
  console.log('保留原扩展 UUID 和全部程序文件。原包 SHA-256',sha(desktop));
}

main().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1;});
