const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdir, open, readFile, unlink } = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { loadCrossProjectConnectivity, loadFrozenEvidenceHelper } = require('./evaluate-history.cjs');
const models = require('./cloud-216/gateway-history.json');

const root = path.resolve(__dirname, '..');
const targetFolder = path.join(root, 'competition', 'evidence-trial-runs');
const ids = ['status-original', 'status-rewired'];
const allowedModels = new Set([
  'deepseek-ai/DeepSeek-V4.1-Flash', 'zai-org/GLM-5.3-Flash', 'Qwen/Qwen3.8-27B', 'moonshotai/Kimi-K2.7-Code',
]);
const hash = data => createHash('sha256').update(data).digest('hex');
const digest = data => hash(JSON.stringify(data));

async function prepareTrial() {
  const [frozen, helper, runner] = await Promise.all([
    loadCrossProjectConnectivity(), loadFrozenEvidenceHelper(), readFile(__filename, 'utf8'),
  ]);
  const { core, grading } = frozen;
  const cases = ids.map(id => {
    const base = frozen.scenarios.find(input => input.scenario.id === id);
    const { question, project, change } = base.scenario;
    const ctx = helper.withCircuitEvidence(base.context);
    assert.equal(core.validAnalysisContext(ctx), true);
    assert.deepEqual({ ...ctx, anchors: base.context.anchors }, base.context);
    assert.deepEqual(ctx.anchors.slice(0, base.context.anchors.length), base.context.anchors);
    const attachedEvidence = ctx.anchors.slice(base.context.anchors.length);
    assert(attachedEvidence.length, '没有可供模型复核的网表证据');
    const query = core.analysisQuery(ctx, question);
    return { ctx, query, input: {
      id, project, question, ...(change ? { change } : {}), netlistSha256: base.netlistSha256,
      originalContextSha256: base.contextSha256, originalPromptSha256: base.promptSha256,
      contextSha256: digest(ctx), promptSha256: digest([core.analysisInstruction, query]),
      nets: ctx.nets, attachedEvidence,
    } };
  });
  assert.equal(cases[0].input.question, cases[1].input.question);
  const manifest = {
    release: frozen.release, promptCommit: frozen.commit, evidenceCommit: helper.commit,
    source: frozen.sources.find(item => item.project === 'status-indicator'),
    implementationSha256: frozen.implementationSha256, suiteSha256: frozen.suiteSha256, gradingSha256: frozen.gradingSha256,
    dependencies: helper.dependencies, runnerSha256: hash(runner.replaceAll('\r\n', '\n')),
  };
  return { core, grading, providers: helper.providers, cases, manifest, manifestSha256: digest(manifest) };
}

function score(trial, scenario, answer, citations) {
  const facts = trial.grading.gradeAnswer(scenario.input.id, answer);
  const sources = trial.grading.gradeCitations(scenario.input.id, citations, scenario.ctx.nets);
  const warnings = trial.core.reviewAnalysis(scenario.ctx, answer, citations);
  const conflicts = warnings.filter(warning => !warning.startsWith('网络引用'));
  if (conflicts.length) { facts.pass = false; facts.connectionWarnings = conflicts; }
  return { facts, sources, warnings, pass: facts.pass && sources.pass };
}

function responseInfo(reply) {
  const info = {};
  for (const field of ['responseModel', 'reportedModel', 'apiModelVersion', 'systemFingerprint', 'responseId', 'finishReason']) {
    if (typeof reply[field] === 'string' && /^[A-Za-z0-9_./:@+\-]{1,250}$/.test(reply[field])) info[field] = reply[field];
  }
  if (Number.isSafeInteger(reply.responseCreated)) info.responseCreated = reply.responseCreated;
  if (reply.usage) info.usage = reply.usage;
  return info;
}

function safeError(error) {
  const message = error?.message;
  return typeof message === 'string' && (/^HTTP \d{3} · /.test(message) ||
    /^模型|^等待模型超时|^无法读取模型服务/.test(message)) && message.length <= 260
    ? message : '模型返回的正文不能记录。';
}

function summarize(rows) {
  return {
    calls: rows.reduce((total, row) => total + row.calls, 0),
    readable: rows.filter(row => typeof row.answer === 'string').length,
    factual: rows.filter(row => row.facts?.pass).length,
    cited: rows.filter(row => row.sources?.pass).length,
    passed: rows.filter(row => row.pass).length,
  };
}

