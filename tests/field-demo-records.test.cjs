const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, rmdir } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const suite = require('../model/field-cases.json');
const { loadFieldInputs } = require('../scripts/check-field-models.cjs');
const { readArchive, pageRecords, viewData, views } = require('../scripts/build-field-demo.cjs');

test('field demo binds each reviewed answer to one current schematic and its normalized netlist', async () => {
  const inputs = await loadFieldInputs();
  const byId = new Map(inputs.cases.map(entry => [entry.input.id, entry]));
  const reports = ['Kimi mock', 'GLM mock'].map((model, i) => {
    const report = { model, finishedAt: '2026-12-11T00:00:00Z' };
    const rows = new Map(inputs.cases.map(({ input, context }) => {
      const outcome = { answer: model + ' 原文 ' + input.id, citations: [context.nets[0].id] };
      return [input.id, { ...input, modelResult: outcome, status: i === 0 ? 'local-review' : 'independent-first-pass', branchReview: { conclusion: '已按实际接线复核。' },
        attempts: [{ comparableRequestSha256: input.promptSha256 }],
        reviewSignature: createHash('sha256').update(JSON.stringify([input.promptSha256, outcome.answer, outcome.citations])).digest('hex') }];
    }));
    const reviewById = new Map(inputs.cases.map(({ input }) => [input.id, { verdict: i === 0 ? '需限定' : '吻合', note: '人工原文保持不变。' }]));
    return { report, rows, reviewById };
  });
  const local = { status: 'local-review', conclusion: '按当前改接视图显示。', warnings: ['原答中的附加自由文本需要复核。'] };
  const archive = { articles: reports, byId, presentationFor: (_context, row) => row.id === 'pro-ground-optional' ? local : undefined };
  let cases = 0;
  for (const entry of views) {
    const text = await viewData(suite, entry);
    const index = inputs.core.parseJlcNetlist(text);
    const records = pageRecords(entry, text, index, archive);
    for (const item of records) {
      const { input, context } = byId.get(item.provenance.caseId);
      assert.equal(item.key, 'component:' + input.ref);
      assert.equal(item.question, input.question);
      assert.equal(item.provenance.netlistSha256, input.netlistSha256);
      assert.equal(item.provenance.promptSha256, input.promptSha256);
      assert.equal(item.answers.length, 2);
      for (const [i, answer] of item.answers.entries()) {
        assert.equal(answer.answer, answer.model + ' 原文 ' + input.id);
        assert.deepEqual(answer.sources, [context.nets[0]]);
        assert.equal(answer.automation.status, i === 0 ? 'local-review' : 'independent-first-pass');
        assert.deepEqual(answer.automation.presentation, input.id === 'pro-ground-optional' ? local : undefined);
        assert.equal(answer.review.verdict, i === 0 ? '需限定' : '吻合');
        assert.equal(answer.review.note, '人工原文保持不变。');
        assert.match(answer.review.signature, /^[a-f0-9]{64}$/);
      }
      cases++;
    }
    if (entry.variant) {
      assert.equal(records.length, 1);
      const changed = byId.get(entry.variant).input.change;
      const original = await viewData(suite, { board: entry.board });
      const data = JSON.parse(text);
      assert.equal(data.components[changed.ref].pinInfoMap[changed.pin].net, changed.to);
      data.components[changed.ref].pinInfoMap[changed.pin].net = changed.from;
      assert.deepEqual(data, JSON.parse(original));
      assert.throws(() => pageRecords(entry, original, index, archive), /网表和案件版本不一致/);
    }
  }
  assert.equal(cases, 8);
  const entry = views[0];
  const text = await viewData(suite, entry);
  const index = inputs.core.parseJlcNetlist(text);
  assert.equal(pageRecords(entry, text.replaceAll('\n', '\r\n'), index, archive).length, 2);
  reports[0].reviewById.delete('pro-tx-optional');
  assert.throws(() => pageRecords(entry, text, index, archive), /人工复核签名缺失或过期/);
});

test('strict field demo packaging rejects a directory without the current paired archive', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'jianwei-field-no-archive-'));
  t.after(() => rmdir(directory));
  assert.equal(await readArchive(false, directory), undefined);
  await assert.rejects(readArchive(true, directory), /缺少正式双模型报告或签名人工复核/);
});
