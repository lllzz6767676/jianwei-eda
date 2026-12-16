// Offline release check. Compare the deliverables with the archived native runs.
'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');

const {version, name} = require('../extension.json');
const dir = 'build/dist/v' + version;
const extName = name + '_v' + version + '.eext';
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file));
const digest = b => createHash('sha256').update(b).digest('hex');
const unpack = b => JSZip.loadAsync(b, {checkCRC32:true});
const readable = text => text.replace(/\\u([a-fA-F0-9]{4})/g, (_,n)=>String.fromCharCode(parseInt(n,16)));
const obsolete = /发单核对|实板(?:降本)?验收|导入单板 BOM|bomExamples|bom-widget|bench-widget|bom-review|bom-file|\.bt-tab|\.bom-tab/;

async function verify() {
  assert.equal(require('../package.json').version, version);
  const records = new Map(read('competition/checksums.txt').toString().trim().split(/\r?\n/).map(row=>row.split('  ').reverse()));
  const checked = file => {
    const b = read(file);
    assert.equal(digest(b), records.get(file), file + ' 与校验记录不符');
    return b;
  };
  const ext = checked('build/dist/' + extName);
  const zip = await unpack(ext);
  assert.equal(JSON.parse(await zip.file('extension.json').async('string')).version,version);
  for(const f of Object.values(zip.files)) {
    if(!f.dir)assert.doesNotMatch(readable(await f.async('string')),obsolete,f.name);
  }
  const demos = ['assembly-demo','handbook-demo','field-demo','lab-demo','uno-demo','uno-review','cases','branches','learn','review']
    .map(id=>'jianwei-'+id+'.html');
  const demoPath=file=>file==='jianwei-review.html'?'build/dist/v2.8.2/'+file:dir+'/'+file;
  for(const file of demos){
    const source=checked(demoPath(file)).toString();
    const labels=readable(source);
    assert.doesNotMatch(labels,obsolete,file);
    if(file.endsWith('-demo.html')||file==='jianwei-learn.html') {
      for(const label of ['功能清单','改版复核','采购对比'])assert(labels.includes(label),file+' 缺少 '+label);
      const data = JSON.parse(source.match(/<script type="application\/json" id="project-data">([\s\S]*?)<\/script>/)[1]);
      assert(data.schematics.length>0);
    }
  }
  const api=await unpack(checked(dir+'/jianwei-api.zip'));
  assert((await api.file(extName).async('nodebuffer')).equals(ext));
  const kit=await unpack(await api.file('app/kit.zip').async('nodebuffer'));
  assert((await kit.file('build/dist/'+extName).async('nodebuffer')).equals(ext));
  assert((await kit.file(dir+'/'+demos[0]).async('nodebuffer')).equals(read(dir+'/'+demos[0])));
  for(const path of ['model/deepseek.cjs','model/deepseek-http.cjs','model/analysis-run.cjs']) {
    assert.equal((await kit.file(path).async('string')).replaceAll('\r\n','\n'),read(path).toString().replaceAll('\r\n','\n'));
  }
  assert.match(await zip.file('iframe/panel.js').async('string'),/apiSecret/);
  assert.doesNotMatch(await zip.file('viewer/project.html').async('string'),/apiSecret|jianwei-direct-binding|jianwei-bd507936-accounts/);
  assert(kit.file('src/chip-index.ts'));
  assert.match(await kit.file('THIRD-PARTY-NOTICES.txt').async('string'),/KiCad/);
  for(const name of ['src/chip-index.ts','src/chip-roles.ts','src/chip-facts.ts','src/cross-review.ts','scripts/model.cjs']){
    assert.equal((await kit.file(name).async('string')).replaceAll('\r\n','\n'),read(name).toString().replaceAll('\r\n','\n'));
  }
  assert(!Object.keys(kit.files).some(file=>/\/(?:bom-|bench[.-])/.test(file)));
  const evidence={};
  for(const k of ['stm32','feature-removal','uno','port']){
    const r=evidence[k]=JSON.parse(checked('competition/native-'+k+'-v'+version+'.json'));
    assert.equal(r.packageSha256 || r.package.sha256,digest(ext));
    assert.equal(r.release || r.package.version,version);
    if(r.steps) {
      assert(r.existingSessionsPreserved);
      for(const step of Object.values(r.steps))assert(!step.error);
    }
  }
  const s=evidence.stm32;
  assert(s.steps.nativeSelection.verified);
  assert.deepEqual(s.steps.inspect.guide,{components:36,nets:51});
  assert.deepEqual(evidence.uno.product.guide,{components:116,nets:62});
  const change=s.revision.change;
  assert.deepEqual([change.field,change.before,change.after],['R14.2','PC13','3V3']);
  for(const [step,removed,pins] of [[s.steps.delete,['R14'],175],[evidence['feature-removal'].steps['delete-feature'],['R14','LED1'],175],
      [evidence.port.product,['J3'],46]]){
    assert.deepEqual(step.confirmation.removed,removed);
    assert.equal(step.extensionNetworkRequests,0);
    assert.equal(step.restored.unchangedWhenCancelled,true);
    assert.equal(step.restored.pins,pins);
  }
  assert.deepEqual(evidence.uno.revision.outcomes,[[['ON'],'blocked'],[['RX'],'stable'],[['TX'],'stable']]);
  assert.equal(evidence.uno.product.extensionNetworkRequests,0);

  // The trial archive is built locally and is optional in a source checkout.
  if(process.argv.includes('--trial')){
    const trial=await unpack(read('build/dist/见微-v'+version+'-试用包.zip'));
    assert(!Object.keys(trial.files).some(file=>/^(BOM|试板)\/|\.xlsx$/i.test(file)));
    assert.doesNotMatch(await trial.file('先读我.txt').async('string'),obsolete);
    assert((await trial.file(extName).async('nodebuffer')).equals(ext));
    for(const file of demos)assert((await trial.file(file).async('nodebuffer')).equals(read(demoPath(file))));
    assert((await trial.file('jianwei-paths.html').async('nodebuffer')).equals(checked('build/dist/v2.6.0/jianwei-review.html')));
    assert.match(await trial.file('licenses/ThirdParty.txt').async('string'),/KiCad/);
  }
  console.log('v'+version+' 插件、助手、六份示例、复核单和四份原生记录校验通过。');
}
verify().catch(e=>{console.error(e.message.slice(0,240));process.exitCode=1;});
