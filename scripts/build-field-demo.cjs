const { execFile } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseArgs, promisify } = require('node:util');
const esbuild = require('esbuild');
const { applyConnectionChange } = require('./evaluate.cjs');
const { auditFieldRun, loadField171 } = require('./check-field-models.cjs');
const { template } = require('./project-template.cjs');

const root = path.resolve(__dirname, '..');
const boards = path.join(root, 'examples', 'field-boards');
const output = path.join(root, 'build', 'dist', 'v'+require('../extension.json').version, 'jianwei-field-demo.html');
const exec = promisify(execFile);
const normalize = text => text.replaceAll('\r\n', '\n');
const sha = text => createHash('sha256').update(text).digest('hex');
const evaluation = 'field-runs-v1.7.1';
const reviewsFile = 'field-review-v1.7.1.json';
const recorded = [
  ['kimi-k2_7-code.json', 'moonshotai/Kimi-K2.7-Code'], ['glm5_3-flash.json', 'zai-org/GLM-5.3-Flash'],
];
const views = [
  { id: 'pro-micro-v20', board: 'pro-micro', title: 'Pro Micro USB-C', page: '厂商原图节选 · 点 R6、D3 或导线',
    cases: ['pro-tx-optional', 'pro-tx-required'], art: true },
  { id: 'pro-micro-r6-ground', board: 'pro-micro', title: 'Pro Micro USB-C', page: '改接副本 · R6.1 接 GND',
    cases: ['pro-ground-optional'], variant: 'pro-ground-optional' },
  { id: 'qwiic-tmp117', board: 'tmp117', title: 'TMP117 温度传感器', page: '原图 · 点 J3 和 J2 比较接线',
    cases: ['tmp-bypass', 'tmp-external-pullup'] },
  { id: 'qwiic-pca9615', board: 'pca9615', title: 'PCA9615 差分 I²C', page: '原版网表连接视图', cases: ['pca-endpoint'] },
  { id: 'qwiic-tmp117-c1-scl', board: 'tmp117', title: 'TMP117 温度传感器', page: '改接副本 · C1.1 接 SCL',
    cases: ['tmp-scl-shunt'], variant: 'tmp-scl-shunt' },
  { id: 'qwiic-pca9615-r2-ground', board: 'pca9615', title: 'PCA9615 差分 I²C', page: '改接副本 · R2.1 接 GND',
    cases: ['pca-ground-shunt'], variant: 'pca-ground-shunt' },
];

async function readArchive(required, directory = path.join(root, 'competition')) {
  const files = [reviewsFile, ...recorded.map(([name]) => path.join(evaluation, name))];
  const contents = await Promise.all(files.map(file => fs.readFile(path.join(directory, file), 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
  })));
  if (contents.some(text => text === undefined)) {
    if (required) throw new Error('缺少正式双模型报告或签名人工复核 ' + files.filter((_, i) => contents[i] === undefined).join('、'));
    return undefined;
  }
  const [reviews, ...reports] = contents.map(JSON.parse);
  const first = reports[0];
  if (reports.some(report => report.provider !== first.provider || report.protocol !== first.protocol || report.base !== first.base)) {
    throw new Error('两份报告的服务接入方式不同。');
  }
  const { loadReading, readingFor } = require('./field-display.cjs');
  const [inputs, reading] = await Promise.all([loadField171(), loadReading()]);
  const articles = await Promise.all(reports.map(async (report, i) => {
    if (report.model !== recorded[i][1] || report.fingerprints?.release !== '1.7.1' || !Number.isFinite(Date.parse(report.finishedAt))) {
      throw new Error(files[i + 1] + ' 不是已指定的 v1.7.1 模型实测。');
    }
    const audit = await auditFieldRun(report, inputs, reviews);
    if (!audit.valid) throw new Error(files[i + 1] + ' 核对失败 ' + audit.errors.join('、'));
    return { report, reviewById: new Map(audit.cases.map(row => [row.id, row.manual])), rows: new Map(report.cases.map(row => [row.id, row])) };
  }));
  return { articles, byId: new Map(inputs.cases.map(entry => [entry.input.id, entry])),
    presentationFor: (context, row) => readingFor(reading, context, row) };
}

