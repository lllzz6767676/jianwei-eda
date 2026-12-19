'use strict';
// Offline by default. --live MODEL_ID writes a new receipt only to the working directory.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const hash=x=>require('node:crypto').createHash('sha256').update(JSON.stringify(x)).digest('hex');
const read=name=>JSON.parse(fs.readFileSync(path.join(__dirname,name),'utf8'));
const task=read('questions.json');
function score(reply){
 let answers;
 try{answers=JSON.parse(reply.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'')).answers;}catch{}
 return task.questions.map(q=>{
   const matches=Array.isArray(answers)?answers.filter(a=>a?.id===q.id):[];
   const row=matches.length===1?matches[0]:{};
   const pins=Array.isArray(row.pins)?row.pins:[];
   const missing=q.pins.filter(p=>!pins.includes(p));
   const extra=pins.filter(p=>!task.available.includes(p));
   const issues=[];
   if(matches.length!==1)issues.push('缺少唯一答案');
   if(row.decision!==q.expected)issues.push('结论不符');
   if(missing.length)issues.push('缺少 '+missing.join('、'));
   if(extra.length)issues.push('未提供的端点 '+extra.join('、'));
   if(typeof row.reason!=='string'||!new RegExp(q.rule,'i').test(row.reason))issues.push('未说明关键影响');
   return {id:q.id,pass:!issues.length,issues};
 });
}
async function run(model){
 const {config,requestFor}=require('../../model/providers.cjs');
 const cfg=config({model,provider:'siliconflow',protocol:'chat',base:'https://api.siliconflow.cn/v1'},{SILICONFLOW_API_KEY:process.env.SILICONFLOW_API_KEY});
 assert(cfg.key && cfg.base==='https://api.siliconflow.cn/v1');
 const {body,headers,path:route}=requestFor(cfg,task.system,task.prompt);
 assert.equal(route,'/chat/completions');
 body.max_tokens=1450;
 const record={model,version:task.version,package:task.package,taskHash:hash(task),inputHash:hash(body.messages),start:new Date().toISOString(),reply:''};
 try{
  const r=await fetch(cfg.base+route,{method:'POST',body:JSON.stringify(body),headers,redirect:'error',signal:AbortSignal.timeout(120000)});
  record.status=r.status;
  if(r.ok){
    const data=await r.json(),choice=data.choices?.[0];
    record.reported=data.model;
    record.finish=choice?.finish_reason;
    record.tokens=[data.usage?.prompt_tokens,data.usage?.completion_tokens];
    if(typeof choice?.message?.content==='string')record.reply=choice.message.content;
  }else{await r.body.cancel();record.failure='HTTP '+r.status;}
 }catch(e){record.failure=e.name==='TimeoutError'?'timeout':'transport';}
 record.end=new Date().toISOString();
 record.results=score(record.reply);
 const text=JSON.stringify(record,null,2);
 assert(!text.includes(cfg.key)&&!/Bearer\s+|(?:sk|pk)-[a-zA-Z0-9_-]{20,}/.test(text));
 return text;
}
async function main(){
 const args=process.argv.slice(2);
 for (const {id,vendor} of task.models){
   const name=vendor.replaceAll(' ','-')+'.json';
   if(args[0]==='--live'){
     if(args[1]!==id&&args[1]!=='all')continue;
     const filename=path.resolve(name);
     assert(!fs.existsSync(filename),'输出文件已存在。请在空目录复测。');
     const text=await run(id);fs.writeFileSync(filename,text+'\n',{flag:'wx'});
     console.log(id,JSON.parse(text).status,JSON.parse(text).results.filter(r=>r.pass).length);continue;
   }
   const receipt=read('runs/'+name);
   assert.equal(receipt.taskHash,hash(task));assert.equal(receipt.model,id);
   assert.equal(receipt.package,task.package);
   assert.equal(receipt.inputHash,hash([{role:'system',content:task.system},{role:'user',content:task.prompt}]));
   assert.deepEqual(receipt.results,score(receipt.reply));
   console.log(id,receipt.status,receipt.results.filter(r=>r.pass).length+'/'+receipt.results.length);
 }
}
main().catch(e=>{console.error(e.name,'请检查密钥环境变量、结果目录或测试记录');process.exitCode=1;});
