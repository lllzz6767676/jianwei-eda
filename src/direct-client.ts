import {openDirect, profiles, qwenWorkspace} from '../model/native-adapter.cjs';
import {analysisInstruction, readingInstruction, engineerInstruction, analysisQuery, readAnalysis, reviewAnalysis, validAnalysisContext} from './analysis';
import {branchConflicts, branchJudgmentIssues, branchProtocol, presentBranchReview} from './answer-evidence';
import {translatorCheckIssues, translatorProtocol} from './translator-reference';
import {cardSummaryInstruction} from './card-summary';
import {capabilityPrompt} from './cross-review';
import {shuntConclusion} from './passive-evidence';
import type {Account} from './native-key';

const core = {analysisInstruction,readingInstruction,engineerInstruction,analysisQuery,readAnalysis,reviewAnalysis,validAnalysisContext,
  branchConflicts,branchJudgmentIssues,branchProtocol,presentBranchReview,
  translatorCheckIssues,translatorProtocol,cardSummaryInstruction,capabilityPrompt,shuntConclusion};

export const platforms = new Map([
  ['siliconflow','硅基流动 · DeepSeek、千问、智谱、Kimi'],
  ['deepseek','DeepSeek 官方 · V4.1 Flash'],['qwen','阿里云百炼 · Qwen4 Max'],['zhipu','智谱 · GLM-5.4'],
  ['moonshot','月之暗面 · Kimi K3.1 Pro'],
  ['doubao','豆包 · 火山方舟'],['openai','OpenAI · Responses'],['openai-chat','OpenAI · Chat'],
  ['gemini','Google Gemini'],['anthropic','Anthropic Claude'],['mistral','Mistral'],['xai','xAI'],
  ['nvidia','NVIDIA'],['hunyuan','腾讯混元'],['cohere','Cohere'],['ollama','本机 Ollama'],
  ['lmstudio','本机 LM Studio'],['llamacpp','本机 llama.cpp'],['custom','自定义 · OpenAI 兼容'],
]);
export function hostBase(provider:string) {
  if(!platforms.has(provider))throw Error('请重新选择服务平台。');
  return profiles[provider][1];
}
const local = (host:string)=>['localhost','127.0.0.1','[::1]'].includes(host);
export function account(provider:string, address:string, raw:string):Account {
  const normal=provider==='qwen'&&address ? address : hostBase(provider);
  if(provider==='qwen')qwenWorkspace(normal);
  const input=provider==='custom' ? address.trim().replace(/\/(?:chat\/completions|models)\/?$/,'') : normal;
  let url:URL;
  try {url=new URL(input);} catch {throw Error('请填入接口基础地址，例如 https://api.example.com/v1。');}
  const key=raw.trim().replace(/^Bearer\s+/i,'');
  if(url.username||url.password||url.hash||url.search||/[?#\\]/.test(input)||
    !(url.protocol==='https:'||url.protocol==='http:'&&local(url.hostname))||
    /(?:^|\/)(?:sk|pk)-[\w-]{8,}/i.test(url.pathname) || (key.length>=8 && input.includes(key)))
    throw Error('接口地址只能包含 HTTPS 主机和路径。密钥请填在下方，本机服务可使用 HTTP。');
  if(!key&&!local(url.hostname))throw Error('请粘贴所选平台的 API Key。');
  if(key && (!/^[\x21-\x7e]+$/.test(key)||key.length>4096||/^https?:\/\//i.test(key)))
    throw Error('请检查密钥是否完整，接口地址和密钥需要分开填写。');
  return {provider,base:url.href.replace(/\/+$/,''),key};
}

function interruptible<T>(work:Promise<T>, signal:AbortSignal):Promise<T> {
  if(signal.aborted)return Promise.reject(Error('已停止连接。'));
  return new Promise<T>((resolve,reject)=>{
    const cancel=()=>reject(Error('已停止连接。'));
    signal.addEventListener('abort',cancel,{once:true});
    work.then(resolve,reject).finally(()=>signal.removeEventListener('abort',cancel));
  });
}

// Only the native panel imports this adapter. The helper pairing token and the
// provider key are distinct. Neither is part of a card, the circuit or an export.
const pauseReasons: Record<number,string>={
  401:'请核对 API 密钥',402:'请核对账户余额',403:'请核对模型权限',429:'平台限制了请求频率，请稍后重试',
};

export function directClient(input:Account, pause:(reason:string)=>void) {
  const abort=new AbortController();
  const origin=new URL(input.base).origin;
  let reading:AbortSignal|undefined;
  let revision=0;
  const transport=async(url:string,options:RequestInit)=>{
    const requestRevision=revision;
    const endpoint=new URL(url);
    if(endpoint.origin!==origin||endpoint.username||endpoint.password||
      abort.signal.aborted||(options.method!=='POST'&&reading?.aborted)||options.signal?.aborted)throw Error('连接已停止。');
    const method=options.method==='POST'?'POST':'GET';
    const body=typeof options.body==='string'?options.body:undefined;
    if(input.key && (url.includes(input.key)||body?.includes(input.key)))throw Error('请勿将密钥写进问题或链接。');
    const work=eda.sys_ClientUrl.request(endpoint.href,method,body,{headers:options.headers as Record<string,string>});
    // Model discovery has both a UI cancellation and a transport deadline.
    // An unrelated list refresh must not cancel an in-flight analysis.
    const timed=options.signal?interruptible(work,options.signal):work;
    const response=await interruptible(method==='GET'&&reading?interruptible(timed,reading):timed,abort.signal);
    if(response.redirected || response.url && new URL(response.url).origin!==origin)throw Error('请直接填写最终接口地址。');
    // A billing or authorization failure belongs to this connection, even
    // after the selection has changed. A new list fetch supersedes old work.
    const reason=pauseReasons[response.status];
    if(method==='POST' && reason && !abort.signal.aborted && requestRevision===revision)
      pause('HTTP '+response.status+' · '+reason+'。已暂停分析，请更换连接或刷新模型。');
    return response;
  };
  const api=openDirect(input,core,transport,()=>{
    const bytes=crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  });
  return {
    provider:input.provider,
    base:input.base,
    get preferenceId(){return input.preferenceId;},
    close(){abort.abort();},
    async list(signal:AbortSignal) {
      if(signal.aborted||abort.signal.aborted)throw Error('已停止连接。');
      revision++;
      reading=signal;
      try {
        return await interruptible(api.list(),signal);
      } catch (cause) {
        if(cause instanceof Error && cause.message.startsWith('当前账号未列出'))throw cause;
        if(cause instanceof Error && /^读取云端模型失败，(HTTP \d{3}|列表请求超时|接口没有返回有效列表)/.test(cause.message))throw cause;
        throw Error('请检查平台地址和网络，并在扩展配置勾选「允许外部交互」。平台限制跨域时，可改用配置助手。');
      } finally {if(reading===signal)reading=undefined;}
    },
    async analyze(model:string,ctx:import('./analysis').AnalysisContext,question:string,summary:boolean) {
      if(abort.signal.aborted)throw Error('连接已停止。');
      const reply=await interruptible(api.analyze(model,ctx,question,summary),abort.signal);
      if(input.key&&JSON.stringify(reply).includes(input.key))throw Error('模型响应含有不能显示的内容。');
      return reply;
    },
  };
}
export type DirectClient=ReturnType<typeof directClient>;