function pageRecords(entry, text, index, archive) {
  if (!archive) return [];
  const netlistSha256 = sha(normalize(text));
  return entry.cases.map(caseId => {
    const { input, context } = archive.byId.get(caseId) ?? {};
    if (input?.board !== entry.board || input.netlistSha256 !== netlistSha256 || Boolean(input.change) !== Boolean(entry.variant)) {
      throw new Error(entry.id + ' 的网表和案件版本不一致 ' + caseId);
    }
    const target = input.scope === 'component' ? index.componentFor('', input.ref) : index.netFor({ name: input.ref });
    if (input.scope !== 'board' && !target) throw new Error(caseId + ' 在实际图页中缺少可点读对象。');
    const key = input.scope === 'board' ? 'board' : input.scope + ':' + target.id;
    const pairs = archive.articles.map(article => ({ ...article, row: article.rows.get(caseId) }));
    const comparable = pairs.map(({ row }) => row?.attempts[0]?.comparableRequestSha256).filter(Boolean);
    if (new Set(comparable).size > 1) throw new Error(caseId + ' 的两份模型请求不一致。');
    const byCitation = new Map(context.nets.map(net => [net.id, net]));
    return { key, question: input.question,
      provenance: { caseId, board: entry.board, netlistSha256, promptSha256: input.promptSha256 },
      answers: pairs.map(({ report, row, reviewById }) => {
        if (!row || row.board !== entry.board || row.netlistSha256 !== netlistSha256) throw new Error(report.model + ' 的案件与当前图页不符 ' + caseId);
        const review = reviewById.get(caseId);
        if (row.modelResult && !review) throw new Error(report.model + ' 的人工复核签名缺失或过期 ' + caseId);
        const local = row.shuntReview ?? row.branchReview;
        const presentation = archive.presentationFor?.(context, row);
        const showLocal = presentation?.status === 'local-review' || presentation?.status === 'needs-confirmation';
        return { model: report.model, answer: row.modelResult?.answer, error: row.error, finishedAt: report.finishedAt,
          automation: { status: row.status, check: row.shuntReview?.status === 'reviewed' ? 'single-branch' : undefined,
            conclusion: row.shuntReview || row.status === 'local-review' || row.status === 'needs-confirmation' ? local?.conclusion : undefined,
            issues: local?.issues?.length ? local.issues : undefined,
            presentation: showLocal ? { status: presentation.status, conclusion: presentation.conclusion, warnings: presentation.warnings } : undefined },
          review: review ? { ...review, signature: row.reviewSignature } : undefined,
          sources: (row.modelResult?.citations ?? []).map(id => byCitation.get(id) ?? { id, line: '本题接线节选中没有这个编号。' }) };
      }),
    };
  });
}

async function viewData(suite, entry) {
  const fixture = suite.boards[entry.board];
  const original = normalize(await fs.readFile(path.join(root, fixture.netlist), 'utf8'));
  if (!entry.variant) return original;
  const variant = suite.cases.find(input => input.id === entry.variant && input.board === entry.board);
  if (!variant?.change) throw new Error('缺少当前图页指定的改接案例 ' + entry.variant);
  return applyConnectionChange(original, variant.change);
}

// The SVG comes from an isolated EDA import of the public EAGLE file.
// Only the export's geometry and a reference map are distributed.
async function sensorSheet(index) {
  const base = path.join(boards, 'qwiic-tmp117', 'eda-sheet');
  const svg = normalize(await fs.readFile(base + '.svg', 'utf8'));
  const { componentIds, wireIds, netPins, svgSha256 } = JSON.parse(await fs.readFile(base + '.json', 'utf8'));
  const assert = require('node:assert/strict');
  assert.equal(sha(svg), svgSha256);
  assert.deepEqual(new Set(Object.values(componentIds)), new Set(index.components.keys()));
  assert.deepEqual(new Set(Object.values(wireIds)), new Set(index.nets.keys()));
  assert.deepEqual(netPins, Object.fromEntries([...index.nets].map(([id,n]) =>
    [id, n.endpoints.map(e => e.componentId + '.' + e.pin).sort()])));
  return { svg, componentIds, wireIds };
}

