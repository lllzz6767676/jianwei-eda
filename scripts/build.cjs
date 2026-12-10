const esbuild = require('esbuild');
const JSZip = require('jszip');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = require('../extension.json');
const common = { absWorkingDir: root, platform: 'browser', target: 'es2022', bundle: true, format: 'iife' };

async function build() {
  if (!/^[0-9a-f]{32}$/.test(manifest.uuid)) throw new Error('扩展 UUID 必须为 32 位小写十六进制字符串。');
  await mkdir(path.join(root, 'dist'), { recursive: true });
  await Promise.all([
    require('./project-template.cjs').template().then(html => writeFile(path.join(root, 'dist/project-template.html'), html)),
    esbuild.build({ ...common, entryPoints: ['src/index.ts'], outfile: 'dist/index.js', globalName: 'edaEsbuildExportName' }),
    esbuild.build({ ...common, entryPoints: ['src/panel.ts'], outfile: 'dist/panel.js' }),
  ]);

  const entries = new Map([
    ['extension.json', 'extension.json'],
    ['LICENSE', 'LICENSE'],
    ['dist/index.js', 'dist/index.js'],
    ['iframe/index.html', 'iframe/index.html'],
    ['iframe/theme.css', 'iframe/theme.css'],
    ['iframe/panel.css', 'iframe/panel.css'],
    ['iframe/assembly.css', 'iframe/assembly.css'],
    ['iframe/questions.css', 'iframe/questions.css'],
    ['viewer/project.html', 'dist/project-template.html'],
    ['iframe/panel.js', 'dist/panel.js'],
  ]);
  const zip = new JSZip();
  for (const [entry, source] of entries) {
    zip.file(entry, await readFile(path.join(root, source)), { date: new Date('2025-01-01T00:00:00Z'), createFolders: false });
  }
  const outputDir = path.join(root, 'build', 'dist');
  await mkdir(outputDir, { recursive: true });
  const output = path.join(outputDir, `${manifest.name}_v${manifest.version}.eext`);
  const binary = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', streamFiles: true });
  await writeFile(output, binary);
  console.log(`已构建 ${path.relative(root, output)}（${binary.length} 字节）`);
}

build().catch(error => { console.error(error); process.exitCode = 1; });
