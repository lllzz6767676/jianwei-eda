const { readFile, mkdir, rename, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { parseArgs } = require('node:util');
const esbuild = require('esbuild');
const { config, infer, profiles } = require('../model/providers.cjs');
const { createBridge } = require('../model/bridge.cjs');
const cases = require('../model/cases.json');
const vendors = require('../model/vendors.json');
const release = require('../extension.json').version;
const root = path.resolve(__dirname, '..');
const sample = 'tests/fixtures/host-netlist.json';
const hash = data => createHash('sha256').update(data).digest('hex');
const help = `npm run ai -- list
npm run examples -- [indicator|reset|supply]
npm run ai -- ask --select component:R14 --question "如果不用指示灯，还要焊它吗？"
npm run ai -- verify --provider ollama --model qwen2.5:1.5b --out build/model-runs/qwen.json
npm run ai -- serve --provider ollama --model qwen2.5:1.5b
云端可用 --provider / --model，自建服务可加 --protocol / --base。密钥由环境变量读取。
ask 和 examples 可用 --netlist 指向嘉立创 EDA 导出的 JLCEDA JSON 网表。`;

async function loadCore() {
  const built = await esbuild.build({ absWorkingDir: root, entryPoints: ['src/model-core.ts'], bundle: true,
    platform: 'node', format: 'esm', target: 'node22', write: false });
  return import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'));
}

async function classify(core, cfg, kind, question) {
  if (typeof question !== 'string' || !question.trim() || question.length > 480) throw new Error('请提供 1 到 480 字的问题。');
  const input = core.routeQuery(kind, question.trim());
  const start = performance.now();
  const response = await infer(cfg, core.routeInstruction, input, core.topics);
  const topic = core.readTopic(response.text);
  if (!topic) throw new Error('模型没有返回约定的资料栏目。');
  return { topic, model: response.reportedModel || cfg.model, reportedModel: response.reportedModel, durationMs: Math.round(performance.now() - start) };
}

async function ollamaIdentity(cfg) {
  const get = async suffix => {
    const response = await fetch(cfg.base + suffix, { redirect: 'error', signal: AbortSignal.timeout(cfg.timeout),
      headers: cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {} });
    if (!response.ok) throw new Error('无法读取 Ollama 运行版本。');
    return response.json();
  };
  const [tags, runtime] = await Promise.all([get('/api/tags'), get('/api/version')]);
  const tag = tags.models?.find(item => item.name === cfg.model || item.name === cfg.model + ':latest');
  if (!tag || !/^[a-f0-9]{64}$/i.test(tag.digest)) throw new Error('没有找到已安装模型的完整摘要。请先 ollama pull 对应模型。');
  return { digest: tag.digest, runtime: 'Ollama ' + runtime.version, parameters: tag.details?.parameter_size, quantization: tag.details?.quantization_level };
}

async function revision() {
  // Fingerprint executable sources, packaged user interfaces, the acceptance suite and reference data independently.
  const files = ['extension.json', 'package.json', 'package-lock.json', 'scripts/model.cjs', 'scripts/build.cjs', 'scripts/build-share.cjs',
    'model/providers.cjs', 'model/bridge.cjs', 'model/vendors.json', 'iframe/index.html', 'iframe/panel.css', 'iframe/questions.css',
    'share/index.html', 'share/share.css', 'src/circuit.ts', 'src/explanations.ts', 'src/index.ts', 'src/panel.ts', 'src/pricing.ts',
    'src/reader.ts', 'src/selection.ts', 'src/share.ts', 'src/questions.ts', 'src/question-widget.ts', 'src/model-core.ts'];
  const digest = createHash('sha256');
  for (const file of files) digest.update(file + '\0').update((await readFile(path.join(root, file), 'utf8')).replaceAll('\r\n', '\n') + '\0');
  return digest.digest('hex');
}

function checkCase(core, card, scenario, topic) {
  const answer = core.answerFromCard(card, topic);
  const content = [answer.text, ...answer.evidence].join('\n');
  return { answer, pass: topic === scenario.expected && scenario.contains.every(term => content.includes(term)) };
}

async function verify(core, cfg, args, netlist, index) {
  const identity = cfg.protocol === 'ollama' ? await ollamaIdentity(cfg) : {};
  const known = cfg.protocol === 'ollama' && vendors[cfg.model];
  const report = {
    schema: 1, release, implementationSha256: await revision(),
    suiteSha256: hash(JSON.stringify(cases)), netlistSha256: hash(netlist.replaceAll('\r\n', '\n')),
    startedAt: new Date().toISOString(), provider: cfg.profile, protocol: cfg.protocol,
    vendor: known?.[0] || args.vendor || '', model: cfg.model, modelName: known?.[1] || cfg.model, modelSource: known?.[2],
    revision: identity.digest || args.revision || '', ...identity, cases: [],
  };
  if (!report.vendor) throw new Error('请用 --vendor 指定模型开发厂商。');
  const commandArgs = ['verify', '--provider', cfg.profile, '--model', cfg.model];
  if (!known) commandArgs.push('--vendor', report.vendor);
  if (args.revision) commandArgs.push('--revision', args.revision);
  if (cfg.protocol !== profiles[cfg.profile][0]) commandArgs.push('--protocol', cfg.protocol);
  if (cfg.base !== profiles[cfg.profile][1]) commandArgs.push('--base', cfg.base);
  if (args.timeout) commandArgs.push('--timeout', args.timeout);
  report.command = ['node', 'scripts/model.cjs', ...commandArgs];
  for (const scenario of cases) {
    const card = core.lookupCard(index, scenario.select);
    const row = { id: scenario.id, select: scenario.select, question: scenario.question, expected: scenario.expected, contains: scenario.contains,
      promptSha256: hash(core.routeInstruction + '\n' + core.routeQuery(card.kind, scenario.question)) };
    try {
      const picked = await classify(core, cfg, card.kind, scenario.question);
      Object.assign(row, picked, checkCase(core, card, scenario, picked.topic));
    } catch (error) { Object.assign(row, { pass: false, error: error.message }); }
    report.cases.push(row);
  }
  if (identity.digest && (await ollamaIdentity(cfg)).digest !== identity.digest) throw new Error('验证途中模型版本发生变化，请重新运行。');
  const reported = [...new Set(report.cases.map(item => item.reportedModel).filter(Boolean))];
  if (!report.revision && reported.length === 1 && /\d{4}[-.]?\d{2}[-.]?\d{2}/.test(reported[0])) report.revision = reported[0];
  report.finishedAt = new Date().toISOString();
  report.pass = report.cases.every(row => row.pass) && reported.length <= 1 && Boolean(report.revision);
  if (args.out) {
    const out = path.resolve(args.out);
    await mkdir(path.dirname(out), { recursive: true });
    const temp = out + '.' + randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify(report, null, 2) + '\n');
    await rename(temp, out);
    console.log(`${report.vendor} · ${cfg.model} · ${report.cases.map(c => c.id + '=' + (c.topic || '错误')).join(' ')} · ${report.pass ? '通过' : '未通过'}`);
  } else console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exitCode = 1;
}

