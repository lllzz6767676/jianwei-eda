const assert=require('node:assert/strict');
const {readFile,writeFile}=require('node:fs/promises');
const {createHash}=require('node:crypto');
const path=require('node:path');
const {compute}=require('./board-plan.cjs');
const root=path.resolve(__dirname,'..');
const sha=async name=>createHash('sha256').update((await readFile(name,'utf8')).replace(/\r\n/g,'\n')).digest('hex');
async function main(){
  const suite=[];
  for(const file of ['tests/fixtures/host-netlist.json','examples/uno-rev3/original.netlist.json','examples/uno-rev3/rewired.netlist.json',
    ...['pro-micro-v20','qwiic-tmp117','qwiic-pca9615'].map(id=>'examples/field-boards/'+id+'/original.netlist.json')]){
    const {report:r}=await compute({netlist:path.join(root,file)});
    assert.equal(r.selected.length,0);
    suite.push({file,sha256:r.netlistSha256,positions:r.summary.positions,excluded:r.excluded.length,eligible:r.eligible});
  }
  assert.deepEqual(suite[1].eligible,['ON','RX','TX']);
  assert.deepEqual(suite[2].eligible,['RX','TX']);
  const cfg={netlist:path.join(root,suite[0].file),choices:path.join(root,'examples/board-plan-v2.json'),catalog:path.join(root,'examples/catalog-v2.json')};
  await assert.rejects(compute({...cfg,netlist:path.join(root,suite[2].file)}),/网表已变/);
  const comparisons=[];
  for(const boards of [1,10,100,1000]){
    const {report:r}=await compute({...cfg,boards});
    assert.deepEqual(r.selected,['R13、LED2']);
    if(boards===1)assert.equal(r.summary.differenceCents,0);
    if(boards===100){
      assert.equal(r.summary.differenceCents,686);assert.equal(r.summary.quoted,17);
      assert.match(r.rows.find(x=>x.code==='C8734').reason,/库存不足/);
    }
    comparisons.push({...r.summary,changes:r.rows.filter(x=>x.omitted.length),unpriced:r.rows.filter(x=>x.reason).map(x=>[x.code,x.reason])});
  }
  const data={version:require('../extension.json').version,scope:'可选功能需要使用者另行确认，初始不省装。六份网表来自五种板，其中一份为单脚改接副本。无网络请求。',
    catalogSha256:await sha(cfg.catalog),choicesSha256:await sha(cfg.choices),suite,comparisons};
  assert.match(data.version,/^2\.[012345]\.\d+$/);
  const output=path.join(root,'competition/board-comparison-v'+data.version+'.json');
  if(process.argv.includes('--save')){
    assert.equal(data.version,'2.5.0');
    await writeFile(output,JSON.stringify(data,null,2)+'\n');
  } else assert.deepEqual(JSON.parse(JSON.stringify(data)),JSON.parse(await readFile(output,'utf8')));
  console.log('已核对五种板的六份网表、改线失效和四种批量。差额单位为分，null 表示无法核全。');
  for(const c of comparisons)console.log(c.boards+' 块',c.differenceCents,'核价 '+c.quoted+'/'+c.lines);
}
main().catch(e=>{console.error(e.message.slice(0,400));process.exitCode=1;});
