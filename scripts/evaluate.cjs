const { createHash, randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { loadCore, analyze, ollamaIdentity, revision } = require('./model.cjs');
const { config, profiles } = require('../model/providers.cjs');
const grading = require('../model/cross-project-grading.cjs');
const vendors = require('../model/vendors.json');
const {targetFor} = require('../model/current-models.cjs');
const release = require('../extension.json').version;

const root = path.resolve(__dirname, '..');
const suiteName = 'cross-project';
const roundName = 'connectivity';
const suitePath = 'model/cross-project-cases.json';
const type = 'generated-analysis';
const schema = 3;
const hash = text => createHash('sha256').update(text).digest('hex');
const sourceFile = async file => (await readFile(path.join(root, file), 'utf8')).replaceAll('\r\n', '\n');

function applyConnectionChange(netlist, change) {
  const copy = JSON.parse(netlist);
  const components = Object.values(copy.components);
  const selected = components.filter(component => component.props?.Designator === change.ref);
  const endpoint = selected.length === 1 && selected[0].pinInfoMap?.[change.pin];
  if (!endpoint || change.from === change.to || endpoint.net !== change.from || !components.some(component => Object.values(component.pinInfoMap ?? {})
    .some(pin => pin.net === change.to))) {
    throw new Error('网表与所指定的改线场景不符 ' + change.ref + '.' + change.pin);
  }
  endpoint.net = change.to;
  return JSON.stringify(copy) + '\n';
}

async function loadEvaluationInputs(loadedCore) {
  const core = loadedCore ?? await loadCore();
  const [suite, gradingSource, evaluation, implementationSha256] = await Promise.all([
    sourceFile(suitePath), sourceFile('model/cross-project-grading.cjs'),
    sourceFile('scripts/evaluate.cjs'), revision(),
  ]);
  const { projects, cases } = JSON.parse(suite);
  const fixtures = await Promise.all(Object.entries(projects).map(async ([project, source]) => {
    const netlist = await sourceFile(source);
    return [project, { source, netlist, netlistSha256: hash(netlist), index: core.parseJlcNetlist(netlist) }];
  }));
  const fixtureById = new Map(fixtures);
  const sources = fixtures.map(([project, { source, netlistSha256 }]) => ({ project, source, netlistSha256 }));
  const scenarios = cases.map(scenario => {
    const fixture = fixtureById.get(scenario.project);
    if (!fixture) throw new Error('题目引用了不存在的公开样板 ' + scenario.project);
    const caseNetlist = scenario.change ? applyConnectionChange(fixture.netlist, scenario.change) : fixture.netlist;
    const caseIndex = scenario.change ? core.parseJlcNetlist(caseNetlist) : fixture.index;
    const context = core.makeAnalysisContext(caseIndex, scenario.scope, scenario.selector ?? '');
    const query = core.analysisQuery(context, scenario.question);
    return {
      scenario, context, review: core.reviewAnalysis, netlistSha256: hash(caseNetlist), contextSha256: hash(JSON.stringify(context)),
      promptSha256: hash(JSON.stringify([core.analysisInstruction, query])),
    };
  });
  const fingerprints = { implementationSha256, suiteSha256: hash(suite), gradingSha256: hash(gradingSource),
    evaluationSha256: hash(evaluation), netlistSha256: hash(JSON.stringify(sources)) };
  return {
    schema, release, suite: suiteName, round: roundName, source: sources.map(({ source }) => source), sources,
    ...fingerprints, grading, scenarios,
  };
}

function evidence(input) {
  const { scenario, context, promptSha256, netlistSha256, contextSha256 } = input;
  return { ...scenario, promptSha256, netlistSha256, contextSha256, truncated: context.truncated };
}

function score(input, grader, immutableAnswer, citations) {
  const facts = grader.gradeAnswer(input.scenario.id, immutableAnswer);
  const sources = grader.gradeCitations(input.scenario.id, citations, input.context.nets);
  const conflicts = input.review(input.context, immutableAnswer, citations).filter(warning => !warning.startsWith('网络引用'));
  if (conflicts.length) { facts.pass = false; facts.connectionWarnings = conflicts; }
  return { facts, sources, pass: facts.pass && sources.pass };
}

function summarize(rows) {
  return {
    total: rows.length,
    answered: rows.filter(row => typeof row.answer === 'string').length,
    factual: rows.filter(row => row.facts?.pass).length,
    cited: rows.filter(row => row.sources?.pass).length,
    passed: rows.filter(row => row.pass).length,
  };
}

function containsKey(value, key) {
  return typeof value === 'string' && typeof key === 'string' && key.length > 0 && value.includes(key);
}

function identifier(value, key) {
  return typeof value === 'string' && value.length <= 250 && /^[A-Za-z0-9_./:@+\-]*$/.test(value)
    && !containsKey(value, key) ? value : undefined;
}

function safeDiagnostic(value, key) {
  return typeof value === 'string' && value.length <= 500 && !containsKey(value, key)
    && !/<\/?(?:think|thinking)\b|reasoning_content|authorization|api[_ -]?key|\bBearer\s+\S/i.test(value) ? value : undefined;
}

function measurements(value, key) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return Object.fromEntries(Object.entries(value).flatMap(([name, count]) => {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || containsKey(name, key)
      || /authorization|api_?key|secret|password|reasoning_content|thinking/i.test(name)) return [];
    if (typeof count === 'number' && Number.isFinite(count) || count === null) return [[name, count]];
    if (typeof count === 'string' && /^\d+(?:\.\d+)?$/.test(count) && !containsKey(count, key)) return [[name, count]];
    const detail = measurements(count, key);
    return detail === undefined ? [] : [[name, detail]];
  }));
}

