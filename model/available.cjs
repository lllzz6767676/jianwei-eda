// A list request never generates tokens. /analyze still has to handle quota
// and authorization changes between discovery and the actual request.
const {current,excluded,gateway,targetFor}=require('./current-models.cjs');
const {readJson,discard}=require('./response.cjs');
const isChat=(row,id)=>{
  if(!id||typeof id!=='string'||id.length>240||/[\u0000-\u0020\u007f]/.test(id))return false;
  if(row.disabled===true||row.available===false||row.enabled===false||row.active===false||
    row.accessible===false||row.is_deprecated===true||/^(?:inactive|disabled|unavailable|denied|offline)$/i.test(row.status||''))return false;
  if(Array.isArray(row.supportedGenerationMethods)&&!row.supportedGenerationMethods.includes('generateContent'))return false;
  if(Array.isArray(row.endpoints)&&!row.endpoints.some(s=>/chat|responses|generatecontent|messages/i.test(s)))return false;
  if(row.capabilities?.chat===false)return false;
  if(/^(?:embedding|rerank|image|audio|video|tts|asr|speech|moderation)/i.test(row.sub_type||row.type||''))return false;
  return !/(?:^|[./:_-])(?:embedding\w*|embed|rerank\w*|whisper|tts|asr|moderation|dall-e|imagen|veo|gpt-image|transcribe|text-to-speech|bge|clip|stable-diffusion)(?:[./:_-]|$)/i.test(id);
};
async function discover(cfg,transport) {
  const {base,protocol,key,profile}=cfg;
  const headers={Accept:'application/json'};
  if(protocol==='anthropic'){
    headers['anthropic-version']='2023-06-01';
    if(key)headers['x-api-key']=key;
  }else if(protocol==='gemini'){
    if(key)headers['x-goog-api-key']=key;
  }else if(key)headers.Authorization='Bearer '+key;
  const url=protocol==='ollama'?base+'/api/tags':
    profile==='siliconflow'?base+'/models?type=text&sub_type=chat':
    protocol==='cohere'?base.replace(/\/v2$/,'/v1')+'/models?endpoint=chat':base+'/models';
  const found=new Set();
  const signal=AbortSignal.timeout(Math.min(14000,cfg.timeout||14000));
  let next=url;
  for(let n=0;next&&n<12;n++){
    let res;
    try{res=await transport(next,{redirect:'error',signal,headers});}
    catch{throw Error(signal.aborted?'读取云端模型失败，列表请求超时。':'读取云端模型失败，无法连接模型服务。请检查网络和接口地址。');}
    if(!res.ok){
      discard(res);
      const reason=[401,403].includes(res.status)?'请检查 API 密钥和访问权限。':res.status===429?'请求过于频繁，请稍后重试。':'请确认服务支持读取模型列表。';
      throw Error('读取云端模型失败，HTTP '+res.status+'。'+reason);
    }
    const json=await readJson(res,signal).catch(()=>null);
    if(signal.aborted)throw Error('读取云端模型失败，列表请求超时。');
    const rows=json?.data??json?.models;
    if(!Array.isArray(rows))throw Error('读取云端模型失败，接口没有返回有效列表。');
    for(const row of rows){
      if(!row||typeof row!=='object')continue;
      let id=protocol==='ollama'?row.name||row.model:row.id||row.name;
      if(!isChat(row,id)||(key&&id.includes(key)))continue;
      if(cfg.currentOnly&&excluded(id))continue;
      if(cfg.currentOnly&&cfg.profile==='siliconflow'){
        if(!targetFor('siliconflow',id))continue;
      }else if(current(cfg)&&id!==current(cfg).id)continue;
      if(protocol==='gemini')id=id.replace(/^models\//,'');
      if(id)found.add(id);
    }
    next='';
    const param=protocol==='gemini'&&json.nextPageToken?['pageToken',json.nextPageToken]:
      protocol==='anthropic'&&json.has_more&&json.last_id?['after_id',json.last_id]:undefined;
    if(param&&typeof param[1]==='string'&&param[1].length<=2048){
      const more=new URL(url);more.searchParams.set(param[0],param[1]);next=more.href;
    }
  }
  return found;
}

function catalogFor(primary,peers,ordered,transport,allListed=false){
  let available=new Map(),generation=0;
  async function list(){
    const ticket=++generation;
    available=new Map();
    const choices=new Map(),pending=new Map();
    function read(cfg){
      const id=JSON.stringify([cfg.profile,cfg.protocol,cfg.base,cfg.key]);
      if(!pending.has(id))pending.set(id,discover(cfg,transport));
      return pending.get(id);
    }
    const supports=(cfg,ids)=>ids.has(cfg.model)||(cfg.protocol==='gemini'&&ids.has(cfg.model.replace(/^models\//,'')));
    const [root,...others]=await Promise.allSettled([read(primary),...[...peers.values()].map(read)]);
    if(ticket!==generation)throw Error('模型列表已更新，请重新读取。');
    if(root.status==='rejected')throw root.reason;
    const supported=root.value;
    const target=current(primary);
    const hosted=primary.currentOnly&&primary.profile==='siliconflow';
    if(hosted&&!supported.size)throw Error('当前账号未列出本轮四款模型。请核对硅基流动对话模型权限，未切换到其他版本。');
    if(!hosted&&target&&!supported.has(target.id))throw Error('当前账号未列出 '+target.name+'。请核对对话模型权限，未切换到其他版本。');
    if(allListed||primary.profile==='siliconflow'||primary.protocol==='ollama'){
      for(const model of new Set([...(hosted?gateway.map(m=>m.id):ordered),...supported])){
        if(supported.has(model))choices.set(model,{...primary,model});
      }
    }else if(supports(primary,supported))choices.set(primary.model,primary);
    let skipped=0;
    for(const [i,[id,cfg]] of [...peers].entries()){
      const outcome=others[i];
      if(outcome.status==='fulfilled'&&supports(cfg,outcome.value)&&!choices.has(id))choices.set(id,cfg);
      else skipped++;
    }
    available=choices;
    return {defaultModel:choices.has(primary.model)?primary.model:choices.keys().next().value,
      ...(skipped?{skipped}:{}),models:[...choices].map(([id,cfg])=>{
        const host=new URL(cfg.base).hostname;
        const local=['localhost','127.0.0.1','[::1]'].includes(host);
        const label=current(cfg)?.name || cfg.model+(require('./board-focus.cjs').boardBudget(cfg)?' · 整图精读':'');
        return {id,label,service:local?'本机 '+cfg.profile:host,local};
      })};
  }
  function resolve(id){
    const cfg=available.get(id);
    if(!cfg)throw Error('请先读取模型列表，并选择服务提供的模型。');
    return cfg;
  }
  return {list,resolve};
}
module.exports={catalogFor};
