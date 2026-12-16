// Fixed, independent ground truth. The four in-memory edits below are tests,
// not revisions attributed to the board makers.
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {load}=require('./review-revision.cjs');
const version=require('../extension.json').version;
const root=path.resolve(__dirname,'..');
const read=async file=>(await fs.readFile(path.join(root,file),'utf8')).replace(/\r\n/g,'\n');
const digest=source=>createHash('sha256').update(source).digest('hex');
const suite=[
  ['UNO Rev3','examples/uno-rev3/original.netlist.json','ON','C','GND','IO0','ON','blocked','examples/uno-rev3/rewired.netlist.json'],
  ['Pro Micro USB-C','examples/field-boards/pro-micro-v20/original.netlist.json','D1','A','VCC','RXI','R4、D1','blocked'],
  ['TMP117','examples/field-boards/qwiic-tmp117/original.netlist.json','R4','1','SDA','GND','R4','blocked'],
  ['PCA9615','examples/field-boards/qwiic-pca9615/original.netlist.json','R7','1','SCL','GND','R7','blocked'],
  ['最小系统板','tests/fixtures/host-netlist.json','R14','2','PC13','3V3','R14、LED1','changed']
];
async function run(){
  const core=await load();
  const checks=[];
  for(const [name,file,ref,pin,from,to,feature,expected,variant] of suite){
    const source=await read(file),netlist=JSON.parse(source);
    const components=Object.values(netlist.components);
    const node=components.find(c=>c.props.Designator===ref);
    const terminal=Object.values(node.pinInfoMap).find(p=>p.number===pin);
    assert.equal(terminal.net,from);
    terminal.net=to;
    const text=variant?await read(variant):JSON.stringify(netlist);
    const old=core.readRevision(source,name+' · 原接线'),next=core.readRevision(text,name+' · 单脚改接副本');
    const r=core.compareRevisions(old,next);
    const rt=core.compareRevisions(old,core.readRevision(core.exportRevision(old)));
    assert.deepEqual(rt.changes,[]);assert(rt.opportunities.every(f=>f.status==='stable'));
    assert.equal(r.changes.length,1);
    const [changed]=r.changes;
    assert.deepEqual([changed.kind,changed.ref,changed.field.split(' ')[0],changed.before,changed.after],['pin',ref,ref+'.'+pin,from,to]);
    const port=name==='TMP117'?'J3':name==='PCA9615'?'J2':null;
    assert.deepEqual(r.opportunities.filter(f=>f.status!=='stable').map(f=>[f.refs.join('、'),f.status]),[[feature,expected],...(port?[[port,'changed']]:[])]);
    const reverse=core.compareRevisions(next,old);
    assert.equal(reverse.changes.length,1);
    assert.equal(reverse.changes[0].before,to);assert.equal(reverse.changes[0].after,from);
    assert.equal(reverse.opportunities.find(f=>f.refs.join('、')===feature)?.status,expected==='blocked'?'added':'changed');
    const stable=r.opportunities.filter(f=>f.status==='stable').length;
    checks.push({name,file,sha256:digest(source),variant:variant||'仅在内存中替换相应端点的 net 值',variantSha256:digest(text),
      matched:r.matched,ref,pin,from,to,feature,expected,actual:r.opportunities[0].status,stable,unchangedDifferences:rt.changes.length});
    console.log(name,ref+'.'+pin,from+' → '+to,feature,expected==='blocked'?'暂停省装':'重新确认',stable+' 项未受影响');
  }
  const report={version,scope:'每张公开板配一份受控改接副本。各做正向、反向和未改线基准回读。仅验证指定接线和可评估功能的变化，不代表实板性能。',checks};
  const out='competition/revision-v'+version+'.json';
  const base=path.join(root,'build/dist/v'+report.version);
  const pair=core.revisionSources(await fs.readFile(path.join(base,'jianwei-uno-demo.html'),'utf8'));
  assert.equal(pair.length,2);
  const comparison=core.compareRevisions(pair[0],pair[1]);
  assert.deepEqual([comparison.matched,comparison.wasEligible,comparison.nowEligible],[112,3,2]);
  assert.deepEqual(comparison.changes.map(c=>[c.field,c.before,c.after]),[['ON.C (K)','GND','IO0']]);
  assert.deepEqual(comparison.opportunities.map(f=>[f.refs.join('、'),f.status]),[['ON','blocked'],['RX','stable'],['TX','stable']]);
  const paper=core.reviewHtml(comparison),file=path.join(base,'jianwei-uno-review.html');
  if(process.argv.includes('--save')){
    assert.equal(version,'2.10.0');
    await fs.writeFile(file,paper);
    await fs.writeFile(path.join(root,out),JSON.stringify(report,null,2)+'\n');
  }else {
    assert.deepEqual(report,JSON.parse(await read(out)));
    assert.equal(paper,await fs.readFile(file,'utf8'),'随包复核单与本版计算结果不一致');
  }
}
run().catch(e=>{console.error(e.message.slice(0,700));process.exitCode=1;});
