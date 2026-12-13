const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { parseArgs, promisify } = require('node:util');
const esbuild = require('esbuild');
const { template } = require('./project-template.cjs');
const { applyConnectionChange } = require('./evaluate.cjs');
const { auditFieldRun, loadFieldArchive } = require('./check-field-models.cjs');
const { loadReading, readingFor } = require('./field-display.cjs');
const { loadCore } = require('./model.cjs');
const { main: checkAssisted, prepareAssisted } = require('./check-uno-assisted.cjs');

const root = path.resolve(__dirname, '..');
const folder = path.join(root, 'examples', 'uno-rev3');
const destination = path.join(root, 'build', 'dist', 'v' + require('../extension.json').version, 'jianwei-uno-demo.html');
const suitePath = 'model/uno-cases.json';
const publishedModels = [
  ['kimi.json', 'moonshotai/Kimi-K2.7-Code'],
  ['glm.json', 'zai-org/GLM-5.3-Flash'],
];
const originalId = 'uno-on-serial';
const variantId = 'uno-on-io0';
const mutation = { ref: 'ON', pin: 'C', from: 'GND', to: 'IO0' };
const assistedMode = 'local-assembly-review';
const assistedDirectory = 'competition/uno-assisted-v1.8.0';
const normalize = text => text.replaceAll('\r\n', '\n');
const sha = text => createHash('sha256').update(text).digest('hex');
const read = async file => normalize(await fs.readFile(path.join(root, file), 'utf8'));
const fileText = file => fs.readFile(path.join(folder, file), 'utf8').then(normalize);

async function boardFiles(core) {
  const [original, savedVariant, prices, suite] = await Promise.all([
    fileText('original.netlist.json'), fileText('rewired.netlist.json'), fileText('pricing.json').then(JSON.parse),
    read(suitePath).then(JSON.parse),
  ]);
  const variant = applyConnectionChange(original, mutation);
  assert.deepEqual(JSON.parse(savedVariant), JSON.parse(variant), '改线副本只允许移动 ON.C');
  const { source } = JSON.parse(original);
  assert.equal(source.license, 'CC BY-SA 4.0');
  assert.equal(prices.board.schematicSha256, source.sha256);
  const originalScenario = suite.cases.find(row => row.id === originalId);
  const rewiredScenario = suite.cases.find(row => row.id === variantId);
  assert.deepEqual(rewiredScenario.change, mutation);
  assert.equal(rewiredScenario.question, originalScenario.question);
  const boards = [original, variant].map(text => ({ text, index: core.parseJlcNetlist(text) }));
  boards.forEach(({ index }, i) => validateBoard(index, i === 1));
  return { boards, source, prices, question: originalScenario.question };
}

function validateBoard(index, rewired) {
  const pin = (ref, number, net) => {
    const part = index.componentFor('', ref);
    assert(part && index.netsFor(part.id).some(wire => wire.name === net &&
      wire.endpoints.some(point => point.pin === number && point.componentId === part.id)), ref + '.' + number + ' 应接 ' + net);
  };
  const verify = [
    ['ON', { A: 'N$3', C: rewired ? 'IO0' : 'GND' }],
    ['RN4', { 1: 'IO1', 2: 'IO0', 3: '+5V', 4: '+5V', 5: 'N$3', 6: 'N$3', 7: 'M8RXD', 8: 'M8TXD' }],
    ['RN2', { 2: '+5V', 3: '+5V', 6: 'N$36', 7: 'N$35' }],
    ['U3', { 8: 'M8TXD', 9: 'M8RXD', 10: 'RXLED', 11: 'TXLED' }],
    ['ZU4', { 2: 'IO0', 3: 'IO1' }],
    ['IOL', { 1: 'IO0' }],
    ['RX', { A: 'N$35', C: 'RXLED' }],
    ['TX', { A: 'N$36', C: 'TXLED' }],
  ];
  for (const [ref, pads] of verify) for (const [number, net] of Object.entries(pads)) pin(ref, number, net);
  assert.match(index.componentFor('', 'RN4').value, /^1\s*k(?:Ω)?$/i);
}

