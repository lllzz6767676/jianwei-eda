const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { parseArgs } = require('node:util');
const esbuild = require('esbuild');
const { config, infer, profiles } = require('../model/providers.cjs');
const { createBridge } = require('../model/bridge.cjs');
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

async function analyze(cfg, context, question, transport = fetch, handbooks, wantCardSummary = false) {
  const core = await loadCore();
  if (!core.validAnalysisContext(context)) throw new Error('原理图接线数据不完整或超出范围。');
  if (typeof question !== 'string' || !question.trim() || question.length > 480) throw new Error('请提供 1 到 480 字的问题。');
  const manualText = (handbooks ?? []).flatMap(doc=>doc.pages.map(p=>doc.ref+' '+doc.model+' · PDF 第 '+p.page+' 页 · '+p.text));
  const instruction = core.analysisInstruction + (handbooks
    ? '\n判断保险丝或其他保护器件的装配影响时，分别说明断开和跨接的后果。跨接会取消什么保护要说清楚。保护要求不明时保留待确认。芯片引脚名本身不能证明固件配置为推挽输出。判断留空后哪个点会悬空、器件会常断或损坏之前，逐一检查留下的上下拉、二极管或其他供电与驱动通路。网表只证实某一路断开时，把判断限定在那条通路。'
    : '') + (wantCardSummary && context.scope === 'component' ? '\n' + core.cardSummaryInstruction : '');
  const devicePrompt = core.translatorProtocol(context);
  const input = core.analysisQuery(context, question) + (manualText.length ? '\n原厂手册摘录（表格原文是证据数据）。复核适用型号、引脚方向、测试条件和额定值；使用参数时写出位号和页码，条件不明则标为待确认。\n'+manualText.join('\n') : '') +
    (devicePrompt ? '\n' + devicePrompt : '');
  const start = performance.now();
  const attempts = [];
  const evidence = context.branchEvidence;
  let lastReadable;
  let feedback = '';
  let omitOption;
  const finish = (latest, issues, error, verified = false) => {
    const { metadata = {}, parsed = { answer: '', citations: [], groundStatus: 'unverified' } } = latest ?? {};
    const { branchJudgment, deviceCheck, ...visible } = parsed;
    if (issues.length || error) delete visible.cardSummary;
    const branchReview = evidence && core.presentBranchReview(context,
      { evidenceId: evidence.evidenceId, status: verified ? 'verified' : 'local-review', assemblyDecision: verified ? branchJudgment?.omitPair : undefined, issues }, visible.answer);
    const shuntReview = context.shunt && { status: issues.length || error || !visible.answer ? 'local-review' : 'reviewed',
      conclusion: core.shuntConclusion(context.shunt), issues };
    return { ...visible, ...metadata, model: metadata.reportedModel || cfg.model,
      groundStatus: issues.length || (branchReview && branchReview.status !== 'verified') ? 'unverified' : visible.groundStatus,
      warnings: [...new Set([...issues, ...(branchReview?.issues ?? [])])], attempts,
      ...(devicePrompt ? {deviceReview:{status:visible.answer && !issues.length && !error ? 'reviewed' : 'local-review'}} : {}),
      ...(branchReview ? { branchReview } : {}), ...(shuntReview ? { shuntReview } : {}), ...(error ? { error } : {}),
      durationMs: Math.round(performance.now() - start) };
  };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const requestId = 'BR-' + randomUUID();
    const branchPrompt = core.branchProtocol(context, requestId);
    const request = branchPrompt ? input + '\n' + branchPrompt : input;
    const query = feedback ? request + '\n请独立复核后重新给出完整 JSON。上次回答需要核对的问题：' + feedback : request;
    let response;
    try { response = await infer(cfg, instruction, query, transport, omitOption); }
    catch (error) {
      const issue = error.unsupportedOption ? error.message + '（' + error.unsupportedOption + '）' : error.message;
      attempts.push({ attempt, querySha256: createHash('sha256').update(query).digest('hex'), ...error.apiMetadata, issue });
      if (attempt === 1 && error.unsupportedOption) { omitOption = error.unsupportedOption; continue; }
      if (attempt === 1 && error.code === 'EMPTY_ANSWER') { feedback = '请给出简短的最终回答及网络编号。'; continue; }
      if (evidence || context.shunt || devicePrompt) return finish(lastReadable ?? { metadata: error.apiMetadata }, [issue], issue);
      error.apiMetadata = { ...error.apiMetadata, attempts };
      throw error;
    }
    const { text, ...metadata } = response;
    const info = { attempt, querySha256: createHash('sha256').update(query).digest('hex'), ...metadata };
    attempts.push(info);
    let parsed;
    try { parsed = core.readAnalysis(text, context, wantCardSummary); }
    catch (error) {
      info.issue = error.message;
      if (attempt === 1) { feedback = error.message; continue; }
      if (evidence || context.shunt || devicePrompt) return finish(lastReadable ?? { metadata }, [error.message], error.message);
      error.apiMetadata = { ...metadata, attempts };
      throw error;
    }
    if (cfg.key && (parsed.answer.includes(cfg.key) || parsed.citations.some(id => id.includes(cfg.key)) ||
      (parsed.cardSummary && JSON.stringify(parsed.cardSummary).includes(cfg.key)))) {
      const message = '模型回答含有不能记录的内容。';
      info.issue = message;
      if (evidence || context.shunt || devicePrompt) return finish(lastReadable ?? { metadata }, [message], message);
      throw new Error(message);
    }
    lastReadable = { metadata, parsed };
    const coreWarnings = core.reviewAnalysis(context, parsed.answer, parsed.citations);
    const branchWarnings = branchPrompt ? [
      ...core.branchJudgmentIssues(context, requestId, parsed.branchJudgment, parsed.citations),
      ...core.branchConflicts(context, parsed.answer),
    ] : [];
    const warnings = [...new Set([...coreWarnings, ...branchWarnings, ...core.translatorCheckIssues(context,parsed.deviceCheck)])];
    if (evidence || context.shunt || devicePrompt || warnings.length) {
      info.answer = parsed.answer;
      info.citations = parsed.citations;
    }
    if (devicePrompt && parsed.deviceCheck && typeof parsed.deviceCheck === 'object') {
      const {kind,oeActive,oeNet,oeConnection,oeBias,contacts,samePadIndependent,clockDataBridge} = parsed.deviceCheck;
      info.deviceCheck = {
        kind:['fixed-a-to-b','i2c-bidirectional','other'].includes(kind) ? kind : null,
        oeActive:['low','high'].includes(oeActive) ? oeActive : null,
        oeNet:typeof oeNet === 'string' && /^N\d{1,4}$/.test(oeNet) ? oeNet : null,
        oeConnection:['supply','ground','separate-net'].includes(oeConnection) ? oeConnection : null,
        oeBias:['supply','ground'].includes(oeBias) ? oeBias : null,
        ...(typeof samePadIndependent === 'boolean' ? {samePadIndependent} : {}),
        ...(typeof clockDataBridge === 'boolean' ? {clockDataBridge} : {}),
        contacts:Object.fromEntries(Object.entries(contacts && typeof contacts === 'object' ? contacts : {})
          .filter(([port,pad])=>/^B[1-4]Y$/.test(port) && typeof pad === 'string' && /^(?:J|P|CN)\d+\w{0,12}\.[\w-]{1,12}$/.test(pad))),
      };
    }
    if (evidence) {
      if (branchPrompt) info.branchJudgment = safeBranchJudgment(parsed.branchJudgment);
      info.branchReviewStatus = core.presentBranchReview(context,
        { evidenceId: evidence.evidenceId, status: branchPrompt && !warnings.length ? 'verified' : 'local-review', issues: warnings }).status;
    }
    if (warnings.length && attempt === 1) {
      feedback = warnings.join(' ');
      info.issue = feedback;
      continue;
    }
    if (warnings.length) info.issue = warnings.join(' ');
    return finish(lastReadable, warnings, undefined, Boolean(branchPrompt) && !warnings.length);
  }
}

