'use strict';
// Only assemble the exact build and demonstration files covered by the checks.
// Other releases and the original public projects are not modified.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const JSZip=require('jszip'),{createHash}=require('node:crypto');
const {version}=require('../extension.json');
const {createScanner}=require('./release-safety.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const dir='build/dist/v'+version,notes='competition/stages-v'+version,ext='schematic-reader_v'+version+'.eext';
const proof=JSON.parse(fs.readFileSync(notes+'/checks.json','utf8'));
async function main(){
  const files=new Map();
  const add=(name,source)=>files.set(name,fs.readFileSync(source));
  add('先读我.txt',notes+'/start.txt');
  add(ext,'build/dist/'+ext);
  add('jianwei-pcb_v0.5.0.eext','pcb/dist/jianwei-pcb_v0.5.0.eext');
  for(const n of ['jianwei-stages.html','jianwei-stages.mp4','jianwei-stages.srt','jianwei-review-lab.html','jianwei-uno-demo.html','jianwei-field-demo.html','jianwei-verification.html'])
    add(n,dir+'/'+n);
  add('演示文案.md',notes+'/demo.md');
  add('checks.json',notes+'/checks.json');
  add('LICENSE','LICENSE');
  for(const round of ['2.13.0-first','2.13.1-first','2.13.2-first','2.13.0-retested-v2.13.1','2.13.1-retested-v2.13.2']){
    const file='blind-v'+round+'.json';
    add('records/'+file,'competition/'+file);
  }
  add('records/legacy.json',notes+'/legacy.json');
  for(const id of ['213','2131','2132']){
    for(const n of ['method.md','boards.json','draw.json','questions.json','labels.json','frozen.sha256','protocol.sha256','first.sha256'])
      add('records/'+id+'/'+n,'examples/validation-'+id+'/'+n);
  }
  const report=fs.readFileSync('competition/v'+version+'.md','utf8').replaceAll('\r\n','\n');
  const section=report.slice(report.indexOf('## 先让'),report.indexOf('## 复跑方法')).replace('stages-v'+version+'/demo.md','演示文案.md')
    .replace('stages-v'+version+'/legacy.json','records/legacy.json').replaceAll('](blind-v','](records/blind-v');
  assert(section.includes('## 验证结果'));
  files.set('验证说明.md',Buffer.from('# 见微 '+version+'　电路点读与改动复核\n\n[实机输出与校验值](checks.json)\n\n'+section));
  for(const [file,id] of Object.entries(proof.files))assert.equal(sha(files.get(file)),id,file);
  const app=await JSZip.loadAsync(files.get(ext),{checkCRC32:true});
  const info=JSON.parse(await app.file('extension.json').async('string'));
  assert.equal(info.version,version);
  assert.equal(sha(await app.file(info.entry.replace(/^\.\//,'')+'.js').async('nodebuffer')),proof.host.entrySha256);
  const sum=[...files].map(([n,b])=>sha(b)+'  '+n).join('\n')+'\n';
  files.set('SHA256SUMS.txt',Buffer.from(sum));
  const z=new JSZip();
  for(const [n,b] of files)z.file(n,b,{date:new Date(proof.date+'T00:00:00Z'),compression:/\.(mp4|eext)$/.test(n)?'STORE':'DEFLATE'});
  const bytes=await z.generateAsync({type:'nodebuffer',compressionOptions:{level:6}});
  const scanner=createScanner();
  await scanner.inspect('jianwei-stages-kit.zip',bytes);
  const check=await JSZip.loadAsync(bytes,{checkCRC32:true});
  for(const [name,buf] of files)assert(buf.equals(await check.file(name).async('nodebuffer')));
  const folder=path.resolve('output','见微-v'+version);
  fs.mkdirSync(folder,{recursive:true});
  for(const [name,b] of files){
    const dest=path.join(folder,name);
    fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,b);
  }
  fs.writeFileSync(dir+'/jianwei-stages-kit.zip',bytes);
  fs.writeFileSync('output/见微-v'+version+'-体验包.zip',bytes);
  console.log('zip',files.size,'entries, scan',scanner.count(),'files, bytes',bytes.length,'sha256',sha(bytes));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