async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') return console.log(help);
  if (command === 'list') return console.table(Object.entries(profiles).map(([provider, [protocol, base, key]]) => ({ provider, protocol, base, key: key || '' })));
  const opts = Object.fromEntries(['provider', 'model', 'protocol', 'base', 'vendor', 'revision', 'out', 'select', 'question', 'netlist', 'timeout'].map(key => [key, { type: 'string' }]));
  const { values: args, positionals } = parseArgs({ args: rest, options: opts, allowPositionals: command === 'examples' });
  const core = await loadCore();
  if (command === 'serve') {
    const cfg = config(args);
    const { server, token } = createBridge((kind, question) => classify(core, cfg, kind, question));
    server.on('error', () => { console.error('无法启动配对服务，请检查本机 4186 端口。'); process.exitCode = 1; });
    server.listen(4186, '127.0.0.1', () => console.log(`模型 ${cfg.model} · 本机配对码 ${token}\n在点读卡下展开「问当前元件或线路」。Ctrl+C 可关闭服务。`));
    return;
  }
  if (!['examples', 'ask', 'verify'].includes(command)) throw new Error(help);
  if (command === 'verify' && args.netlist) throw new Error('跨厂商验证统一使用仓库内的宿主网表。自选网表请使用 ask 或 examples。');
  const netlist = await readFile(args.netlist ? path.resolve(args.netlist) : path.join(root, sample), 'utf8');
  const index = core.parseJlcNetlist(netlist);
  if (command === 'verify') return verify(core, config(args), args, netlist, index);
  if (command === 'ask') {
    const card = core.lookupCard(index, args.select || '');
    const picked = await classify(core, config(args), card.kind, args.question);
    return console.log(JSON.stringify({ object: card.title, ...picked, ...core.answerFromCard(card, picked.topic) }, null, 2));
  }
  const selected = cases.filter(s => !positionals.length || positionals.includes(s.id));
  if (selected.length !== new Set(positionals).size && positionals.length) throw new Error('样例名可选 indicator、reset、supply。');
  for (const s of selected) {
    const card = core.lookupCard(index, s.select);
    const { answer, pass } = checkCase(core, card, s, s.expected);
    console.log(`[${pass ? '通过' : '失败'}] ${s.id} · ${card.title}\n${s.question}\n${answer.text}\n${answer.evidence.join('\n')}\n`);
    if (!pass) process.exitCode = 1;
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { classify, loadCore, revision, checkCase };