function responseFields(reply, key) {
  const fields = {};
  for (const name of ['responseModel', 'reportedModel', 'apiModelVersion', 'systemFingerprint', 'responseId', 'finishReason']) {
    const value = identifier(reply[name], key);
    if (value !== undefined) fields[name] = value;
  }
  const date = reply.responseCreated;
  if (Number.isSafeInteger(date) && date >= 0 || typeof date === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(date) && Number.isFinite(Date.parse(date))
    && !containsKey(date, key)) fields.responseCreated = date;
  const usage = measurements(reply.usage, key);
  if (usage !== undefined) fields.usage = usage;
  return fields;
}

function runtimeFields(reply, key) {
  const fields = responseFields(reply, key);
  if (Number.isSafeInteger(reply.attempts) && reply.attempts >= 0) fields.attempts = reply.attempts;
  if (Array.isArray(reply.attempts)) fields.attempts = reply.attempts.map(attempt => {
    const tracked = responseFields(attempt ?? {}, key);
    for (const name of ['kind', 'format', 'status', 'code']) {
      const value = identifier(attempt?.[name], key);
      if (value !== undefined) tracked[name] = value;
      else if (Number.isSafeInteger(attempt?.[name])) tracked[name] = attempt[name];
    }
    for (const name of ['durationMs', 'statusCode', 'attempt']) {
      if (Number.isSafeInteger(attempt?.[name])) tracked[name] = attempt[name];
    }
    if (typeof attempt?.success === 'boolean') tracked.success = attempt.success;
    if (typeof attempt?.querySha256 === 'string' && /^[a-f0-9]{64}$/i.test(attempt.querySha256)
      && !containsKey(attempt.querySha256, key)) tracked.querySha256 = attempt.querySha256;
    const issue = safeDiagnostic(attempt?.issue, key);
    if (issue) tracked.issue = issue;
    return tracked;
  });
  if (Array.isArray(reply.warnings)) fields.warnings = reply.warnings.map(warning => safeDiagnostic(warning, key)).filter(Boolean);
  return fields;
}

function modelIdentity(report) {
  const calls = report.cases.flatMap(row => [...(Array.isArray(row.attempts) ? row.attempts : []), row]);
  const unique = field => [...new Set(calls.map(row => row[field]).filter(Boolean))];
  const apiModels = unique('responseModel');
  const reported = unique('reportedModel');
  const apiModelVersions = unique('apiModelVersion');
  const systemFingerprints = unique('systemFingerprint');
  const observed = [apiModels, reported, apiModelVersions, systemFingerprints];
  const fixedWeights = report.protocol === 'ollama' && /^[a-f0-9]{64}$/i.test(report.digest ?? '') && report.revision === report.digest;
  return {
    kind: fixedWeights ? 'ollama-manifest' : 'api-model-alias',
    weights: fixedWeights ? 'manifest-sha256' : 'not-provided',
    requestedModel: report.model,
    sampledAt: report.startedAt,
    responseModels: apiModels,
    reportedModels: reported,
    apiModelVersions,
    systemFingerprints,
    consistentReturnedIdentifiers: observed.some(values => values.length) ? observed.every(values => values.length <= 1) : null,
    ...(fixedWeights ? { manifestSha256: report.digest } : report.revision ? { apiRevision: report.revision } : {}),
  };
}

