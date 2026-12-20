'use strict';
const {randomUUID}=require('node:crypto'),fs=require('node:fs'),assert=require('node:assert/strict');
const {openDirect,profiles,targetFor}=require('../model/native-adapter.cjs');
const {paired,version,dir}=require('./pair-fixtures.cjs');
const {rehearse}=require('../build/test/src/rehearsal');
const {loadCore}=require('./model.cjs');
// A local fixture for each wire format. This file has no HTTP transport.
function payload(protocol,model,text){
  const content=[{type:'text',text}];
  const data={gemini:{candidates:[{content:{parts:content}}]},anthropic:{content},ollama:{message:{content:text}},
    responses:{output:[{type:'message',content:[{type:'output_text',text}]}]},cohere:{message:{content}}};
  return Response.json({model,...(data[protocol]||{choices:[{finish_reason:'stop',message:{content:text}}]})});
}
async function run(){
  const {ix,j}=paired('stm32'),core=await loadCore(),t={id:'gge11',pin:'2'},change={type:'move',net:'PC13'};
  const c7=ix.componentFor('','C7');
  const tests=['valid-envelope','conflict','bad-citation','401','offline','timeout'];
  const results=[];
  const baseline=rehearse(ix,t,change,j);
  for(const [provider,[protocol,host]] of Object.entries(profiles)){
    let job,requested=0;
    const id=targetFor(provider)?.id||'lab-chat';
    const api=openDirect({provider,key:randomUUID(),base:host||'https://adapter.invalid/v1'},core,async(_url,opts)=>{
      if(!opts.body)return Response.json({models:[{name:id,id}]});
      requested++;
      if(job==='401')return Response.json({error:'denied'},{status:401});
      if(job==='offline')throw new TypeError('Failed to fetch');
      if(job==='timeout')throw new DOMException('simulated timeout','TimeoutError');
      return payload(protocol,id,JSON.stringify({answer:job==='conflict'?'R13.2 直接接 GND，可以直接删除 R13 和 LED2。':'C7 在供电端提供短时电流。',
        citations:job==='bad-citation'?['N9999']:['N1','N2']}));
    },randomUUID);
    assert.equal((await api.list()).models[0].id,id);
    const row={provider,protocol,cases:[]};
    for(const step of tests){
      job=step;
      const ctx=core.makeAnalysisContext(ix,'component',step==='conflict'?t.id:c7.id);
      const r=await api.analyze(id,ctx,'这颗元件在这里做什么，依据是什么？',false).catch(()=>({failed:true}));
      if(job==='valid-envelope')assert.match(r.answer||'',/C7/,provider);
      else if(job==='bad-citation'||job==='conflict')assert(!r.cardSummary&&(r.failed||r.groundStatus==='unverified'),provider+' '+job);
      else assert(r.failed||r.groundStatus==='unverified',provider+' '+job);
      assert.deepEqual(rehearse(ix,t,change,j),baseline);
      assert(!baseline.available&&baseline.warning.includes('电流源'));
      row.cases.push(step);
    }
    assert.equal(requested,tests.length);results.push(row);
  }
  console.log(results.length+' profiles, '+results.length*tests.length+' mock responses; no external request.');
  fs.mkdirSync(dir+'/evidence',{recursive:true});
  fs.writeFileSync(dir+'/evidence/adapters.json',JSON.stringify({version,realProviders:0,mode:'injected offline transport; format, failures and local fallback only',results},null,2));
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
