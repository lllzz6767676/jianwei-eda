const { readdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { reviewFor, reviewSection } = require('./review.cjs');
const { auditRun } = require('./evaluate.cjs');
const { loadCrossProjectBaseline, loadCrossProjectConnectivity, loadHistoricalInputs } = require('./evaluate-history.cjs');
const {targetFor} = require('../model/current-models.cjs');
const history = require('./cloud-216/gateway-history.json');
const vendors = require('../model/vendors.json');

const competition = path.resolve(__dirname, '../competition');
const cloudFolder = 'cross-project-connectivity-runs';
const baselineFolder = 'cross-project-runs';
const historicalFolder = 'cloud-runs';
const historyTitles = {
  indicator: 'R14 原图', reset: 'NRST 复位', supply: 'C6 供电',
  'rewired-indicator': 'R14 改线', board: '整板概览',
};
const caseTitle = scenario => scenario.title || historyTitles[scenario.id] || scenario.id;

const date = value => Date.parse(value);
const hash = data => createHash('sha256').update(data).digest('hex');
const cell = value => String(value ?? '').replace(/[\r\n]+/g, ' ').replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('|', '\\|');
const label = value => cell(value).replace(/[\[\]]/g, '\\$&');
const toggle = pass => pass ? '✓' : '×';
const vendorKey = vendor => vendor.normalize('NFKC').trim().toLowerCase();

async function filesIn(folder) {
  try {
    const files = await readdir(path.join(competition, folder), { withFileTypes: true });
    return files.filter(file => file.isFile() && file.name.endsWith('.json')).map(file => file.name).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function reportLink(folder, file, text) {
  return '[' + label(text) + '](' + folder + '/' + encodeURIComponent(file) + ')';
}

function validateProvenance(run, folder) {
  if (!run.vendor || !run.model || !run.modelName || !run.modelSource) {
    throw new Error('缺少开发方、模型来源或原理图输入出处');
  }
  const source = new URL(run.modelSource);
  if (source.protocol !== 'https:' || source.username || source.password) throw new Error('模型来源须为公开的 HTTPS 链接');
  if (!Number.isFinite(date(run.startedAt)) || !Number.isFinite(date(run.finishedAt)) || date(run.finishedAt) < date(run.startedAt)) {
    throw new Error('缺少有效的推理时间');
  }
  if ([cloudFolder, baselineFolder, historicalFolder].includes(folder)) {
    const origin = new URL(run.serviceBase);
    if (run.modelIdentity.kind !== 'api-model-alias' || run.modelIdentity.weights !== 'not-provided'
      || origin.protocol !== 'https:' || ['localhost', '[::1]'].includes(origin.hostname) || origin.hostname.startsWith('127.')) {
      throw new Error('云端目录需要远程 API 报告与可核对的别名说明');
    }
  }
  const target = targetFor(run.provider,run.model);
  const known = target?.id === run.model ? target : run.provider === 'siliconflow' ? history.find(model => model.id === run.model) : undefined;
  const cached = run.protocol === 'ollama' ? vendors[run.model] : undefined;
  if (known && (known.vendor !== run.vendor || known.source !== run.modelSource || known.name !== run.modelName)
    || cached && (cached[0] !== run.vendor || cached[1] !== run.modelName || cached[2] !== run.modelSource)) {
    throw new Error('报告与登记的模型出处不符');
  }
}

async function loadRuns(folder, inputs) {
  const reports = [];
  for (const file of await filesIn(folder)) {
    try {
      const run = JSON.parse(await readFile(path.join(competition, folder, file), 'utf8'));
      if (folder === 'analysis-runs' && run.schema !== inputs.schema) continue;
      const audit = await auditRun(run, inputs);
      if (!audit.valid) throw new Error(audit.errors.join('，'));
      validateProvenance(run, folder);
      if (run.protocol === 'ollama') {
        const manifest = await readFile(path.join(competition, 'manifests', run.digest + '.json'));
        if (hash(manifest) !== run.digest) throw new Error('模型清单 SHA-256 与报告不一致');
      }
      reports.push({ run, audit, link: reportLink(folder, file, run.model) });
    } catch (error) {
      throw new Error(folder + '/' + file + ' ' + error.message, { cause: error });
    }
  }
  return reports.sort((a, b) => a.run.vendor.localeCompare(b.run.vendor, 'en')
    || a.run.model.localeCompare(b.run.model, 'en') || date(a.run.finishedAt) - date(b.run.finishedAt));
}

function latestPerModel(reports) {
  const latest = new Map();
  for (const record of reports) {
    const { run } = record;
    const key = JSON.stringify([vendorKey(run.vendor), run.provider, run.serviceBase, run.model, run.digest ?? '']);
    const previous = latest.get(key);
    if (!previous || date(run.finishedAt) >= date(previous.run.finishedAt)) latest.set(key, record);
  }
  return [...latest.values()];
}

function vendorCount(records) {
  return new Set(records.map(({ run }) => vendorKey(run.vendor))).size;
}

function table(headings, rows) {
  return ['| ' + headings.join(' | ') + ' |', '| ' + headings.map(() => '---').join(' | ') + ' |',
    ...rows.map(row => '| ' + row.join(' | ') + ' |')];
}

function caseStatus(row) {
  if (row.error) return '无可评分回答';
  return '事实' + toggle(row.facts.pass) + ' / 引用' + toggle(row.sources.pass);
}

function apiResponses(run) {
  const responded = row => Boolean(row.responseId || row.responseModel || row.responseCreated || row.usage);
  return run.cases.filter(row => typeof row.answer === 'string' || responded(row)
    || Array.isArray(row.attempts) && row.attempts.some(responded)).length;
}

function identityText(run) {
  const identity = run.modelIdentity;
  if (identity.kind === 'ollama-manifest') return '[模型清单](manifests/' + run.digest + '.json)';
  const parts = ['API 别名', '未披露权重', identity.sampledAt.slice(0, 10) + ' UTC'];
  if (identity.consistentReturnedIdentifiers === false) parts.push('返回标识有变化');
  if (identity.consistentReturnedIdentifiers === null) parts.push('未返回可用的模型标识或指纹');
  return cell(parts.join(' · '));
}

function details(row) {
  if (row.error) return '无可评分回答（' + cell(row.error) + '）';
  const issues = [];
  const missing = row.facts.facts.filter(fact => !fact.pass).map(fact => fact.expected);
  const opposite = row.facts.contradictions.filter(claim => claim.detected).map(claim => claim.claim);
  const uncited = row.sources.coverage.filter(source => !source.pass).map(source => source.expected);
  if (missing.length) issues.push('缺少事实（' + missing.join('、') + '）');
  if (row.facts.connectionWarnings?.length) issues.push('接线复核（' + row.facts.connectionWarnings.join('、') + '）');
  if (opposite.length) issues.push('相反说法（' + opposite.join('、') + '）');
  if (uncited.length) issues.push('引用未覆盖（' + uncited.join('、') + '）');
  if (row.sources.invalid.length) issues.push('未知引用（' + row.sources.invalid.join('、') + '）');
  return cell(issues.join(' · '));
}

function modelPairs(records, scenarios) {
  const pairs = [];
  for (const [index, left] of records.entries()) {
    for (const right of records.slice(index + 1)) {
      let comparable = 0;
      let both = 0;
      const split = [];
      for (const [i, input] of scenarios.entries()) {
        const a = left.audit.cases[i];
        const b = right.audit.cases[i];
        if (a.error || b.error) continue;
        comparable++;
        if (a.pass && b.pass) both++;
        const dimensions = [];
        if (a.facts.pass !== b.facts.pass) dimensions.push('事实');
        if (a.sources.pass !== b.sources.pass) dimensions.push('引用');
        if (dimensions.length) split.push(caseTitle(input.scenario) + '（' + dimensions.join('/') + '）');
      }
      pairs.push([left.link, right.link, comparable ? both + '/' + comparable : '无同题可评分', split.length ? split.join('、') : '—']);
    }
  }
  return pairs;
}

function modelSection(title, reports, scenarios) {
  const header = ['## ' + title, ''];
  if (!reports.length) return [...header, '0 家开发方，0 个模型，未测。', ''];
  const compared = latestPerModel(reports);
  const caseTitles = new Map(scenarios.map(input => [input.scenario.id, caseTitle(input.scenario)]));
  const passedVendors = vendorCount(compared.filter(record => record.audit.pass));
  const compatible = compared.filter(record => record.audit.compatibilityPass).length;
  const lines = [...header,
    `${vendorCount(compared)} 家开发方，${compared.length} 个模型记录用于对照（共 ${reports.length} 次运行）。接口返回可评分答案覆盖整组的模型有 ${compatible} 个。${scenarios.length} 题事实和引用均通过的模型来自 ${passedVendors} 家开发方。`,
    '',
    ...table(['开发方', '模型与原始记录', '取样身份', 'API 返回 · 可评分', ...scenarios.map(input => caseTitle(input.scenario)), '整组'],
      reports.map(({ run, link, audit }) => [cell(run.vendor), link, identityText(run),
        apiResponses(run) + '/' + audit.summary.total + ' · ' + audit.summary.answered + '/' + audit.summary.total,
        ...audit.cases.map(caseStatus), audit.pass ? '通过' : '未通过'])), '',
    '每个模型链接可查看最终答案原文、引用编号、错误细目和复跑命令。API 返回包括收到响应但答案无法解析的情况。能解析的回答再分别检查事实和引用。', ''];
  if (compared.length < reports.length) lines.push('同一开发方、服务、模型和权重摘要的多次运行均保留。下方对照使用其中最新一次。', '');

  const questionRows = scenarios.map((input, index) => {
    const answered = compared.map(record => record.audit.cases[index]).filter(row => !row.error);
    const denom = answered.length;
    const correct = predicate => denom ? answered.filter(predicate).length + '/' + denom : '—';
    return [caseTitle(input.scenario), denom + '/' + compared.length, correct(row => row.facts.pass),
      correct(row => row.sources.pass), correct(row => row.pass)];
  });
  lines.push('### 按题核对', '', ...table(['题目', '可评分模型', '事实通过', '引用通过', '两者同时通过'], questionRows), '');

  const pairs = modelPairs(compared, scenarios);
  if (pairs.length) lines.push('### 同题共同通过和分歧', '',
    '共同通过的分母是两个模型均返回可评分答案的题数。分歧按事实和引用分别列出。', '',
    ...table(['模型 A', '模型 B', '共同通过 / 同题可评分', '分歧题'], pairs), '');

  const failures = reports.flatMap(({ link, audit }) => audit.cases.filter(row => !row.pass).map(row => [link, caseTitles.get(row.id), details(row)]));
  if (failures.length) lines.push('### 失败项与原文入口', '', ...table(['原始报告', '题目', '复核记录'], failures), '');
  return lines;
}

async function readReviews(file) {
  try {
    return JSON.parse(await readFile(path.join(competition, file), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return {};
  }
}

function reviewedSection(title, reports, scenarios, notes) {
  if (!reports.length) return [];
  const rows = latestPerModel(reports).flatMap(({ run, link }) => run.cases.map(row => {
    const reviewed = reviewFor(run.model, row, notes);
    const input = scenarios.find(item => item.scenario.id === row.id);
    return [link, caseTitle(input.scenario), reviewed?.verdict || (row.answer ? '待复核' : '未取得正文'),
      cell(reviewed?.note || row.error || '尚无对应复核意见。')];
  }));
  return ['### ' + title, '',
    '意见绑定当次接线、正文和引用。复跑生成新答案后需重新复核。', '',
    ...table(['模型原文', '题目', '结果', '接线对照'], rows), ''];
}

function connectivityComparison(baseline, current, baselineNotes, currentNotes) {
  const before = new Map(latestPerModel(baseline).map(record => [record.run.model, record]));
  const sameModels = latestPerModel(current).filter(record => before.has(record.run.model));
  if (!sameModels.length) return [];
  const rewire = (record, notes) => {
    const row = record.run.cases.find(item => item.id === 'status-rewired');
    return reviewFor(record.run.model, row, notes)?.verdict;
  };
  const verdicts = sameModels.map(record => [rewire(before.get(record.run.model), baselineNotes), rewire(record, currentNotes)]);
  const reviewedPairs = verdicts.filter(([first, second]) => first && second);
  const errors = index => reviewedPairs.filter(pair => pair[index] === '有误').length + '/' + reviewedPairs.length;
  const score = ({ audit: { summary } }) => summary.factual + '/' + summary.total + ' · ' + summary.cited + '/' + summary.total;
  return ['## 相同模型的两轮对照', '',
    '两轮分别取样。题目、网表和自动评分规则一致。第二轮的两道灯题增加了按真实引脚整理的支路方向和闭合路径核对提示。人工复核另行标注回答中的实质错误与自动评分漏认。', '',
    ...(reviewedPairs.length ? ['两轮均已人工核对的改线答案中，首轮有误 ' + errors(0) + '，次轮有误 ' + errors(1) + '。', ''] : []),
    ...table(['模型开发方', '首轮自动事实 · 引用', '次轮自动事实 · 引用', '首轮改线人工复核', '次轮改线人工复核'],
      sameModels.map((record, index) => {
        const previous = before.get(record.run.model);
        const [first, second] = verdicts[index];
        return [cell(record.run.vendor), score(previous), score(record), previous.link + ' · ' + (first || '待复核'),
          record.link + ' · ' + (second || '待复核')];
      })), ''];
}

async function historicalSection() {
  const pilotFolder = 'history/analysis-pilot';
  const rows = [];
  for (const file of await filesIn(pilotFolder)) {
    const pilot = JSON.parse(await readFile(path.join(competition, pilotFolder, file), 'utf8'));
    if (pilot.type === 'generated-analysis' && pilot.schema === 1) rows.push([
      cell(pilot.vendor), reportLink(pilotFolder, file, pilot.model), '早期独立生成试验原文',
    ]);
  }
  return ['## 历史记录', '',
    '早期本地试验保留当时的 JSON 和评分。v1.2 分类实测另用三道题统计模型选对点读栏目，所列数字适用于当时的分类测试。', '',
    ...(rows.length ? [...table(['开发方', '模型和原文', '用途'], rows), ''] : []),
    '[v1.3.0 首轮云端实测、失败原文和装配复核](history/cloud-v1.3.0/README.md)', '',
    '[v1.2 分类实测表](compatibility-v1.2.md)', ''];
}

async function main(argv = process.argv.slice(2)) {
  if (argv.some(option => option !== '--write')) throw new Error('用法 npm run matrix -- [--write]');
  const [inputs, baseline, archived] = await Promise.all([loadCrossProjectConnectivity(), loadCrossProjectBaseline(), loadHistoricalInputs()]);
  const [cloud, baselineCloud, local, oldCloud, history, baselineNotes, currentNotes] = await Promise.all([
    loadRuns(cloudFolder, inputs), loadRuns(baselineFolder, baseline), loadRuns('analysis-runs', inputs),
    loadRuns(historicalFolder, archived), historicalSection(), readReviews('cross-project-review.json'),
    readReviews('cross-project-connectivity-review.json'),
  ]);
  const lines = ['# v' + inputs.release + ' 跨工程原理图独立解读实测档案', '',
    '各模型收到两份原创公开网表和同一组中文问题。改线题保持问题原文，仅将 R3.1 从 STAT_EN 移到 VDD_5V。评分程序核对关键事实、相反说法及引用覆盖。', '',
    '[附上本机网表复核的两题独立试验](evidence-trial.md)', '',
    ...connectivityComparison(baselineCloud, cloud, baselineNotes, currentNotes),
    ...modelSection('次轮 · 连通路径提示', cloud, inputs.scenarios),
    ...reviewedSection('次轮逐题人工复核', cloud, inputs.scenarios, currentNotes),
    ...modelSection('首轮 · 基线提示', baselineCloud, baseline.scenarios),
    ...reviewedSection('首轮逐题人工复核', baselineCloud, baseline.scenarios, baselineNotes),
    ...modelSection('原创样板 · 本地独立解读实测', local, inputs.scenarios),
    '## 原创样板逐题网表依据', '',
    ...table(['题目', '网表端点与引用编号'], inputs.scenarios.map(({ scenario, context }) => [
      caseTitle(scenario), context.nets.map(net => cell(net.id + ' ' + net.line)).join('<br>'),
    ])), '',
    '## v1.3.1 STM32 样板档案', '',
    '下方采用 v1.3.1 同期的网表、题集、评分和实现独立复算。', '',
    ...modelSection('v1.3.1 STM32 云端 API 实测', oldCloud, archived.scenarios),
    ...reviewSection(latestPerModel(oldCloud), archived.scenarios, historyTitles, table),
    ...history,
    '## 复核方式', '',
    '运行 `npm run matrix` 可重算已保存报告。正常退出表示审计完成。无报告表示未测，表中的模型通过状态以重算结果为准。云端服务可更新别名对应的版本，报告保留请求时实际返回的标识与用量。', '',
    ...table(['复核对象', '首轮 SHA-256', '次轮 SHA-256'], [
      ['分析实现', '`' + baseline.implementationSha256 + '`', '`' + inputs.implementationSha256 + '`'],
      ['评测入口', '`' + baseline.evaluationSha256 + '`', '`' + inputs.evaluationSha256 + '`'],
    ]), '',
    ...table(['两轮共用', 'SHA-256'], [
      ['两份原创公开网表清单', '`' + inputs.netlistSha256 + '`'],
      ...inputs.sources.map(({ source, netlistSha256 }) => ['[' + source + '](../' + source + ')', '`' + netlistSha256 + '`']),
      ['题集', '`' + inputs.suiteSha256 + '`'], ['评分规则', '`' + inputs.gradingSha256 + '`'],
    ]), ''];
  const output = lines.join('\n');
  if (argv.includes('--write')) await writeFile(path.join(competition, 'compatibility.md'), output);
  console.log(output);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { main, loadRuns, latestPerModel, modelPairs, modelSection };