function referencesFor(source, prices, question) {
  const money = value => 'USD ' + value;
  return [
    { title: '两版共同问题', items: [{ text: question }] },
    { title: 'DefProc 外部实测', items: [{
      text: 'DefProc 的表 4 在同一 12 V 圆孔供电与 Blink 程序下比较整板输入。Blink 的板载 L 灯灭/亮时，原板为 53/55 mA，断开电源 ON 灯后为 46/48 mA，两种状态各约少 7 mA。测试在 12 V 输入线上串接 µCurrent Gold。文章未列实板批次和样本数。其他供电方式与改线副本需另测。',
      link: 'DefProc 实验条件与表 4',
      url: 'https://www.defproc.co.uk/tutorial/how-to-reduce-arduino-uno-power-usage-by-95/',
    }] },
    { title: 'LCSC 候选料与报价', items: [
      { text: '币种 USD。LCSC 国际站快照 ' + prices.quote.supplierResponseTime + '。' + prices.quote.partStatus },
      ...prices.parts.map(part => ({ text: part.designators.join('、') + ' 的候选 ' + part.manufacturer + ' ' + part.mpn + '（' + part.sku +
        '）。起购 ' + part.minimumOrder + '，购买倍数 ' + part.orderMultiple + '，标准整卷 ' + part.fullReel + '。阶梯单价 ' +
        part.tiers.map(([count, price]) => count + ' 颗起 ' + money(price)).join('、') + '。',
      url: part.url, link: '商城商品页' })),
    ] },
    { title: '1 块与 100 块候选料采购比较', items: [
      { text: prices.quote.scope + ' 保留 L、RN2 和 RN4。以下比较同一订单的实际下单小计与每板理论用料节省。' },
      ...prices.scenarios.map(scenario => ({
        text: (scenario.omitted.length ? '省装 ' + scenario.omitted.join('、') + '。' : '全装基准。') +
          scenario.batches.map(batch => batch.boards + ' 块下单 ' + money(batch.orderUsd) + '，少付 ' + money(batch.orderSavingsUsd) +
            '，每板理论节省 ' + money(batch.consumedSavingsPerBoardUsd) + '。').join(''),
      })),
    ] },
    { title: '官方原图、网表与许可', items: [
      { text: 'Arduino UNO Rev3（A000066）原理图第 1 页，经裁切加入交互热点。单脚改接副本和网表资料沿用 CC BY-SA 4.0。',
        url: 'https://docs.arduino.cc/resources/schematics/A000066-schematics.pdf', link: '官方原理图' },
      { text: 'UNO-TH_Rev3e.sch 原始 SHA-256 ' + source.sha256 + '。', url: source.schematic, link: '官方 CAD 和随附许可' },
      { text: '硬件署名 Arduino。', url: source.licenseUrl, link: 'CC BY-SA 4.0' },
    ] },
  ];
}

async function unoInputs() {
  return loadFieldArchive('1.8.0', suitePath);
}

async function readArchive(required = false) {
  const paths = ['competition/uno-review-v1.8.0.json',
    ...publishedModels.map(([file]) => 'competition/uno-runs-v1.8.0/' + file)];
  const contents = await Promise.all(paths.map(file => read(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  })));
  if (contents.some(value => value === undefined)) {
    if (required) throw new Error('缺少实测档案或人工复核 ' + paths.filter((_, i) => contents[i] === undefined).join('、'));
    return;
  }
  const [reviews, ...runs] = contents.map(JSON.parse);
  const [inputs, assemblyReading] = await Promise.all([unoInputs(), loadReading()]);
  const articles = [];
  for (const [i, report] of runs.entries()) {
    assert.equal(report.model, publishedModels[i][1]);
    assert.equal(report.fingerprints?.release, '1.8.0');
    assert(Number.isFinite(Date.parse(report.finishedAt)));
    assert.equal(report.provider, runs[0].provider);
    assert.equal(report.protocol, runs[0].protocol);
    assert.equal(report.base, runs[0].base);
    const audited = await auditFieldRun(report, inputs, reviews);
    assert(audited.valid, audited.errors.join('、'));
    articles.push({ report, rows: new Map(report.cases.map(c => [c.id, c])),
      reviewed: new Map(audited.cases.map(c => [c.id, c.manual])) });
  }
  const archive = { inputs, articles, assemblyReading };
  archive.assisted = await readAssistedArchive(archive, required);
  return archive;
}

