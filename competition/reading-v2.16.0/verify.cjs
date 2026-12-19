'use strict';
// Node.js, no network or dependencies. Recomputes the counts from the stored
// readings. Correctness and clarity notes are review inputs, not model votes.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const hash=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(path.join(__dirname,f),'utf8'));
const data=read('逐题记录.json'),payloads=read('复现请求.json');
const {models,records,criteria,samples,locks}=data,seen=new Set(),used=new Set();
a.equal(models.length,6);a.equal(records.length,148);a.equal(Object.keys(samples).length,8);
for(const r of records){
 const key=[r.batch,r.model,r.caseId].join('/');
 a(!seen.has(key),key);seen.add(key);
 const s=samples[r.caseId];a(s);a(models.some(m=>m.id===r.model));
 a.equal(r.requests.length,1);
 if(!r.error)a.equal(r.model,r.reported);
 a.equal(r.lock,locks[r.batch]);
 if(r.lock){
   const digest=r.requests[0],raw=payloads[digest];a(raw);used.add(digest);
   a.equal(hash(raw),digest);
   const body=JSON.parse(raw);a.equal(body.model,r.model);
   a(body.messages.some(m=>m.role==='user'&&m.content.includes(s.question)));
   a(!/panelPaths|Bearer |sk-[\w-]{16,}/i.test(raw));
 }
 const target=criteria.targets[r.caseId];
 if(target){
   const byName=new Map(s.nets.map(n=>[n.line.split(' = ')[0],n.id]));
   const missing=target.nets.filter(w=>!r.citations.includes(byName.get(w)));
   const han=(r.answer.match(/\p{Script=Han}/gu)||[]).length;
   const easy=s.audience==='beginner';
   const ok=!r.error&&r.answer&&r.model===r.reported&&r.groundStatus==='linked'&&!r.warnings.length&&
    !missing.length&&r.citations.every(id=>s.nets.some(n=>n.id===id))&&
    han>=5&&han<=(easy?180:280)&&(!easy||r.answer.split(/[。！？\n]/).filter(t=>t.trim()).length>=2)&&
    !r.review.missed.length&&r.review.clear;
   a.deepEqual(r.grade.missing,missing,key);a.equal(r.grade.chars,han);
   a.equal(r.grade.verdict,ok?'pass':'review',key);
 }else if(r.batch==='confirm'){
   a.equal(r.groundStatus,'linked');a.equal(r.grade.verdict,'pass');
   if(s.ref==='RN4'){a.match(r.answer,/并联/);a.match(r.answer,/500\s*(?:Ω|欧)/);}
   else {a.match(r.answer,/6\.6\s*(?:伏|V)/i);a.match(r.answer,/比较/);a.match(r.answer,/不.{0,6}(?:反相|反过来)/);}
 }
}
a.equal(used.size,132);a.equal(Object.keys(payloads).length,used.size);
const score=rs=>rs.filter(r=>r.grade.verdict==='pass').length+'/'+rs.length;
for(const name of ['blind','revised','final','confirm']){
 const rs=records.filter(r=>r.batch===name);
 a.equal(rs.length,name==='confirm'?12:36);
 console.log(name,score(rs),...['beginner','engineer'].map(mode=>score(rs.filter(r=>samples[r.caseId].audience===mode))));
}
for(const m of models){
 const rs=records.filter(r=>r.model===m.id);
 console.log(m.name,...['blind','revised','final','confirm'].map(b=>score(rs.filter(r=>r.batch===b))));
}
a.equal(data.verified.checks.reduce((n,c)=>n+c.contacts,0),199);
console.log('记录',seen.size,'已核对请求摘要',used.size,'服务或格式错误',records.filter(r=>r.error).length);
