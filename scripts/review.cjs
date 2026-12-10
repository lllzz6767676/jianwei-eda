const { createHash } = require('node:crypto');
const notes = require('../competition/review-notes.json');

// A comment travels only with the exact answer, electrical context and list of citations that were reviewed.
function reviewFor(model, row, reviewedAnswers = notes) {
  const entry = reviewedAnswers[model]?.[row.id];
  if (!row.answer || !entry) return;
  const signature = createHash('sha256').update(JSON.stringify([row.contextSha256, row.answer, row.citations])).digest('hex');
  if (signature === entry.signature) return { verdict: entry.verdict, note: entry.note };
}

function reviewSection(records, scenarios, titles, table) {
  if (!records.length) return [];
  const columns = ['吻合', '需限定', '有误'];
  const byCase = scenarios.map(({ scenario }, i) => {
    const rows = records.map(({ run }) => run.cases[i]);
    const verdicts = records.map(({ run }) => reviewFor(run.model, run.cases[i])?.verdict);
    return [titles[scenario.id], ...columns.map(value => verdicts.filter(v => v === value).length),
      rows.filter((r, index) => r.answer && !verdicts[index]).length, rows.filter(r => !r.answer).length];
  });
  const lines = ['## 对照接线复核模型原文', '',
    '下表逐句核对端点、装配条件及模型额外推断。吻合表示本次对照未发现具体错误；需限定表示主要结论成立，但措辞或附带推断需要补充条件；有误表示原文中至少有一处具体错误。完整原文可点击模型名，每条复核意见都绑定当次接线、回答和引用的摘要。重新调用同一模型产生的新回答需要重新复核。', '',
    ...table(['题目', ...columns, '待复核', '未取得正文'], byCase), ''];
  for (const { scenario } of scenarios) {
    lines.push('### ' + titles[scenario.id], '');
    const rows = records.map(({ run, link }) => {
      const row = run.cases.find(r => r.id === scenario.id);
      const review = reviewFor(run.model, row);
      return [link, review?.verdict || (row.answer ? '待复核' : '未取得正文'), review?.note || row.error || '该原文尚无对应复核意见。'];
    });
    lines.push(...table(['模型原文', '对照结果', '接线依据与说明'], rows), '');
  }
  return lines;
}

module.exports = { reviewFor, reviewSection };
