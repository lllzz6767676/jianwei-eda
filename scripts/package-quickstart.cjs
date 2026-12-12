const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');
const JSZip = require('jszip');
const root = path.resolve(__dirname,'..');

async function main() {
  const installer = await fs.readFile(path.join(root, 'windows/setup.ps1'), 'utf8');
  const version = installer.match(/^\$kitId = '(\d+\.\d+\.\d+)'/m)?.[1];
  if (!version) throw Error('启动器缺少工具包版本');
  const files = ['package.json','package-lock.json','extension.json','LICENSE',
    'model/providers.cjs','model/bridge.cjs','model/handbooks.cjs','model/cases.json','model/cloud-models.json',
    'scripts/model.cjs','scripts/quickstart.cjs','scripts/quickstart-viewer.cjs','scripts/quickstart-pages.cjs','scripts/quickstart.html',
    'build/dist/v1.8.7/jianwei-assembly-demo.html','build/dist/schematic-reader_v1.8.7.eext'];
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
  const file = path.join(root,'build/dist/jianwei-windows-kit-'+version+'.zip');
  await fs.mkdir(path.dirname(file),{recursive:true}); await fs.writeFile(file,bytes);
  console.log(path.basename(file),bytes.length,createHash('sha256').update(bytes).digest('hex'));
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
