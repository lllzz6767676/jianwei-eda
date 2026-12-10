const { spawnSync } = require('node:child_process');
const { mkdir, readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const intermediate = path.join(root, 'build', 'share');
const destination = path.join(root, 'build', 'dist', 'STM32-原理图点读.html');

function safeText(content) {
  return content.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

async function buildAnalysisData(components, nets) {
  const { loadCore, readCircuit } = require('./model.cjs');
  const core = await loadCore();
  const host = await readCircuit();
  const partRefs = new Map(components.map(part => [part.id, part.ref]));
  const hostRefs = new Map([...host.components.values()].map(part => [part.id, part.ref]));
  const signature = (wire, refs) => JSON.stringify(wire.endpoints.map(p => [refs.get(p.componentId), p.pin]).sort());
  const byPins = new Map([...host.nets.values()].map(wire => [signature(wire, hostRefs), wire]));
  if (byPins.size !== host.nets.size || host.nets.size !== nets.length) throw new Error('样板与宿主网表的连接组无法一一对应。');
  const objects = {};
  for (const part of components) objects['component:' + part.id] = core.makeAnalysisContext(host, 'component', part.ref);
  for (const wire of nets) {
    const target = byPins.get(signature(wire, partRefs));
    if (!target) throw new Error('宿主网表未找到图纸线路的对应引脚组 ' + wire.id);
    objects['net:' + wire.id] = core.makeAnalysisContext(host, 'net', target.id);
  }
  return { board: core.makeAnalysisContext(host, 'board'), objects };
}

async function readRecordedAnswers() {
  const { loadHistoricalInputs } = require('./evaluate-history.cjs');
  const { loadRuns, latestPerModel } = require('./matrix.cjs');
  const { reviewFor } = require('./review.cjs');
  const inputs = await loadHistoricalInputs();
  const runs = latestPerModel(await loadRuns('cloud-runs', inputs));
  if (!runs.length) return [];
  return inputs.scenarios.map(({ scenario, context }, i) => ({
    id: scenario.id, target: scenario.selector || '', question: scenario.question, change: scenario.change, nets: context.nets,
    findings: inputs.findings(context),
    replies: runs.map(({ run }) => {
      const row = run.cases[i];
      return { model: run.model, service: run.provider === 'siliconflow' ? '硅基流动' : new URL(run.serviceBase).hostname,
        date: new Date(run.finishedAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }),
        answer: row.answer, error: row.error, citations: row.citations || [], warnings: row.warnings || [], review: reviewFor(run.model, row) };
    }),
  }));
}

async function build() {
  await mkdir(intermediate, { recursive: true });
  const generator = spawnSync(process.env.READER_PYTHON || 'python', ['scripts/share-geometry.py'], { cwd: root, stdio: 'inherit' });
  if (generator.error) throw generator.error;
  if (generator.status !== 0) throw new Error('未能导出原理图与点击坐标。');

  const [template, theme, styles, questionStyles, fixture, license, geometryText, drawing, bundle] = await Promise.all([
    readFile(path.join(root, 'share', 'index.html'), 'utf8'),
    readFile(path.join(root, 'iframe', 'theme.css'), 'utf8'),
    readFile(path.join(root, 'share', 'share.css'), 'utf8'),
    readFile(path.join(root, 'iframe', 'questions.css'), 'utf8'),
    readFile(path.join(root, 'tests', 'fixtures', 'sample.json'), 'utf8'),
    readFile(path.join(root, 'upstream', 'LICENSE'), 'utf8'),
    readFile(path.join(intermediate, 'geometry.json'), 'utf8'),
    readFile(path.join(intermediate, 'schematic.svg')),
    esbuild.build({
      absWorkingDir: root,
      entryPoints: ['src/share.ts'],
      platform: 'browser',
      target: 'es2022',
      format: 'iife',
      bundle: true,
      write: false,
    }),
  ]);
  const { components, nets } = JSON.parse(fixture);
  const geometry = JSON.parse(geometryText);
  for (const { id, ref } of components) {
    if (!geometry.components[id]?.rects.length) throw new Error(`图纸上找不到 ${ref}。`);
  }
  for (const { id, name } of nets) {
    if (!geometry.nets[id]?.rects.length && !geometry.nets[id]?.segments?.length) {
      throw new Error(`图纸上找不到线路 ${name || id}。`);
    }
  }
  const artwork = `data:image/svg+xml;base64,${drawing.toString('base64')}`;
  const [analysis, recorded] = await Promise.all([buildAnalysisData(components, nets), readRecordedAnswers()]);
  const catalog=JSON.parse(await readFile(path.join(root,'examples/catalog-snapshot.json'),'utf8')).rows;
  const data = JSON.stringify({ components, nets, geometry, artwork, analysis, recorded, catalog }).replaceAll('<', '\\u003c');
  const pluginLicense = await readFile(path.join(root, 'LICENSE'), 'utf8');
  const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = template.replace('/* SHARE_CSS */', () => [theme, styles, questionStyles].join('\n'))
    .replace('<!-- SHARE_LICENSE -->', () => safeText(license.trimEnd() + '\n\n' + pluginLicense.trimEnd()))
    .replace('<!-- SHARE_DATA -->', () => data)
    .replace('/* SHARE_SCRIPT */', () => script);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, html, 'utf8');
  console.log(`已生成 ${path.relative(root, destination)}（${Buffer.byteLength(html)} 字节）`);
}

build().catch(error => { console.error(error); process.exitCode = 1; });
