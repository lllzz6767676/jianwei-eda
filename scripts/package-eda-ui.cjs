'use strict';
// Assemble the two tested panels and self-contained example pages from local build outputs.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const JSZip = require('jszip');
const {createScanner} = require('./release-safety.cjs');
const sch = require('../extension.json'), pcb = require('../pcb/extension.json');
const root = path.resolve(__dirname,'..');
const dist = 'build/dist/v'+sch.version;
const shots = 'build/host/jw'+sch.version.replaceAll('.','')+'/browser';
const output = 'output/见微-v'+sch.version;
const read = name => fs.readFileSync(path.join(root,name));
const sha = b => createHash('sha256').update(b).digest('hex');
const normalize = b => b.toString().replaceAll('\r\n','\n').trim();
const packageName = ext => ext.name+'_v'+ext.version+'.eext';
const files = new Map();

async function addExtension(ext,folder) {
  const name = packageName(ext), file = folder+'/'+name, bytes = read(file);
  const archive = await JSZip.loadAsync(bytes,{checkCRC32:true});
  const manifest = JSON.parse(await archive.file('extension.json').async('string'));
  assert.equal(manifest.uuid,ext.uuid);
  assert.equal(manifest.version,ext.version);
  assert(normalize(read('competition/checksums.txt')).split('\n').includes(sha(bytes)+'  '+file),file);
  if (ext === sch) {
    for (const css of ['theme','panel','questions','assembly']) {
      const source = 'iframe/'+css+'.css';
      assert.equal(normalize(await archive.file(source).async('string')),normalize(read(source)),source);
    }
    const viewer = normalize(await archive.file('viewer/project.html').async('string'));
    for (const file of ['iframe/theme.css','project/project.css']) assert(viewer.includes(normalize(read(file))),file);
  } else {
    assert(normalize(await archive.file('iframe/index.html').async('string')).includes(normalize(read('pcb/panel.css'))));
  }
  files.set(name,bytes);
}

async function main() {
  await addExtension(sch,'build/dist');
  await addExtension(pcb,'pcb/dist');
  for (const name of ['jianwei-stages.html','jianwei-review-lab.html']) {
    const page = read(dist+'/'+name);
    assert(normalize(page).includes(normalize(read('iframe/theme.css'))),name);
    files.set(name,page);
  }
  const board = read('pcb/dist/jianwei-pcb-demo.html');
  assert(normalize(board).includes(normalize(read('pcb/panel.css'))));
  files.set('jianwei-pcb-demo.html',board);
  files.set('原理图面板.png',read(shots+'/native.png'));
  files.set('开始点读.png',read(shots+'/welcome.png'));
  files.set('整图导读.png',read(shots+'/search320.png'));
  files.set('PCB面板.png',read('pcb/build/panel-v'+pcb.version+'.png'));
  files.set('LICENSE',read('LICENSE'));
  files.set('THIRD-PARTY-NOTICES.txt',read('THIRD-PARTY-NOTICES.txt'));
  files.set('先读我.txt',Buffer.from([
    '见微  |  原理图 v'+sch.version+'  ·  PCB v'+pcb.version,
    '',
    '先体验',
    '解压后用 Edge 或 Chrome 打开 jianwei-stages.html，点「仅离线点读」。',
    '选第 3 页的 R2，点「加倍」，观察同样的输入信号怎样改变输出。点「原值」复位。',
    '图板复核请打开 jianwei-review-lab.html，PCB 点读请打开 jianwei-pcb-demo.html。',
    '这些示例可以断网使用。截图来自安装包面板在浏览器中加载示例数据后的画面。',
    '',
    '安装到嘉立创 EDA 专业版',
    '打开「高级 → 扩展管理器 → 导入」，选择 '+packageName(sch)+'，在「已安装」里确认启用。',
    '进入原理图，点「高级 → 见微 · 原理图点读 → 开启点读」。',
    '需要在 PCB 编辑器里点读时，再单独导入 '+packageName(pcb)+'。',
    '如果旧面板仍然开着，请关闭后重新开启。无需解压 .eext 文件。',
    '',
    'Arduino UNO Rev3 局部功能图依据 Arduino 发布的原始电路重绘，沿用 CC BY-SA 4.0 许可。',
    '原图与许可链接见练习页中的「硬件来源与许可」。',
    ''
  ].join('\r\n')));
  files.set('SHA256SUMS.txt',Buffer.from([...files].map(([n,b])=>sha(b)+'  '+n+'\n').join('')));
  const zip = new JSZip();
  for (const [name,bytes] of files) zip.file(name,bytes,{date:new Date('2025-01-01T00:00:00Z')});
  const bytes = await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  const archive = await JSZip.loadAsync(bytes,{checkCRC32:true});
  for (const [name,b] of files) assert((await archive.file(name).async('nodebuffer')).equals(b),name);
  const scanner = createScanner();
  await scanner.inspect('jianwei-eda-ui.zip',bytes);
  const folder = path.join(root,output);
  fs.mkdirSync(folder,{recursive:true});
  for (const [name,b] of files) fs.writeFileSync(path.join(folder,name),b);
  fs.writeFileSync(path.join(root,dist,'jianwei-eda-ui.zip'),bytes);
  fs.writeFileSync(folder+'-嘉立创蓝.zip',bytes);
  console.log(output,files.size+' files',bytes.length+' bytes',sha(bytes));
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
