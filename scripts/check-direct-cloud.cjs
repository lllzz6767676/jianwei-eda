'use strict';
// Opt-in, single-generation test for the packaged panel. No credentials or
// private drawings are stored by this script. Default and --replay are
// offline. Use --prepare for the list and prompt check, --once to generate.
const fs=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {createHash,randomUUID}=require('node:crypto');
const {pathToFileURL}=require('node:url');
const JSZip=require('jszip');
const {startBrowser,until}=require('./browser-test.cjs');
const {readCircuit,loadCore}=require('./model.cjs');

const key=(process.env.SILICONFLOW_API_KEY||'').trim();
delete process.env.SILICONFLOW_API_KEY;
const root=path.resolve(__dirname,'..');
const sha=x=>createHash('sha256').update(x).digest('hex');
const provider='https://api.siliconflow.cn/v1';
const model='deepseek-ai/DeepSeek-V4.1-Flash';
const question='请说明 C7 在这块板上的作用，分别写明 C7.1 和 C7.2 的实际网名。第一次装板能不能省掉它？不装后主控还会有供电吗？哪些影响必须实测才能确定？';
const exe=process.argv[3]||'lceda-pro.exe';
const mode=process.argv[2];
const aliases=['--once','--prepare'];
const placeholder='test-connection-'+randomUUID();
const check=(ok,message)=>{if(!ok)throw new Error(message);};
let failedStep='initialization',chargedRequests=0;
function safe(content){
  return !content.includes(key)&&!content.includes(placeholder)&&!/\b(?:sk|pk)-[a-z0-9_-]{15,}|Bearer\s+[A-Za-z0-9_-]{8,}/i.test(content);
}
function cli(args,stdin=''){
  // The request program only travels over stdin. Never put it in the
  // command line, in temporary source files, diagnostics, or test records.
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,args,{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
    const timeout=setTimeout(()=>child.kill(),255000);
    let bytes=0;
    const chunks=[];
    child.stderr.resume();
    child.stdout.on('data',block=>{
      bytes+=block.length;
      if(bytes<=4*1024*1024)chunks.push(block);
    });
    child.on('error',()=>{clearTimeout(timeout);reject(Error('client launch'));});
    child.stdin.on('error',()=>{});
    child.once('close',()=>{
      clearTimeout(timeout);
      try{
        const result=JSON.parse(Buffer.concat(chunks).toString('utf8').trim());
        if(result.ok)return resolve(result.value);
      }catch{}
      reject(Error('CLI '+args[0]+' failed'));
    });
    child.stdin.end(stdin);
  });
}
// Offline regression for the one captured answer. Report technical
// completion and human review separately. Do not promote this case to a
// general rule that all parallel capacitors are optional or mandatory.
async function replay(){
  failedStep='offline evidence';
  const dir=path.join(root,'competition/cloud-c7-v2.10.0');
  const raw=await fs.readFile(path.join(dir,'test.json'));
  check(sha(raw)==='833dbb4fc2ea709d8ab4c2b84c64d535f6f9ce514023fdc9eb3c86f0e6a6bd51','original receipt');
  check(sha(await fs.readFile(path.join(dir,'panel.png')))==='c30ae6fe68f2716fd91e7341d1c29ae64bc9280e19556c236394d7148508aab3','screenshot');
  const receipt=JSON.parse(raw);
  check(receipt.model===model&&receipt.reportedModel===model&&receipt.provider===provider,'provider or model');
  check(receipt.question===question&&receipt.finishReason==='stop','prompt or completion');
  check(receipt.requests.length===2&&receipt.requests[0].method==='GET'&&!receipt.requests[0].hasBody&&receipt.requests[1].method==='POST'
    &&receipt.requests.every(r=>r.status===200)&&receipt.panel.extra===0,'expected exactly one generation');
  const usage=receipt.tokens;
  check(usage.prompt_tokens+usage.completion_tokens===usage.total_tokens,'usage');
  const file=path.join(root,receipt.fixture);
  check(sha(await fs.readFile(file))===receipt.netlistHash,'same public input');
  check(sha(await fs.readFile(path.join(root,receipt.artifact)))===receipt.sha256,'same EEXT');
  const [index,core]=await Promise.all([readCircuit(file),loadCore()]);
  const cap=index.componentFor('','C7'),mcu=index.componentFor('','U1');
  const ctx=core.makeAnalysisContext(index,'component',cap.id);
  const answer=core.readAnalysis(receipt.answerRaw,ctx,false);
  check(answer.answer===receipt.parsed.answer&&receipt.panel.response.includes(answer.answer)&&receipt.panelMatches,'panel did not display answer');
  check(JSON.stringify(ctx.nets)===JSON.stringify(receipt.nets)&&answer.citations.length===2,'matching reference set');
  const rails=['3V3','GND'].map(label=>[...index.nets.values()].find(n=>n.name===label));
  check(cap.value==='100nF'&&index.componentNets.get(cap.id).length===2,'component parameters');
  for(const [i,pin] of [[0,'2'],[1,'1']]){
    const net=rails[i];
    const ref=ctx.nets.find(n=>n.line.startsWith(net.name+' = '));
    check(ref && answer.citations.includes(ref.id)&&net.endpoints.some(e=>e.componentId===cap.id&&e.pin===pin),'reference');
    check(answer.answer.includes('C7.'+pin+' 接 '+ref.id+'（'+net.name+'）'),'pin statement');
    // Open both capacitor pads. Verify which MCU pins stay on each net.
    const remaining=net.endpoints.filter(e=>e.componentId!==cap.id);
    const pins=remaining.filter(e=>e.componentId===mcu.id).map(e=>Number(e.pin)).sort((a,b)=>a-b);
    check(pins.join(',')===(i===0?'9,24,36,48':'8,23,35,47'),'remaining supply pins');
    console.log(ref.id,net.name,'C7.'+pin,'→ U1',pins.join(', '));
  }
  const parallel=[...index.components.values()].filter(c=>c.value==='100nF'&&rails.every(n=>n.endpoints.some(e=>e.componentId===c.id)));
  const card=core.lookupCard(index,'component:C7');
  check(/第一次装板建议保留/.test(card.beginner),'local recommendation');
  check(answer.answer.includes('第一次装板可以省掉它'),'recorded issue');
  console.log('公开网表中同接两条电源线的 100 nF 电容',parallel.map(c=>c.ref).join('、'));
  console.log('历史记录核对完成。一次真实生成，接线引用正确。首板省装建议证据不足，人工复核未通过。本次回放未调用云模型。');
}
async function main(){
  if(!mode||mode==='--replay')return replay();
  check(aliases.includes(mode)&&!!key&&/^[!-~]+$/.test(key),'use --prepare or --once with a configured SiliconFlow account');
  const dir=await fs.mkdtemp(path.join(root,'build/host/cloud-c7-'));
  console.log('Local run',path.relative(root,dir));
  const version=require('../extension.json').version;
  const artifact='build/dist/marketplace/schematic-reader_v'+version+'.eext';
  const fixture='tests/fixtures/host-netlist.json';
  const pack=await fs.readFile(path.join(root,artifact));
  const digest=sha(pack);
  const sums=await fs.readFile(path.join(root,'competition/checksums.txt'),'utf8');
  check(sums.split(/\r?\n/).includes(digest+'  '+artifact),'unexpected package');
  const netlistHash=sha(await fs.readFile(path.join(root,fixture)));
  check(netlistHash==='c6ec380f40e6bca98ad3c984f1a36093bcb3991e2f1e94d68fbab60b0e605497','only the fixed public sample is allowed');
  const [core,index,archive]=await Promise.all([loadCore(),readCircuit(path.join(root,fixture)),JSZip.loadAsync(pack,{checkCRC32:true})]);
  const selected=core.makeAnalysisContext(index,'component',index.componentFor('','C7').id);
  check(sha(JSON.stringify(selected))==='a7a640a8c6c9a89f13d95e85b89c91621cf5103f9ec71d25ac556dfce46e82e3','selection changed');
  const view={mode:'both',card:core.lookupCard(index,'component:C7'),analysis:{selected,board:core.makeAnalysisContext(index,'board')}};
  for(const file of ['index.html','panel.js','theme.css','panel.css','assembly.css','questions.css']){
    const text=await archive.file('iframe/'+file).async('string');
    await fs.writeFile(path.join(dir,file),file==='index.html'?text.replaceAll('"/iframe/','"./'):text);
  }
  const report={version,artifact,sha256:digest,fixture,netlistHash,provider,model,question,
    startedAt:new Date().toISOString(),nets:selected.nets,transport:'Packaged Edge panel → EDA CLI sys_ClientUrl.request → SiliconFlow',requests:[]};
  const save=async()=>{
    const json=JSON.stringify(report,null,2)+'\n';
    check(safe(json),'unexpected reflected data');
    await fs.writeFile(path.join(dir,'test.json'),json);
  };
  failedStep='open empty EDA CLI session';
  const before=await cli(['session','list']);
  let id;
  try{
    const created=await cli(['open','--headless','true']);
    check(created.sessionId&&!before.some(s=>s.sessionId===created.sessionId),'session conflict');
    id=created.sessionId;
    const session=(await cli(['session','list'])).find(s=>s.sessionId===id);
    check(session?.origin==='cli'&&session.headless&&!session.path,'session isolation');
    const {cdp,evaluate:ev,errors,close}=await startBrowser();
    try{
      failedStep='open packaged panel';
      await cdp('Network.enable');
      await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
      await cdp('Page.enable');
      await cdp('Emulation.setDeviceMetricsOverride',{width:510,height:970,deviceScaleFactor:1.25,mobile:false});
      await cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+function(){
        window.queue=[];
        window.eda={
          sys_MessageBus:{subscribe:(_,cb)=>{window.showCircuit=cb;return {cancel(){}};},publish:()=>{}},
          sys_Storage:{getExtensionUserConfig:()=>undefined,setExtensionUserConfig:async()=>false},
          sys_ClientUrl:{request:(url,method,body,options)=>new Promise(resolve=>{
            window.queue.push({url,method,body,options});
            window.reply=r=>resolve(Response.json(r.data,{status:r.status}));
          })},
        };
      }.toString()+')()'});
      await cdp('Page.navigate',{url:pathToFileURL(path.join(dir,'index.html')).href});
      await until(()=>ev(()=>!!window.showCircuit),'open panel');
      await ev((v,token)=>{
        showCircuit(v);
        document.querySelector('#jw-ai-open').click();
        const set=(n,val,e)=>{const el=document.querySelector('[name="'+n+'"]');el.value=val;el.dispatchEvent(new Event(e,{bubbles:true}));};
        set('apiProvider','siliconflow','change');set('apiSecret',token,'input');
        document.querySelector('[name=apiConnect]').click();
      },view,placeholder);
      async function forward(method,route){
        failedStep='validate '+method;
        const req=await until(()=>ev(()=>window.queue.shift()),'wait for '+method);
        check(req.method===method&&req.url===provider+route,'unexpected destination');
        check(req.options?.headers?.Authorization==='Bearer '+placeholder,'header mismatch');
        const post=method==='POST';
        const reqRecord={method,route,hasBody:!!req.body};
        if(post){
          check(chargedRequests===0&&report.requests.length===1,'one request only');
          check(safe(req.body)&&!/\b[A-Za-z]:\\|\/Users\//i.test(req.body),'request safety');
          const b=JSON.parse(req.body);
          check(b.model===model&&b.stream===false&&b.max_tokens<=4096&&b.enable_thinking===false&&
            b.messages.length===2&&b.messages[1].content.includes(question)&&req.body.includes('C7.1')&&req.body.includes('C7.2'),'unexpected payload');
          reqRecord.sha256=sha(req.body);reqRecord.maxTokens=b.max_tokens;
          reqRecord.thinking=b.enable_thinking;
          if(mode==='--prepare'){
            console.log('Payload ready. No generation.',JSON.stringify(reqRecord));
            return;
          }
          chargedRequests++;
        } else check(!req.body&&report.requests.length===0,'list should have no body');
        report.requests.push(reqRecord);
        await save();
        failedStep='SDK '+method+' transport';
        const start=performance.now();
        req.options.headers.Authorization='Bearer '+key;
        const code=[
          'if(await eda.dmt_Project.getCurrentProjectInfo())throw Error("Expected empty session.");',
          'const request='+JSON.stringify(req)+';',
          'const r=await eda.sys_ClientUrl.request(request.url,request.method,request.body,request.options);',
          'return {status:r.status,version:eda.sys_Environment.getEditorCurrentVersion(),data:r.ok?await r.json():null};',
        ].join('\n');
        const response=await cli(['invoke','--session',id,'--code-file','-','--timeout',post?'242000':'14500'],code);
        reqRecord.elapsedMs=Math.round(performance.now()-start);
        reqRecord.status=response.status;
        report.eda=response.version;
        console.log('SDK',method,response.status,'ms',reqRecord.elapsedMs);
        check(response.status===200&&response.data&&safe(JSON.stringify(response.data)),'provider response');
        if(post){
          const data=response.data;
          const text=data.choices?.[0]?.message?.content;
          check(typeof text==='string'&&text.length>0,'empty model result');
          report.reportedModel=String(data.model||'');
          report.finishReason=data.choices[0].finish_reason;
          report.answerRaw=text;
          const usage=data.usage||{};
          report.tokens=Object.fromEntries(['prompt_tokens','completion_tokens','total_tokens'].filter(k=>Number.isSafeInteger(usage[k])).map(k=>[k,usage[k]]));
          if(Number.isSafeInteger(usage.prompt_tokens_details?.cached_tokens))report.tokens.cached=usage.prompt_tokens_details.cached_tokens;
          report.generatedAt=new Date().toISOString();
          await save();
        }
        await ev(r=>window.reply(r),response);
        return response.data;
      }
      await forward('GET','/models?type=text&sub_type=chat');
      failedStep='choose a verified model';
      await until(()=>ev(()=>document.querySelector('.ask-connection')?.dataset.state==='ok'),'verified catalog');
      const selection=await ev((m,q)=>{
        const el=n=>document.querySelector('[name="'+n+'"]');
        const set=(n,v,e)=>{el(n).value=v;el(n).dispatchEvent(new Event(e,{bubbles:true}));};
        set('primary',m,'change');set('second','','change');set('scope','selected','change');set('question',q,'input');
        return {count:el('primary').options.length,primary:el('primary').value,second:el('second').value,scope:el('scope').value,
          queued:window.queue.length,disabled:document.querySelector('#ask form [type=submit]').disabled};
      },model,question);
      console.log('List',selection.count,'models. Selected',selection.primary===model,'single',!selection.second,'scope',selection.scope,'disabled',selection.disabled);
      check(selection.primary===model&&!selection.second&&!selection.queued&&!selection.disabled&&selection.scope==='selected','model choice');
      report.offeredChatModels=selection.count;
      await ev(()=>document.querySelector('#ask form').requestSubmit());
      await forward('POST','/chat/completions');
      if(mode==='--prepare')return;
      failedStep='verify answer in panel';
      await until(()=>ev(()=>!!window.queue.length || ['review','done','partial','failed'].includes(document.querySelector('.reader-indicator')?.dataset.state)),'panel completion',12000);
      const visible=await ev(()=>{
        document.querySelector('#ask details').open=true;
        document.querySelectorAll('.ask-answer details').forEach(d=>d.open=true);
        document.querySelector('#ask').scrollIntoView({block:'nearest'});
        return {state:document.querySelector('.reader-indicator')?.dataset.state,
          response:document.querySelector('.ask-answer').innerText,extra:window.queue.length};
      });
      check(safe(visible.response),'sensitive reflection');
      report.panel=visible;
      const parsed=core.readAnalysis(report.answerRaw,selected,false);
      report.parsed={answer:parsed.answer,citations:parsed.citations,groundStatus:parsed.groundStatus,
        warnings:core.reviewAnalysis(selected,parsed.answer,parsed.citations)};
      report.panelMatches=visible.response.includes(parsed.answer);
      report.uiErrors=errors.length;
      await save();
      const shot=await cdp('Page.captureScreenshot',{format:'png'});
      await fs.writeFile(path.join(dir,'panel.png'),Buffer.from(shot.data,'base64'));
      check(!visible.extra&&report.panelMatches&&visible.state==='done'&&!errors.length,'panel result');
      check(parsed.citations.includes('N1')&&parsed.citations.includes('N2')&&!report.parsed.warnings.length,'citations');
      console.log('Panel transport verified. Assembly advice needs independent review.',visible.state,report.reportedModel,JSON.stringify(report.tokens));
    }finally{await close();}
  }finally{
    if(id){
      const s=(await cli(['session','list'])).find(x=>x.sessionId===id);
      if(s?.origin==='cli'&&s.headless&&!s.path)await cli(['session','close','--session',id,'--destroy']);
      const live=new Set((await cli(['session','list'])).filter(x=>x.status==='alive').map(x=>x.sessionId));
      report.sessionsPreserved=!live.has(id)&&before.every(x=>x.status!=='alive'||live.has(x.sessionId));
      await save();
      check(report.sessionsPreserved,'close session');
    }
  }
}
main().catch(()=>{console.error('Test stopped at',failedStep,'generation requests dispatched:',chargedRequests);process.exitCode=1;});
