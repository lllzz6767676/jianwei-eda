const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const https = require('node:https');
const path = require('node:path');
const { createInterface } = require('node:readline');
const { Readable } = require('node:stream');
const { parseArgs } = require('node:util');
const { config, infer, requestFor } = require('../model/providers.cjs');
const { loadFieldInputs, loadFieldArchive } = require('./check-field-models.cjs');

const hash = s => createHash('sha256').update(s).digest('hex');
const read = async file => JSON.parse(await fs.readFile(file,'utf8'));
const url = 'https://api.siliconflow.cn/v1';
const endpoint = url + '/chat/completions';

// A slow inference can take over five minutes before sending its HTTP headers.
// Use the single request's deadline for the entire exchange. Never follow redirects.
function post(address, init) {
  assert.equal(address,endpoint);
  return new Promise((resolve,reject) => {
    const req = https.request(address,{method:'POST', headers:init.headers, signal:init.signal},res => {
      resolve(new Response(Readable.toWeb(res),{status:res.statusCode}));
    });
    req.on('error',reject);
    req.end(init.body);
  });
}

async function finalFromStream(response, record) {
  const answer = [], meta = {};
  let finish, done = false;
  const start = Date.parse(record.startedAt);
  record.streamEvents = 0;
  for await (const line of createInterface({input:Readable.fromWeb(response.body),crlfDelay:Infinity})) {
    if (!line.startsWith('data:')) continue;
    const data = line.slice(5).trim();
    if (data === '[DONE]') { done = true; break; }
    if (!data) continue;
    let chunk;
    try { chunk = JSON.parse(data); } catch { throw Error('无法解码流式响应。'); }
    if (chunk.error) throw Error('模型服务在传输期间报告错误。');
    if (!record.streamEvents++) {
      record.firstEventMs = Date.now()-start;
      console.log('已开始收到流式响应。');
    }
    for (const k of ['model','id','created','system_fingerprint','modelVersion','usage']) if (chunk[k] != null) meta[k]=chunk[k];
    const msg = chunk.choices?.[0];
    if (msg?.finish_reason) finish=msg.finish_reason;
    if (typeof msg?.delta?.content === 'string') answer.push(msg.delta.content);
  }
  if (!done && !finish) throw Error('流式响应未完整结束。');
  return new Response(JSON.stringify({...meta,choices:[{finish_reason:finish,message:{content:answer.join('')}}]}));
}

async function prepare(parentFile, id) {
  const parent = await read(parentFile);
  assert.equal(parent.base,url);
  assert.equal(parent.provider,'siliconflow');
  assert.deepEqual(parent.fingerprints.reasoning.settings,{enable_thinking:true,max_tokens:12288});
  const old = parent.cases.find(row => row.id === id);
  assert(old && !old.modelResult && old.attempts.length === 1 && !old.attempts[0].answer,'只补测一次未取得原文的题。');
  const suiteFile = 'model/uno-cases.json';
  const {core, cases} = parent.fingerprints.release === '1.8.0'
    ? await loadFieldArchive('1.8.0', suiteFile) : await loadFieldInputs({suiteFile});
  const item = cases.find(row => row.input.id === id);
  for (const key of ['promptSha256','netlistSha256','contextSha256','question']) assert.equal(item.input[key],old[key]);
  const query = core.analysisQuery(item.context,item.input.question);
  const cfg = {profile:'siliconflow',protocol:'chat',model:parent.model};
  const body = {...requestFor(cfg,core.analysisInstruction,query).body,...parent.fingerprints.reasoning.settings};
  const bytes = JSON.stringify(body), requestSha256 = hash(bytes);
  assert.equal(requestSha256,old.attempts[0].requestSha256,'补发正文与原始 API 请求不一致。');
  return {parent, old, core, item, query, bytes, requestSha256};
}

