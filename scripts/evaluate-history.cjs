const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { promisify } = require('node:util');
const esbuild = require('esbuild');

const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');
// The final v1.3.1 commit also contains the archived HTML's separate evidence renderer.
const commit = 'f81f0f9aa33da32cdb05d74bcf53090e7709115a';
const source = 'tests/fixtures/host-netlist.json';
const suitePath = 'model/analysis-cases.json';
const gradingPath = 'model/grading.cjs';
const evaluationPath = 'scripts/evaluate.cjs';
const implementationFiles = [
  'extension.json', 'src/circuit.ts', 'src/analysis.ts', 'model/providers.cjs',
  'model/cloud-models.json', 'scripts/model.cjs',
];
const hash = text => createHash('sha256').update(text).digest('hex');

function fileReader() {
  const reads = new Map();
  return file => {
    if (!reads.has(file)) {
      reads.set(file, exec('git', ['show', commit + ':' + file], {
        cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      }).then(({ stdout }) => stdout.replaceAll('\r\n', '\n')));
    }
    return reads.get(file);
  };
}

async function archivedCore(read) {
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
            return {
              loader: 'js',
              contents: "export * from './src/model-core.ts';\nexport { default as grading } from './model/grading.cjs';",
            };
          }
          return { loader: args.path.endsWith('.ts') ? 'ts' : 'js', contents: await read(args.path) };
        });
      },
    }],
  });
  return import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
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

async function readHistoricalInputs() {
  try {
    await exec('git', ['cat-file', '-e', commit + '^{commit}'], { cwd: root });
  } catch (cause) {
    throw new Error('缺少 v1.3.1 的 Git 提交 ' + commit + '。请在包含该提交的仓库中复算历史报告。', { cause });
  }
  const read = fileReader();
  const [core, netlist, suite, gradingText, evaluationText, implementationTexts] = await Promise.all([
    archivedCore(read), read(source), read(suitePath), read(gradingPath), read(evaluationPath),
    Promise.all(implementationFiles.map(read)),
  ]);
  const implementation = createHash('sha256');
  for (const [index, file] of implementationFiles.entries()) {
    implementation.update(file + '\0').update(implementationTexts[index] + '\0');
  }
  const index = core.parseJlcNetlist(netlist);
  const scenarios = JSON.parse(suite).map(scenario => {
    const caseNetlist = scenario.change ? archivedConnectionChange(netlist, scenario.change) : netlist;
    const caseIndex = scenario.change ? core.parseJlcNetlist(caseNetlist) : index;
    const context = core.makeAnalysisContext(caseIndex, scenario.scope, scenario.selector ?? '');
    return {
      scenario, context, review: core.reviewAnalysis,
      netlistSha256: hash(caseNetlist),
      contextSha256: hash(JSON.stringify(context)),
      promptSha256: hash(JSON.stringify([core.analysisInstruction, core.analysisQuery(context, scenario.question)])),
    };
  });
  return {
    release: JSON.parse(implementationTexts[0]).version,
    schema: 2,
    source,
    grading: core.grading,
    findings: core.circuitFindings,
    implementationSha256: implementation.digest('hex'),
    suiteSha256: hash(suite),
    gradingSha256: hash(gradingText),
    evaluationSha256: hash(evaluationText),
    netlistSha256: hash(netlist),
    scenarios,
  };
}

let historicalInputs;
function loadHistoricalInputs() {
  return historicalInputs ??= readHistoricalInputs();
}

module.exports = { loadHistoricalInputs };
