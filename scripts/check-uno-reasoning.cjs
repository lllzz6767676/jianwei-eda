const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { requestFor } = require('../model/providers.cjs');
const { analyze } = require('./model.cjs');
const { fieldMain, loadFieldInputs, loadFieldArchive } = require('./check-field-models.cjs');

const script = 'scripts/check-uno-reasoning.cjs';
const caseIds = ['uno-on-serial', 'uno-on-io0'];
const settings = { enable_thinking: true, max_tokens: 12288 };
const timeout = 600000;
const hash = value => createHash('sha256').update(value).digest('hex');
const json = async name => JSON.parse(await fs.readFile(name, 'utf8'));

function reasoningBody(body) {
  // Reject a capability fallback that would silently turn this into a non-thinking run.
  assert(Object.hasOwn(body, 'enable_thinking') && Object.hasOwn(body, 'max_tokens'), 'API 未接受本轮推理设置。');
  return { ...body, ...settings };
}

function comparable(body) {
  const {model, ...payload} = body;
  return hash(JSON.stringify(payload));
}

async function prepare(historical = false) {
  const suiteFile = 'model/uno-cases.json';
  const inputs = historical ? await loadFieldArchive('1.8.0', suiteFile) : await loadFieldInputs({suiteFile});
  const previous = await json(path.join(__dirname,'../competition/uno-runs-v1.8.0/kimi.json'));
  const cases = caseIds.map(id => {
    const test = inputs.cases.find(row => row.input.id === id);
    const old = previous.cases.find(row => row.id === id);
    for (const key of ['netlistSha256','contextSha256','promptSha256','question']) assert.equal(test.input[key], old[key]);
    const {core} = inputs;
    assert(!core.branchProtocol(test.context,'BR-00000000-0000-4000-8000-000000000000'));
    const question = core.analysisQuery(test.context, test.input.question);
    const body = requestFor({profile:'siliconflow',protocol:'chat',model:'comparison'},core.analysisInstruction,question).body;
    assert.equal(comparable(body),old.attempts[0].comparableRequestSha256,'盲测输入或默认请求参数已变');
    return {...test, input:{...test.input, reasoningRequestSha256:comparable(reasoningBody(body))}};
  });
  assert.equal(cases[0].input.question,cases[1].input.question);
  const runnerSha256 = hash(inputs.archivedRead ? await inputs.archivedRead(script) :
    (await fs.readFile(__filename, 'utf8')).replaceAll('\r\n', '\n'));
  return {...inputs, cases, fingerprints:{...inputs.fingerprints, reasoning:{settings, caseIds, runnerSha256}}};
}

function checkRequest(report, inputs) {
  assert.equal(report.provider,'siliconflow');
  assert.equal(report.protocol,'chat');
  assert.equal(report.base,'https://api.siliconflow.cn/v1');
  assert.equal(report.timeoutMs,timeout);
  assert.equal(report.reproduction[1],script);
  assert.equal(report.cases.length,inputs.cases.length);
  for (const [i,row] of report.cases.entries()) {
    assert.equal(row.attempts[0]?.comparableRequestSha256,inputs.cases[i].input.reasoningRequestSha256,
      row.id + ' 的首轮实际出站请求与原问题、接线或推理设置不一致。');
  }
}

async function run(model, out, inputs) {
  const dest = path.resolve(out), stage = dest + '.' + randomUUID() + '.tmp';
  await fs.mkdir(path.dirname(dest),{recursive:true});
  const lockPath = dest + '.lock', lock = await fs.open(lockPath,'wx');
  try {
    try { await fs.access(dest); throw Error('报告已存在，请给新运行选择新的输出路径。'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const generate = (cfg, context, question, tap) => analyze(cfg,context,question,(url, init) => {
      const body = reasoningBody(JSON.parse(init.body));
      return tap(url,{...init,body:JSON.stringify(body)});
    });
    const report = await fieldMain(['--suite','uno','--provider','siliconflow','--model',model,'--jobs','2','--out',stage],
      {inputs, generate, env:{...process.env,READER_TIMEOUT_MS:String(timeout)}});
    report.reproduction = ['node',script,'--model',model,'--out',out];
    checkRequest(report,inputs);
    await fs.writeFile(stage,JSON.stringify(report,null,2)+'\n');
    await fs.rename(stage,dest);
    return {model, out, ...report.summary};
  } finally {
    await lock.close();
    await fs.unlink(lockPath);
  }
}

async function main() {
  const {values} = parseArgs({options:{model:{type:'string'},out:{type:'string'},plan:{type:'boolean'},
    audit:{type:'string',multiple:true},review:{type:'string'}}});
  const reports = values.audit ? await Promise.all(values.audit.map(json)) : [];
  const inputs = await prepare(reports.length > 0 && reports.every(report => report.fingerprints?.release === '1.8.0'));
  if (values.plan) {
    assert(Object.keys(values).length === 1);
    return {settings, cases:inputs.cases.map(row => row.input)};
  }
  if (values.audit) {
    assert(!values.model && !values.out);
    for (const report of reports) checkRequest(report, inputs);
    return fieldMain(['--suite','uno',...values.audit.flatMap(file => ['--audit',file]),
      ...(values.review ? ['--review',values.review] : [])],{inputs});
  }
  assert(values.model && values.out && !values.review,'用法：--plan、--audit 文件，或 --model 模型ID --out 新文件。');
  return run(values.model,values.out,inputs);
}

main().then(result => {
  console.log(JSON.stringify(result,null,2));
  if (result.valid === false) process.exitCode = 1;
}).catch(error => { console.error(error.message); process.exitCode = 1; });
