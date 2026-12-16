// Same responses, separate protocol. No provider invocation, no changed historical grades.
const fs=require('node:fs'), assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {prepare,grade,batches,summarize}=require('./check-reasoning.cjs');
const {archivedModule}=require('./evaluate-history.cjs');
const read=f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const sha=s=>createHash('sha256').update(s).digest('hex');
const old=require('../competition/reasoning-v2.5.2.json');
const formats={总线:/总线|时钟|两线|通信|I²C|I2C/i,flash:/闪存|掉电保存|断电后内容|\bFlash\b/i,
  闪存:/闪存|掉电保存|断电后内容|\bFlash\b/i};
async function main(){
  const {api,tasks}=await prepare(['order','transfer']);
  assert.deepEqual(tasks.map(({id,ref,role,source})=>({id,ref,role,source})),old.tasks);
  const {canonicalPins}=await archivedModule(read,"export {canonicalPins} from './src/card-summary';");
  const summaries=[];
  for (const s of old.summaries){
    const rows=[];
    for (const [i,batch] of batches(tasks).entries()) {
      const call=s.calls[i],file='competition/reasoning-v2.5.2/'+call.file,body=read(file);
      assert.equal(sha(body),call.sha256);
      const {items}=JSON.parse(body);
      const original=grade(api,batch,items,true);
      for (const [j,t] of batch.entries()){
        const replies=items.filter(r=>r.id===t.id);
        const normalized=replies.map(r=>canonicalPins(r,t.ctx));
        const [row]=grade(api,[t],normalized,true);
        const rule=formats[t.role];
        if (rule && normalized.length===1) row.keyword=rule.test(normalized[0].engineer)&&rule.test(normalized[0].beginner);
        row.match=row.keyword&&row.evidence;
        rows.push({...row,original:original[j].match,format:row.evidence&&!original[j].evidence,
          vocabulary:row.keyword&&!original[j].keyword});
      }
    }
    assert.equal(rows.filter(r=>r.original).length,s.compatible.match);
    const summary={vendor:s.vendor,previous:s.compatible.match,now:summarize(rows),rows};
    console.log(s.vendor,s.compatible.match,'=>',summary.now.match,rows.filter(r=>r.match&&!r.original).map(r=>r.id));
    summaries.push(summary);
  }
  const file='competition/reasoning-v2.6.0-rescored.json';
  const out=JSON.stringify({original:sha(read('competition/reasoning-v2.5.2.json')),summaries},null,2)+'\n';
  if(process.argv.includes('--save'))fs.writeFileSync(file,out,{flag:'wx'});
  else assert.equal(sha(read(file)),sha(out));
}
main().catch(e=>{console.error(e.message.slice(0,340));process.exitCode=1});
