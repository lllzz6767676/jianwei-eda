'use strict';
const el=id=>document.getElementById(id);
const token=location.hash.slice(1);
history.replaceState(null,'','/');
let saved,session,presets,working=false;
function status(msg='',bad=false){
  el('message').textContent=msg;
  el('message').classList.toggle('bad',bad);
}
async function send(action,payload={}){
  const res=await fetch('/'+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(payload),cache:'no-store',redirect:'error'}).catch(()=>null);
  if(!res||!res.ok)throw Error('配置页已失效或服务已关闭。请回到启动窗口按回车，或重新双击启动。');
  const data=await res.json();
  if(data.error)throw Error(data.error);
  return data;
}
function busy(on){
  working=on;el('fields').disabled=on;
  for(const id of ['demo','change','retry','clear'])el(id).disabled=on;
}
async function run(work){
  if(working)return;
  busy(true);status();
  try{await work();}catch(e){status(e.message,true);}finally{busy(false);}
}
function resetSecret(){
  el('key').value='';el('key').type='password';el('show').textContent='显示';
  el('remember').checked=false;status();
}
const modeName=mode=>mode==='deep'?'深入复核':'日常点读';
function updateBudget(){
  const official=el('provider').value==='deepseek'||(el('provider').value==='custom'&&
    el('protocol').value==='chat'&&/^https:\/\/api\.deepseek\.com(?:\/v1)?\/*$/i.test(el('base').value.trim()));
  el('costMode').hidden=!official;
  el('modeHint').textContent=el('deepSeekMode').value==='deep'?
    '适合复杂支路和计算复核。每次最多输出 8,192 tokens，含推理。':
    '关闭额外思考，保留接线和引用核对。单次点读上限 1,536 tokens，整图每段 2,048。';
}
el('deepSeekMode').onchange=updateBudget;
function update(){
  resetSecret();
  const item=presets.find(p=>p.id===el('provider').value);
  const custom=item.id==='custom';
  el('workspaceBox').hidden=item.id!=='qwen';
  el('workspace').disabled=item.id!=='qwen';
  el('workspace').value='';
  el('custom').hidden=!custom;el('base').disabled=!custom;el('base').required=custom;
  el('toggle').textContent=custom?'返回常用平台':'用自己的接口地址';
  el('keyArea').hidden=item.local;el('key').required=!item.local&&!custom;
  el('key').placeholder=custom?'如服务无需密钥可留空':'粘贴'+item.name+'的 API Key';
  el('dest').hidden=custom;el('dest').textContent=item.base;
  el('local').hidden=!item.local;
  updateBudget();
}
function displaySaved(value){
  saved=value;
  el('saved').hidden=!saved;
  el('clear').hidden=!saved;
  el('restore').hidden=!!saved?.invalid;
  el('savedName').textContent=saved?.invalid?'记录无法读取，请清除后重新设置。':saved?saved.name+' · '+saved.base+
    (saved.deepSeekMode?' · '+modeName(saved.deepSeekMode):''):'';
}
let retryTimer;
async function pair(){
  const current = session;
  clearTimeout(retryTimer);
  el('retry').hidden = true;
  el('paired').textContent = '正在连接 EDA…';
  try {
    const reply = await send('pair', {pair:current.pair});
    if (session !== current) return;
    if (reply.paired) {
      el('paired').textContent = 'EDA 已连接。';
      return;
    }
    el('paired').textContent = '等待 EDA 连接。请在扩展管理器中启用见微，勾选「允许外部交互」。助手会自动重试。';
    retryTimer = setTimeout(pair, 15000);
  } catch (error) {
    if (session !== current) return;
    el('paired').textContent = error.message;
  }
  el('retry').hidden = false;
}
let checking=false;
const number=value=>value.toLocaleString('en-US');
async function usage(){
  const current=session;
  if(!current?.deepSeekMode||checking||document.hidden)return;
  checking=true;
  try{
    const {stats:s}=await send('usage',{pair:current.pair});
    if(session!==current)return;
    el('meterIn').textContent=s.inputReports?number(s.input):'—';
    el('meterOut').textContent=s.outputReports?number(s.output):'—';
    el('meterHit').textContent=s.hitRate===null?'—':s.hitRate.toFixed(1)+'%';
    const split=s.cacheReports?'命中 '+number(s.hit)+'　未命中 '+number(s.miss):'尚无缓存明细';
    el('meterBreakdown').textContent=split+(s.reasoningReports?'　输出中推理 '+number(s.reasoning):'');
    el('meterCounts').textContent='接口请求 '+s.requests+' 次（含重试 '+s.retries+' 次） · 助手复用 '+s.reused+' 次 · 合并 '+s.joined+' 次';
    const partial=s.cacheReports<s.requests||s.inputReports<s.requests||s.outputReports<s.requests;
    el('meterNote').textContent=!s.requests?'开始点读后显示平台返回的用量。刷新只读本机，免费。':
      (partial?'部分请求缺少明细，仅合计已返回的数值。':'')+
      (s.truncated?'有 '+s.truncated+' 次输出达到上限。':'')+
      '命中率只计算有明细的输入。助手复用、合并和插件本地复用均不额外调用模型。';
  }catch{
    if(session===current)el('meterNote').textContent='暂时无法更新用量，请检查本机连接。';
  }finally{checking=false;}
}
el('refreshUsage').onclick=usage;
document.addEventListener('visibilitychange',usage);
setInterval(usage,5000);
async function connected(value,warning=''){
  session=value;
  el('setup').hidden=true;el('ready').hidden=false;
  el('ok').textContent='已连接，读取到 '+value.count+' 个模型';
  el('who').textContent=value.name+' · '+value.base;
  el('meter').hidden=!value.deepSeekMode;
  if(value.deepSeekMode){
    el('meterMode').textContent='DeepSeek · '+modeName(value.deepSeekMode)+' · 仅统计本次助手连接';
    for(const id of ['meterIn','meterOut','meterHit'])el(id).textContent='—';
    for(const id of ['meterBreakdown','meterCounts','meterNote'])el(id).textContent='';
    void usage();
  }
  el('models').replaceChildren(...value.models.map(id=>{
    const row=document.createElement('li');row.textContent=id;return row;
  }));
  status(warning,!!warning);
  void pair();
}
async function connect(reuse){
  const data=reuse?{saved}:{provider:el('provider').value,key:el('key').value,base:el('base').value,workspace:el('workspace').value,
    protocol:el('protocol').value,deepSeekMode:el('deepSeekMode').value,remember:el('remember').checked};
  status('正在读取平台模型列表，请稍候…');
  const result=await send(reuse?'restore':'connect',data);
  resetSecret();displaySaved(result.saved);
  await connected(result.session,result.warning);
}
el('form').onsubmit=e=>{e.preventDefault();void run(()=>connect(false));};
el('provider').onchange=update;
el('workspace').oninput=()=>{
  resetSecret();
  const id=el('workspace').value.trim().toLowerCase();
  el('dest').textContent=!id?presets.find(p=>p.id==='qwen').base:
    /^(?!sk-|pk-)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(id)?
    'https://'+id+'.cn-beijing.maas.aliyuncs.com/compatible-mode/v1':'请检查工作空间 ID。';
};
el('base').oninput=el('protocol').onchange=()=>{resetSecret();updateBudget();};
el('toggle').onclick=()=>{
  el('provider').value=el('provider').value==='custom'?'siliconflow':'custom';update();
  (el('custom').hidden?el('provider'):el('base')).focus();
};
el('show').onclick=()=>{
  const hide=el('key').type==='text';
  el('key').type=hide?'password':'text';el('show').textContent=hide?'显示':'隐藏';
};
el('restore').onclick=()=>run(()=>connect(true));
el('forget').onclick=el('clear').onclick=()=>run(async()=>{
  await send('forget');displaySaved(null);status('已清除本机保存的配置。');
});
el('retry').onclick=()=>run(pair);
el('change').onclick=()=>run(async()=>{
  await send('disconnect',{pair:session.pair});session=null;
  clearTimeout(retryTimer);
  el('ready').hidden=true;el('setup').hidden=false;
  el('models').replaceChildren();
  resetSecret();
});
el('demo').onclick=()=>run(async()=>{
  const result=await send('viewer',{pair:session.pair});
  const link=document.createElement('a');link.href=result.url;link.rel='noopener noreferrer';link.target='_blank';
  document.body.append(link);link.click();link.remove();
});
if(!token)status('请回到启动窗口按回车，重新打开配置页。',true);
else void run(async()=>{
  const data=await send('info');presets=data.presets;
  for(const p of presets)el('provider').add(new Option(p.name,p.id));
  update();displaySaved(data.saved);
  if(data.session)await connected(data.session);
});
