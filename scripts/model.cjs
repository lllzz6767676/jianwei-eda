const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { parseArgs } = require('node:util');
const esbuild = require('esbuild');
const { config, profiles } = require('../model/providers.cjs');
const { createBridge } = require('../model/bridge.cjs');
const deepseek = require('../model/deepseek.cjs');
const { runAnalysis } = require('../model/analysis-run.cjs');
const cases = require('../model/cases.json');
const cloudModels = require('../model/cloud-models.json');
const root = path.resolve(__dirname, '..');
const sample = path.join(root, 'tests/fixtures/host-netlist.json');
const help = `npm run ai -- list
npm run examples -- [indicator|reset|supply]
npm run ai -- ask --select component:R14 --question "这颗电阻接到哪里？不用这盏灯时能省吗？"
npm run ai -- ask --select board --question "这块板怎样供电、调试和复位？"
npm run ai -- serve --provider siliconflow
npm run ai -- verify --provider siliconflow --model deepseek-ai/DeepSeek-V4.1-Flash --out competition/cloud-runs/deepseek.json
ask 支持 --netlist 指定 JLCEDA JSON 网表。自建服务可指定 --protocol / --base，密钥从环境变量读取。`;

let corePromise;
function loadCore() {
  corePromise ??= esbuild.build({ absWorkingDir: root, entryPoints: ['src/model-core.ts'], bundle: true,
    platform: 'node', format: 'esm', target: 'node22', write: false })
    .then(built => import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64')));
  return corePromise;
}

async function readCircuit(file = sample) {
  const core = await loadCore();
  return core.parseJlcNetlist(await readFile(file, 'utf8'));
}

async function analyze(cfg, context, question, transport = fetch, handbooks, wantCardSummary = false, record) {
  return runAnalysis(await loadCore(), {
    randomUUID, queryDigest: query => createHash('sha256').update(query).digest('hex'),
  }, cfg, context, question, transport, handbooks, wantCardSummary, record);
}

async function ollamaGet(cfg, suffix) {
  const response = await fetch(cfg.base + suffix, { redirect: 'error', signal: AbortSignal.timeout(cfg.timeout),
    headers: cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {} });
  if (!response.ok) throw new Error('无法从 Ollama 读取已安装模型。');
  return response.json();
}

async function ollamaIdentity(cfg) {
  const [tags, runtime] = await Promise.all([ollamaGet(cfg, '/api/tags'), ollamaGet(cfg, '/api/version')]);
  const tag = tags.models?.find(item => item.name === cfg.model || item.name === cfg.model + ':latest');
  if (!tag || !/^[a-f0-9]{64}$/i.test(tag.digest)) throw new Error('没有找到已安装模型的完整摘要。请先 ollama pull 对应模型。');
  return { digest: tag.digest, runtime: 'Ollama ' + runtime.version, parameters: tag.details?.parameter_size, quantization: tag.details?.quantization_level };
}

async function revision() {
  // The same electrical parser, prompt, inference adapter and release must be used for all models.
  const files = ['extension.json', 'src/circuit.ts', 'src/analysis.ts', 'src/answer-evidence.ts', 'src/explanations.ts',
    'src/calculations.ts', 'src/passive-evidence.ts', 'src/resistor-arrays.ts', 'src/component-functions.ts', 'src/card-summary.ts',
    'src/assembly.ts', 'src/mounting.ts', 'src/wiring-review.ts', 'src/assembly-reading.ts',
    'src/translator-reference.ts', 'src/handbook.ts', 'src/package-diagram.ts', 'model/handbooks.cjs', 'model/available.cjs', 'model/providers.cjs', 'model/deepseek.cjs', 'model/cloud-models.json', 'scripts/model.cjs'];
  const digest = createHash('sha256');
  for (const file of files) digest.update(file + '\0').update((await readFile(path.join(root, file), 'utf8')).replaceAll('\r\n', '\n') + '\0');
  return digest.digest('hex');
}

function checkCase(core, card, scenario, topic) {
  const answer = core.answerFromCard(card, topic);
  const content = [answer.text, ...answer.evidence].join('\n');
  return { answer, pass: topic === scenario.expected && scenario.contains.every(term => content.includes(term)) };
}

function modelCatalog(primary, env = process.env, transport = fetch) {
  const peers = new Map();
  const peerEnv = Object.fromEntries(Object.entries(env).filter(([key]) => !['READER_PROVIDER', 'READER_MODEL', 'READER_BASE_URL', 'READER_API_KEY', 'READER_PROTOCOL'].includes(key)));
  for (const entry of (env.READER_PEERS || '').split(',').map(s => s.trim()).filter(Boolean)) {
    const split = entry.indexOf('/');
    if (split < 1) throw new Error('READER_PEERS 每项请使用 接入配置/模型ID。');
    peers.set(entry, config({ provider: entry.slice(0, split), model: entry.slice(split + 1), currentOnly:primary.currentOnly },  peerEnv));
  }
  return require('../model/available.cjs').catalogFor(primary, peers, cloudModels.map(m=>m.id), transport);
}

function createModelBridge(core, cfg, catalog = modelCatalog(cfg), viewer, transport = fetch) {
  const docs = require('../model/handbooks.cjs').createHandbooks(core);
  const session = deepseek.session();
  const bridge = createBridge({ list: catalog.list, validate: core.validAnalysisContext, lookup:docs.lookup, handbook:docs.read, viewer,
    share: model => deepseek.official(catalog.resolve(model)),
    joined: session.join,
    analyze: async (model, context, question, materials=[], wantCardSummary=false) => {
      const chosen=catalog.resolve(model);
      const results=await Promise.allSettled(materials.map(p=>docs.read(p)));
      const used=results.flatMap(r=>r.status==='fulfilled' ? [r.value] : []);
      const run=async record=>{
        const answer=await analyze(chosen,context,question,transport,used,wantCardSummary,record);
        return {...answer,handbooks:used.map(d=>({ref:d.ref,model:d.model,pdf:d.pdf,pages:[...new Set(d.pages.map(p=>p.page))]})),
          manualFailures:results.flatMap((r,i)=>r.status==='rejected' ? [materials[i].ref+' · '+r.reason.message] : [])};
      };
      return deepseek.official(chosen)
        ? session.answer(chosen,context,question,materials,used,wantCardSummary,run) : run();
    } });
  return {...bridge,usage:session.summary};
}

async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help') return console.log(help);
  if (command === 'list') return console.table(Object.entries(profiles).map(([provider, [protocol, base, key]]) => ({ provider, protocol, base, key: key || '' })));
  if (command === 'verify') return require('./evaluate.cjs').evaluateMain(rest);
  const opts = Object.fromEntries(['provider', 'model', 'protocol', 'base', 'select', 'question', 'netlist', 'timeout'].map(key => [key, { type: 'string' }]));
  const { values: args, positionals } = parseArgs({ args: rest, options: opts, allowPositionals: command === 'examples' });
  const core = await loadCore();
  if (command === 'serve') {
    const cfg = config({...args,currentOnly:true});
    return require('./quickstart.cjs').serveReader(core, cfg, {netlist:args.netlist});
  }
  if (!['examples', 'ask'].includes(command)) throw new Error(help);
  const index = await readCircuit(args.netlist);
  if (command === 'ask') {
    const selector = args.select || 'board';
    const split = selector.indexOf(':');
    const scope = split < 0 ? selector : selector.slice(0, split);
    if (!['board', 'component', 'net'].includes(scope)) throw new Error('请指定 board、component:位号 或 net:网名。');
    const ctx = core.makeAnalysisContext(index, scope, split < 0 ? '' : selector.slice(split + 1));
    const result = await analyze(config({...args,currentOnly:true}), ctx, args.question);
    return console.log(JSON.stringify({ object: ctx.target, ...result, evidence: ctx.nets.filter(n => result.citations.includes(n.id)) }, null, 2));
  }
  const selected = cases.filter(s => !positionals.length || positionals.includes(s.id));
  if (selected.length !== new Set(positionals).size && positionals.length) throw new Error('样例名可选 indicator、reset、supply。');
  for (const s of selected) {
    const card = core.lookupCard(index, s.select);
    const { answer, pass } = checkCase(core, card, s, s.expected);
    console.log('[' + (pass ? '通过' : '失败') + '] 离线点读 ' + s.id + ' · ' + card.title + '\n' + s.question + '\n' + answer.text + '\n' + answer.evidence.join('\n') + '\n');
    if (!pass) process.exitCode = 1;
  }
}

module.exports = { loadCore, readCircuit, analyze, revision, ollamaIdentity, checkCase, modelCatalog, createModelBridge };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
