const deepseek = require('./deepseek.cjs');
const latest=require('./current-models.cjs');
const {readJson,discard}=require('./response.cjs');
const profiles = {
  ollama:     ['ollama', 'http://127.0.0.1:11434'],
  llamacpp:   ['chat', 'http://127.0.0.1:8080/v1'],
  lmstudio:   ['chat', 'http://127.0.0.1:1234/v1'],
  openai:     ['responses', 'https://api.openai.com/v1', 'OPENAI_API_KEY'],
  'openai-chat': ['chat', 'https://api.openai.com/v1', 'OPENAI_API_KEY'],
  anthropic:  ['anthropic', 'https://api.anthropic.com/v1', 'ANTHROPIC_API_KEY'],
  gemini:     ['gemini', 'https://generativelanguage.googleapis.com/v1beta', 'GEMINI_API_KEY'],
  cohere:     ['cohere', 'https://api.cohere.com/v2', 'COHERE_API_KEY'],
  deepseek:   ['chat', 'https://api.deepseek.com', 'DEEPSEEK_API_KEY'],
  qwen:       ['chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'DASHSCOPE_API_KEY'],
  moonshot:   ['chat', 'https://api.moonshot.cn/v1', 'MOONSHOT_API_KEY'],
  zhipu:      ['chat', 'https://open.bigmodel.cn/api/paas/v4', 'ZHIPU_API_KEY'],
  mistral:    ['chat', 'https://api.mistral.ai/v1', 'MISTRAL_API_KEY'],
  xai:        ['chat', 'https://api.x.ai/v1', 'XAI_API_KEY'],
  nvidia:     ['chat', 'https://integrate.api.nvidia.com/v1', 'NVIDIA_API_KEY'],
  doubao:     ['chat', 'https://ark.cn-beijing.volces.com/api/v3', 'ARK_API_KEY'],
  hunyuan:    ['chat', 'https://api.hunyuan.cloud.tencent.com/v1', 'HUNYUAN_API_KEY'],
  siliconflow: ['chat', 'https://api.siliconflow.cn/v1', 'SILICONFLOW_API_KEY'],
  custom:     ['chat', ''],
};
const protocols = ['chat', 'responses', 'anthropic', 'gemini', 'ollama', 'cohere'];
const loopback = host => ['127.0.0.1', 'localhost', '[::1]'].includes(host);

function config(options = {}, env = process.env) {
  const profile = options.provider || env.READER_PROVIDER || (env.SILICONFLOW_API_KEY ? 'siliconflow' : 'ollama');
  if (!Object.hasOwn(profiles, profile)) throw new Error('未知接入配置。运行 npm run ai -- list 查看名称。');
  const [defaultProtocol, defaultUrl, keyName] = profiles[profile];
  const protocol = options.protocol || env.READER_PROTOCOL || defaultProtocol;
  if (!protocols.includes(protocol)) throw new Error('不支持此模型协议。');
  const raw = options.base || env.READER_BASE_URL || (profile==='qwen' ? latest.qwenBase(env.DASHSCOPE_WORKSPACE_ID) : defaultUrl);
  let url;
  try { url = new URL(raw); } catch { throw new Error('请设置有效的模型 API 基址。'); }
  if (url.username || url.password || url.search || url.hash || !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url.hostname)))) {
    throw new Error('模型基址须为 HTTPS 或本机 HTTP 地址，且只包含主机与路径。');
  }
  const base = url.href.replace(/\/+$/, '');
  const target=latest.targetFor(profile);
  const workspace=profile==='qwen' && env.DASHSCOPE_WORKSPACE_ID && !options.base && !env.READER_BASE_URL;
  const native=base===defaultUrl||!!workspace;
  const model = options.model || env.READER_MODEL || (target?target.id:profile==='ollama'?'qwen2.5:7b':'');
  if (!model || model.length > 240 || /[\r\n]/.test(model)) throw new Error('请通过 --model 指定供应商实际提供的模型 ID。');
  const key = (keyName && native ? env[keyName] : '') || env.READER_API_KEY || '';
  if (!key && keyName && !loopback(url.hostname)) throw new Error(`未设置模型密钥。请设置 ${native ? keyName : 'READER_API_KEY'} 环境变量。`);
  const timeout = Number(options.timeout || env.READER_TIMEOUT_MS || (profile === 'siliconflow'||options.currentOnly&&target ? 240000 : 90000));
  if (!Number.isInteger(timeout) || timeout < 100 || timeout > 600000) throw new Error('超时毫秒值应在 100 到 600000 之间。');
  const cfg={ profile, protocol, base, model, key, timeout };
  if(options.currentOnly){
    if(target){
      if(profile==='qwen')latest.qwenWorkspace(base);
      else if(!native)throw Error('请使用所选平台的官方接口。');
      if(protocol!=='chat')throw Error('该模型需使用对话接口。');
    }
    cfg.currentOnly=true;
    latest.assertSelected(cfg);
  }
  if(profile==='siliconflow' && protocol==='chat' && base===profiles.siliconflow[1]){
    const mode=options.siliconFlowMode??env.READER_SILICONFLOW_MODE??'fast';
    if(!['fast','deep'].includes(mode)) throw new Error('READER_SILICONFLOW_MODE 仅支持 fast 或 deep。');
    if(mode==='deep'){
      cfg.siliconFlowMode=mode;
      if(!options.timeout&&!env.READER_TIMEOUT_MS)cfg.timeout=540000;
    }
  }
  if(deepseek.official(cfg)){
    const mode=options.deepSeekMode??env.READER_DEEPSEEK_MODE??'fast';
    if(!['fast','deep'].includes(mode))throw new Error('READER_DEEPSEEK_MODE 仅支持 fast 或 deep。');
    cfg.deepSeekMode=mode;
  }
  return cfg;
}