async function readAssistedArchive(blind, required) {
  const files = publishedModels.map(([file]) => path.join(assistedDirectory, file));
  const review = path.join(assistedDirectory, 'review.json');
  const { contents, missing } = await Promise.all([review, ...files].map(file => read(file).then(data => ({ file, data }))
    .catch(error => { if (error.code !== 'ENOENT') throw error; return { file }; })))
    .then(items => ({ contents: items.map(item => item.data), missing: items.filter(item => !item.data).map(item => item.file) }));
  if (missing.length) {
    if (required) throw new Error('缺少辅助实测原文或人工复核签名 ' + missing.join('、'));
    return;
  }
  const [audit, plan] = await Promise.all([
    checkAssisted([...files.flatMap(file => ['--audit', path.join(root, file)]), '--review', path.join(root, review)]),
    prepareAssisted(true),
  ]);
  assert(audit.valid, [...audit.errors, ...audit.reports.flatMap(report => report.errors)].join('、'));
  assert.equal(audit.mode, assistedMode);
  assert(audit.cases.every(entry => entry.sameInitialRequest === true), '辅助实测的首轮请求需要一致。');
  assert.deepEqual(plan.cases.map(entry => entry.input.id), [originalId, variantId]);
  const cases = plan.cases.map(({input, context}) => {
    const original = blind.inputs.cases.find(entry => entry.input.id === input.id);
    assert.equal(input.originalContextSha256, original.input.contextSha256);
    assert.equal(input.originalPromptSha256, original.input.promptSha256);
    assert.equal(input.netlistSha256, original.input.netlistSha256);
    assert.equal(input.question, original.input.question);
    assert.deepEqual(context.anchors, [...original.context.anchors, ...input.attachedEvidence]);
    assert.equal(sha(JSON.stringify(context)), input.contextSha256);
    return { input, context };
  });
  const articles = contents.slice(1).map((data, i) => {
    const report = JSON.parse(data);
    assert.equal(report.model, publishedModels[i][1]);
    assert(Number.isFinite(Date.parse(report.finishedAt)));
    assert(report.cases.every(row => row.modelResult?.answer), report.model + ' 缺少辅助实测正文');
    const checked = audit.reports[i];
    assert.equal(checked.model, report.model);
    for (const row of checked.cases) assert(row.manual, report.model + ' · ' + row.id + ' 缺少有效人工复核签名');
    return { report, rows: new Map(report.cases.map(row => [row.id, row])),
      reviewed: new Map(checked.cases.map(row => [row.id, row.manual])) };
  });
  return { inputs: { core: blind.inputs.core, cases }, articles, assemblyReading: blind.assemblyReading, mode: assistedMode };
}

function recordsFor(board, rewired, archive) {
  if (!archive) return [];
  return [archive, archive.assisted].filter(Boolean).flatMap(group =>
    group.inputs.cases.filter(({ input }) => Boolean(input.change) === rewired).map(({ input, context }) => {
    assert.equal(input.netlistSha256, sha(board.text), input.id);
    const nets = new Map(context.nets.map(net => [net.id, net]));
    const part = board.index.componentFor('', input.ref);
    assert(part, input.ref);
    const initial = group.articles.map(({ rows }) => rows.get(input.id)?.attempts[0]?.comparableRequestSha256);
    assert(initial.every(Boolean) && new Set(initial).size === 1, input.id + ' 的首次请求不同');
    return {
      key: 'component:' + part.id, question: input.question,
      provenance: { caseId: input.id, board: input.board, netlistSha256: input.netlistSha256, promptSha256: input.promptSha256,
        runMode: group.mode ?? 'blind', ...(group.mode ? { attachedEvidence: input.attachedEvidence } : {}) },
      answers: group.articles.map(({ report, rows, reviewed }) => {
        const row = rows.get(input.id);
        const review = reviewed.get(input.id);
        assert(!row.modelResult || review, input.id + ' 的人工复核缺失或签名不同');
        const local = row.shuntReview ?? row.branchReview;
        const reading = readingFor(group.assemblyReading, context, row);
        const current = ['local-review', 'needs-confirmation', 'package-review'].includes(reading.status) ? {
          status: reading.status, conclusion: reading.conclusion, warnings: reading.warnings,
        } : undefined;
        return {
          model: report.model, answer: row.modelResult?.answer, error: row.error, finishedAt: report.finishedAt,
          review: review ? { ...review, signature: row.reviewSignature } : undefined,
          automation: {
            status: row.status, check: row.shuntReview?.status === 'reviewed' ? 'single-branch' : undefined,
            conclusion: local?.conclusion, issues: local?.issues, presentation: current,
          },
          sources: (row.modelResult?.citations ?? []).map(id => nets.get(id) ?? { id, line: '当前接线节选没有此编号。' }),
        };
      }),
    };
  }));
}

