const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { access, mkdir, mkdtemp, open, readFile, rename, rmdir, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { parseArgs } = require('node:util');
const esbuild = require('esbuild');
const { auditFieldRun, fieldMain, loadFieldInputs, loadFieldArchive } = require('./check-field-models.cjs');

const root = path.resolve(__dirname, '..');
const helperFile = 'src/assembly-reading.ts';
const modelIds = ['moonshotai/Kimi-K2.7-Code', 'zai-org/GLM-5.3-Flash'];
const caseIds = ['uno-on-serial', 'uno-on-io0'];
const mode = 'local-assembly-review';
const hash = value => createHash('sha256').update(value).digest('hex');
const textHash = value => hash(JSON.stringify(value));
const sourceHash = async file => hash((await readFile(path.join(root, file), 'utf8')).replaceAll('\r\n', '\n'));

async function prepareAssisted(historical = false) {
  const suiteFile = 'model/uno-cases.json';
  const blind = historical ? await loadFieldArchive('1.8.0', suiteFile) : await loadFieldInputs({ suiteFile });
  const read = blind.archivedRead;
  const runner = 'scripts/check-uno-assisted.cjs';
  const [helperSha256, runnerSha256] = await Promise.all([helperFile, runner].map(file =>
    read ? read(file).then(hash) : sourceHash(file)));
  const { withAssemblyReview } = read
    ? await require('./evaluate-history.cjs').archivedModule(read, "export { withAssemblyReview } from './src/assembly-reading.ts'")
    : await esbuild.build({ absWorkingDir: root, entryPoints: [helperFile], bundle: true,
      platform: 'node', format: 'esm', write: false }).then(compiled =>
      import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64')));
  const { core } = blind;
  const cases = caseIds.map(id => {
    const { input, context: original, ...grading } = blind.cases.find(row => row.input.id === id);
    const context = withAssemblyReview(original);
    assert(core.validAnalysisContext(context), id + ' 的辅助网表不符合输入要求。');
    assert.deepEqual({ ...context, anchors: original.anchors }, original);
    assert.deepEqual(context.anchors.slice(0, original.anchors.length), original.anchors);
    const attachedEvidence = context.anchors.slice(original.anchors.length);
    assert(attachedEvidence.length > 0, id + ' 没有附加本机网表复核。');
    const query = core.analysisQuery(context, input.question);
    return { ...grading, context, input: { ...input, mode, attachedEvidence,
      originalContextSha256: input.contextSha256, originalPromptSha256: input.promptSha256,
      contextSha256: textHash(context), querySha256: hash(query), promptSha256: textHash([core.analysisInstruction, query]) } };
  });
  assert.equal(cases[0].input.question, cases[1].input.question);
  return { core, cases, fingerprints: { ...blind.fingerprints, assistance: { mode, helper: helperFile, helperSha256, runnerSha256 } } };
}

function invocation(model, jobs, out) {
  return ['node', 'scripts/check-uno-assisted.cjs', '--provider', 'siliconflow', '--model', model, '--jobs', jobs, '--out', out];
}

async function runAssisted(model, jobs, out, inputs, runtime = {}) {
  const destination = path.resolve(out);
  await mkdir(path.dirname(destination), { recursive: true });
  const lockPath = destination + '.lock';
  const lock = await open(lockPath, 'wx');
  let staging;
  let raw;
  let complete;
  try {
    await access(destination).then(() => { throw new Error('报告已存在，取消重复请求。'); }, error => {
      if (error.code !== 'ENOENT') throw error;
    });
    staging = await mkdtemp(path.join(path.dirname(destination), '.uno-assisted-'));
    raw = path.join(staging, 'raw.json');
    complete = path.join(staging, 'report.json');
    const report = await fieldMain(['--suite', 'uno', '--provider', 'siliconflow', '--model', model, '--jobs', jobs, '--out', raw], { ...runtime, inputs });
    report.mode = mode;
    report.reproduction = invocation(model, jobs, out);
    const audit = await auditFieldRun(report, inputs);
    assert(audit.valid, '辅助报告离线复算失败。' + audit.errors.join(' '));
    assert.equal(await sourceHash(helperFile), inputs.fingerprints.assistance.helperSha256, '请求期间本机辅助代码发生变化。');
    await writeFile(complete, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    await rename(complete, destination);
    await unlink(raw);
    await rmdir(staging);
    return report;
  } catch (error) {
    if (raw) {
      try { await access(raw); } catch { raw = undefined; }
      if (raw) error.message += ' 原始传输报告留存于 ' + raw;
      else await rmdir(staging).catch(() => {});
    }
    throw error;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

async function main(argv = process.argv.slice(2), runtime = {}) {
  const { values } = parseArgs({ args: argv, options: { plan: { type: 'boolean' }, audit: { type: 'string', multiple: true },
    review: { type: 'string' }, provider: { type: 'string' }, model: { type: 'string' }, jobs: { type: 'string' }, out: { type: 'string' } } });
  const { plan, audit, review, provider, model, jobs = '2', out } = values;
  const reports = audit ? await Promise.all(audit.map(async file => JSON.parse(await readFile(file, 'utf8')))) : [];
  const inputs = await prepareAssisted(reports.length > 0 && reports.every(report => report.fingerprints?.release === '1.8.0'));
  if (plan || audit) {
    assert(!provider && !model && !out && values.jobs === undefined && !(plan && (audit || review)), '离线核对请使用 --plan 或 --audit。');
    if (plan) return { mode, fingerprints: inputs.fingerprints, cases: inputs.cases.map(row => row.input) };
    const reviews = review ? JSON.parse(await readFile(review, 'utf8')) : undefined;
    const errors = [];
    for (const report of reports) {
      if (report.mode !== mode || report.provider !== 'siliconflow' || !modelIds.includes(report.model) ||
          report.reproduction?.[1] !== 'scripts/check-uno-assisted.cjs') errors.push('报告未标明本机网表辅助运行。');
    }
    if (new Set(reports.map(report => report.model)).size !== reports.length) errors.push('模型报告重复。');
    const cases = inputs.cases.map(({ input }, index) => {
      const hashes = reports.map(report => report.cases?.[index]?.attempts?.[0]?.comparableRequestSha256);
      const sameInitialRequest = reports.length > 1 && hashes.every(Boolean) ? new Set(hashes).size === 1 : null;
      if (sameInitialRequest === false) errors.push(input.id + ' 的首轮请求不同。');
      return { id: input.id, sameInitialRequest };
    });
    const checks = await Promise.all(reports.map(async report => ({ model: report.model, ...await auditFieldRun(report, inputs, reviews) })));
    return { valid: errors.length === 0 && checks.every(result => result.valid), mode, errors, cases, reports: checks };
  }
  assert(!review && (!provider || provider === 'siliconflow') && modelIds.includes(model) && out && /^[12]$/.test(jobs),
    '请指定本轮 Kimi 或 GLM 的 --model 和 --out，可选 --jobs 1 或 2。');
  return runAssisted(model, jobs, out, inputs, runtime);
}

if (require.main === module) {
  main().then(result => {
    console.log(JSON.stringify(result.summary ? { mode, model: result.model, summary: result.summary } : result, null, 2));
    if (result.valid === false || (result.summary && result.summary.modelPass !== result.summary.cases)) process.exitCode = 1;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { main, prepareAssisted };
