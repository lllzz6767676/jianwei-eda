// Offline recheck. Never run script from the saved HTML, never upload attachments.
const {readFile,stat}=require('node:fs/promises');
const {createHash}=require('node:crypto');
const path=require('node:path');
const {parseArgs}=require('node:util');
const root=path.resolve(__dirname,'..');
const sha=b=>createHash('sha256').update(b).digest('hex');
let compiled;
function load(){
  compiled??=require('esbuild').build({stdin:{contents:[
    "export * from './src/bench';",
    "export {tabularRows} from './src/pricing';",
    "export {BoardPlan,boardWitness} from './src/board-plan';",
    "export {CircuitIndex} from './src/circuit';"
  ].join('\n'),resolveDir:root},bundle:true,platform:'node',format:'esm',write:false})
    .then(b=>import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64')));
  return compiled;
}
async function verify({html,csv,before,after,log}){
  const api=await load();
  const match=html.match(/<script\b[^>]*\bid="project-data"[^>]*>([\s\S]*?)<\/script>/i);
  if(!match)throw Error('找不到点读数据，请使用保存了装配方案的 HTML。');
  const project=JSON.parse(match[1]);
  const source=csv.replace(/^\ufeff/,'').replace(/\r\n/g,'\n');
  const rows=api.tabularRows(source,',',true);
  const first=rows[0];
  if(first?.[0]!=='见微 · 实板验收'||!/^[a-f0-9]{64}$/.test(first[5]))throw Error('请提供见微导出的原始验收单。');
  const plans=[];
  for(const s of project.schematics){
    if(!s.batch||!s.assemblyChoices?.length||s.batch!==Number(first[3]))continue;
    const index=new api.CircuitIndex(s.components,s.nets);
    const plan=api.planForBench(new api.BoardPlan(index,s.assemblyChoices),s.batch);
    if(sha(JSON.stringify([api.boardWitness(index),plan]))===first[5])plans.push(plan);
  }
  if(plans.length!==1)throw Error('图纸、板数或候选与验收单不匹配。应用方案后再保存带方案的 HTML。');
  const plan=plans[0];
  // Read fields by position from the original quoted CSV. Never trust the displayed result.
  const value=s=>s.replace(/^'(?=[\s\u0000-\u001f]*[=+\-@＝＋－＠])/u,'');
  const fields=(r,keys)=>Object.fromEntries(keys.map((key,i)=>[key,value(r[i+1])]));
  const at=rows.findIndex(r=>r[0]==='版本'&&r[1]===api.paymentLabels[0]);
  if(at<0||rows[at+5]?.[0]!=='对应裁剪位号')throw Error('验收单字段缺失。');
  const proof=(r,bytes,kind)=>{
    if(!bytes.length||bytes.length>40*1024*1024||sha(bytes)!==r.at(-1))throw Error(kind+'与验收单摘要不一致。');
    return r.at(-1);
  };
  const payment=(r,bytes)=>({...fields(r,api.paymentKeys),receipt:proof(r,bytes,r[0]+'凭证')});
  const data={
    before:payment(rows[at+1],before),after:payment(rows[at+2],after),
    sameScope:rows[at+3][1]==='已确认',sameTest:rows[at+3][3]==='已确认',
    conditions:value(rows[at+4][1]),log:proof(rows[at+4],log,'测试记录'),
    measures:rows.slice(at+6).filter(r=>r.length>1).map(r=>({refs:value(r[0]),...fields(r,api.measureKeys)}))
  };
  const result=api.benchReport(plan,data);
  if(result.issues.length)throw Error('验收未通过。'+result.issues[0]);
  const expected=api.benchCsv(value(first[1]),plan,data,first[5]).slice(1).replace(/\r\n/g,'\n');
  if(expected!==source)throw Error('重算结果与验收单不符，请检查修改过的单元格。');
  return {batch:plan.batch,items:plan.items.length,measures:data.measures.length,status:result.status,
    differenceCents:result.delta,scope:'已核对保存的方案、三个文件摘要、费用算术和测试范围。凭证内容、真实支付和测试充分性仍需人工确认。'};
}
module.exports={verify};
if(require.main===module)(async()=>{
  const names=['html','csv','before','after','log'];
  const {values}=parseArgs({options:Object.fromEntries(names.map(k=>[k,{type:'string'}]))});
  const input={};
  for(const k of names){
    if(!values[k])throw Error('请指定 --html 方案.html --csv 验收单.csv --before 原板凭证 --after 裁剪板凭证 --log 测试记录');
    const max=k==='html'?100:k==='csv'?4:40;
    const s=await stat(values[k]);
    if(!s.isFile()||!s.size||s.size>max*1024*1024)throw Error('输入为空或超过 '+max+' MB。');
    input[k]=await readFile(values[k],k==='html'||k==='csv'?'utf8':undefined);
  }
  console.log(JSON.stringify(await verify(input),null,2));
})().catch(e=>{
  const line=e instanceof SyntaxError?'文件格式与预期不一致。':e.code?'读取失败，请检查本机文件和运行环境。':
    /^(?:请|验收|输入|找不到|原板|裁剪板|测试记录|重算|图纸)/.test(e.message)?e.message:'无法重建验收单，请使用未修改的同版导出文件。';
  console.error(line);process.exitCode=2;
});