function decorateUnoRecords() {
  const project = JSON.parse(document.getElementById('project-data').textContent);
  const records = document.getElementById('records');
  const pages = project.schematics.flatMap(board => board.pages.map(() => board));
  const pagePicker = document.getElementById('page-picker');
  const objectPicker = document.getElementById('object-picker');
  const make = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  const source = (title, url) => {
    const link = make('a', title);
    Object.assign(link, { href: url, target: '_blank', rel: 'noopener noreferrer' });
    return link;
  };
  const sync = () => {
    const board = pages[Number(pagePicker.value)];
    const key = objectPicker.value;
    const relevant = board.records.filter(record => record.key === key || record.key === 'board');
    for (const [index, group] of [...records.children].entries()) {
      const record = relevant[index];
      const info = record?.provenance;
      if (!info) continue;
      const assisted = info.runMode === 'local-assembly-review';
      group.dataset.runMode = info.runMode;
      group.firstElementChild.textContent = (assisted ? '附本机网表复核' : '盲测') + ' · ' + record.answers.length + ' 款模型实测';
      if (assisted && !group.querySelector('.uno-assistance-note')) {
        const note = make('div', '');
        note.className = 'uno-assistance-note';
        const list = make('ul', '');
        for (const text of info.attachedEvidence ?? []) list.append(make('li', text));
        note.append(make('p', '以下本机接线资料随同一问题发送给模型。'), list);
        group.querySelector(':scope > p').after(note);
      }
    }
    const container = document.querySelector('#ask .review-sources');
    const prior = document.getElementById('uno-io0-calculation');
    if (board.id === 'uno-io0' && key === 'component:ON') {
      if (container && !prior) {
        const details = make('details', '');
        details.id = 'uno-io0-calculation';
        details.className = 'selection-details';
        const pins = make('p', 'ATmega328P 的 28 脚 PDIP 封装中，2 脚是 PD0/RXD，3 脚是 PD1/TXD。');
        pins.append(' ', source('Atmel 简表第 3 页图 1-1',
          'https://datasheet.lcsc.com/datasheet/pdf/d9e30ea629a043868e6b4013ce2d732a.pdf?productCode=C33901#page=3'));
        const levels = make('p', 'ATmega328P 普通数字输入在 VCC 为 2.4–5.5 V 时，保证读低的 VIL 上限为 0.3 × VCC。当 VCC 为 5.0 V 时，上限是 1.5 V。');
        levels.append(' ', source('Microchip DS40002061A 第 322 页表 30-1',
          'https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061A.pdf#page=322'));
        details.append(
          make('summary', 'IO0 负载手算与验证条件'),
          make('p', '仅在 ZU4 的 IO0 端为高阻输入、U3 的 TXD1 经 RN4B 拉低、且没有外接负载时，才按以下串联路径估算。RN4C 与 RN4D 并联约 500 Ω，RN4B 为 1 kΩ。'),
          make('p', 'I ≈ (V5V − Vf(I) − VOL(I)) / (500 Ω + 1 kΩ)'),
          make('p', 'VIO0 ≈ VOL(I) + I × 1 kΩ'),
          pins, levels,
          make('p', 'Vf 和 VOL 随电流变化。实测 IO0 波形并核对低电平与 1.5 V 阈值的裕量，同时验证 USB 上传与双向串口。'),
        );
        container.append(details);
      }
    } else prior?.remove();
  };
  new MutationObserver(sync).observe(records, { childList: true });
  pagePicker.addEventListener('change', sync);
  objectPicker.addEventListener('change', sync);
  sync();
}

