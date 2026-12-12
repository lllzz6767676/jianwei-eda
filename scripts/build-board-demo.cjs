// Reuse the MIT drawing captured from the editor. No executable code or live
// client state from the archived viewer is inserted into the new release.
const {readFile,writeFile,mkdir}=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {template}=require('./project-template.cjs');
const root=path.resolve(__dirname,'..');
const version=require('../extension.json').version;
async function build(){
  const html=await readFile(path.join(root,'build/dist/v1.9.0/jianwei-handbook-demo.html'),'utf8');
  const data=JSON.parse(html.match(/<script type="application\/json" id="project-data">([\s\S]*?)<\/script>/)[1]);
  const license=(await readFile(path.join(root,'upstream/LICENSE'),'utf8')).replace(/\r\n/g,'\n');
  assert.match(license,/Kurisu/);
  const s=data.schematics[0];
  assert.equal(s.components.length,36);
  data.catalog=require('../examples/catalog-v2.json').rows;
  assert.equal(data.catalog.length,18);
  for(const p of s.components)assert.ok(data.catalog.some(r=>r.code===p.partNumber&&r.model===p.model),p.ref);
  s.bomExamples={};
  for(const key of ['original','planned','swapped']){
    s.bomExamples[key]=(await readFile(path.join(root,'examples/bom-v220',key+'.csv'),'utf8')).replace(/\r\n/g,'\n');
  }
  data.title='最小系统板 · 装配取舍与采购对比';
  data.notice+=' 报价快照为 2026-12-12，库存与价格会变化。';
  s.pages[0].note='试一试整板取舍。取消 R13、LED2 指示灯后，在「发单核对」对比两张用料相同的清单。';
  // Keep the board copyright when saving another HTML with choices.
  data.notice+='\n\n'+license;
  const content=JSON.stringify(data).replaceAll('<','\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  const out=path.join(root,'build/dist/v'+version);
  await mkdir(out,{recursive:true});
  const viewer=await template();
  assert.equal(viewer.split('<!--PROJECT_JSON-->').length,2);
  const page=viewer.replace('<!--PROJECT_JSON-->',()=>content);
  assert.ok(page.includes('Copyright (c) 2025 Kurisu'));
  await writeFile(path.join(out,'jianwei-handbook-demo.html'),page);
  console.log('已生成整板取舍示例，36 个装配位，18 个料号。');
}
if(require.main===module)build().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={build};