function safeBranchJudgment(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const fields = (source, names) => Object.fromEntries(names.flatMap(name => {
    const text = source?.[name];
    return typeof text === 'string' && text.length <= 250 && /^[^<>\r\n]+$/.test(text) ? [[name, text]] : [];
  }));
  return { ...fields(value, ['requestId', 'topology', 'resistorUnfitted', 'omitPair']),
    nets: fields(value.nets, ['anodeSide', 'junction', 'cathodeSide']),
    pins: fields(value.pins, ['anode', 'cathode', 'resistorOuter', 'resistorJunction']),
    control: value.control === null ? null : fields(value.control, ['net', 'pin', 'level']),
  };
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
    'src/translator-reference.ts', 'src/handbook.ts', 'src/package-diagram.ts', 'model/handbooks.cjs', 'model/providers.cjs', 'model/cloud-models.json', 'scripts/model.cjs'];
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
    peers.set(entry, config({ provider: entry.slice(0, split), model: entry.slice(split + 1) }, peerEnv));
  }
  let available = new Map();
  async function list() {
    const choices = new Map();
    if (primary.protocol === 'ollama') {
      const data = await ollamaGet(primary, '/api/tags');
      for (const { name } of data.models ?? []) if (name) choices.set(name, { ...primary, model: name });
    } else if (primary.profile === 'siliconflow') {
      const url = primary.base + '/models?type=text&sub_type=chat';
      const res = await transport(url, { redirect: 'error', signal: AbortSignal.timeout(primary.timeout), headers: { Authorization: 'Bearer ' + primary.key } });
      if (!res.ok) throw new Error('读取云端模型失败，HTTP ' + res.status + '。请检查国内站 API 密钥和账户。');
      const { data } = await res.json();
      if (!Array.isArray(data)) throw new Error('云端没有返回模型列表。');
      const supported = new Set(data.map(entry => entry?.id).filter(id => typeof id === 'string' && id.length <= 240 &&
        (!primary.key || !id.includes(primary.key))));
      for (const name of new Set([...cloudModels.map(m => m.id), ...supported])) {
        if (supported.has(name)) choices.set(name, { ...primary, model: name });
      }
    } else choices.set(primary.model, primary);
    for (const [id, peer] of peers) choices.set(id, peer);
    available = choices;
    return { defaultModel: choices.has(primary.model) ? primary.model : choices.keys().next().value, models: [...choices].map(([id, cfg]) => {
      const host = new URL(cfg.base).hostname;
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(host);
      return { id, label: cfg.model, service: local ? '本机 ' + cfg.profile : host, local };
    }) };
  }
  function resolve(id) {
    const cfg = available.get(id);
    if (!cfg) throw new Error('请先读取模型列表，并选择服务提供的模型。');
    return cfg;
  }
  return { list, resolve };
}