async function main() {
  const { values } = parseArgs({ options: { 'require-records': { type: 'boolean' } } });
  const archive = await readArchive(values['require-records']);
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'jianwei-field-art-'));
  const artwork = path.join(folder, 'pro-micro-tx.svg');
  const pending = output + '.' + randomUUID() + '.tmp';
  const python = process.env.READER_PYTHON || 'python';
  try {
    await exec(python, ['scripts/field-boards.py', '--check'], { cwd: root, windowsHide: true });
    const [page, bundled, sources, suite] = await Promise.all([
      template(),
      esbuild.build({ stdin: { contents: 'export {parseJlcNetlist} from "./src/circuit"; export {projectHtml} from "./src/project-data";', resolveDir: root },
        platform: 'node', format: 'esm', bundle: true, write: false }),
      fs.readFile(path.join(boards, 'sources.json'), 'utf8').then(JSON.parse),
      fs.readFile(path.join(root, 'model', 'field-cases.json'), 'utf8').then(JSON.parse),
      exec(python, ['scripts/field-boards.py', '--artwork', artwork], { cwd: root, windowsHide: true }),
    ]);
    const lib = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
    const art = await fs.readFile(artwork, 'utf8');
    const schematics = await Promise.all(views.map(async entry => {
      const text = await viewData(suite, entry);
      const index = lib.parseJlcNetlist(text);
      return { id: entry.id, name: entry.title, components: [...index.components.values()], nets: [...index.nets.values()],
        pages: [{ id: 'sheet', name: entry.page, ...entry.id === 'qwiic-tmp117' ? await sensorSheet(index) : { svg: entry.art ? art : undefined } }], records: pageRecords(entry, text, index, archive) };
    }));
    const notice = [
      '三张原版低压硬件由 SparkFun Electronics 设计。Pro Micro 延续 Team Arduino 的原始 Arduino Mini 设计。硬件原图与派生接线资料采用 CC BY-SA 4.0。',
      'TMP117 根据 SparkFun 的 EAGLE 文件在嘉立创 EDA 专业版中转换，按位号和引脚回对全部网络。点 J3 可核对 J2 的四根并联线。改接副本仅显示实际连接。',
      'Pro Micro 原图页显示厂商 PDF 的发送指示灯支路节选，可点击 R6、D3 及该支路三条导线。右侧列表提供完整上游网表。',
      '切换图页可比较三份单引脚改接副本。Pro Micro 的 R6.1 改接 GND，TMP117 的 C1.1 改接 SCL，PCA9615 的 R2.1 改接 GND。',
      ...(archive ? ['在已保存实测的器件下展开「详细复核」，可查阅双模型原答、网络引用、自动核对和人工复核。'] : []),
      '',
      ...sources.boards.map(item => item.title + '\n' + item.repository + '/blob/' + item.commit + '/' + item.schematic + '\n原始 SHA-256 ' + item.sha256),
      '',
      '原图节选 PDF ' + sources.boards[0].artwork.url,
      'PDF SHA-256 ' + sources.boards[0].artwork.sha256,
    ].join('\n');
    const withCredit = page.replace('<pre id="project-notice" hidden></pre>', '<pre id="project-notice" hidden></pre>' +
      '<p>硬件及其派生接线资料采用 <a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noopener noreferrer">CC BY-SA 4.0</a>，见微点读软件采用下方 MIT 许可。</p>');
    const html = lib.projectHtml(withCredit, { id: 'field-boards', title: '三张真实板点读', notice, schematics,
      start: { schematic: 'qwiic-tmp117', page: 'sheet', object: 'component:J3', mode: 'both' } });
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(pending, html, { flag: 'wx' });
    await fs.rename(pending, output);
    console.log('已生成 ' + path.relative(root, output) + ' · ' + schematics.length + ' 个图页 · ' +
      schematics.reduce((count, s) => count + s.records.length, 0) + ' 个双模型实测题目');
  } finally {
    await fs.rm(pending, { force: true });
    await fs.rm(artwork, { force: true });
    await fs.rmdir(folder);
  }
}

if (require.main === module) main().catch(error => { console.error(error.stderr || error.message); process.exitCode = 1; });
module.exports = { readArchive, pageRecords, viewData, views };
