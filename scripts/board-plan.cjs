// Read-only review of a JLCEDA netlist using the same rules as both UIs.
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
const {version}=require('../extension.json');
const root=path.resolve(__dirname,'..');
const text=async file=>(await fs.readFile(file,'utf8')).replace(/\r\n/g,'\n');
const hash=s=>createHash('sha256').update(s).digest('hex');
let core;
async function load(){
  core??=require('esbuild').build({absWorkingDir:root,stdin:{contents:[
    "export {parseNativeJlcNetlist as parseJlcNetlist} from './src/native-netlist';",
    "export {parseQuoteSheet} from './src/pricing';",
    "export * from './src/board-plan';",
    "export * from './src/board-cost';",
    "export * from './src/bom-review';"
  ].join('\n'),resolveDir:root},bundle:true,platform:'node',target:'node22',format:'esm',write:false})
    .then(b=>import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64')));
  return core;
}
async function compute(options){
  const c=await load();
  const netlist=await text(options.netlist);
  const netlistSha256=hash(netlist);
  const plan=new c.BoardPlan(c.parseJlcNetlist(netlist));
  const rows=options.catalog?JSON.parse(await text(options.catalog)).rows:[];
  if(!Array.isArray(rows))throw Error('商城快照缺少 rows。');
  const quotes=options.quotes?c.parseQuoteSheet(await text(options.quotes),{quotedAt:options.date,source:'手动导入'}):[];
  if(options.choices){
    const input=JSON.parse(await text(options.choices));
    if(input.netlistSha256!==netlistSha256)throw Error('网表已变，不能套用旧方案。请核对位号和接线后再选择。');
    if(!Array.isArray(input.choices))throw Error('方案缺少 choices 数组。');
    plan.update(input.choices.map(choice=>{
      const matches=plan.features.filter(f=>f.plan.parts.some(p=>p.ref===choice.ref));
      if(matches.length!==1||!['omit','keep','review'].includes(choice.goal))throw Error('方案存在不明确的位号或需求。');
      return {id:matches[0].id,intent:choice};
    }));
  }
  const cost=plan.compare(Number(options.boards??1),rows,quotes);
  const report={version,netlistSha256,eligible:plan.features.filter(c.eligible).map(f=>f.refs),selected:plan.selected().map(f=>f.refs),
    excluded:plan.excluded,summary:{boards:cost.boards,positions:cost.positions,removed:cost.removed,lines:cost.rows.length,
      quoted:cost.quoted,unresolvedChanges:cost.unresolved,beforeCents:cost.before,afterCents:cost.after,
      differenceCents:cost.quoted&&cost.changed===0?0:cost.changed&&!cost.unresolved?cost.saving:null,
      basis:'同料合并，两侧均有报价的物料小计。采购预估不含贴片、运费及损耗，差额为负表示多付。'},
    rows:cost.rows};
  let reviewCsv;
  if(options.bom){
    if(!/\.(csv|tsv|txt)$/i.test(options.bom))throw Error('命令行请传 UTF-8 CSV 或 TSV，XLSX 请在见微「发单核对」里打开。');
    if((await fs.stat(options.bom)).size>2*1024*1024)throw Error('单板 BOM 超过 2 MB。');
    const source=await text(options.bom);
    const review=c.checkBom(plan,c.parseBom(source));
    const {checks,...stats}=review;
    report.bomReview={...stats,sha256:hash(source),issues:checks.filter(r=>['差异','待核'].includes(r.level))
      .map(r=>({ref:r.ref,level:r.level,title:r.title,expected:r.expected,actual:r.actual,lines:r.lines.map(l=>l.line)}))};
    reviewCsv=c.bomCsv(review);
  }
  return {report,decisions:plan.decisionsCsv(),bom:c.costCsv(cost),reviewCsv};
}
module.exports={compute};
if(require.main===module)(async()=>{
  const {values}=parseArgs({options:Object.fromEntries(['netlist','catalog','quotes','date','choices','boards','out','bom'].map(k=>[k,{type:'string'}]))});
  if(!values.netlist)throw Error('请指定 --netlist 路径，可选 --boards 数量 --catalog 商城快照 --quotes 报价表 --date YYYY-MM-DD --choices 方案文件 --bom 单板清单.csv --out 新目录。');
  const {report,bom,decisions,reviewCsv}=await compute(values);
  if(values.out){
    await fs.mkdir(values.out,{recursive:true});
    for(const [file,body] of [['plan.json',JSON.stringify(report,null,2)+'\n'],['decisions.csv',decisions],['purchase.csv',bom],...(reviewCsv?[['bom-review.csv',reviewCsv]]:[])])
      await fs.writeFile(path.join(values.out,file),body,{flag:'wx'});
  }
  if(report.bomReview?.issues.length)process.exitCode=2;
  const {rows,excluded,...summary}=report;
  console.log(JSON.stringify({...summary,excluded:excluded.length},null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
