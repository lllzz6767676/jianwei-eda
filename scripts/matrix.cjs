const { readdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { revision, loadCore, checkCase } = require('./model.cjs');
const cases = require('../model/cases.json');
const vendors = require('../model/vendors.json');
const release = require('../extension.json').version;
const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'competition');
const hash = data => createHash('sha256').update(data).digest('hex');

async function main() {
  const implementation = await revision();
  const netlist = (await readFile(path.join(root, 'tests/fixtures/host-netlist.json'), 'utf8')).replaceAll('\r\n', '\n');
  const core = await loadCore();
  const index = core.parseJlcNetlist(netlist);
  const rows = [];
  const wireRows = [];
  const passed = new Set();
  const entries = [];
  for (const group of ['runs', 'protocol-runs']) {
    for (const file of (await readdir(path.join(dir, group))).filter(f => f.endsWith('.json')).sort()) entries.push({ group, file });
  }
  for (const {group, file} of entries) {
    const run = JSON.parse(await readFile(path.join(dir, group, file), 'utf8'));
    if (run.release !== release || run.implementationSha256 !== implementation || run.netlistSha256 !== hash(netlist) || run.suiteSha256 !== hash(JSON.stringify(cases))) {
      throw new Error(file + ' 的版本或样例指纹与当前仓库不一致，请复跑。');
    }
    if (!run.vendor || !Array.isArray(run.command) || run.cases.length !== cases.length) throw new Error(file + ' 记录不全。');
    const source = run.protocol === 'ollama' && vendors[run.model];
    if (source && (run.vendor !== source[0] || run.modelName !== source[1] || run.modelSource !== source[2])) throw new Error(file + ' 的模型来源与厂商目录不一致。');
    const labels = [];
    for (const [i, scenario] of cases.entries()) {
      const got = run.cases[i];
      const card = core.lookupCard(index, scenario.select);
      if (got.id !== scenario.id || got.select !== scenario.select || got.question !== scenario.question || got.expected !== scenario.expected ||
          got.promptSha256 !== hash(core.routeInstruction + '\n' + core.routeQuery(card.kind, scenario.question))) throw new Error(file + ' 的输入不一致。');
      const checked = core.topics.includes(got.topic) ? checkCase(core, card, scenario, got.topic) : undefined;
      if (Boolean(checked?.pass) !== got.pass || (checked && JSON.stringify(checked.answer) !== JSON.stringify(got.answer))) throw new Error(file + ' 的输出与原始网表不符。');
      labels.push(got.topic ? (got.pass ? '✓ ' : '× ') + got.topic : '× 服务错误');
    }
    const models = new Set(run.cases.map(c => c.reportedModel).filter(Boolean));
    const ok = run.cases.every(c => c.pass) && Boolean(run.revision) && models.size <= 1;
    if (run.pass !== ok || (run.protocol === 'ollama' && (!/^[a-f0-9]{64}$/.test(run.revision) || run.digest !== run.revision))) throw new Error(file + ' 版本或结论异常。');
    if (run.protocol === 'ollama' && hash(await readFile(path.join(dir, 'manifests', run.digest + '.json'))) !== run.digest) throw new Error(file + ' 权重清单摘要不符。');
    if (group === 'protocol-runs') {
      if (hash(await readFile(path.join(dir, 'manifests', run.revision + '.json'))) !== run.revision) throw new Error(file + ' 对照模型的权重不一致。');
      wireRows.push(`| ${run.protocol} | [${run.model}](protocol-runs/${file}) | ${labels.join(' · ')} |`);
      continue;
    }
    if (ok) passed.add(run.vendor);
    rows.push({ vendor: run.vendor, model: run.model, file, labels, ok });
  }
  if (!rows.length) throw new Error('尚无运行记录。');
  rows.sort((a,b) => a.vendor.localeCompare(b.vendor, 'en') || a.model.localeCompare(b.model, 'en'));
  const table = rows.map(row => `| ${row.vendor} | [${row.model}](runs/${row.file}) | ${row.labels.join(' | ')} | ${row.ok ? '通过' : '未通过'} |`);
  const tested = new Set(rows.map(row => row.vendor)).size;
  const doc = [`# v${release} 模型实测记录`, '', `本次测试覆盖 ${tested} 家模型开发方、${rows.length} 个模型版本。其中 ${rows.filter(row => row.ok).length} 个版本在同一版作品的三道中文题上全部通过，按开发方去重后为 ${passed.size} 家。`, '',
    '每个模型名链接到原始 JSON，内含运行命令、权重摘要或版本、输入、预期、实际栏目、网表证据与用时。Ollama 是本地推理工具。结果描述这些版本在本题组上的表现，赛事计分以主办方复核为准。', '',
    '| 模型开发方 | 模型和记录 | R14 装配 | NRST 引脚 | C6 原理 | 整组 |', '| --- | --- | --- | --- | --- | --- |', ...table, '',
    '## 同一模型的接口对照', '', '以下记录通过本机 Ollama 的兼容接口运行。同一组权重按三种协议各跑一遍，供复核接入代码。', '',
    '| 接口 | 模型和原始记录 | 三题实际结果 |', '| --- | --- | --- |', ...wireRows, '',
    `实现 SHA-256 为 \`${implementation}\`。可用 \`npm run matrix\` 重新核对报告与当前源码、输入及预期结果。`, ''].join('\n');
  if (process.argv.includes('--write')) await writeFile(path.join(dir, 'compatibility.md'), doc);
  console.log(doc);
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
