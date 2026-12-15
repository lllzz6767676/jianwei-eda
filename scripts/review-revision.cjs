// File-only entry point. No editor session, network requests, API keys or model setup.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
const version=require('../extension.json').version;
const root=path.resolve(__dirname,'..');
let core;
async function load(){
  core??=require('esbuild').build({absWorkingDir:root,stdin:{contents:[
    "export * from './src/revision';",
    "export * from './src/revision-report';",
  ].join('\n'),resolveDir:root},bundle:true,platform:'node',target:'node22',format:'esm',write:false})
    .then(b=>import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64')));
  return core;
}
async function read(file,number,side){
  const c=await load();
  const stat=await fs.stat(file);
  if(!stat.isFile()||stat.size>c.revisionLimit)throw Error('请使用不超过 12 MB 的基准、点读 HTML 或 JLCEDA JSON 文件。');
  const buf=await fs.readFile(file);
  const list=c.revisionSources(new TextDecoder('utf-8',{fatal:true}).decode(buf),side==='before'?'上版网表':'本版网表');
  const pick=Number(number??(list.length===1?1:0));
  if(!Number.isSafeInteger(pick)||pick<1||pick>list.length)throw Error('请用 --'+side+'-index 指定 1 到 '+list.length+' 之间的原理图序号。');
  return {source:list[pick-1],sha256:createHash('sha256').update(buf).digest('hex'),index:pick};
}
async function review(options){
  const c=await load();
  const a=await read(options.before,options['before-index'],'before');
  const b=await read(options.after,options['after-index'],'after');
  const report=c.compareRevisions(a.source,b.source);
  const input=x=>({sha256:x.sha256,index:x.index});
  return {version,inputs:{before:input(a),after:input(b)},report};
}
module.exports={review,load};
if(require.main===module)(async()=>{
  const {values}=parseArgs({options:{...Object.fromEntries(['before','after','out','before-index','after-index'].map(k=>[k,{type:'string'}])),
    'fail-on-blocked':{type:'boolean'},help:{type:'boolean'}}});
  if(values.help||!values.before||!values.after){
    console.log('npm run review -- --before 上版.json --after 本版.json [--out 新目录] [--fail-on-blocked]\n支持见微基准、JLCEDA JSON 和见微点读 HTML。多图时指定 --before-index 或 --after-index，序号从 1 开始。');
    if(!values.help)process.exitCode=1;
    return;
  }
  const result=await review(values),r=result.report;
  if(values.out){
    const c=await load();
    const dest=path.resolve(values.out);
    await fs.mkdir(path.dirname(dest),{recursive:true});
    // Requiring a new leaf directory prevents mixing results from different runs.
    await fs.mkdir(dest).catch(e=>{if(e.code==='EEXIST')throw Error('输出目录已存在，请指定新目录。');throw e;});
    await fs.writeFile(path.join(dest,'review.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    await fs.writeFile(path.join(dest,'review.html'),c.reviewHtml(r),{flag:'wx'});
  }
  const blocked=r.opportunities.filter(f=>f.status==='blocked').map(f=>f.refs);
  console.log(JSON.stringify({version,matched:r.matched,differences:r.changes.length,eligible:[r.wasEligible,r.nowEligible],blocked,
    recheck:r.opportunities.filter(f=>f.status==='changed').map(f=>f.refs),caution:r.caution},null,2));
  if(values['fail-on-blocked']&&blocked.length)process.exitCode=2;
})().catch(e=>{console.error(e.message);process.exitCode=1;});