async function auditRun(report, inputs = undefined) {
  inputs ??= await loadEvaluationInputs();
  const errors = [];
  if (!report || report.type !== type || report.schema !== inputs.schema) return { valid: false, errors: ['独立解读报告格式与题集不一致'] };
  if (report.release !== inputs.release) errors.push('发行版本不一致');
  for (const field of ['suite', 'round', 'source', 'sources']) {
    if (JSON.stringify(report[field]) !== JSON.stringify(inputs[field])) errors.push('公开题集来源不一致 ' + field);
  }
  for (const field of ['implementationSha256', 'suiteSha256', 'gradingSha256', 'evaluationSha256', 'netlistSha256']) {
    if (report[field] !== inputs[field]) errors.push('指纹不一致 ' + field);
  }
  if (!Array.isArray(report.command) || !report.command.length) errors.push('缺少复跑命令');
  if (!Array.isArray(report.cases) || report.cases.length !== inputs.scenarios.length) {
    return { valid: false, errors: [...errors, '题目数量不一致'] };
  }
  const rows = inputs.scenarios.map((input, index) => {
    const row = report.cases[index];
    const expected = evidence(input);
    for (const [key, value] of Object.entries(expected)) {
      if (JSON.stringify(row?.[key]) !== JSON.stringify(value)) errors.push(expected.id + ' 的输入不一致 ' + key);
    }
    if (row?.error && row.answer === undefined && row.pass === false) return { id: expected.id, error: row.error, pass: false };
    if (typeof row?.answer !== 'string' || !Array.isArray(row.citations)) {
      errors.push(expected.id + ' 缺少模型答案原文或引用');
      return { id: expected.id, pass: false };
    }
    const recomputed = score(input, inputs.grading, row.answer, row.citations);
    for (const key of ['facts', 'sources', 'pass']) {
      if (JSON.stringify(row[key]) !== JSON.stringify(recomputed[key])) errors.push(expected.id + ' 重算评分不一致 ' + key);
    }
    return { id: expected.id, answer: row.answer, ...recomputed };
  });
  const summary = summarize(rows);
  const identity = modelIdentity(report);
  if (JSON.stringify(report.modelIdentity) !== JSON.stringify(identity)
    || report.protocol === 'ollama' && identity.kind !== 'ollama-manifest') errors.push('模型身份记录重算不一致');
  const outcome = summary.passed === summary.total;
  const compatibilityPass = summary.answered === summary.total;
  if (report.pass !== outcome || report.compatibilityPass !== compatibilityPass
    || JSON.stringify(report.summary) !== JSON.stringify(summary)) errors.push('报告总分重算不一致');
  return { valid: errors.length === 0, pass: errors.length === 0 && outcome, compatibilityPass, errors, summary, cases: rows };
}

