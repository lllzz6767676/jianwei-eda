// Validate archived results offline before optionally re-running the pinned implementations.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r\n','\n');
const sha = text => createHash('sha256').update(text).digest('hex');
const groups = ['known','first','holdout'];

function verifyArchive() {
  const manifest = JSON.parse(read('examples/validation-order/manifest.json'));
  const detail = JSON.parse(read('competition/order-reason-breakdown.json'));
  assert.equal(detail.baseline,manifest.baseline);
  const entries = read('examples/validation-order/first.sha256').trim().split('\n');
  assert.equal(entries.length,groups.length);
  const protocol = sha(JSON.stringify([manifest,...['check-order.py','check-order.cjs','field-boards.py'].map(f=>read('scripts/'+f))]));
  const unique = new Set(), sources = new Set(), updates = new Set();
  for (const [i,group] of groups.entries()) {
    const file = 'competition/order-'+group+'-first.json';
    const text = read(file);
    assert.equal(entries[i],sha(text)+'  '+file,'首次成绩或校验记录发生变化');
    const old = JSON.parse(text), current = JSON.parse(read('competition/order-'+group+'-after.json'));
    sources.add(old.sourceDigest);
    updates.add(current.sourceDigest);
    assert.equal(old.baseline,manifest.baseline);
    const cases = manifest.cases.filter(s=>s.batch===group);
    for (const s of cases) {
      assert(!unique.has(s.sha256),'重复原理图 '+s.repo);
      unique.add(s.sha256);
      assert.equal(s.targets.length,group==='known' ? 0 : 2);
    }
    for (const report of [old,current]) {
      assert.equal(report.batch,group);
      assert.equal(report.protocol,protocol);
      assert.equal(report.total.boards,cases.length);
      for (const key of ['parts','nets']) assert.equal(report.total[key],report.results.reduce((sum,r)=>sum+r[key],0));
      for (const key of ['titles','cards','judgments','nets']) {
        assert.equal(report.total[key+'Changed'],report.results.reduce((sum,r)=>sum+r.diffs[key].length,0));
      }
      const targets = report.results.flatMap(r=>r.targets);
      assert.equal(report.total.targets,targets.length);
      assert.equal(report.total.matches,targets.filter(t=>t.match).length);
      assert.equal(report.total.rewired,targets.filter(t=>t.signatureChanged).length);
      assert.equal(report.total.pending,report.results.reduce((sum,r)=>sum+r.pending.length,0));
      assert.deepEqual(report.results.map(r=>[r.name,r.sha256,r.targets.map(t=>[t.ref,t.pin,t.expect])]),
        cases.map(s=>[s.repo,s.sha256,s.targets]));
      for (const r of report.results) {
        assert.deepEqual(Object.keys(r.comparisons),['components','pins','nets','endpoints','shuffle-17','shuffle-8675309']);
      }
    }
    const {boards,sum} = detail.groups[group];
    assert.equal(boards.length,cases.length);
    for (const key of Object.keys(sum)) assert.equal(sum[key],boards.reduce((s,r)=>s+r[key],0));
    for (const [n,r] of current.results.entries()) {
      const fields = boards[n];
      assert.equal(fields.name,r.name);
      assert.equal(fields.any,old.results[n].diffs.judgments.length);
      assert.equal(fields.defaultReason,fields.any);
      assert(fields.confirmedReason<=fields.any);
      assert.deepEqual([fields.role,fields.parts,fields.defaultStatus,fields.confirmedStatus],[0,0,0,0]);
      assert.deepEqual(r.eligible,old.results[n].eligible);
      assert.equal(r.selected,0);
      for (const diff of Object.values(r.comparisons))
        assert(Object.values(diff).every(value=>value===false || value===0),r.name);
      for (const t of r.targets) assert(t.signatureChanged,r.name+' '+t.ref);
    }
  }
  assert.equal(sources.size,1);
  assert.equal(updates.size,1);
  assert.equal(unique.size,manifest.cases.length);
}

if (require.main===module) {
  const args = process.argv.slice(2);
  assert(args.every(arg=>arg==='--download'),'仅支持 --download，默认离线复核。');
  verifyArchive();
  for (const group of groups) {
    for (const mode of ['replay','check']) {
      execFileSync(process.env.PYTHON || 'python',['-B','scripts/check-order.py',group,'--mode',mode,...args],
        {cwd:root,stdio:'inherit',windowsHide:true});
    }
  }
}
module.exports = {verifyArchive};
