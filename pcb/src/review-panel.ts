import {api,models,profiles,facts,publicFacts,request,validate,TopologyConflict,type Evidence} from './reviewer';
import type {Study,Net,End} from './study';
import type {Part} from './model';
import {panelRoot} from './panel-root';

const get=<T extends HTMLElement=HTMLElement>(id:string)=>panelRoot.getElementById(id) as T;
const entry=get<HTMLInputElement>('aiKey'),model=get<HTMLSelectElement>('aiModel');
const ask=get<HTMLButtonElement>('aiAsk'),result=get('aiReply'),stop=get<HTMLButtonElement>('aiStop');
const panel=get<HTMLDetailsElement>('aiPanel');
const fail:Record<number,string>={400:'服务未接受当前模型参数，请换一个模型。',401:'密钥无效，请重新输入。',402:'账户余额不足。',403:'没有模型访问权限。',429:'请求过于频繁，请稍后手动重试。'};
for(const [name,id] of models)model.add(new Option(name,id));
let data:Evidence=[],active:AbortController|undefined;
let subject:{board:Study;part?:Part;net?:Net;end?:End;peer?:string}|undefined;
const info=get('info');
function showAnswer(){
  info.classList.add('ai-ready');
  info.before(result);
  const extra=get('more').querySelector('details');
  if(extra)extra.open=false;
}
function showLocal(){
  info.classList.remove('ai-ready');
  if(result.parentElement!==panel)panel.append(result);
}
function cancel(note=''){
  active?.abort();active=undefined;stop.hidden=true;ask.disabled=false;
  showLocal();
  result.textContent=note;result.hidden=!note;
}
model.onchange=()=>cancel();
entry.oninput=()=>cancel();
get('aiClear').onclick=()=>{entry.value='';cancel('已清除本次密钥。');};
stop.onclick=()=>cancel('已停止等待。已发送的请求仍可能计费。');
window.addEventListener('pagehide',()=>{entry.value='';cancel();});
export function refreshReview(s?:Study,p?:Part,n?:Net,e?:End,peer?:string){
  // A mode toggle redraws the same board. Preserve the answer and any pending
  // request only while the board, selection and comparison endpoint still match.
  if(s&&subject?.board===s&&subject.part===p&&subject.net===n&&subject.end===e&&subject.peer===peer){
    if(info.classList.contains('ai-ready'))showAnswer();
    return;
  }
  subject=s?{board:s,part:p,net:n,end:e,peer}:undefined;
  cancel();
  panel.open=false;
  data=s?facts(s,p,n,e):[];
  const missing=!s||!!e&&!n||!data.some(f=>f.tags.some(t=>t!=='unknown'));
  get('aiEvidence').textContent=publicFacts(data);
  // Pad inference has separate evidence and an explicit send button. It
  // can be available even if no geometry review applies to this network.
  const pad=!!s&&!!panelRoot.getElementById('pad-reading');
  get('aiForm').hidden=missing&&!pad;
  ask.hidden=missing;
  get('aiEvidence').hidden=missing;
  const note=get('aiPadNote');
  if(note)note.hidden=!pad;
  get('aiMissing').hidden=!missing;
}
function writeLine(title:string,text:string){
  const p=document.createElement('p'),b=document.createElement('b');
  b.textContent=title+'　';p.append(b,document.createTextNode(text));result.append(p);
}
ask.onclick=async()=>{
  if(active||ask.hidden||get('aiForm').hidden||!data.length)return;
  showLocal();
  const key=entry.value.trim();
  if(!/^[!-~]{8,400}$/.test(key)){cancel('请输入有效的硅基流动 API Key。');entry.focus();return;}
  const i=model.selectedIndex,controller=new AbortController(),evidence=data;
  const payload=JSON.stringify(request(i,evidence));
  if(payload.includes(key)){cancel('请检查密钥。');return;}
  active=controller;ask.disabled=true;stop.hidden=false;result.hidden=false;
  result.textContent='AI 复核中，暂显本机建议。';
  const timer=setTimeout(()=>{if(active===controller)cancel('模型超时，仍显示本地建议。没有自动重试。');},profiles[i].timeout);
  const headers={'Content-Type':'application/json',Authorization:'Bearer '+key};
  try{
    const response=typeof eda!=='undefined'
      ?await eda.sys_ClientUrl.request(api,'POST',payload,{headers})
      :await fetch(api,{method:'POST',headers,body:payload,signal:controller.signal,credentials:'omit',redirect:'error'});
    if(active!==controller)return;
    if(response.redirected||response.url&&new URL(response.url).origin!==new URL(api).origin){cancel('接口重定向，已停止。');return;}
    if(!response.ok){cancel(fail[response.status]||'服务暂不可用，请检查扩展的外部交互权限和网络。');return;}
    const body=await response.json();
    if(active!==controller)return;
    const text=body?.choices?.[0]?.message?.content;
    if(body?.model&&body.model!==models[i][1]||body?.choices?.[0]?.finish_reason==='length'||typeof text!=='string'||text.includes(key)){
      cancel('模型身份或回答不完整，已保留本地建议。');return;
    }
    let answer;
    try{answer=validate(text,evidence);}catch(error){
      cancel(error instanceof TopologyConflict?'已拦截未经证据支持的判断。'+error.message:'模型回答未通过证据或格式核对，已保留本地建议。');
      return;
    }
    result.replaceChildren();
    writeLine('AI 选择的检查项',answer.check);
    writeLine('依据 '+answer.evidence,answer.source);
    writeLine(answer.note?'本地补充':'本地复核方法',answer.procedure);
    const raw=document.createElement('details'),title=document.createElement('summary');
    title.textContent='查看模型原话（未逐句验证）';
    raw.append(title);
    for(const text of [answer.why,answer.verify]){
      const line=document.createElement('p');line.textContent=text;raw.append(line);
    }
    result.append(raw);
    const source=document.createElement('small');
    source.textContent=models[i][0]+' · 请结合手册和实际工艺复核。';
    result.append(source);
    showAnswer();
    panel.open=false;
    result.scrollIntoView({block:'nearest'});
  }catch{if(active===controller)cancel('请求失败。请检查网络及扩展的「允许外部交互」权限。');}
  finally{
    clearTimeout(timer);
    if(active===controller){active=undefined;stop.hidden=true;ask.disabled=false;}
  }
};
