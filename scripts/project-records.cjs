const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { auditRun } = require('./evaluate.cjs');
const { loadCrossProjectConnectivity } = require('./evaluate-history.cjs');
const { reviewFor } = require('./review.cjs');
const reviews = require('../competition/cross-project-connectivity-review.json');
const folder = path.resolve(__dirname, '../competition/cross-project-connectivity-runs');
const hash = text => createHash('sha256').update(text).digest('hex');

async function projectRecords(text, index) {
  const inputs = await loadCrossProjectConnectivity();
  const hashes = new Set([hash(text.replaceAll('\r\n', '\n')), hash(JSON.stringify(JSON.parse(text)) + '\n')]);
  const matches = inputs.scenarios.filter(s => hashes.has(s.netlistSha256));
  if (!matches.length) throw new Error('当前网表没有匹配的已核验实测记录。去掉 --with-reports 可直接导出。');
  const results = matches.map(({ scenario, netlistSha256 }) => {
    const part = scenario.scope === 'component' && index.componentFor('', scenario.selector);
    const net = scenario.scope === 'net' && index.netFor({ name: scenario.selector });
    return {
      key: part ? 'component:' + part.id : net ? 'net:' + net.id : 'board', question: scenario.question, answers: [],
      provenance: { release: inputs.release, round: inputs.round, commit: inputs.commit, implementationSha256: inputs.implementationSha256,
        netlistSha256 },
    };
  });
  for (const file of (await fs.readdir(folder)).filter(n => n.endsWith('.json')).sort()) {
    const run = JSON.parse(await fs.readFile(path.join(folder, file), 'utf8'));
    const audit = await auditRun(run, inputs);
    if (!audit.valid) throw new Error(file + ' 实测记录未通过核验。');
    for (const [i, input] of matches.entries()) {
      const row = run.cases.find(c => c.id === input.scenario.id);
      const review = reviewFor(run.model, row, reviews);
      if (row.answer && !review) throw new Error(file + ' 的原文与复核意见不匹配。');
      results[i].answers.push({ model: run.model, answer: row.answer, error: row.error, review,
        sources: input.context.nets.filter(n => row.citations?.includes(n.id)), finishedAt: run.finishedAt });
    }
  }
  return results;
}
module.exports = { projectRecords };
