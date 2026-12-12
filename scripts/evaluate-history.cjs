const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { promisify } = require('node:util');
const esbuild = require('esbuild');

const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');
// The final v1.3.1 commit also contains the archived HTML's separate evidence renderer.
const sampleCommit = 'f81f0f9aa33da32cdb05d74bcf53090e7709115a';
const baselineCommit = '8da4437bbf140819934efef9903b5be2f5d6a00b';
const connectivityCommit = 'a1660fe7a2b97fb3a57155560a9443f4cd510635';
const evidenceCommit = 'e5a5ea224c7ed7e416acf34483a965e2686647e7';
const evaluationPath = 'scripts/evaluate.cjs';
const implementationFiles = [
  'extension.json', 'src/circuit.ts', 'src/analysis.ts', 'model/providers.cjs',
  'model/cloud-models.json', 'scripts/model.cjs',
];
const hash = text => createHash('sha256').update(text).digest('hex');

// A submission ZIP has the complete Git bundle but no .git directory. Read
// only the pinned historical objects in an isolated, temporary bare repository.
// No checkout, existing repository changes or remote access are required.
let bundledHistory;
const bundle = path.join(root, '项目开发历史.bundle');
async function extractHistory() {
  const base = fs.realpathSync(os.tmpdir());
  const scratch = fs.mkdtempSync(path.join(base, 'jianwei-history-'));
  process.once('exit', () => {
    if (path.dirname(scratch) === base && /^jianwei-history-[\w-]+$/.test(path.basename(scratch))) {
      try { fs.rmSync(scratch, {recursive: true, force: true, maxRetries: 2}); } catch {}
    }
  });
  const git = ['--no-replace-objects', '--git-dir=' + scratch];
  const options = {cwd: scratch, windowsHide: true};
  await exec('git', [...git, 'init', '--bare', '--quiet'], options);
  await exec('git', [...git, 'bundle', 'unbundle', bundle], options);
  return git;
}

async function fileReader(commit, description) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('历史核对需要完整的提交摘要。');
  let git = ['--no-replace-objects'];
  try {
    if (fs.existsSync(bundle)) git = await (bundledHistory ??= extractHistory());
    await exec('git', [...git, 'cat-file', '-e', commit + '^{commit}'], { cwd: root, windowsHide: true });
  } catch (cause) {
    throw new Error('缺少 ' + description + ' 的 Git 提交 ' + commit + '。请安装 Git，并保留随包的项目开发历史.bundle 或使用完整仓库。', { cause });
  }
  const reads = new Map();
  return file => {
    if (!reads.has(file)) {
      reads.set(file, exec('git', [...git, 'show', commit + ':' + file], {
        cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      }).then(({ stdout }) => stdout.replaceAll('\r\n', '\n')));
    }
    return reads.get(file);
  };
}

