// Run the original frozen v2.5.2 checkers against their original sources.
// The v2.6.0 checks run separately on the current worktree.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const JSZip=require('jszip'),{createHash}=require('node:crypto');
async function main(){
  const group=process.argv[2];
  assert(['order','transfer'].includes(group));
  const archive=fs.readFileSync('examples/validation-260/v252-src.zip');
  const hash=createHash('sha256').update(archive).digest('hex');
  assert(fs.readFileSync('examples/validation-260/inputs.sha256','utf8').split(/\r?\n/).includes(hash+'  v252-src.zip'));
  const zip=await JSZip.loadAsync(archive,{checkCRC32:true});
  const work=path.resolve('build/host/qa-260');
  fs.mkdirSync(work,{recursive:true});
  const root=fs.mkdtempSync(path.join(work,'replay-252-'));
  function target(p){
    const out=path.resolve(root,p);
    assert(out.startsWith(root+path.sep));
    fs.mkdirSync(path.dirname(out),{recursive:true});
    return out;
  }
  const copy=p=>fs.copyFileSync(p,target(p));
  try {
    for(const name of Object.keys(zip.files)){
      assert(/^src\/[\w-]+\.ts$/.test(name));
      fs.writeFileSync(target(name),await zip.file(name).async('nodebuffer'));
    }
    for (const file of ['check-order-summary.cjs','check-order.py','check-order.cjs','check-transfer.cjs',
        'check-transfer-wiring.cjs','evaluate-history.cjs','transfer-inputs.py','field-boards.py'])copy('scripts/'+file);
    for (const dir of ['validation-order','validation-transfer']) {
      for (const file of fs.readdirSync('examples/'+dir))copy('examples/'+dir+'/'+file);
    }
    if (fs.existsSync('项目开发历史.bundle'))copy('项目开发历史.bundle');
    for (const file of fs.readdirSync('competition').filter(f=>/^(order-|transfer-).*\.json$/.test(f)))copy('competition/'+file);
    for(const s of require('../examples/validation-'+group+'/manifest.json').cases){
      const cache='build/host/'+(group==='order'?'qa-order/inputs/':'qa-252/');
      const raw=cache+s.sha256+'.sch',file=(s.batch==='known'?'build/host/qa-v250/complex/':cache)+s.repo+'.zip';
      if (fs.existsSync(raw))copy(raw);
      else if (fs.existsSync(file))copy(file);
    }
    const run=(cmd,...args)=>execFileSync(process.execPath,['scripts/'+cmd,...args],{cwd:root,stdio:'inherit',windowsHide:true});
    console.log('v2.5.2 源码快照复现',hash.slice(0,12));
    run(group==='order'?'check-order-summary.cjs':'check-transfer.cjs',...process.argv.slice(3));
    if(group==='transfer')run('check-transfer-wiring.cjs');
    if(process.argv.includes('--download'))for(const s of require('../examples/validation-'+group+'/manifest.json').cases) {
      const raw='build/host/'+(group==='order'?'qa-order/inputs/':'qa-252/')+s.sha256+'.sch';
      if(fs.existsSync(raw)||!fs.existsSync(target(raw)))continue;
      const bytes=fs.readFileSync(target(raw));
      assert.equal(createHash('sha256').update(bytes).digest('hex'),s.sha256);
      fs.mkdirSync(path.dirname(raw),{recursive:true});
      fs.writeFileSync(raw,bytes,{flag:'wx'});
    }
  } finally {
    assert(path.dirname(root)===work && /^replay-252-[A-Za-z0-9]+$/.test(path.basename(root)));
    fs.rmSync(root,{recursive:true,force:true,maxRetries:2});
  }
}
main().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1;});