async function runTrial(model, trial, { env = process.env, transport = fetch, output } = {}) {
  if (!allowedModels.has(model)) throw new Error('请指定这次已登记的四款模型之一。');
  if (transport === fetch && model !== require('../model/current-models.cjs').targetFor('siliconflow').id)
    throw new Error('归档测试的旧型号已停用。当前测试请用 scripts/cloud-218/run.cjs。');
  const identity = models.find(entry => entry.id === model);
  const { config, infer, profiles, requestFor } = trial.providers;
  const [protocol, base] = profiles.siliconflow;
  const cfg = config({ provider: 'siliconflow', protocol, base, model }, { SILICONFLOW_API_KEY: env.SILICONFLOW_API_KEY });
  const { messages, model: _id, ...parameters } = requestFor(cfg, trial.core.analysisInstruction, '').body;
  const report = {
    schema: 1, type: 'evidence-assisted-analysis', manifest: trial.manifest, manifestSha256: trial.manifestSha256,
    provider: cfg.profile, serviceBase: cfg.base, protocol: cfg.protocol, parameters, vendor: identity.vendor, model,
    modelSource: identity.source, startedAt: new Date().toISOString(), weights: 'not-provided',
    command: ['node', 'scripts/evidence-trial.cjs', '--model', model, ...(output ? ['--out', output] : [])],
    cases: [],
  };
  for (const scenario of trial.cases) {
    const row = { ...scenario.input, calls: 0 };
    try {
      const reply = await infer(cfg, trial.core.analysisInstruction, scenario.query, (url, options) => {
        assert.equal(row.calls, 0, '同一题只能发送一次 API 请求');
        row.calls++;
        return transport(url, options);
      });
      Object.assign(row, responseInfo(reply));
      const { answer, citations } = trial.core.readAnalysis(reply.text, scenario.ctx);
      if (answer.includes(cfg.key) || citations.some(id => id.includes(cfg.key)) || /<\/?(?:think|thinking)\b/i.test(answer)) {
        throw new Error('答案含不能记录的内容。');
      }
      Object.assign(row, { answer, citations }, score(trial, scenario, answer, citations));
    } catch (error) {
      Object.assign(row, responseInfo(error.apiMetadata ?? {}), { error: safeError(error), pass: false });
    }
    report.cases.push(row);
  }
  report.finishedAt = new Date().toISOString();
  report.summary = summarize(report.cases);
  if (JSON.stringify(report).includes(cfg.key)) throw new Error('报告含不能记录的本机信息。');
  return report;
}

function auditTrial(report, trial) {
  assert.equal(report.type, 'evidence-assisted-analysis');
  assert.equal(report.schema, 1);
  assert(allowedModels.has(report.model));
  assert.deepEqual(report.manifest, trial.manifest);
  assert.equal(report.manifestSha256, trial.manifestSha256);
  assert.equal(report.cases.length, trial.cases.length);
  for (const [index, row] of report.cases.entries()) {
    const scenario = trial.cases[index];
    for (const [key, value] of Object.entries(scenario.input)) assert.deepEqual(row[key], value, scenario.input.id + ' ' + key);
    assert.equal(row.calls, 1);
    if (typeof row.answer === 'string') {
      const expected = score(trial, scenario, row.answer, row.citations);
      for (const [field, value] of Object.entries(expected)) assert.deepEqual(row[field], value, scenario.input.id + ' ' + field);
    } else {
      assert.equal(typeof row.error, 'string');
      assert.equal(row.pass, false);
    }
  }
  assert.deepEqual(report.summary, summarize(report.cases));
  return report.summary;
}

async function main(argv = process.argv.slice(2)) {
  const { values: args } = parseArgs({ args: argv, options: {
    plan: { type: 'boolean' }, audit: { type: 'string' }, model: { type: 'string' }, out: { type: 'string' },
  } });
  const trial = await prepareTrial();
  if (args.plan) {
    console.log(JSON.stringify({ manifest: trial.manifest, manifestSha256: trial.manifestSha256, cases: trial.cases.map(s => s.input) }, null, 2));
    return;
  }
  if (args.audit) {
    const report = JSON.parse(await readFile(args.audit, 'utf8'));
    console.log(report.model, JSON.stringify(auditTrial(report, trial)));
    return;
  }
  const output = args.out && path.resolve(args.out);
  if (!output || path.dirname(output) !== targetFolder || !output.endsWith('.json') || !allowedModels.has(args.model)) {
    throw new Error('需要 --model 和 --out competition/evidence-trial-runs/文件名.json。');
  }
  await mkdir(targetFolder, { recursive: true });
  const file = await open(output, 'wx');
  let saved = false;
  try {
    const report = await runTrial(args.model, trial, { output: args.out });
    await file.writeFile(JSON.stringify(report, null, 2) + '\n');
    saved = true;
    console.log(report.vendor, report.model, JSON.stringify(report.summary));
    if (report.summary.passed !== trial.cases.length) process.exitCode = 1;
  } finally {
    await file.close();
    if (!saved) await unlink(output);
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { auditTrial, prepareTrial, runTrial };
