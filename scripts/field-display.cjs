const {readFile} = require('node:fs/promises');
const path = require('node:path');
const esbuild = require('esbuild');
const {loadFieldInputs, auditFieldRun} = require('./check-field-models.cjs');
const root = path.resolve(__dirname,'..');

async function loadReading() {
  const bundle = await esbuild.build({absWorkingDir:root, entryPoints:['src/assembly-reading.ts'],
    bundle:true, platform:'node', format:'esm', write:false});
  const lib = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
  return lib.assemblyReading;
}

function readingFor(assemblyReading, context, row) {
  const checked = row.branchReview;
  const attempt = row.attempts.find(a => a.attempt === row.modelResult?.attempt);
  return assemblyReading(context, {
    answer:row.modelResult?.answer ?? '', warnings:row.warnings ?? [], shuntReview:row.shuntReview,
    branchReview:checked && {...checked, evidenceId:checked.evidence?.evidenceId, assemblyDecision:attempt?.branchJudgment?.omitPair},
  });
}

async function main(files) {
  if (!files.length) throw Error('请提供本版本的一份或多份模型实测 JSON。');
  const [inputs, read] = await Promise.all([loadFieldInputs(),loadReading()]);
  for (const file of files) {
    const report = JSON.parse(await readFile(path.resolve(file),'utf8'));
    const audit = await auditFieldRun(report, inputs);
    if (!audit.valid) throw Error('原始输入或自动评分与这份档案不符。');
    console.log(report.model);
    report.cases.forEach((row,i) => {
      const displayed = readingFor(read, inputs.cases[i].context, row);
      console.log(row.id, row.status, displayed.status ?? '无专用支路复核', displayed.warnings.join(' '));
    });
  }
}
if (require.main === module) main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports = {loadReading,readingFor};
