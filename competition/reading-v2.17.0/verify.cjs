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
const passed=r=>r.grade.verdict==='pass';
function median(rs){
 const v=rs.map(r=>r.ms).sort((x,y)=>x-y),i=Math.floor(v.length/2);
 return Number((((v[i]+v[v.length-1-i])/2)/1000).toFixed(1));
}
function summary(data,model){
 const rec=data.records.filter(r=>!model||r.model===model);
 const group=k=>rec.filter(r=>r.batch===k);
 const sum=rs=>rs.filter(passed).length;
 const old=[...group('tuned'),...group('unseen')].filter(r=>r.audience==='beginner');
 const eng=rec.filter(r=>r.current&&r.audience==='engineer');
 const pairs=group('check').filter(r=>{
   const batch=['glm','kimi'].includes(r.family)&&!['motor','audio'].includes(r.id)?'bus':'simple';
   return passed(r)&&group(batch).some(s=>s.caseId===r.caseId&&s.model===r.model&&passed(s));
 });
 const repeated=group('stability').filter(r=>passed(r)&&old.some(s=>s.caseId===r.caseId&&s.model===r.model&&passed(s)));
 return {...Object.fromEntries(Object.keys(data.rounds).map(k=>[k,sum(group(k))])),
   firstEasy:sum(old),firstNewEasy:sum(group('unseen').filter(r=>r.audience==='beginner')),
   firstNewEng:sum(group('unseen').filter(r=>r.audience==='engineer')),
   simpleNew:sum(group('simple').filter(r=>['pir','accel','servo'].includes(r.id))),
   easy:sum(rec.filter(r=>r.current&&r.audience==='beginner'&&!r.ref)),eng:sum(eng),both:repeated.length,again:pairs.length,firstSeconds:median(old),shortSeconds:median(group('simple')),finalSeconds:median(rec.filter(r=>r.current&&r.audience==='beginner'&&!r.ref)),engineerSeconds:median(eng),
   failures:rec.filter(r=>r.error).length};
}
function verify(d,bodies){
 const seen=new Set(),sent=new Set(),current=new Set();
 a.equal(d.models.length,4);a.equal(d.records.length,176);a.equal(Object.keys(d.samples).length,14);
 for(const r of d.records){
   const row=r.batch+'/'+r.model+'/'+r.caseId;
   a(!seen.has(row));seen.add(row);a(d.models.some(m=>m.key===r.family&&m.id===r.model));
   const src=d.samples[r.caseId];
   a.equal(r.caseId,r.id+'-'+(r.ref||r.audience));a.equal(src.question,r.question);a.equal(src.input,r.input);
   a.equal(r.lock,d.rounds[r.batch].lock);a(d.rounds[r.batch].cases.includes(r.caseId));
   a(r.requests.length>0&&r.requests.length<=2);
   for(const hash of r.requests){
     const body=bodies[hash];a.equal(sha(body),hash);
     const req=JSON.parse(body);a.equal(req.model,r.model);
     a.equal(req.messages.length,2);a(req.messages[1].content.includes(r.question));
     for(const n of src.nets)a(req.messages[1].content.includes(n.line));
     sent.add(hash);
   }
   if(r.batch==='check'){
     const batch=['glm','kimi'].includes(r.family)&&!['motor','audio'].includes(r.id)?'bus':'simple';
     const before=d.records.find(s=>s.batch===batch&&s.model===r.model&&s.caseId===r.caseId);
     a.deepEqual(before.requests,r.requests);
   }
   if(r.batch==='stability'){
     const before=d.records.find(s=>s.batch==='tuned'&&s.model===r.model&&s.caseId===r.caseId);
     a.deepEqual(before.requests,r.requests);
   }
   a.deepEqual(grade(r,src,d.criteria.targets[r.caseId]),r.grade,row);
   if(r.current){
     const k=r.model+'/'+r.caseId;
     a(!current.has(k));current.add(k);a.equal(r.requests.at(-1),r.currentRequest);
   }
 }
 for(const [k,round] of Object.entries(d.rounds))for(const m of d.models)for(const id of round.cases)a(seen.has(k+'/'+m.id+'/'+id));
 a.equal(current.size,56);a.deepEqual([...sent].sort(),Object.keys(bodies).sort());
 for(const model of [...d.models,{key:'total'}])a.deepEqual(d.summary[model.key],summary(d,model.id));
 return d.summary;
}
module.exports={grade,summary,verify};
if(require.main===module){
 const d=read('逐题记录.json');
 const data=verify(d,read('复现请求.json'));
 console.table(data);
 console.log('已核对',d.records.length,'份记录。事实和通俗性沿用逐题审阅结论，程序无法独立判断读者是否理解。');
}