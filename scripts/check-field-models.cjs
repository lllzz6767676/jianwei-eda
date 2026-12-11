const { createHash, randomUUID } = require('node:crypto');
const { mkdir, readFile, rename, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { applyConnectionChange } = require('./evaluate.cjs');
const { analyze, loadCore, revision } = require('./model.cjs');
const { config, profiles, readReply } = require('../model/providers.cjs');

const root = path.resolve(__dirname, '..');
const release = require('../extension.json').version;
const schema = 1;
const type = 'field-model-comparison';
const suite = 'model/field-cases.json';
const hash = value => createHash('sha256').update(value).digest('hex');
const textHash = value => hash(JSON.stringify(value ?? null));
const logicalText = value => value.replaceAll('\r\n', '\n');
const text = async file => logicalText(await readFile(path.join(root, file), 'utf8'));
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const branchNonce = /支路核对编号 (BR-[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})/i;

function need(condition, message) {
  if (!condition) throw new Error(message);
}

function patterns(rows, kind, caseId) {
  need(Array.isArray(rows), caseId + ' 的 ' + kind + ' 必须为数组。');
  const ids = new Set();
  return rows.map(row => {
    need(row && typeof row.id === 'string' && row.id && typeof row.label === 'string' && row.label && !ids.has(row.id),
      caseId + ' 的 ' + kind + ' 缺少唯一编号或说明。');
    ids.add(row.id);
    const pattern = value => {
      need(typeof value === 'string' && value.length, caseId + ' 的 ' + row.id + ' 缺少匹配表达式。');
      return new RegExp(value, 'iu');
    };
    if (kind === 'conflicts') {
      return { ...row, pattern: pattern(row.pattern), ignore: row.ignore ? pattern(row.ignore) : undefined };
    }
    const all = row.all ?? [];
    const any = row.any ?? [];
    need(Array.isArray(all) && Array.isArray(any) && all.length + any.length > 0,
      caseId + ' 的 ' + row.id + ' 没有可核对的事实。');
    return { ...row, all: all.map(pattern), any: any.map(pattern) };
  });
}

function expectedNetworks(index, context, rows, caseId) {
  need(Array.isArray(rows) && rows.length, caseId + ' 未指定网表依据。');
  return rows.map(({ net, pins }) => {
    need(typeof net === 'string' && net && Array.isArray(pins) && pins.length &&
      pins.every(pin => typeof pin === 'string' && /^[^\s.]+\.[^\s.]+$/.test(pin)), caseId + ' 的网名或引脚格式有误。');
    const sameNet = [...index.nets.values()].filter(wire => {
      if ((wire.name || wire.id) !== net) return false;
      const actualPins = wire.endpoints.map(endpoint => index.components.get(endpoint.componentId)?.ref + '.' + endpoint.pin);
      return pins.every(pin => actualPins.includes(pin));
    });
    need(sameNet.length === 1, caseId + ' 的证据与完整网表不符 ' + net + ' / ' + pins.join('、'));
    const visible = context.nets.filter(({ line }) => {
      const [label, endpoints] = line.split(' = ', 2);
      return (label === net || label?.startsWith(net + ' [')) && endpoints &&
        pins.every(pin => new RegExp('(?:^|, )' + escape(pin) + '(?=$|[ (,])').test(endpoints));
    });
    need(visible.length === 1, caseId + ' 的依据未完整出现在发送给模型的网表节选中 ' + net + ' / ' + pins.join('、'));
    return { net, pins, citation: visible[0].id, line: visible[0].line };
  });
}

async function loadFieldInputs({ read = text, core, implementation, suiteFile = suite, releaseVersion = release } = {}) {
  const [source, loaded, codeVersion, script, mutation] = await Promise.all([
    read(suiteFile), core ?? loadCore(), implementation ?? revision(),
    read('scripts/check-field-models.cjs'), read('scripts/evaluate.cjs'),
  ]);
  const manifest = JSON.parse(source);
  need(manifest.boards && typeof manifest.boards === 'object' && !Array.isArray(manifest.boards) &&
    Array.isArray(manifest.cases) && manifest.cases.length > 0, '题目清单缺少工程或题目。');
  const boards = Object.fromEntries(await Promise.all(Object.entries(manifest.boards).map(async ([key, { netlist: file }]) => {
    need(typeof file === 'string' && file && !path.isAbsolute(file) && !file.split(/[\\/]/).includes('..'), '网表路径须位于项目内。');
    const data = await read(file);
    return [key, { file, data, index: loaded.parseJlcNetlist(data) }];
  })));
  const ids = new Set();
  const cases = manifest.cases.map(row => {
    const { id, board, ref, change, expected } = row;
    const question = row.question?.trim();
    const scope = row.scope ?? 'component';
    need(typeof id === 'string' && id && !ids.has(id) && Object.hasOwn(boards, board) &&
      ['component', 'net', 'board'].includes(scope) && (scope === 'board' || typeof ref === 'string' && ref) &&
      question && question.length <= 480 && expected, '题目缺少唯一编号、网表、对象、提问或人工期望。');
    ids.add(id);
    const origin = boards[board];
    if (change) {
      need(manifest.cases.some(original => !original.change && original.board === board && original.ref === ref &&
        (original.scope ?? 'component') === scope && original.question?.trim() === question),
      id + ' 的改线题缺少提问完全相同的原接线题。');
    }
    const data = change ? applyConnectionChange(origin.data, change) : origin.data;
    const index = change ? loaded.parseJlcNetlist(data) : origin.index;
    const context = loaded.makeAnalysisContext(index, scope, ref ?? '');
    need(loaded.validAnalysisContext(context), id + ' 的接线数据不符合模型输入要求。');
    const facts = patterns(expected.facts, 'facts', id);
    need(facts.length, id + ' 未指定需要核对的关键事实。');
    const query = loaded.analysisQuery(context, question);
    const input = { id, board, ref: ref ?? '', scope, question, ...(change ? { change } : {}),
      netlistSha256: hash(data), contextSha256: textHash(context), querySha256: hash(query),
      promptSha256: textHash([loaded.analysisInstruction, query]),
      componentCount: context.componentCount, netCount: context.netCount, truncated: context.truncated,
      evidence: expectedNetworks(index, context, expected.evidence, id) };
    return { input, context, facts, conflicts: patterns(expected.conflicts ?? [], 'conflicts', id) };
  });
  return { core: loaded, cases, fingerprints: { release: releaseVersion, implementationSha256: codeVersion, suiteSha256: hash(source),
    evaluationSha256: textHash([script, mutation]),
    boards: Object.fromEntries(Object.entries(boards).map(([key, { file, data }]) => [key, { file, sha256: hash(data) }])) } };
}

// Re-run archived answers against the version that generated them.
const fieldSnapshots = {
  '1.7.1': '200c857dc45c44c714999267ac44af1e4c8acfc9',
  '1.8.0': 'b7d656c53ff07d407cc26aa2718f2b99c386c8de',
};
const archivedInputs = new Map();
function loadFieldArchive(version, suiteFile = suite) {
  need(Object.hasOwn(fieldSnapshots, version), '缺少版本 ' + version + ' 的历史复核资料。');
  const key = version + ':' + suiteFile;
  if (!archivedInputs.has(key)) archivedInputs.set(key, (async () => {
    const {fileReader, archivedModule} = require('./evaluate-history.cjs');
    const read = await fileReader(fieldSnapshots[version], 'v' + version + ' 实测');
    const files = ['extension.json', 'src/circuit.ts', 'src/analysis.ts', 'src/answer-evidence.ts', 'src/explanations.ts',
      'src/calculations.ts', 'src/passive-evidence.ts', ...(version === '1.7.1' ? [] : ['src/resistor-arrays.ts']),
      'model/providers.cjs', 'model/cloud-models.json', 'scripts/model.cjs'];
    const bytes = await Promise.all(files.map(read));
    const digest = createHash('sha256');
    files.forEach((name,i) => digest.update(name + '\0' + bytes[i] + '\0'));
    const inputs = await loadFieldInputs({ read, core: archivedModule(read, "export * from './src/model-core.ts'"),
      implementation: digest.digest('hex'), releaseVersion: version, suiteFile });
    return { ...inputs, archivedRead: read };
  })());
  return archivedInputs.get(key);
}
const loadField171 = () => loadFieldArchive('1.7.1');

function score(fieldCase, answer, citations, warnings, reviewPending = false) {
  const normalize = source => source.normalize('NFKC').replace(/[`*]/g, '');
  const clean = normalize(answer);
  const clauses = answer.match(/[^。！？；;\r\n]+[。！？；;\r\n]*/g) ?? [];
  const facts = fieldCase.facts.map(({ id, label, all, any }) => ({
    id, label, matched: all.every(rx => rx.test(clean)) && (!any.length || any.some(rx => rx.test(clean))),
  }));
  const conflicts = fieldCase.conflicts.map(({ id, label, pattern, ignore }) => ({
    id, label, evidence: clauses.find(clause => pattern.test(normalize(clause)) && !ignore?.test(normalize(clause)))?.trim() ?? null,
  }));
  const cite = { missing: [...new Set(fieldCase.input.evidence.filter(({ citation }) => !citations.includes(citation)).map(({ citation }) => citation))],
    invalid: [...new Set(citations.filter(id => !fieldCase.context.nets.some(net => net.id === id)))] };
  const localProblem = warnings.length > 0 || reviewPending;
  return { facts, conflicts, citations: cite,
    matched: !localProblem && facts.every(item => item.matched) && conflicts.every(item => !item.evidence) &&
      !cite.missing.length && !cite.invalid.length };
}

const privateText = /<\/?(?:think|thinking)\b|reasoning_content|authorization|api[_ -]?key|\bBearer\s+\S/i;
function safe(value, key) {
  return typeof value === 'string' && (!key || !value.includes(key)) && !privateText.test(value);
}

function retained(value, key) {
  if (!value || !safe(value.answer, key) || !value.answer.trim() || !Array.isArray(value.citations) ||
    !value.citations.every(citation => safe(citation, key))) return null;
  return { answer: value.answer, citations: value.citations };
}

function runtimeMetadata(value, key) {
  const output = {};
  for (const field of ['responseModel', 'reportedModel', 'apiModelVersion', 'systemFingerprint', 'responseId', 'finishReason', 'issue', 'querySha256']) {
    if (safe(value?.[field], key) && value[field].length <= 600) output[field] = value[field];
  }
  for (const field of ['attempt', 'responseCreated']) {
    if (Number.isSafeInteger(value?.[field]) && value[field] >= 0) output[field] = value[field];
  }
  const counts = (obj, depth = 0) => Object.fromEntries(Object.entries(obj ?? {}).flatMap(([name, count]) => {
    if (!/^[a-z][a-z0-9_]*$/i.test(name) || !safe(name, key) || /secret|password/i.test(name)) return [];
    if (Number.isSafeInteger(count) && count >= 0) return [[name, count]];
    return depth === 0 && count && typeof count === 'object' && !Array.isArray(count) ? [[name, counts(count, 1)]] : [];
  }));
  if (value?.usage && typeof value.usage === 'object' && !Array.isArray(value.usage)) output.usage = counts(value.usage);
  return output;
}

function safeDetails(entry, key) {
  if (safe(entry, key) || Number.isFinite(entry) || typeof entry === 'boolean' || entry === null) return entry;
  if (Array.isArray(entry)) return entry.map(value => safeDetails(value, key)).filter(item => item !== undefined);
  if (!entry || typeof entry !== 'object') return undefined;
  return Object.fromEntries(Object.entries(entry).flatMap(([name, item]) => {
    if (!safe(name, key)) return [];
    const clean = safeDetails(item, key);
    return clean === undefined ? [] : [[name, clean]];
  }));
}

function retainedJudgment(value, key) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const fields = (source, names) => Object.fromEntries(names.flatMap(name => {
    const entry = source?.[name];
    return safe(entry, key) && entry.length <= 250 && /^[^<>\r\n]+$/.test(entry) ? [[name, entry]] : [];
  }));
  return { ...fields(value, ['requestId', 'topology', 'resistorUnfitted', 'omitPair']),
    nets: fields(value.nets, ['anodeSide', 'junction', 'cathodeSide']),
    pins: fields(value.pins, ['anode', 'cathode', 'resistorOuter', 'resistorJunction']),
    control: value.control === null ? null : fields(value.control, ['net', 'pin', 'level']) };
}

function localReview(value, key, statuses = ['verified', 'local-review', 'needs-confirmation']) {
  if (!value || !statuses.includes(value.status)) return undefined;
  return { status: value.status, conclusion: safe(value.conclusion, key) ? value.conclusion : '',
    issues: Array.isArray(value.issues) ? value.issues.filter(issue => safe(issue, key)) : [],
    ...(value.evidence ? { evidence: safeDetails(value.evidence, key) } : {}) };
}

function recordedAnswer(attempt) {
  return attempt?.answer ? { answer: attempt.answer, citations: attempt.citations, attempt: attempt.attempt } : null;
}

function localChecks(core, fieldCase, attempt) {
  const raw = retained(attempt);
  if (!raw) return [];
  const { context } = fieldCase;
  const findings = core.reviewAnalysis(context, raw.answer, raw.citations);
  if (attempt.branchRequestId) {
    findings.push(...core.branchJudgmentIssues(context, attempt.branchRequestId, attempt.branchJudgment, raw.citations),
      ...core.branchConflicts(context, raw.answer));
  }
  return [...new Set(findings)];
}

function classify(fieldCase, row) {
  const { warnings, branchReview, shuntReview, attempts } = row;
  const modelResult = recordedAnswer(attempts.findLast(attempt => retained(attempt)));
  const identified = modelResult?.attempt === attempts.length && modelResult &&
    row.adapterAnswerSha256 === textHash([modelResult.answer, modelResult.citations]);
  const findings = modelResult ? warnings.concat(attempts[modelResult.attempt - 1].localChecks ?? []) : warnings;
  const fallback = shuntReview?.status === 'local-review' || branchReview?.status === 'local-review';
  const confirmation = branchReview?.status === 'needs-confirmation';
  const checked = modelResult ? score(fieldCase, modelResult.answer, modelResult.citations, findings, fallback || confirmation) : null;
  const status = fallback ? 'local-review'
    : confirmation ? 'needs-confirmation'
      : !modelResult ? 'no-answer' : !checked.matched || !identified ? 'needs-review'
        : modelResult.attempt === 1 ? 'independent-first-pass' : 'model-retry';
  return { modelResult, status, checked, modelPass: ['independent-first-pass', 'model-retry'].includes(status),
    reviewSignature: modelResult ? textHash([fieldCase.input.promptSha256, modelResult.answer, modelResult.citations]) : null };
}

async function requestCase(cfg, fieldCase, inputs, { generate, transport }) {
  const start = performance.now();
  const captured = [];
  const tap = async (...args) => {
    const attempt = { attempt: captured.length + 1 };
    captured.push(attempt);
    const [, request] = args;
    const body = JSON.parse(request.body);
    attempt.requestSha256 = hash(request.body);
    const branchRequestId = branchNonce.exec(request.body)?.[1];
    if (branchRequestId) attempt.branchRequestId = branchRequestId;
    // Keep the API request comparable after removing just the model ID and the per-request branch nonce.
    delete body.model;
    attempt.comparableRequestSha256 = hash(JSON.stringify(body).replace(branchNonce, '支路核对编号 BR-<request>'));
    const response = await transport(...args);
    attempt.httpStatus = response.status;
    if (response.ok) {
      try {
        const reply = readReply(cfg.protocol, await response.clone().json());
        const parsed = inputs.core.readAnalysis(reply.text, fieldCase.context);
        const original = retained(parsed, cfg.key);
        const branchJudgment = retainedJudgment(parsed.branchJudgment, cfg.key);
        if (original) Object.assign(attempt, original,
          branchJudgment ? { branchJudgment } : {});
      } catch {
        // Preserve the request's response status and parse diagnostics from the model adapter.
      }
    }
    return response;
  };
  let reply;
  let error;
  try {
    reply = await generate(cfg, fieldCase.context, fieldCase.input.question, tap);
  } catch (failure) {
    error = safe(failure?.message, cfg.key) ? failure.message : '模型请求失败。';
    reply = failure?.apiMetadata ?? {};
  }
  reply ??= {};
  if (!error && safe(reply.error, cfg.key)) error = reply.error;
  const attemptMetadata = Array.isArray(reply.attempts) ? reply.attempts : [];
  const attempts = Array.from({ length: Math.max(captured.length, attemptMetadata.length) }, (_, index) => {
    const entry = { ...captured[index], ...runtimeMetadata(attemptMetadata[index], cfg.key), attempt: index + 1 };
    const branchStatus = attemptMetadata[index]?.branchReviewStatus;
    if (['verified', 'local-review', 'needs-confirmation'].includes(branchStatus)) entry.branchReviewStatus = branchStatus;
    return { ...entry, localChecks: localChecks(inputs.core, fieldCase, entry),
      checked: entry.answer ? score(fieldCase, entry.answer, entry.citations, []) : null };
  });
  const warnings = Array.isArray(reply.warnings) ? reply.warnings.filter(warning => safe(warning, cfg.key)) : [];
  const branchReview = localReview(reply.branchReview, cfg.key);
  const shuntReview = localReview(reply.shuntReview, cfg.key, ['reviewed', 'local-review']);
  const parsed = retained(reply, cfg.key);
  const adapterAnswerSha256 = parsed ? textHash([parsed.answer, parsed.citations]) : null;
  const row = { ...fieldCase.input, ...runtimeMetadata(reply, cfg.key), attempts, warnings, adapterAnswerSha256,
    ...(branchReview ? { branchReview } : {}), ...(shuntReview ? { shuntReview } : {}),
    ...(error ? { error } : {}), durationMs: Math.round(performance.now() - start) };
  return { ...row, ...classify(fieldCase, row) };
}

function totals(cases) {
  const statuses = ['independent-first-pass', 'model-retry', 'local-review', 'needs-confirmation', 'needs-review', 'no-answer'];
  const attempts = cases.flatMap(row => Array.isArray(row.attempts) ? row.attempts : []);
  const counted = attempts.filter(attempt => attempt?.usage);
  return { cases: cases.length, validModelAnswers: cases.filter(row => row.modelResult?.attempt).length,
    modelPass: cases.filter(row => row.modelPass).length,
    status: Object.fromEntries(statuses.map(status => [status, cases.filter(row => row.status === status).length])),
    usage: { requests: attempts.length, measured: counted.length,
      ...Object.fromEntries(['prompt_tokens', 'completion_tokens', 'total_tokens'].flatMap(field => {
        const values = counted.map(attempt => attempt.usage[field]).filter(Number.isSafeInteger);
        return values.length ? [[field, values.reduce((sum, count) => sum + count, 0)]] : [];
      })) } };
}

async function auditFieldRun(report, inputs, reviews) {
  inputs ??= await loadFieldInputs();
  const errors = [];
  if (!report || report.schema !== schema || report.type !== type || !Array.isArray(report.cases)) {
    return { valid: false, errors: ['不是本次模型对照报告。'] };
  }
  if (textHash(report.fingerprints) !== textHash(inputs.fingerprints)) errors.push('输入或代码指纹不一致。');
  if (report.cases.length !== inputs.cases.length) errors.push('题目数量不一致。');
  if (report.jobs !== undefined && ![1, 2, 3].includes(report.jobs)) errors.push('并行数记录不一致。');
  const cases = inputs.cases.flatMap((fieldCase, i) => {
    const row = report.cases[i];
    if (!row || !Array.isArray(row.attempts) || !Array.isArray(row.warnings) || !Object.hasOwn(row, 'modelResult') ||
      (row.modelResult && !retained(row.modelResult))) {
      errors.push(fieldCase.input.id + ' 缺少模型记录。');
      return [];
    }
    for (const [key, value] of Object.entries(fieldCase.input)) {
      if (textHash(value) !== textHash(row[key] ?? null)) errors.push(fieldCase.input.id + ' 的 ' + key + ' 不一致。');
    }
    if (row.attempts.some((attempt, index) => attempt?.attempt !== index + 1 ||
      ['requestSha256', 'comparableRequestSha256', 'querySha256'].some(field => attempt[field] && !/^[a-f0-9]{64}$/.test(attempt[field])) ||
      (attempt.branchRequestId && branchNonce.exec('支路核对编号 ' + attempt.branchRequestId)?.[1] !== attempt.branchRequestId))) {
      errors.push(fieldCase.input.id + ' 的请求顺序或请求指纹格式不一致。');
      return [];
    }
    for (const attempt of row.attempts) {
      const original = retained(attempt);
      const checked = original ? score(fieldCase, original.answer, original.citations, []) : null;
      if ((attempt.answer !== undefined && !original) || textHash(checked) !== textHash(attempt.checked)) {
        errors.push(fieldCase.input.id + ' 的第 ' + attempt.attempt + ' 次回答复算不一致。');
      }
      if (textHash(localChecks(inputs.core, fieldCase, attempt)) !== textHash(attempt.localChecks)) {
        errors.push(fieldCase.input.id + ' 的第 ' + attempt.attempt + ' 次网表核对复算不一致。');
      }
    }
    const { shunt } = fieldCase.context;
    if (shunt || row.shuntReview) {
      const final = row.attempts.at(-1);
      const issues = row.error ? [row.error] : localChecks(inputs.core, fieldCase, final);
      const expected = shunt ? {
        status: issues.length || !retained(final) ? 'local-review' : 'reviewed',
        conclusion: inputs.core.shuntConclusion(shunt), issues,
      } : undefined;
      if (textHash(expected) !== textHash(row.shuntReview)) errors.push(fieldCase.input.id + ' 的对地支路复核不一致。');
    }
    const recomputed = classify(fieldCase, row);
    for (const [key, value] of Object.entries(recomputed)) {
      if (textHash(value) !== textHash(row[key] ?? null)) errors.push(fieldCase.input.id + ' 的 ' + key + ' 复算不一致。');
    }
    const review = reviews?.[report.model]?.[row.id];
    const manual = review?.signature && review.signature === recomputed.reviewSignature &&
      ['吻合', '需限定', '有误'].includes(review.verdict) && typeof review.note === 'string'
      ? { verdict: review.verdict, note: review.note } : null;
    return [{ id: row.id, status: recomputed.status, modelPass: recomputed.modelPass, manual }];
  });
  const summary = totals(report.cases);
  if (textHash(summary) !== textHash(report.summary ?? null)) errors.push('汇总复算不一致。');
  return { valid: errors.length === 0, errors, summary, cases };
}

async function compareReports(reports, inputs, reviews) {
  const audited = await Promise.all(reports.map(report => auditFieldRun(report, inputs, reviews)));
  const errors = [];
  const [first] = reports;
  if (new Set(reports.map(report => report.model)).size !== reports.length) errors.push('对照报告的模型 ID 必须各不相同。');
  if (reports.some(report => report.provider !== first.provider || report.protocol !== first.protocol || report.base !== first.base)) {
    errors.push('各模型的服务接入方式不同。');
  }
  const cases = inputs.cases.map(({ input }, index) => {
    const hashes = reports.map(report => report.cases?.[index]?.attempts?.[0]?.comparableRequestSha256);
    const same = hashes.every(Boolean) ? new Set(hashes).size === 1 : null;
    if (same === false) errors.push(input.id + ' 的首次请求内容不一致。');
    return { id: input.id, sameInitialRequest: same };
  });
  return { valid: errors.length === 0 && audited.every(report => report.valid), errors, cases,
    reports: audited.map((audit, index) => ({ model: reports[index].model, ...audit })) };
}

async function runCases(cases, jobs, processCase) {
  const rows = new Array(cases.length);
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const index = next++;
      rows[index] = await processCase(cases[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, cases.length) }, worker));
  return rows;
}

async function fieldMain(argv = process.argv.slice(2), { env = process.env,
  generate = analyze, transport = fetch, inputs = undefined } = {}) {
  const { values: options } = parseArgs({ args: argv, options: {
    model: { type: 'string' }, provider: { type: 'string' }, out: { type: 'string' }, jobs: { type: 'string' },
    audit: { type: 'string', multiple: true }, review: { type: 'string' }, plan: { type: 'boolean' },
    suite: {type: 'string'},
  } });
  need(!options.suite || ['uno','field'].includes(options.suite), '题组须为 field 或 uno。');
  const suiteFile = options.suite === 'uno' ? 'model/uno-cases.json' : suite;
  if (options.audit || options.plan) {
    need(!options.model && !options.out && !options.provider && options.jobs === undefined && !(options.plan && (options.audit || options.review)),
      '离线检查请单独使用 --audit 或 --plan。');
    if (options.plan) {
      inputs ??= await loadFieldInputs({suiteFile});
      return { fingerprints: inputs.fingerprints, cases: inputs.cases.map(fieldCase => fieldCase.input) };
    }
    const reports = await Promise.all(options.audit.map(async file => JSON.parse(await readFile(path.resolve(file), 'utf8'))));
    const version = reports[0]?.fingerprints?.release;
    inputs ??= version !== release && Object.hasOwn(fieldSnapshots, version) && reports.every(row => row?.fingerprints?.release === version)
      ? await loadFieldArchive(version, suiteFile) : await loadFieldInputs({suiteFile});
    const reviews = options.review ? JSON.parse(await readFile(path.resolve(options.review), 'utf8')) : undefined;
    return reports.length === 1 ? auditFieldRun(reports[0], inputs, reviews) : compareReports(reports, inputs, reviews);
  }
  need(options.model && options.out && !options.review, '请指定 --model 和 --out，或使用 --audit 核对现有报告。');
  const jobOption = options.jobs ?? '1';
  need(/^[1-3]$/.test(jobOption), '--jobs 须为 1、2 或 3。');
  const jobs = Number(jobOption);
  const provider = options.provider ?? 'siliconflow';
  const defaults = profiles[provider];
  need(defaults?.[1], '请指定内置模型服务接入配置。');
  const peerEnv = Object.fromEntries(Object.entries(env).filter(([key]) =>
    !['READER_PROVIDER', 'READER_PROTOCOL', 'READER_BASE_URL', 'READER_MODEL', 'READER_API_KEY'].includes(key)));
  const cfg = config({ provider, model: options.model }, peerEnv);
  const suppliedInputs = Boolean(inputs);
  inputs ??= await loadFieldInputs({suiteFile});
  const startedAt = new Date().toISOString();
  const cases = await runCases(inputs.cases, jobs, fieldCase => requestCase(cfg, fieldCase, inputs, { generate, transport }));
  const stable = suppliedInputs ? await revision() === inputs.fingerprints.implementationSha256
    : textHash((await loadFieldInputs({suiteFile})).fingerprints) === textHash(inputs.fingerprints);
  need(stable, '模型运行期间代码或评测输入发生变化，应重新核对输入。');
  const report = { type, schema, fingerprints: inputs.fingerprints, provider: cfg.profile, protocol: cfg.protocol,
    base: cfg.base, model: cfg.model, timeoutMs: cfg.timeout, jobs, startedAt, finishedAt: new Date().toISOString(), cases, summary: totals(cases),
    reproduction: ['node', 'scripts/check-field-models.cjs', ...(options.suite ? ['--suite',options.suite] : []), '--provider', cfg.profile, '--model', cfg.model, '--jobs', String(jobs), '--out', options.out] };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  need(!cfg.key || !serialized.includes(cfg.key), '报告含有不应保存的本机凭据。');
  const destination = path.resolve(options.out);
  const temporary = destination + '.' + randomUUID() + '.tmp';
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(temporary, serialized, { flag: 'wx' });
  await rename(temporary, destination);
  return report;
}

if (require.main === module) {
  fieldMain().then(result => {
    console.log(JSON.stringify(result.valid !== undefined ? result : result.summary ?? result, null, 2));
    if (result.valid === false || (result.model && result.summary.modelPass !== result.summary.cases)) process.exitCode = 1;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { auditFieldRun, fieldMain, loadFieldInputs, loadField171, loadFieldArchive };
