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

const expected=['deepseek-ai/DeepSeek-V4.1-Flash','Qwen/Qwen3.8-27B','zai-org/GLM-5.3-Flash','moonshotai/Kimi-K2.7-Code'];
const pass=r=>r.grade.verdict==='pass';
function summary(d){
 const result={};
 for(const m of [...d.models,{provider:'all'}]){
   const rows=d.records.filter(r=>!m.id||r.model===m.id);
   const retried=d.retries.filter(r=>!m.id||r.model===m.id);
   const good=xs=>xs.filter(pass).length;
   const valid=rows.filter(r=>r.answer&&r.reported===r.model&&!r.error);
   function median(rs){
     const times=rs.map(r=>r.ms).sort((a,b)=>a-b),n=times.length;
     return n?Math.round((times[Math.floor((n-1)/2)]+times[Math.floor(n/2)])/200)/10:null;
   }
   const medianSeconds=median(valid);
   result[m.provider]={questions:rows.length,received:valid.length,pass:good(rows),review:rows.length-good(rows),
     easy:good(rows.filter(r=>!r.ref&&r.audience==='beginner')),engineer:good(rows.filter(r=>r.audience==='engineer')),
     uno:good(rows.filter(r=>r.ref)),medianSeconds,
     easySeconds:median(valid.filter(r=>!r.ref&&r.audience==='beginner')),
     engineerSeconds:median(valid.filter(r=>r.audience==='engineer')),timeouts:rows.filter(r=>r.error==='timeout').length,
     retries:retried.length,retryPass:good(retried)};
 }
 return result;
}
function verify(d,bodies){
 a.equal(d.version,'2.19.0');a.deepEqual(d.models.map(x=>x.id),expected);
 a.equal(d.base,'https://api.siliconflow.cn/v1');
 a.deepEqual(d.models.map(m=>m.provider),['deepseek','qwen','zhipu','moonshot']);
 a.deepEqual(d.models.map(m=>m.released),['2026-12-14','2026-08-14','2026-08-26','2026-06-12']);
 a.equal(Object.keys(d.samples).length,14);a.deepEqual(Object.keys(d.samples).sort(),Object.keys(d.criteria.targets).sort());
 a.equal(d.records.length,56);
 const seen=new Set(),used=new Set(),retried=new Set();
 for(const r of [...d.records,...d.retries]){
   const item=d.models.find(m=>m.id===r.model),s=d.samples[r.caseId],key=r.model+'/'+r.caseId;
   a(item&&s);
   if(d.retries.includes(r)){
     const original=d.records.find(x=>x.model===r.model&&x.caseId===r.caseId);
     a(original.error&&!original.answer);a.deepEqual(r.requests,original.requests);
     a.equal(r.deadlineMs,480000);a(!retried.has(key));retried.add(key);
   }else{a(!seen.has(key));seen.add(key);}
   a.equal(r.id,s.id);a.equal(r.ref,s.ref);a.equal(r.audience,s.audience);
   a.equal(r.provider,'siliconflow');a.equal(r.version,d.version);a.equal(r.input,s.input);
   a(r.requests.length===1||r.requests.length===2);a(r.http.length<=r.requests.length);
   a(Number.isFinite(r.ms)&&r.ms>=0);
   for(const [i,h] of r.requests.entries()){
     a.equal(sha(bodies[h]),h);const body=JSON.parse(bodies[h]);used.add(h);
     a.equal(body.model,r.model);a.equal(body.stream,false);
     a(Object.keys(body).every(k=>['model','messages','stream','enable_thinking','thinking_budget','response_format','temperature','max_tokens'].includes(k)));
     a.deepEqual(body.messages.map(m=>m.role),['system','user']);
     if(i===0){
       a.equal(body.enable_thinking,!r.ref);
       if(!r.ref)a.equal(body.thinking_budget,r.audience==='beginner'?item.boardBudget/2:item.boardBudget);
     }else a([400,422].includes(r.http[i-1]));
     const u=body.messages[1].content;
     a(u.endsWith(s.question));for(const n of s.nets)a(u.includes(n.line));
   }
   if(r.answer){
     a.equal(r.reported,r.model);a.equal(r.http.at(-1),200);
     a.equal(r.offlineReplay.groundStatus,r.groundStatus);
     a.deepEqual(r.offlineReplay.warnings,r.warnings);
   }else a(r.error);
   a.equal(r.offlineReplay.request,r.requests[0]);
   a(r.review.note&&typeof r.review.clear==='boolean');
   a.deepEqual(grade(r,s,d.criteria.targets[r.caseId]),r.grade,key);
 }
 a.equal(used.size,Object.keys(bodies).length);
 a.equal(d.verified.requestHashMatches,d.records.length+d.retries.length);
 for(const id of expected)for(const k of Object.keys(d.samples))a(seen.has(id+'/'+k));
 a.deepEqual(summary(d),d.summary);
 a.match(d.verified.eextSHA256,/^[a-f0-9]{64}$/);
 a.match(d.verified.sourceDigest,/^[a-f0-9]{64}$/);
 return d.summary;
}
module.exports={grade,summary,verify};
if(require.main===module){
 console.table(verify(read('逐题记录.json'),read('复现请求.json')));
 console.log('逐题核对通过。统计覆盖 4 个型号和每家 14 道题。程序可核对请求、引用和汇总，事实及可读性沿用逐题审阅意见。');
}
