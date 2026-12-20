// The helper reads each selected provider's own list. No key, gateway or peer
// is read from the user's shell. The EDA extension receives a temporary code.
const {config,profiles,protocols}=require('../../model/providers.cjs');
const {official}=require('../../model/deepseek.cjs');
const {catalogFor}=require('../../model/available.cjs');
const {targetFor,qwenBase,qwenWorkspace}=require('../../model/current-models.cjs');
const {execFile}=require('node:child_process');
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');

const titles={
  siliconflow:'硅基流动 · DeepSeek、千问、智谱、Kimi',deepseek:'DeepSeek 官方',qwen:'通义千问 · 阿里云百炼',moonshot:'Kimi · 月之暗面',
  zhipu:'智谱 GLM',doubao:'豆包 · 火山方舟',
  custom:'自定义 API 地址',ollama:'Ollama 本机模型',lmstudio:'LM Studio 本机模型',
  llamacpp:'llama.cpp 本机模型',openai:'OpenAI · Responses','openai-chat':'OpenAI · Chat',
  anthropic:'Claude · Anthropic',gemini:'Google Gemini',hunyuan:'腾讯混元',
  cohere:'Cohere',mistral:'Mistral',xai:'xAI',nvidia:'NVIDIA'
};
const presets=Object.entries(titles).map(([id,name])=>{
  const [protocol,base,env]=profiles[id];
  const target=id==='siliconflow'?undefined:targetFor(id);
  return {id,name:target?name+' · '+target.name:name,protocol,base,local:!env&&id!=='custom'};
});
function settings(input){
  const preset=presets.find(p=>p.id===input?.provider);
  if(!preset)throw Error('请先选择 API 平台。');
  const {id:provider}=preset;
  const custom=provider==='custom';
  const protocol=custom?input.protocol:preset.protocol;
  if(!protocols.includes(protocol))throw Error('请选择接口类型。');
  let base=custom?String(input.base||'').trim().replace(/\/+$/,''):preset.base;
  const key=preset.local?'':String(input.key||'').trim();
  if(key.length>4096||/[^\x21-\x7e]/.test(key))throw Error('密钥中有空格或异常字符，请重新复制完整的 API Key。');
  if(custom){
    if(!base||base.length>512||/[\s\\?#]/.test(base)||/(?:\/chat\/completions|\/messages|\/responses|\/models|\/api\/chat|\/api\/tags)$/i.test(base))
      throw Error('请填写 API 基础地址，去掉末尾的接口名、查询参数和密钥。');
    let url;
    try{url=new URL(base);}catch{throw Error('地址不完整，请从 https:// 开始填写。');}
    if(url.username||url.password||key&&base.includes(key))throw Error('地址中不能包含账号或密钥。');
    if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)&&url.protocol!=='https:')
      throw Error('远程 API 请使用 HTTPS，只有本机服务可以使用 HTTP。');
    if(!['http:','https:'].includes(url.protocol))throw Error('请检查 API 基础地址。');
    base=url.href.replace(/\/+$/,'');
  }else if(!preset.local&&!key)throw Error('请填写所选平台的 API Key。');
  if(provider==='qwen')base=qwenBase(input.workspace);
  if(key&&base.includes(key))throw Error('地址和密钥请分开填写。');
  const result={provider,base,protocol,key,...(provider==='qwen'&&input.workspace?{workspace:qwenWorkspace(base)}:{})};
  if(official(result)){
    if(input.deepSeekMode!==undefined&&!['fast','deep'].includes(input.deepSeekMode))throw Error('请选择 DeepSeek 分析模式。');
    result.deepSeekMode=input.deepSeekMode??'fast';
  }
  return result;
}
const label=s=>({provider:s.provider,name:titles[s.provider],base:s.base,protocol:s.protocol,...(official(s)?{deepSeekMode:s.deepSeekMode??'fast'}:{})});
function connection(s,transport=fetch,currentOnly=true){
  const target=targetFor(s.provider);
  const cfg=config({provider:s.provider,base:s.base,protocol:s.protocol,model:target?.id||'discovery',currentOnly,deepSeekMode:s.deepSeekMode},
    {READER_API_KEY:s.key});
  const catalog=catalogFor(cfg,new Map(),[],transport,true);
  return {cfg,catalog};
}
function discoveryError(error){
  const m=String(error?.message||'');
  if(m.startsWith('当前账号未列出'))return m;
  if(/HTTP (401|403)\b/.test(m))return '密钥或权限不匹配。请确认平台选对了，并使用这个平台创建的 API Key。';
  if(/HTTP (404|405)\b/.test(m))return '没有找到模型列表接口。请核对基础地址和接口类型，确认平台允许读取模型列表。';
  if(/HTTP 429\b/.test(m))return '平台暂时限流，请稍后重试。';
  if(/超时/.test(m))return '读取超时。请检查网络或模型服务，稍后重试。';
  if(/无法连接/.test(m))return '无法连接。请检查网络、服务地址，或确认本机模型服务已启动。';
  return '读取模型失败。请检查服务地址、密钥权限和模型列表接口。';
}

// DPAPI protects the whole tuple. Restore only to its original destination.
// Data is passed through standard input, never a command argument.
function protect(mode,data){
  const operation=mode==='seal'?'Protect':'Unprotect';
  const source="Add-Type -AssemblyName System.Security; $raw=[Convert]::FromBase64String([Console]::In.ReadToEnd()); "+
    "$out=[Security.Cryptography.ProtectedData]::"+operation+"($raw,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($out))";
  return new Promise((resolve,reject)=>{
    const ps=execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',source],
      {windowsHide:true,timeout:12000,maxBuffer:65536},(error,stdout)=>{
        if(error||!stdout.trim())return reject(Error('本机加密记录不可用。'));
        resolve(Buffer.from(stdout.trim(),'base64'));
      });
    ps.stdin.on('error',()=>{});
    ps.stdin.end(data.toString('base64'));
  });
}
function vault(folder,cipher=protect){
  const file=path.join(folder,'last-api.dpapi');
  return {
    async save(s){
      const bytes=await cipher('seal',Buffer.from(JSON.stringify(s)));
      await fs.mkdir(folder,{recursive:true});
      const temp=file+'.'+randomUUID()+'.tmp';
      try{
        await fs.writeFile(temp,bytes,{flag:'wx',mode:0o600});
        await fs.rename(temp,file);
      }finally{await fs.rm(temp,{force:true});}
    },
    async read(){
      let bytes;
      try{bytes=await fs.readFile(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}
      const saved=JSON.parse((await cipher('open',bytes)).toString('utf8'));
      const checked=settings(saved);
      if(checked.base!==saved.base||checked.protocol!==saved.protocol)throw Error('平台地址已变化，请重新输入密钥。');
      return checked;
    },
    async clear(){await fs.rm(file,{force:true});}
  };
}
module.exports={presets,settings,label,connection,discoveryError,vault};