const answerSchema = { type: 'object', required: ['answer', 'citations'], properties: {
  answer: { type: 'string' }, citations: { type: 'array', items: { type: 'string' } },
} };

function requestFor(cfg, instruction, question, omitOption) {
  latest.assertSelected(cfg);
  const { protocol, model, key } = cfg;
  const headers = { 'Content-Type': 'application/json' };
  const messages = [{ role: 'user', content: instruction + '\n\n' + question }];
  if (protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (key) headers['x-api-key'] = key;
    return { path: '/messages', headers, body: { model, max_tokens: 1200, system: instruction, messages: [{ role: 'user', content: question }] } };
  }
  if (protocol === 'gemini') {
    if (key) headers['x-goog-api-key'] = key;
    return { path: '/models/' + encodeURIComponent(model.replace(/^models\//, '')) + ':generateContent', headers,
      body: { contents: [{ role: 'user', parts: [{ text: messages[0].content }] }] } };
  }
  if (key) headers.Authorization = 'Bearer ' + key;
  if (protocol === 'cohere') return { path: '/chat', headers, body: { model, messages, stream: false } };
  if (protocol === 'ollama') {
    const ids=cfg.readingIds;
    const format=ids?.length ? {...answerSchema,additionalProperties:false,properties:{
      answer:{type:'string'},citations:{type:'array',minItems:1,maxItems:Math.min(ids.length,10),items:{type:'string',enum:ids}}
    }} : answerSchema;
    return { path: '/api/chat', headers, body: { model, stream: false, messages,
      format, options: { temperature: 0, seed: 42, num_predict: cfg.readingLimit??1200, num_ctx: ids?.length && messages[0].content.length<=3100 ? 4096 : 8192 } } };
  }
  if (protocol === 'responses') return { path: '/responses', headers, body: { model, instructions: instruction, input: question, store: false } };
  if (deepseek.official(cfg)) {
    return { path: '/chat/completions', headers, body: {
      model, stream: false, ...deepseek.controls(cfg),
      messages: [{role:'system',content:instruction},{role:'user',content:question}]
    } };
  }
  const controls=latest.controls(cfg);
  if(controls)return {path:'/chat/completions',headers,body:{model,stream:false,...controls,
    messages:[{role:'system',content:instruction},{role:'user',content:question}]}};
  if (cfg.profile === 'siliconflow') {
    const body = { model, messages: [{ role: 'system', content: instruction }, { role: 'user', content: question }],
      stream: false, max_tokens: 4096, temperature: 0, enable_thinking: false, response_format: { type: 'json_object' } };
    if(cfg.siliconFlowMode==='deep' && cfg.base===profiles.siliconflow[1]){
      body.max_tokens=8192;
      body.enable_thinking=true;
      body.thinking_budget=32768;
      delete body.temperature;
      if(/^(Pro\/)?(deepseek-ai\/DeepSeek-V4|zai-org\/GLM-5\.[23])/.test(model))body.reasoning_effort='max';
    }else if(cfg.boardBudget && cfg.base===profiles.siliconflow[1]){
      body.max_tokens=cfg.boardBudget+2048;
      body.enable_thinking=true;
      body.thinking_budget=cfg.boardBudget;
      delete body.temperature;
    }
    const optional=cfg.siliconFlowMode==='deep'?['response_format']:['enable_thinking','thinking_budget','response_format','temperature','max_tokens'];
    for(const option of Array.isArray(omitOption)?omitOption:[omitOption]){
      if(optional.includes(option))delete body[option];
      if(option==='enable_thinking'&&cfg.boardBudget&&!body.enable_thinking)delete body.thinking_budget;
    }
    return { path: '/chat/completions', headers, body };
  }
  return { path: '/chat/completions', headers, body: { model, messages, stream: false } };
}

function readReply(protocol, data) {
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('模型返回的响应格式有误，请检查接口协议。');
  const textBlocks = (parts,type='text') => Array.isArray(parts) ? parts
    .filter(part=>type==='gemini'?!part?.thought:part?.type===type)
    .map(part=>typeof part?.text==='string'?part.text:'').join('') : '';
  let text;
  if (protocol === 'anthropic') text = textBlocks(data.content);
  else if (protocol === 'gemini') text = textBlocks(data.candidates?.[0]?.content?.parts,'gemini');
  else if (protocol === 'responses') text = (Array.isArray(data.output)?data.output:[]).filter(item => item?.type === 'message')
    .map(item => textBlocks(item.content,'output_text')).join('');
  else if (protocol === 'ollama') text = data.message?.content;
  else if (protocol === 'cohere') text = textBlocks(data.message?.content);
  else {
    const content = data.choices?.[0]?.message?.content;
    text = typeof content === 'string' ? content : textBlocks(content);
  }
  // Do not treat a cut-off JSON object as a complete reply, even if it parses.
  const reportedModel = [data.modelVersion, data.model].find(s => typeof s === 'string') || '';
  const metadata = { responseModel: typeof data.model === 'string' ? data.model : '' };
  if (['stop', 'length', 'content_filter', 'tool_calls'].includes(data.choices?.[0]?.finish_reason)) metadata.finishReason = data.choices[0].finish_reason;
  if ((protocol==='anthropic' && data.stop_reason==='max_tokens') ||
      (protocol==='gemini' && data.candidates?.[0]?.finishReason==='MAX_TOKENS') ||
      (protocol==='responses' && data.status==='incomplete') ||
      (protocol==='ollama' && data.done_reason==='length') ||
      (protocol==='cohere' && data.finish_reason==='MAX_TOKENS')) metadata.finishReason='length';
  for (const [target, source] of [['systemFingerprint', 'system_fingerprint'], ['responseId', 'id'], ['apiModelVersion', 'modelVersion']]) {
    if (typeof data[source] === 'string' && data[source].length <= 250) metadata[target] = data[source];
  }
  if (Number.isSafeInteger(data.created)) metadata.responseCreated = data.created;
  // Only token counters belong in run records, never provider-specific reasoning blocks.
  const counts = (obj, depth = 0) => {
    const pairs = Object.entries(obj || {}).filter(([k]) => /^[a-z_]+$/i.test(k)).map(([k,v]) => [k,
      Number.isSafeInteger(v) && v >= 0 ? v : depth === 0 && v && typeof v === 'object' && !Array.isArray(v) ? counts(v, 1) : undefined])
      .filter(([,v]) => v !== undefined);
    return Object.fromEntries(pairs);
  };
  if (data.usage || data.usageMetadata) metadata.usage = counts(data.usage || data.usageMetadata);
  if (typeof text !== 'string' || !text.trim()) {
    const reachedLimit=metadata.finishReason==='length';
    const error = new Error(reachedLimit?'模型达到输出上限，没能给出完整回答。请先问一个小问题。':'模型没有返回可读取的答案。');
    if (!['content_filter','tool_calls'].includes(metadata.finishReason)) error.code = 'EMPTY_ANSWER';
    error.apiMetadata = { ...metadata, reportedModel };
    throw error;
  }
  return { text, reportedModel, ...metadata };
}

async function infer(cfg, instruction, question, transport = fetch, omitOption) {
  const req = requestFor(cfg, instruction, question, omitOption);
  const signal = AbortSignal.timeout(cfg.timeout);
  let data;
  try {
    const res = await transport(cfg.base + req.path, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), redirect: 'error', signal });
    if (!res.ok) {
      const hint = { 400: '模型或请求参数不兼容', 401: '请核对 API 密钥', 402: '请核对账户余额', 403: '请核对模型权限', 404: '请核对模型 ID 和接口路径', 429: '请求受限，请稍后重试' }[res.status] || '模型服务暂不可用';
      const failure = new Error(`HTTP ${res.status} · ${hint}`);
      if ([400, 422].includes(res.status) && cfg.profile === 'siliconflow') {
        // Inspect the error in memory. Only an allowlisted option name can reach the application or run record.
        const data = await readJson(res,signal).catch(() => null)??{};
        const message = [data.error?.param, data.error?.message, data.message].filter(x => typeof x === 'string').join(' ');
        if (/not support|unsupported|not (?:allowed|permitted)|invalid|only support|cannot|must be|should be|不支持|无效/i.test(message)) {
          failure.unsupportedOption = ['enable_thinking', 'thinking_budget', 'reasoning_effort', 'response_format', 'temperature', 'max_tokens']
            .find(option => Object.hasOwn(req.body, option) && message.toLowerCase().includes(option));
        }
      } else discard(res);
      throw failure;
    }
    data = await readJson(res,signal);
  } catch (error) {
    if (signal.aborted) throw new Error('等待模型超时。');
    if (/^HTTP \d{3} · /.test(error?.message)) throw error;
    throw new Error('无法读取模型服务，请检查服务地址、网络和响应格式。');
  }
  // A proxy can reflect authorization data into IDs even on an empty answer.
  // Reject it before readReply attaches any provider metadata to a result or error.
  if (cfg.key && cfg.key.length >= 8 && JSON.stringify(data).includes(cfg.key)) {
    throw new Error('模型响应含有不能记录的内容。');
  }
  const reply=readReply(cfg.protocol, data);
  latest.checkReply(cfg,reply.reportedModel);
  return reply;
}

module.exports = { config, profiles, protocols, infer, requestFor, readReply };
