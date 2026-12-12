// Reproduce the per-board comparison and CLI exit status without an editor,
// a spreadsheet application, a network connection or model credentials.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFile,writeFile}=require('node:fs/promises');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const {compute}=require('./board-plan.cjs');
const {version}=require('../extension.json');
const root=path.resolve(__dirname,'..');
const sha=value=>createHash('sha256').update(value).digest('hex');
const text=async f=>(await readFile(path.join(root,f),'utf8')).replace(/\r\n/g,'\n');
const netlist='tests/fixtures/host-netlist.json',choices='examples/board-plan-v2.json';
const workbook='upstream/Fabrication/BOM_Board1_1_PCB1_1_2025-12-13.xlsx';
async function main(){
  const fixture={version,scope:'公开样板原始 BOM 及受控改表。单板位号和料号核对，未验证实板功能或实际开支。',
    netlist,netlistSha256:sha(await text(netlist)),choices,choicesSha256:sha(await text(choices)),
    workbook,workbookSha256:sha(await readFile(path.join(root,workbook))),cases:[]};
  const demo=await text('build/dist/v'+version+'/jianwei-handbook-demo.html');
  const inputs=JSON.parse(demo.match(/id="project-data">([\s\S]*?)<\/script>/)[1]).schematics[0].bomExamples;
  assert.equal(inputs.planned.replace(',R14,',',R13,'),inputs.swapped);
  for(const [name,chosen,refs] of [['original',false,[]],['original',true,['R13','LED2']],['swapped',true,['R13','R14']],['planned',true,[]]]){
    const bom='examples/bom-v220/'+name+'.csv';
    assert.equal(inputs[name],await text(bom));
    const {report,reviewCsv}=await compute({netlist:path.join(root,netlist),choices:chosen?path.join(root,choices):undefined,bom:path.join(root,bom)});
    const review=report.bomReview;
    assert.deepEqual(review.issues.map(x=>x.ref),refs);
    assert.equal(review.retained,chosen?34:36);
    assert.deepEqual(review.omitted,chosen?['R13','LED2']:[]);
    assert.deepEqual([review.differences,review.uncertain,review.matched],[refs.length,0,36-refs.length]);
    assert.equal(review.swaps.length,name==='swapped'?1:0);
    if(name==='swapped')assert.match(review.swaps[0],/C11702.*第 13 行.*R13.*R14/);
    assert.equal(reviewCsv.trim().split('\r\n').length,37);
    const cmd=['scripts/board-plan.cjs','--netlist',netlist,...(chosen?['--choices',choices]:[]),'--bom',bom];
    const result=spawnSync(process.execPath,cmd,{cwd:root,encoding:'utf8',windowsHide:true});
    assert.equal(result.status,refs.length?2:0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).bomReview,review);
    fixture.cases.push({command:'node '+cmd.join(' '),code:result.status,bom,chosen,review,csvSha256:sha(reviewCsv)});
    console.log(name,chosen?'拟省 R13、LED2':'按原图',review.matched+' 位相符',review.differences+' 位差异',refs.join('、'),'退出码',result.status);
  }
  const file=path.join(root,'competition/bom-v'+version+'.json');
  if(process.argv.includes('--save')){
    assert.equal(version,'2.2.0');
    await writeFile(file,JSON.stringify(fixture,null,2)+'\n');
  }else assert.deepEqual(fixture,JSON.parse(await readFile(file,'utf8')));
}
main().catch(e=>{console.error(e.message.slice(0,800));process.exitCode=1;});
