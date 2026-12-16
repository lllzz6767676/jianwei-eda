const {buildSync}=require('esbuild');
const {deflateRawSync}=require('node:zlib');
const vm=require('node:vm');
let decoder;
// The EDA CLI has a 1 MiB limit per invocation. This is only the transport
// of the test fixture. The extension still ships plain HTML and JavaScript.
function viewerExpression(viewer){
  if(viewer==null)return 'null';
  const bytes=deflateRawSync(Buffer.from(viewer,'utf8'),{level:9}).toString('hex');
  decoder??=buildSync({
    entryPoints:[require.resolve('pako/lib/inflate.js',{paths:[require.resolve('jszip')]})],
    bundle:true,format:'iife',globalName:'JWInflate',platform:'browser',minify:true,write:false
  }).outputFiles[0].text;
  const code='(()=>{'+decoder+'\nconst s="'+bytes+'",b=new Uint8Array(s.length/2);'+
    'for(let i=0;i<b.length;i++)b[i]=parseInt(s.slice(2*i,2*i+2),16);'+
    'return JWInflate.inflateRaw(b,{to:"string"})})()';
  if(vm.runInNewContext(code,{})!==viewer)throw new Error('EDA 验收用查看器与发布包不一致');
  return code;
}
module.exports={viewerExpression};