async function evaluateMain(argv = process.argv.slice(2), { env = process.env, generate = analyze } = {}) {
  const opts = Object.fromEntries(['suite', 'round', 'provider', 'model', 'protocol', 'base', 'vendor', 'revision', 'model-source', 'model-name', 'timeout', 'out']
    .map(key => [key, { type: 'string' }]));
  const { values: args } = parseArgs({ args: argv, options: opts });
  if (args.suite && args.suite !== suiteName) throw new Error('当前公开题集为 ' + suiteName + '。历史成绩用 npm run matrix 复核。');
  if (args.round && args.round !== roundName) throw new Error('当前评测轮次为 ' + roundName + '。历史成绩用 npm run matrix 复核。');
  const output = args.out ? path.resolve(args.out) : undefined;
  if (output && ['cloud-runs', 'cross-project-runs'].some(folder => {
    const relative = path.relative(path.join(root, 'competition', folder), output);
    return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
  })) {
    throw new Error('原报告目录已归档。新报告请存入 competition/cross-project-connectivity-runs。');
  }
  const cfg = config({...args,currentOnly:true}, env);
  const local = cfg.protocol === 'ollama' ? vendors[cfg.model] : undefined;
  const target = targetFor(cfg.profile,cfg.model);
  const known = target?.id === cfg.model ? target
    : local && { vendor: local[0], name: local[1], source: local[2] };
  const vendor = known?.vendor || args.vendor;
  if (!vendor) throw new Error('请用 --vendor 指定模型开发厂商。');
  const modelSource = known?.source || args['model-source'];
  if (modelSource) {
    const url = new URL(modelSource);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('模型来源应使用公开的 HTTPS 链接。');
  }
  const inputs = await loadEvaluationInputs();
  const identity = cfg.protocol === 'ollama' ? await ollamaIdentity(cfg) : {};
  const { scenarios, grading: grader, ...provenance } = inputs;
  const command = ['node', 'scripts/evaluate.cjs', '--suite', suiteName, '--round', roundName, '--provider', cfg.profile, '--model', cfg.model];
  if (!known) command.push('--vendor', vendor);
  if (cfg.protocol !== profiles[cfg.profile][0]) command.push('--protocol', cfg.protocol);
  if (cfg.base !== profiles[cfg.profile][1]) command.push('--base', cfg.base);
  for (const key of ['revision', 'model-name', 'model-source', 'timeout', 'out']) {
    if (args[key]) command.push('--' + key, args[key]);
  }
  const report = {
    type, ...provenance,
    startedAt: new Date().toISOString(), provider: cfg.profile, serviceBase: cfg.base, protocol: cfg.protocol, vendor,
    model: cfg.model, modelName: known?.name || args['model-name'] || cfg.model, modelSource,
    ...identity, revision: identity.digest || args.revision || '', command, cases: [],
  };
  for (const input of scenarios) {
    const row = evidence(input);
    const start = performance.now();
    try {
      const reply = await generate(cfg, input.context, input.scenario.question);
      Object.assign(row, runtimeFields(reply, cfg.key));
      const { answer, citations, model, groundStatus } = reply;
      if (typeof answer !== 'string' || !answer.trim() || !Array.isArray(citations) || !citations.every(id => typeof id === 'string')) {
        throw new Error('模型未返回可评分的原文和引用数组。');
      }
      if (containsKey(answer, cfg.key) || citations.some(id => containsKey(id, cfg.key)) || /<\/?(?:think|thinking)\b/i.test(answer)) {
        throw new Error('模型输出含有不能记录的内容。');
      }
      Object.assign(row, { answer, citations, model: identifier(model, cfg.key), groundStatus: identifier(groundStatus, cfg.key) },
        score(input, grader, answer, citations));
    } catch (error) {
      Object.assign(row, runtimeFields(error?.apiMetadata ?? {}, cfg.key),
        { error: safeDiagnostic(error?.message, cfg.key) || '模型请求失败。', pass: false });
    }
    row.durationMs = Math.round(performance.now() - start);
    report.cases.push(row);
  }
  if (identity.digest && (await ollamaIdentity(cfg)).digest !== identity.digest) throw new Error('验证途中 Ollama 模型发生变化。');
  if (await revision() !== inputs.implementationSha256) throw new Error('验证途中分析实现发生变化，请重新运行。');
  report.finishedAt = new Date().toISOString();
  report.summary = summarize(report.cases);
  report.compatibilityPass = report.summary.answered === scenarios.length;
  report.pass = report.summary.passed === scenarios.length;
  report.modelIdentity = modelIdentity(report);
  const serialized = JSON.stringify(report, null, 2);
  if (containsKey(serialized, cfg.key)) throw new Error('报告含不应记录的本机资料。');
  if (output) {
    const temporary = output + '.' + randomUUID() + '.tmp';
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(temporary, serialized + '\n', { flag: 'wx' });
    await rename(temporary, output);
    console.log(vendor + ' · ' + cfg.model + ' · 可读 ' + report.summary.answered + '/' + scenarios.length
      + ' · 事实 ' + report.summary.factual + '/' + scenarios.length
      + ' · 引用 ' + report.summary.cited + '/' + scenarios.length + ' · 同时通过 ' + report.summary.passed + '/' + scenarios.length);
  } else console.log(serialized);
  if (!report.pass) process.exitCode = 1;
  return report;
}

if (require.main === module) evaluateMain().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { applyConnectionChange, loadEvaluationInputs, auditRun, evaluateMain };
