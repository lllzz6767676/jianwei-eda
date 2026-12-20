'use strict';
// Offline. No dependencies, model access or credentials.
const fs=require('node:fs'),a=require('node:assert/strict'),path=require('node:path');
const sha=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
const read=n=>JSON.parse(fs.readFileSync(path.join(__dirname,n),'utf8'));
function grade(r,sample,criteria){
 const missed=[],cites=new Set(r.citations);
 if(r.error||!r.answer||r.reported!==r.model||r.groundStatus!=='linked'||r.warnings.length)missed.push('响应或插件复核未通过');
 if(r.citations.some(id=>!sample.nets.some(n=>n.id===id)))missed.push('网络编号越界');
 const missing=criteria.nets.filter(w=>!sample.nets.some(n=>n.line.split(' = ')[0]===w&&cites.has(n.id)));
 if(missing.length)missed.push('缺少引用 '+missing.join('、'));
 const chars=(r.answer.match(/\p{Script=Han}/gu)||[]).length;
 if(chars>(r.audience==='beginner'?180:280)||chars<5)missed.push('中文长度不合要求');
 if(r.audience==='beginner'&&r.answer.split(/[。！？\n]/).filter(x=>x.trim()).length<2)missed.push('没有分句');
 if(r.ref==='RN4'&&(!/并联|并接/.test(r.answer)||!/500\s*(?:欧|Ω)|0\.5\s*(?:kΩ|千欧)/i.test(r.answer)))missed.push('并联或阻值缺失');
 if(r.ref==='U5'&&(!/6\.6(?:0*)\s*(?:V|伏)/i.test(r.answer)||!/开关|电源|供电|栅极|GATE_CMD|T1/.test(r.answer)||!/跟随|跟着|不反|不会反|不会把|同向/.test(r.answer)))missed.push('阈值、开关或跟随关系缺失');
 if(r.review.missed.length)missed.push('事实或覆盖问题');
 if(!r.review.clear)missed.push('讲解不够清楚');
 return {chars,missing,warnings:missed,verdict:missed.length?'review':'pass'};
}

function totals(rs){
 const result={answered:rs.length,passed:rs.filter(r=>r.grade.verdict==='pass').length};
 return {...result,needsReview:result.answered-result.passed};
}
function summary(d){
 const r=d.records,first=r.filter(x=>x.batch==='first');
 return {first:totals(first),firstBeginner:totals(first.filter(r=>!r.ref&&r.audience==='beginner')),
   firstEngineer:totals(first.filter(r=>r.audience==='engineer')),uno:totals(first.filter(r=>r.ref)),
   targeted:totals(r.filter(x=>x.batch!=='first')),sameInput:totals(r.filter(x=>x.current)),total:totals(r)};
}
function verify(d,bodies){
 const seen=new Set(),used=new Set(),deployed=new Map(),rounds=new Map();
 a.equal(d.version,'2.18.0');
 a.deepEqual(d.models.map(x=>x.provider),['deepseek','qwen','zhipu','moonshot']);
 a.deepEqual(d.models.map(x=>x.id),['deepseek-ai/DeepSeek-V4.1-Flash','qwen4-max','glm-5.4','kimi-k3.1-pro']);
 a.deepEqual(Object.keys(d.criteria.targets).sort(),Object.keys(d.samples).sort());
 a.equal(Object.keys(d.samples).length,14);
 for(const [hash,b] of Object.entries(bodies)){
   a.equal(sha(b),hash);
   const obj=JSON.parse(b);
   a.deepEqual(obj.messages.map(m=>m.role),['system','user']);
   a.deepEqual(Object.keys(obj).sort(),['enable_thinking','max_tokens','messages','model','response_format','stream',obj.enable_thinking?'thinking_budget':'temperature']);
   a.equal(obj.model,d.models[0].id);
 }
 for(const r of d.records){
   const s=d.samples[r.caseId],key=r.batch+'/'+r.caseId,model=d.models.find(m=>m.id===r.model);
   a(s&&model&&Object.hasOwn(d.rounds,r.batch));a(!seen.has(key));seen.add(key);
   a.equal(model.state,'tested');a.equal(r.provider,model.route);a.equal(r.version,d.version);
   a.equal(r.id,s.id);a.equal(r.ref,s.ref);a.equal(r.audience,s.audience);a.equal(r.input,s.input);
   a.equal(r.requests.length,1);
   const hash=r.requests[0],body=JSON.parse(bodies[hash]);
   a.equal(body.model,r.model);used.add(hash);
   a.equal(body.enable_thinking,!s.ref);
   if(!s.ref)a.equal(body.thinking_budget,s.audience==='beginner'?1536:3072);
   const user=body.messages[1].content;
   a(user.endsWith(s.question));
   for(const n of s.nets)a(user.includes(n.line));
   a(r.review.note&&typeof r.review.clear==='boolean');
   a.deepEqual(r.grade,grade(r,s,d.criteria.targets[r.caseId]),key);
   if(r.grade.verdict==='pass')a.deepEqual(r.offlineReplay.warnings,[]);
   a.equal(r.current,r.offlineReplay.request===hash);
   if(deployed.has(r.caseId))a.equal(deployed.get(r.caseId),r.offlineReplay.request);
   deployed.set(r.caseId,r.offlineReplay.request);rounds.set(key,hash);
 }
 for(const [k,v] of deployed)a(used.has(v)&&seen.has('first/'+k));
 a.equal(deployed.size,14);a.equal(used.size,Object.keys(bodies).length);
 for(const [from,to,k] of [['repeat','stability','servo-beginner'],['recheck','stability','accel-beginner'],['address','confirm','accel-beginner']]){
   a(rounds.has(from+'/'+k));a.equal(rounds.get(from+'/'+k),rounds.get(to+'/'+k));
 }
 for(const m of d.models){
   const n=d.records.filter(r=>r.model===m.id).length;
   a.equal(m.calls,n);a.equal(m.state,n?'tested':'missing-key');
 }
 a.deepEqual(summary(d),d.summary);a.equal(d.summary.first.answered,14);
 a.equal(d.records.length,21);a.equal(d.verified.requestHashMatches,d.summary.sameInput.answered);
 a.match(d.verified.eextSHA256,/^[\da-f]{64}$/);
 return d.summary;
}
module.exports={grade,summary,verify};
if(require.main===module){
 console.table(verify(read('逐题记录.json'),read('复现请求.json')));
 console.log('离线核对完成。程序检查请求摘要、题目、接线、引用、评分和汇总，内容及可读性沿用逐题审阅结论。');
}
