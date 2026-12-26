const esbuild = require('esbuild');
const JSZip = require('jszip');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = require('../extension.json');
const common = { absWorkingDir: root, platform: 'browser', target: 'es2022', bundle: true, format: 'iife' };

async function nativeFrame() {
  const [reader,controls,board,css,base,proof] = await Promise.all(
    ['iframe/index.html','iframe/workspace.html','pcb/index.html','pcb/panel.css','iframe/pins.css','iframe/proof.css'].map(f=>readFile(path.join(root,f),'utf8')));
  const pins=base+'\n'+proof;
  const panel = board.match(/<main id="inspector">[\s\S]*?<\/main>/)?.[0];
  if(!panel||!reader.includes('<!--WORKSPACE-->'))throw Error('缺少图板点读面板。');
  const header = controls.replace('/*BOARD_STYLE*/',()=>css.replace(':root',':host')+'\n'+pins)
    .replace('<!--BOARD_PANEL-->',()=>panel+'<span id="sample" hidden></span>');
  return reader.replace('<!--WORKSPACE-->',()=>header)
    .replace('<link rel="stylesheet" href="/iframe/pins.css">',()=>'<style>'+pins+'</style>');
}

async function build() {
  if (!/^[0-9a-f]{32}$/.test(manifest.uuid)) throw new Error('扩展 UUID 必须为 32 位小写十六进制字符串。');
  await mkdir(path.join(root, 'dist'), { recursive: true });
  const worker=await esbuild.build({...common,entryPoints:['src/sheet-worker.js'],define:{'import.meta.url':'location.href'},
    minify:true,write:false,charset:'utf8',legalComments:'inline'});
  await Promise.all([
    require('./project-template.cjs').template().then(html => writeFile(path.join(root, 'dist/project-template.html'), html)),
    esbuild.build({ ...common, minify: true, charset: 'utf8', entryPoints: ['src/index.ts'], outfile: 'dist/index.js', globalName: 'edaEsbuildExportName' }),
    esbuild.build({ ...common, entryPoints: ['src/panel.ts'], outfile: 'dist/panel.js' }),
    esbuild.build({ ...common, minify:true, charset:'utf8', entryPoints:['src/native-panel.ts'], outfile:'dist/native-panel.js',
      define:{__SHEET_WORKER__:JSON.stringify(worker.outputFiles[0].text)} }),
    nativeFrame().then(html=>writeFile(path.join(root,'dist/native-panel.html'),html)),
  ]);

  // Native acceptance invokes the exact shipped entry and the compressed
  // viewer together. Reserve space for the session and page identifiers.
  const [entry, viewer, harness] = await Promise.all(['dist/index.js', 'dist/project-template.html',
    'scripts/check-native-release-entry.js'].map(file=>readFile(path.join(root,file),'utf8')));
  const {viewerExpression,compactHarness}=require('./native-viewer.cjs');
  const size = Buffer.byteLength(entry)+Buffer.byteLength(viewerExpression(viewer))+Buffer.byteLength(compactHarness(harness));
  if (size + 16384 > 1048576) throw new Error('EDA CLI 组合验收脚本超过体积预算，需缩小扩展入口或查看器。');
  console.log('EDA CLI 验收代码估算 '+size+' 字节，已另预留 16 KiB。');
  const entries = new Map([
    ['extension.json', 'extension.json'],
    ['LICENSE', 'LICENSE'],
    ['THIRD-PARTY-NOTICES.txt', 'THIRD-PARTY-NOTICES.txt'],
    ['dist/index.js', 'dist/index.js'],
    ['iframe/index.html', 'dist/native-panel.html'],
    ['iframe/theme.css', 'iframe/theme.css'],
    ['iframe/panel.css', 'iframe/panel.css'],
    ['iframe/assembly.css', 'iframe/assembly.css'],
    ['iframe/questions.css', 'iframe/questions.css'],
    ['viewer/project.html', 'dist/project-template.html'],
    ['iframe/panel.js', 'dist/native-panel.js'],
  ]);
  const zip = new JSZip();
  for (const [entry, source] of entries) {
    zip.file(entry, await readFile(path.join(root, source)), { date: new Date('2025-01-01T00:00:00Z'), createFolders: false });
  }
  const outputDir = path.join(root, 'build', 'dist');
  await mkdir(outputDir, { recursive: true });
  // Keep the viewer bundled with the Windows kit in sync with this extension.
  require('node:child_process').execFileSync(process.execPath, [
    'scripts/export-project.cjs', '--netlist', 'examples/assembly-options.netlist.json',
    '--svg', 'examples/assembly-options.svg', '--title', '装配取舍示例',
    '--catalog', 'examples/catalog-snapshot.json',
    '--out', path.join(outputDir, 'v' + manifest.version, 'jianwei-assembly-demo.html'),
  ], { cwd: root, windowsHide: true, stdio: 'inherit' });
  require('node:child_process').execFileSync(process.execPath, [
    'scripts/export-project.cjs', '--netlist', 'examples/learn.netlist.json', '--svg', 'examples/learn.svg',
    '--title', '跟着接线读懂一块板 · 教学简图',
    '--out', path.join(outputDir, 'v' + manifest.version, 'jianwei-learn.html')
  ], {cwd:root,windowsHide:true,stdio:'inherit'});
  const output = path.join(outputDir, `${manifest.name}_v${manifest.version}.eext`);
  await require('./build-board-demo.cjs').build();
  const binary = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', streamFiles: true });
  await require('./release-safety.cjs').createScanner().inspect(output, binary);
  await writeFile(output, binary);
  console.log(`已构建 ${path.relative(root, output)}（${binary.length} 字节）`);
}

build().catch(error => { console.error(error); process.exitCode = 1; });
