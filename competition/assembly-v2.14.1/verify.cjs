'use strict';
// Recount archived observations. This never invokes an editor or a paid service.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const hash = text => require('node:crypto').createHash('sha256').update(text).digest('hex');
const read = (dir, name) => fs.readFileSync(path.join(dir,name),'utf8').replace(/\r\n/g,'\n');
const json = (dir, name) => JSON.parse(read(dir,name+'.json'));
const seen = new Set();
const versions = ['2.14.0','2.14.1'];
const folders = versions.map(v=>path.resolve(__dirname,'../assembly-v'+v));

function count(dir, file, labels) {
  const rows = json(dir,file);
  assert.equal(rows.length,labels.length);
  rows.forEach((row,i)=>{
    const key = labels[i];
    assert.equal(row.repo,key.org+'/'+key.repo);
    assert.equal(row.sha256,key.sha256);
    assert.equal(row.required.length,key.required.length);
    assert.equal(row.lamps.length,key.lamps.length);
    row.required.forEach((r,j)=>{
      const gold = key.required[j];
      assert.equal(r.ref,gold.ref);
      assert.equal(r.target,gold.target);
      assert.equal(r.explained,new RegExp(gold.role,'i').test(r.explanation));
      for(const f of ['guard','suggestion']) assert.equal(typeof r[f],'boolean');
    });
    row.lamps.forEach((r,j)=>{
      const expected = key.lamps[j];
      assert.deepEqual([r.ref,r.pin,r.old,r.to],[expected.ref,expected.pin,expected.old,expected.new]);
      assert.equal(typeof r.candidate,'boolean');
      if (r.candidate) {
        assert.equal(typeof r.stale,'boolean');
        if(!r.stale) assert(r.review && r.review !== 'stable');
      } else assert.equal(r.stale,null);
    });
  });
  const req = rows.flatMap(r=>r.required), lamps = rows.flatMap(r=>r.lamps);
  const old = lamps.filter(l=>l.candidate);
  const n = (arr,func) => arr.filter(func).length+'/'+arr.length;
  console.log(path.basename(dir),file,rows.length,'boards',
    'wrong',n(req,r=>r.suggestion),'miss',n(req,r=>!r.explained),
    'guard',n(req,r=>r.guard),'changed',lamps.length,'stale',n(old,r=>r.stale),
    'no prior',lamps.length-old.length);
}

let questions;
for(const [i,dir] of folders.entries()){
  const v = versions[i], stamp = json(dir,'protocol'), freeze = json(dir,'freeze');
  const id = i ? '2141' : '214', labels = json(dir,'labels'), boards = json(dir,'boards');
  assert.deepEqual(stamp,{
    rules:hash(read(dir,'protocol/assembly-first-'+id+'.cjs')),
    answers:hash(read(dir,'labels.json')),freeze:hash(read(dir,'freeze.json'))
  });
  assert.equal(hash(read(dir,'protocol/draw-'+id+'.py')),freeze['scripts/draw-'+id+'.py']);
  if(i) assert.equal(hash(read(dir,'queue.json')),freeze['competition/assembly-v2.14.1/queue.json']);
  assert.deepEqual(labels.map(({required,lamps,...rest})=>rest),boards);
  assert.deepEqual(json(dir,'draw').filter(r=>r[1]==='selected').map(r=>r[0]),boards.map(b=>b.org+'/'+b.repo));
  for (const b of boards) {
    assert(!seen.has(b.sha256));
    seen.add(b.sha256);
  }
  const input = json(dir,'questions');
  assert.equal(input.version,v);
  assert.equal(input.package,freeze['build/dist/schematic-reader_v'+v+'.eext']);
  if(questions) assert.deepEqual(questions,input.questions);
  questions = input.questions;
  assert.equal(questions.length,6);
  assert.equal(input.models.length,6);
  count(dir,'first',labels);
  if(!i) count(dir,'retest-v2.14.1',labels);
  execFileSync(process.execPath,[path.join(dir,'models.cjs')],{stdio:'inherit'});
  const receipts = input.models.map(m=>json(dir,'runs/'+m.vendor.replaceAll(' ','-')));
  assert(receipts.every(r=>r.version===v && (r.failure || r.model===r.reported)));
  console.log(v,'HTTP 200',receipts.filter(r=>r.status===200).length+'/6',
      'auto pass',receipts.flatMap(r=>r.results).filter(r=>r.pass).length+'/36');
}
const host = json(__dirname,'host');
assert.equal(host.sha256,json(__dirname,'questions').package);
assert.deepEqual(host.guard.map(r=>r.scope),['U5','RN4','ON + RN4']);
assert(host.guard.every(r=>r.unchanged && r.message.startsWith('已拦截删除')));
assert.deepEqual([host.writes,host.confirmations,host.extensionNetworkRequests],[0,0,0]);
assert.deepEqual(host.packageLinks.ON,host.packageLinks.RN4);
console.log('UNO',host.editor,host.plugin,'3 recorded blocks, zero deletion calls');
