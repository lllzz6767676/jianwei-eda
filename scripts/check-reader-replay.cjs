// Offline by default. --live only sends the two synthetic examples below
// to the selected APIs, never a user's original drawing or files.
const assert=require('node:assert/strict');
const {loadCore,modelCatalog,analyze}=require('./model.cjs');
const {config}=require('../model/providers.cjs');
const {assemblyReading}=require('../build/test/src/assembly-reading');
const sample=require('../competition/reader-replay-v2.0.1.json');
const ids=['deepseek-ai/DeepSeek-V4.1-Flash','Qwen/Qwen3.8-27B'];

async function main(){
  const core=await loadCore();
  assert.deepEqual(sample.cases.map(c=>c.target),['U6','J9']);
  assert.ok(sample.cases.every(core.validAnalysisContext));
  assert.equal(sample.runs.length,3);
  let replies=0,warnings=0,limited=0;
  for(const {reports} of sample.runs){
    assert.deepEqual(reports.map(r=>r.model+'/'+r.ref),ids.flatMap(id=>sample.cases.map(c=>id+'/'+c.target)));
    for(const report of reports){
      const ctx=sample.cases.find(c=>c.target===report.ref);
      const review=assemblyReading(ctx,report);
      assert.equal(report.http,200);
      assert.ok(report.answer.trim()&&report.citations.every(id=>ctx.nets.some(n=>n.id===id)));
      assert.deepEqual(review.warnings,report.reviewWarnings);
      if(ctx.target==='J9'){
        assert.equal(review.status,'needs-confirmation');
        assert.match(review.conclusion,/只看到 J9 的一个接点/);
        limited++;
      }
      if(review.warnings.length)warnings++;
      replies++;
    }
  }
  assert.deepEqual([replies,warnings,limited],[12,4,6]);
  console.log('离线回放 '+replies+' 份原文，'+warnings+' 份触发警告。全部 '+limited+' 份单接点接口回答保留用途待确认。');
  if(!process.argv.includes('--live'))return;
  const cfg=config({provider:'siliconflow',protocol:'chat',base:'https://api.siliconflow.cn/v1'},
    {SILICONFLOW_API_KEY:process.env.SILICONFLOW_API_KEY});
  const service=modelCatalog(cfg,{});
  const {models}=await service.list();
  for(const id of ids)assert(models.some(m=>m.id===id),'当前账户未列出 '+id+'，未发起分析');
  for(const id of ids)for(const ctx of sample.cases){
    const r=await analyze(service.resolve(id),ctx,sample.question,fetch,[]);
    const review=assemblyReading(ctx,r);
    console.log(id,ctx.target,'请求次数',r.attempts.length,'复核提示',review.warnings.length,review.status||'');
    if(r.error||!r.answer)throw Error('模型未返回有效回答。');
    if(!r.answer.includes(cfg.key))console.log(r.answer);
  }
}
main().catch(()=>{console.error('复核失败。请先运行 npm test。在线模式还需检查密钥、权限和网络。');process.exitCode=1;});
