const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const JSZip = require('jszip');
const manifest = require('../extension.json');
const root = path.resolve(__dirname,'..');

async function main() {
  const installer = await fs.readFile(path.join(root, 'windows/setup.ps1'), 'utf8');
  const version = installer.match(/^\$kitId = '(\d+\.\d+\.\d+)'/m)?.[1];
  if (!version) throw Error('启动器缺少工具包版本');
  const files = ['package.json','package-lock.json','extension.json','LICENSE','THIRD-PARTY-NOTICES.txt','model/response.cjs',
    'model/providers.cjs','model/deepseek.cjs','model/deepseek-http.cjs','model/analysis-run.cjs','model/board-focus.cjs','model/reading-style.cjs','model/local-reading.cjs','model/available.cjs','model/bridge.cjs','model/handbooks.cjs','model/cases.json','model/cloud-models.json','model/current-models.cjs','model/siliconflow.json',
    'scripts/model.cjs','scripts/quickstart.cjs','scripts/quickstart-viewer.cjs','scripts/quickstart-pages.cjs','scripts/quickstart.html',
    'build/dist/v'+manifest.version+'/jianwei-assembly-demo.html','build/dist/schematic-reader_v'+manifest.version+'.eext'];
  // Follow only the three entry points actually used by the installed kit.
  const {metafile} = await require('esbuild').build({absWorkingDir:root,
    entryPoints:['src/model-core.ts','src/capture-active-page.ts','src/quickstart-ui.ts'],
    outdir:'out', bundle:true, platform:'node', format:'esm', write:false, metafile:true});
  const zip = new JSZip(), date = new Date('2025-01-01T00:00:00Z');
  for (const name of [...new Set([...files,...Object.keys(metafile.inputs)])].sort()) {
    if (path.isAbsolute(name) || name.split('/').includes('..')) throw Error('无效的运行文件路径');
    const bytes = await fs.readFile(path.join(root,name));
    zip.file(name, name.endsWith('.eext') ? bytes : bytes.toString('utf8').replace(/\r\n/g,'\n'), {date,createFolders:false});
  }
  const bytes = await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  const hash = createHash('sha256').update(bytes).digest('hex');
  const pinned = installer.match(/^\$kitHash = '([a-f0-9]{64})'/im)?.[1]?.toLowerCase();
  // Do not overwrite a published, hash-pinned installer payload with a development build.
  const suffix = hash === pinned ? version : 'local-'+manifest.version;
  const file = path.join(root,'build/dist/jianwei-windows-kit-'+suffix+'.zip');
  await require('./release-safety.cjs').createScanner().inspect(file,bytes);
  await fs.mkdir(path.dirname(file),{recursive:true}); await fs.writeFile(file,bytes);
  console.log(path.basename(file),bytes.length,hash);
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
