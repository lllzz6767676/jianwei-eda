'use strict';
// The first-run manifest also inventoried 5 obsolete files in a nonempty
// compiler output folder. Rebuild into a new folder. Run the exact sealed
// scoring functions there. No first-run file is ever rewritten.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const hash=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
const read=f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const folder='competition/pair-v2.11.0',key=folder+'/frozen.json';
const pinned='daae8c594b0de50f8fa63b0cc4cb91a61163a9a140edbe8e378e43e1baf63c57';
assert.equal(hash(read(key)),pinned);
const frozen=JSON.parse(read(key)),first=JSON.parse(read(folder+'/first.json'));
const parent=path.resolve('build/host/qa-2110');
fs.mkdirSync(parent,{recursive:true});
const stage=fs.mkdtempSync(path.join(parent,'replay-')),out=path.join(stage,'build/test');
const obsolete=['bench-widget','bench','bom-file','bom-review','bom-widget'].map(f=>'build/test/src/'+f+'.js');
execFileSync(process.execPath,[require.resolve('typescript/bin/tsc'),'-p','tsconfig.test.json','--outDir',out],{windowsHide:true,stdio:'inherit'});
let verified=0,compiled=0;
for(const [f,digest] of Object.entries(frozen.inputs)){
  const generated=f.startsWith('build/test/');
  const src=generated?path.join(stage,f):f;
  if(obsolete.includes(f)){
    assert(!fs.existsSync(src)&&!fs.existsSync(f.slice('build/test/'.length).replace(/\.js$/,'.ts')),f);
    continue;
  }
  const contents=/\.(ts|js|css|cjs|py|json|html)$/.test(f)?read(src):fs.readFileSync(src);
  assert.equal(hash(contents),digest,f);
  verified++;if(generated)compiled++;
}
for(const d of ['src','pcb/src']){
  for(const f of fs.readdirSync(path.join(out,d)).filter(f=>f.endsWith('.js')))
    assert(frozen.inputs['build/test/'+d+'/'+f],'unsealed output '+f);
}
fs.mkdirSync(path.join(stage,'scripts'));
for(const f of ['extension.json','scripts/pair-fixtures.cjs'])fs.copyFileSync(f,path.join(stage,f));
// Only expose the existing functions before the original CLI dispatcher.
// Compiled imports resolve relative to this staging area, never build/test.
const original=read('scripts/validate-pair.cjs');
const split=original.indexOf('const mode=process.argv');
assert(split>original.indexOf('function assess(')&&split>0);
const test=path.join(stage,'scripts/score.cjs');
fs.writeFileSync(test,original.slice(0,split)+'\nmodule.exports={assess,rules,oracle};\n');
const {assess,rules,oracle}=require(test);
assert.deepEqual(rules,frozen.rules);
for(const [k,truth] of Object.entries(frozen.truth))assert.deepEqual(oracle(k),truth);
const replay={version:frozen.version,frozenSha256:pinned,...assess(frozen.truth)};
assert.deepEqual(replay,first);
assert(replay.passed);
assert(!Object.keys(require.cache).some(f=>f.startsWith(path.resolve('build/test')+path.sep)));
const record={version:frozen.version,verified,compiled,neverBuiltOrLoaded:obsolete,answersRecomputed:true,
  originalManifest:pinned,firstResult:hash(read(folder+'/first.json')),matches:true};
fs.writeFileSync(path.join(parent,'clean-replay.json'),JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify(replay,null,2));