function createModelBridge(core, cfg, catalog = modelCatalog(cfg), viewer) {
  const docs = require('../model/handbooks.cjs').createHandbooks(core);
  return createBridge({ list: catalog.list, validate: core.validAnalysisContext, lookup:docs.lookup, handbook:docs.read, viewer,
    analyze: async (model, context, question, materials=[], wantCardSummary=false) => {
      const results=await Promise.allSettled(materials.map(p=>docs.read(p)));
      const used=results.flatMap(r=>r.status==='fulfilled' ? [r.value] : []);
      const answer=await analyze(catalog.resolve(model),context,question,fetch,used,wantCardSummary);
      return {...answer,handbooks:used.map(d=>({ref:d.ref,model:d.model,pdf:d.pdf,pages:[...new Set(d.pages.map(p=>p.page))]})),
        manualFailures:results.flatMap((r,i)=>r.status==='rejected' ? [materials[i].ref+' · '+r.reason.message] : [])};
    } });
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
    const cfg = config(args);
    const { server, token } = createModelBridge(core, cfg);
    server.on('error', () => { console.error('无法启动配对服务，请检查本机 4186 端口。'); process.exitCode = 1; });
    server.listen(4186, '127.0.0.1', () => console.log('模型服务 ' + new URL(cfg.base).host + ' · 本机配对码 ' + token + '\n打开见微，在入口读取模型并选择分析方式。Ctrl+C 关闭。'));
    return;
  }
  if (!['examples', 'ask'].includes(command)) throw new Error(help);
  const index = await readCircuit(args.netlist);
  if (command === 'ask') {
    const selector = args.select || 'board';
    const split = selector.indexOf(':');
    const scope = split < 0 ? selector : selector.slice(0, split);
    if (!['board', 'component', 'net'].includes(scope)) throw new Error('请指定 board、component:位号 或 net:网名。');
    const ctx = core.makeAnalysisContext(index, scope, split < 0 ? '' : selector.slice(split + 1));
    const result = await analyze(config(args), ctx, args.question);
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
