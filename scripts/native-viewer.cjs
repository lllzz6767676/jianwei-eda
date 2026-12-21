const {buildSync}=require('esbuild');
const {deflateRawSync}=require('node:zlib');
const vm=require('node:vm');
let decoder;
// The EDA CLI has a 1 MiB limit per invocation. This is only the transport
// of the test fixture. The extension still ships plain HTML and JavaScript.
function viewerExpression(viewer){
  if(viewer==null)return 'null';
  const bytes=deflateRawSync(Buffer.from(viewer,'utf8'),{level:9,memLevel:7}).toString('base64');
  decoder??=buildSync({
    entryPoints:[require.resolve('pako/lib/inflate.js',{paths:[require.resolve('jszip')]})],
    bundle:true,format:'iife',globalName:'JWInflate',platform:'browser',minify:true,write:false
  }).outputFiles[0].text;
  const code='(()=>{'+decoder+'\nconst s=atob("'+bytes+'"),b=new Uint8Array(s.length);'+
    'for(let i=0;i<b.length;i++)b[i]=s.charCodeAt(i);'+
    'return JWInflate.inflateRaw(b,{to:"string"})})()';
  if(vm.runInNewContext(code,{atob})!==viewer)throw new Error('EDA 验收用查看器与发布包不一致');
  return code;
}
// Keep the CLI transport under 1 MiB. Compact only the test driver. Insert the
// original lexical sandbox afterwards so its eda/fetch bindings cannot be renamed.
function compactHarness(source){
  const factory=source.match(/\(function \(eda, fetch\) \{\s*__NATIVE_PACKAGE_ENTRY__\s*return edaEsbuildExportName;\s*\}\)/)?.[0];
  if(!factory)throw Error('请核对验收入口的 EDA 与网络隔离。');
  const body=source.replace(factory,'__JW_FACTORY__');
  const code=require('esbuild').transformSync('(async()=>{'+body+'\n})()',{
    target:'es2022',minify:true,charset:'utf8'
  }).code;
  for(const key of ['__JW_FACTORY__','__NATIVE_FIXTURE__','__NATIVE_PHASE__','__NATIVE_VIEWER__'])
    if(code.split(key).length!==2)throw Error('验收参数未保留 '+key);
  return 'return await '+code.replace('__JW_FACTORY__',()=>factory);
}
module.exports={viewerExpression,compactHarness};
