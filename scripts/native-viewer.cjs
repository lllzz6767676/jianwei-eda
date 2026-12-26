const {buildSync}=require('esbuild');
const {deflateRawSync}=require('node:zlib');
const vm=require('node:vm');
let decoder;
// Five printable characters carry four bytes. Avoid quotes and backslashes
// so the CLI can embed this as a literal without escaping or eval.
const alphabet=Array.from({length:94},(_,i)=>String.fromCharCode(33+i))
  .filter(ch=>!['"', "'", '\\', '<','>','`','$','&','%'].includes(ch)).join('');
function encode85(raw){
  const padded=Buffer.alloc(Math.ceil(raw.length/4)*4);
  raw.copy(padded);
  const chunks=[];
  for(let i=0;i<padded.length;i+=4){
    let n=padded.readUInt32BE(i),s='';
    for(let j=0;j<5;j++){s=alphabet[n%85]+s;n=Math.floor(n/85);}
    chunks.push(s);
  }
  return chunks.join('');
}
// Recode frequent UTF-16 code units in one byte before DEFLATE. The table is
// stored in the same buffer, including both halves of any surrogate pair.
// A third byte is reserved for very large alphabets.
function recode(s){
  const freq=new Map();
  for(let i=0;i<s.length;i++){
    const k=s.charCodeAt(i);
    freq.set(k,(freq.get(k)||0)+1);
  }
  const codes=[...freq.keys()].sort((a,b)=>freq.get(b)-freq.get(a));
  // A small alphabet needs at most 15 two-byte prefixes. Spend the other
  // values on single-byte symbols, reserving 255 for the long escape.
  const split=codes.length<=15*256?240:192;
  const ix=new Map(codes.map((k,i)=>[k,i]));
  const raw=Buffer.alloc(2*codes.length+3*s.length);
  let pos=0;
  for(const k of codes){raw.writeUInt16BE(k,pos);pos+=2;}
  for(let i=0;i<s.length;i++){
    const j=ix.get(s.charCodeAt(i));
    if(j<split)raw[pos++]=j;
    else if(j<(255-split)*256){raw[pos++]=split+(j>>8);raw[pos++]=j&255;}
    else {raw[pos++]=255;raw.writeUInt16BE(j,pos);pos+=2;}
  }
  return {raw:raw.subarray(0,pos),count:codes.length,split};
}
// The EDA CLI has a 1 MiB limit per invocation. This is only the transport
// of the test fixture. The extension still ships plain HTML and JavaScript.
function viewerExpression(viewer){
  if(viewer==null)return 'null';
  const {raw,count,split}=recode(viewer);
  // Keep the exact release viewer and the full reservation for fixture IDs.
  // Zopfli writes standard raw DEFLATE. Run the asynchronous WASM encoder in
  // a child for large inputs only, preserving this synchronous CLI interface.
  const bytes=raw.length<500000?deflateRawSync(raw,{level:9,memLevel:7}):
    require('node:child_process').execFileSync(process.execPath,['-e',
      "require('@gfx/zopfli').deflateAsync(require('node:fs').readFileSync(0),{numiterations:5}).then(x=>process.stdout.write(x))"],
      {cwd:__dirname,input:raw,maxBuffer:raw.length+65536,windowsHide:true});
  decoder??=buildSync({
    // This transport only ever decodes one trusted, complete raw DEFLATE
    // buffer. Avoid shipping a streaming zlib/gzip reader in the CLI command.
    stdin:{resolveDir:__dirname,contents:
      'const inflate=require("tiny-inflate");module.exports=(bytes,n,count,split)=>{'+
      'const raw=inflate(bytes,new Uint8Array(n)),chars=[];let out="",i=0;'+
      'while(chars.length<count)chars.push(String.fromCharCode(raw[i++]*256+raw[i++]));'+
      'while(i<n){const j=raw[i++];out+=chars[j<split?j:((j===255?raw[i++]:j-split)*256+raw[i++])]}return out}'},
    bundle:true,format:'iife',globalName:'JWInflate',platform:'browser',minify:true,write:false
  }).outputFiles[0].text;
  const code='(()=>{'+decoder+'\nconst a="'+alphabet+'",s="'+encode85(bytes)+'",b=new Uint8Array(s.length/5*4),v=new DataView(b.buffer);'+
    'for(let i=0;i<s.length;i+=5){let n=0;for(let j=0;j<5;j++)n=n*85+a.indexOf(s[i+j]);v.setUint32(i/5*4,n)}'+
    'return JWInflate(b.subarray(0,'+bytes.length+'),'+raw.length+','+count+','+split+')})()';
  if(vm.runInNewContext(code,{})!==viewer)throw new Error('EDA 验收用查看器与发布包不一致');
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