async function main() {
  const {values} = parseArgs({options:{report:{type:'string'},case:{type:'string'},out:{type:'string'},audit:{type:'string'},review:{type:'string'},
    stream:{type:'boolean'},after:{type:'string'}}});
  const archive = values.audit && await read(values.audit);
  const source = archive?.parentReport ?? values.report, id = archive?.caseId ?? values.case;
  assert(source && id && (archive || values.out),'请指定 --report --case --out，或 --audit 现有补测记录。');
  const {parent, old, core, item, query, bytes, requestSha256} = await prepare(source,id);
  const stream = archive ? archive.transport === 'SSE' : Boolean(values.stream);
  const after = archive?.previousFailure ?? values.after;
  if (stream) {
    assert(after,'流式补测需要指出此前保留的非流式失败记录。');
    const previous = await read(after);
    assert(previous.error && !previous.answer && previous.requestSha256 === requestSha256 && previous.caseId === id);
    if (archive) assert.equal(archive.previousFailureSha256,hash(await fs.readFile(after)));
  }
  const wireBytes = stream ? JSON.stringify({...JSON.parse(bytes),stream:true}) : bytes;
  const signature = answer => hash(JSON.stringify([old.promptSha256,answer.answer,answer.citations]));
  if (archive) {
    assert.equal(archive.model,parent.model);
    assert.equal(archive.requestSha256,hash(wireBytes));
    assert.equal(archive.parentReportSha256,hash(await fs.readFile(source)));
    assert.equal(archive.promptSha256,old.promptSha256);
    if (archive.answer) {
      assert.equal(archive.reviewSignature,signature(archive.answer));
      assert.deepEqual(core.readAnalysis(JSON.stringify(archive.answer),item.context).citations,archive.answer.citations);
      assert.equal(archive.api.reportedModel,parent.model);
      assert.equal(archive.httpStatus,200);
    } else assert(archive.error);
    const manual = values.review && archive.answer ? (await read(values.review))[parent.model]?.[id] : undefined;
    if (values.review && archive.answer) assert(manual && manual.signature === archive.reviewSignature && ['吻合','需限定','有误'].includes(manual.verdict));
    return {valid:true, model:parent.model, caseId:id, sameMessagesAndInferenceOptions:true, stream,
      readable:Boolean(archive.answer), manual:manual?.verdict};
  }
  const dest = path.resolve(values.out), tmp = dest + '.' + randomUUID() + '.tmp';
  await fs.mkdir(path.dirname(dest),{recursive:true});
  const lock = await fs.open(dest+'.lock','wx');
  try {
    try { await fs.access(dest); throw Error('补测记录已存在，请选择新的输出路径。'); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
    const cfg = config({provider:'siliconflow',protocol:'chat',base:url,model:parent.model,timeout:parent.timeoutMs});
    assert.equal(cfg.base,url);
    const record = {type:'uno-reasoning-recovery',parentReport:source,parentReportSha256:hash(await fs.readFile(source)),
      model:parent.model,caseId:id,promptSha256:old.promptSha256,requestSha256:hash(wireBytes),question:old.question,
      startedAt:new Date().toISOString(),transport:stream?'SSE':'node:https',timeoutMs:cfg.timeout};
    if (stream) Object.assign(record,{previousFailure:after,previousFailureSha256:hash(await fs.readFile(after))});
    try {
      const {text, ...api} = await infer(cfg,core.analysisInstruction,query,async (address,init) => {
        const body = JSON.stringify({...JSON.parse(init.body),...parent.fingerprints.reasoning.settings});
        assert.equal(body,bytes);
        const res = await post(address,{...init,body:wireBytes});
        record.httpStatus = res.status;
        return stream && res.ok ? finalFromStream(res,record) : res;
      });
      const parsed = core.readAnalysis(text,item.context);
      record.api = api;
      record.answer = {answer:parsed.answer,citations:parsed.citations};
      record.reviewSignature = signature(record.answer);
    } catch (e) {
      record.error = e.message;
      if (e.apiMetadata) record.api = e.apiMetadata;
    }
    record.finishedAt = new Date().toISOString();
    const serialized = JSON.stringify(record,null,2)+'\n';
    assert(!serialized.includes(cfg.key),'报告不能包含凭据。');
    await fs.writeFile(tmp,serialized,{flag:'wx'});
    await fs.rename(tmp,dest);
    return {model:record.model,caseId:id,readable:Boolean(record.answer),error:record.error};
  } finally {
    await lock.close();
    await fs.unlink(dest+'.lock');
  }
}

main().then(result => { console.log(JSON.stringify(result)); if (!result.valid && !result.readable) process.exitCode=1; })
  .catch(error => { console.error(error.message); process.exitCode=1; });
