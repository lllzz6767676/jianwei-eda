'use strict';
// Original v2.6 checks hash their code and the whole card including text. Use
// the exact previous TypeScript release in a temporary directory. All shared
// folders are accessed read-only by the historical checks.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),JSZip=require('jszip');
const {read,hash}=require('./round-270.cjs');
async function main(){
  const file='examples/validation-270/v260-src.zip',bytes=fs.readFileSync(file);
  assert(read('examples/validation-270/inputs.sha256').split('\n').includes(hash(bytes)+'  '+file));
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
  const base=path.resolve('build/host/qa-270');
  fs.mkdirSync(base,{recursive:true});
  const work=fs.mkdtempSync(path.join(base,'archived260-')),temp=path.join(work,'src');
  assert.equal(path.dirname(work),base);
  const links=[];
  try{
    fs.mkdirSync(temp);
    for(const [name,f] of Object.entries(zip.files)){
      assert(/^src\/[\w-]+\.ts$/.test(name));
      fs.writeFileSync(path.join(work,name),await f.async('nodebuffer'),{flag:'wx'});
    }
    for(const name of ['scripts','examples','competition']){
      const dest=path.join(work,name);
      fs.symlinkSync(path.resolve(name),dest,process.platform==='win32'?'junction':'dir');
      links.push(dest);
    }
    for(const args of [['bench-260','first'],['bench-260','check'],['holdout-260'],['holdout-260','--current'],['rescore-260'],['check-impact-260']]){
      const [script,...rest]=args;
      execFileSync(process.execPath,['scripts/'+script+'.cjs',...rest],{cwd:work,windowsHide:true,stdio:'inherit'});
    }
    execFileSync(process.execPath,['scripts/build-review-260.cjs','--check'],{windowsHide:true,stdio:'inherit'});
  }finally{
    for(const link of links){assert(fs.lstatSync(link).isSymbolicLink());fs.unlinkSync(link);}
    if(fs.existsSync(temp)){
      for (const f of fs.readdirSync(temp)){assert(/^[\w-]+\.ts$/.test(f));fs.unlinkSync(path.join(temp,f));}
      fs.rmdirSync(temp);
    }
    fs.rmdirSync(work);
  }
}
main().catch(e=>{console.error(e.message.slice(0,280));process.exitCode=1;});
