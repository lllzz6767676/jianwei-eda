const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const esbuild=require('esbuild');
const JSZip=require('jszip');
const manifest=require('./extension.json');
const root=__dirname,out=path.join(root,'dist');
const read=f=>fs.readFile(path.join(root,f),'utf8');
const name=manifest.name+'_v'+manifest.version;
async function bundle(file,entry=false){
  const result=await esbuild.build({absWorkingDir:root,entryPoints:[file],bundle:true,write:false,
    platform:'browser',target:'es2022',format:'iife',globalName:entry?'edaEsbuildExportName':undefined,
    charset:'utf8',minify:true});
  return result.outputFiles[0].text;
}
async function build(){
  if(manifest.version!==require('./package.json').version||!/^[a-f0-9]{32}$/.test(manifest.uuid))throw Error('扩展版本或 UUID 不匹配');
  await fs.mkdir(out,{recursive:true});
  const [host,panel,html,style,license,sampleLicense]=await Promise.all([bundle('src/host.ts',true),bundle('src/panel.ts'),
    read('index.html'),read('panel.css'),read('LICENSE'),read('examples/LICENSE')]);
  // EDA 4.1 won't resolve relative style/script links inside a packaged iframe.
  // Native and demo use the same standalone document, with data only in the demo.
  const frame=html.replace('<link rel="stylesheet" href="panel.css">',()=>'<style>'+style+'</style>')
    .replace('<script src="panel.js"></script>',()=>'<script>'+panel.replace(/<\/script/ig,'<\\/script')+'</script>');
  if(!frame.includes('<style>')||!frame.includes('<script>'))throw Error('面板资源装配失败');
  const zip=new JSZip();
  for(const [file,data] of Object.entries({'extension.json':await read('extension.json'),'dist/index.js':host,
    'iframe/index.html':frame,'LICENSE':license})){
    zip.file(file,data,{date:new Date(2026,0,1),createFolders:false});
  }
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  const data=JSON.stringify({wired:require('./examples/stm32.json'),blank:require('./blank.cjs')}).replace(/</g,'\\u003c');
  const workspace=await read('offline.html');
  const demo=frame.replace('class="native"','class="offline"').replace('<!--BOARD-->',()=>workspace)
    .replace('id="sample"></script>',()=>'id="sample">'+data+'</script>')
    .replace('</body>',()=>'<!--\nBoard sample adapted from Kurisu-g/STM32F103-Minimal-System-PCB- a70700ad\n'+sampleLicense+'\n'+license+'\n-->\n</body>');
  if(demo.includes('src="panel.js"')||!demo.includes('kurisu-stm32'))throw Error('离线示例装配失败');
  const files={[name+'.eext']:bytes,'jianwei-pcb-demo.html':demo};
  let checksums='';
  for(const [file,content] of Object.entries(files)){
    await fs.writeFile(path.join(out,file),content);
    checksums+=crypto.createHash('sha256').update(content).digest('hex')+'  '+file+'\n';
  }
  await fs.writeFile(path.join(out,'SHA256SUMS.txt'),checksums);
  console.log(checksums);
}
build().catch(e=>{console.error(e);process.exitCode=1;});