async function archivedModule(read, contents, dependencies = new Map()) {
  const entry = 'archive-entry.js';
  const namespace = 'historical-repository';
  const bundled = await esbuild.build({
    absWorkingDir: root, entryPoints: [entry], bundle: true, platform: 'node', format: 'esm',
    target: 'node22', write: false, logLevel: 'silent',
    plugins: [{
      name: 'load-from-release-commit',
      setup(build) {
        build.onResolve({ filter: /^archive-entry\.js$/ }, () => ({ path: entry, namespace }));
        build.onResolve({ filter: /^\.\.?\//, namespace }, args => {
          const file = path.posix.join(path.posix.dirname(args.importer), args.path);
          return { path: path.posix.extname(file) ? file : file + '.ts', namespace };
        });
        build.onLoad({ filter: /.*/, namespace }, async args => {
          if (args.path === entry) {
            return { loader: 'js', contents };
          }
          const source = await read(args.path);
          dependencies.set(args.path, hash(source));
          const extension = path.posix.extname(args.path);
          const loader = extension === '.ts' ? 'ts' : extension === '.json' ? 'json' : 'js';
          return { loader, contents: source };
        });
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
}

function archivedCore(read, gradingPath) {
  return archivedModule(read, "export * from './src/model-core.ts';\nexport { default as grading } from './" + gradingPath + "';");
}

function archivedConnectionChange(netlist, change) {
  const copy = JSON.parse(netlist);
  const components = Object.values(copy.components);
  const selected = components.filter(component => component.props?.Designator === change.ref);
  const endpoint = selected.length === 1 && selected[0].pinInfoMap?.[change.pin];
  if (!endpoint || endpoint.net !== change.from || !components.some(component => Object.values(component.pinInfoMap ?? {})
    .some(pin => pin.net === change.to))) {
    throw new Error('历史网表与改线题不符 ' + change.ref + '.' + change.pin);
  }
  endpoint.net = change.to;
  return JSON.stringify(copy) + '\n';
}

function implementationDigest(texts) {
  const digest = createHash('sha256');
  for (const [index, file] of implementationFiles.entries()) digest.update(file + '\0').update(texts[index] + '\0');
  return digest.digest('hex');
}

function caseInput(scenario, fixture, core) {
  const caseNetlist = scenario.change ? archivedConnectionChange(fixture.netlist, scenario.change) : fixture.netlist;
  const caseIndex = scenario.change ? core.parseJlcNetlist(caseNetlist) : fixture.index;
  const context = core.makeAnalysisContext(caseIndex, scenario.scope, scenario.selector ?? '');
  return {
    scenario, context, review: core.reviewAnalysis, netlistSha256: hash(caseNetlist),
    contextSha256: hash(JSON.stringify(context)),
    promptSha256: hash(JSON.stringify([core.analysisInstruction, core.analysisQuery(context, scenario.question)])),
  };
}

async function readHistoricalInputs() {
  const source = 'tests/fixtures/host-netlist.json';
  const suitePath = 'model/analysis-cases.json';
  const gradingPath = 'model/grading.cjs';
  const read = await fileReader(sampleCommit, 'v1.3.1 样板');
  const [core, netlist, suite, gradingText, evaluationText, implementationTexts] = await Promise.all([
    archivedCore(read, gradingPath), read(source), read(suitePath), read(gradingPath), read(evaluationPath),
    Promise.all(implementationFiles.map(read)),
  ]);
  const fixture = { netlist, index: core.parseJlcNetlist(netlist) };
  return {
    release: JSON.parse(implementationTexts[0]).version,
    schema: 2,
    source,
    grading: core.grading,
    findings: core.circuitFindings,
    implementationSha256: implementationDigest(implementationTexts),
    suiteSha256: hash(suite),
    gradingSha256: hash(gradingText),
    evaluationSha256: hash(evaluationText),
    netlistSha256: hash(netlist),
    scenarios: JSON.parse(suite).map(scenario => caseInput(scenario, fixture, core)),
  };
}

async function readCrossProjectInputs(commit, description, round) {
  const gradingPath = 'model/cross-project-grading.cjs';
  const read = await fileReader(commit, description);
  const [core, suite, gradingText, evaluationText, implementationTexts] = await Promise.all([
    archivedCore(read, gradingPath), read('model/cross-project-cases.json'), read(gradingPath), read(evaluationPath),
    Promise.all(implementationFiles.map(read)),
  ]);
  const { projects, cases } = JSON.parse(suite);
  const fixtures = new Map(await Promise.all(Object.entries(projects).map(async ([project, source]) => {
    const netlist = await read(source);
    return [project, { source, netlist, index: core.parseJlcNetlist(netlist) }];
  })));
  const sources = [...fixtures].map(([project, { source, netlist }]) => ({ project, source, netlistSha256: hash(netlist) }));
  return {
    schema: 3, release: JSON.parse(implementationTexts[0]).version, suite: 'cross-project', ...(round ? { round } : {}),
    source: sources.map(({ source }) => source), sources, grading: core.grading,
    commit, core,
    implementationSha256: implementationDigest(implementationTexts),
    suiteSha256: hash(suite), gradingSha256: hash(gradingText), evaluationSha256: hash(evaluationText),
    netlistSha256: hash(JSON.stringify(sources)),
    scenarios: cases.map(scenario => caseInput(scenario, fixtures.get(scenario.project), core)),
  };
}

let historicalInputs;
function loadHistoricalInputs() {
  return historicalInputs ??= readHistoricalInputs();
}

let crossProjectBaseline;
function loadCrossProjectBaseline() {
  return crossProjectBaseline ??= readCrossProjectInputs(baselineCommit, 'v1.4.0 跨工程首轮');
}

let crossProjectConnectivity;
function loadCrossProjectConnectivity() {
  return crossProjectConnectivity ??= readCrossProjectInputs(connectivityCommit, 'v1.4.0 跨工程次轮', 'connectivity');
}

async function loadFrozenEvidenceHelper() {
  const read = await fileReader(evidenceCommit, 'v1.4.0 本机复核');
  const files = new Map();
  const helper = await archivedModule(read, [
    "export { withCircuitEvidence } from './src/answer-evidence.ts';",
    "export { default as providers } from './model/providers.cjs';",
  ].join('\n'), files);
  return { ...helper, commit: evidenceCommit,
    dependencies: [...files].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([file, sha256]) => ({ file, sha256 })) };
}

module.exports = { loadHistoricalInputs, loadCrossProjectBaseline, loadCrossProjectConnectivity, loadFrozenEvidenceHelper, fileReader, archivedModule };