async function buildUno({ required = false, out = destination } = {}) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'jianwei-uno-'));
  const art = path.join(temp, 'art.svg');
  const temporary = out + '.' + randomUUID() + '.tmp';
  try {
    const core = await loadCore();
    const [base, archive, { boards, source, prices, question }, bundled] = await Promise.all([
      template(), readArchive(required), boardFiles(core),
      esbuild.build({ stdin: { contents: 'export {projectHtml} from "./src/project-data";', resolveDir: root },
        bundle: true, platform: 'node', format: 'esm', write: false }),
      promisify(execFile)(process.env.READER_PYTHON || 'python', [path.join(root, 'scripts/uno-art.py'),
        path.join(folder, 'A000066-schematics.pdf'), art], { cwd: root, windowsHide: true }),
    ]);
    const { projectHtml } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
    const svg = await fs.readFile(art, 'utf8');
    const references = referencesFor(source, prices, question);
    const schematics = boards.map((board, i) => {
      const rewired = Boolean(i);
      return {
        id: rewired ? 'uno-io0' : 'uno-original', name: rewired ? '单脚改接副本' : '官方原接线',
        components: [...board.index.components.values()], nets: [...board.index.nets.values()],
        references, records: recordsFor(board, rewired, archive),
        pages: [
          { id: 'board', name: rewired ? 'ON.C 从 GND 改接 IO0' : 'ON、RN4 与 RX/TX · 官方原图节选',
            startObject: 'component:' + board.index.componentFor('', 'ON').id,
            ...(rewired ? { note: '这页根据改接后的完整网表显示。同一问题在右侧「两版共同问题」。点 IO0 网络查看新接线。' }
              : { svg, note: '两处来自官方原理图第 1 页。点 ON、RN4 各单元、RX 或 TX 查看作用。其余引脚和网络可用右侧列表查看。' }) },
        ],
      };
    });
    const dataMarker = '<script type="application/json" id="project-data">';
    const uno = base.replace(dataMarker, () => '<script>addEventListener("DOMContentLoaded",' +
      decorateUnoRecords.toString() + ');</script>' + dataMarker);
    assert.notEqual(uno, base, '点读模板缺少数据节点');
    const html = projectHtml(uno, {
      id: 'uno-rev3-a000066', title: 'Arduino UNO Rev3 装配复核',
      notice: '硬件原图与 CAD 由 Arduino 发布，型号 A000066 / UNO-TH_Rev3e。官方许可 CC BY-SA 4.0。原图节选经裁切加入热点。单脚改接副本用于接线对照。见微阅读器代码采用 MIT 许可。',
      revisionPair: {before:'uno-original',after:'uno-io0'},
      schematics, start: { schematic: 'uno-original', page: 'board', object: schematics[0].pages[0].startObject, mode: 'both' },
    });
    await fs.mkdir(path.dirname(out), { recursive: true });
    await fs.writeFile(temporary, html, { flag: 'wx' });
    await fs.rename(temporary, out);
    return { out, schematics: schematics.length, recordedQuestions: schematics.reduce((sum, board) => sum + board.records.length, 0) };
  } finally {
    await fs.rm(temporary, { force: true });
    await fs.rm(art, { force: true });
    await fs.rmdir(temp);
  }
}

if (require.main === module) {
  const { values: options } = parseArgs({ options: { out: { type: 'string' }, 'require-records': { type: 'boolean' } } });
  buildUno({ required: options['require-records'], out: path.resolve(options.out ?? destination) }).then(console.log)
    .catch(error => { console.error(error.stderr || error.message); process.exitCode = 1; });
}
module.exports = { buildUno, readArchive, recordsFor };
