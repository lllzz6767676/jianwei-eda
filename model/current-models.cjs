'use strict';
// Verified 2026-12-20. Official endpoints and SiliconFlow have separate model IDs and credentials.
const gateway=require('./siliconflow.json');
const models=require('./cloud-models.json');
function targetFor(provider,model){
  if(provider==='siliconflow')return model===undefined?gateway[0]:gateway.find(m=>m.id===model);
  const m=models.find(x=>x.provider===provider);
  return m?.officialId?{...m,id:m.officialId,source:m.officialSource}:m;
}
function qwenBase(workspace){
  const id=String(workspace||'').trim().toLowerCase();
  if(!id)return 'https://dashscope.aliyuncs.com/compatible-mode/v1';
  if(!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(id)||/^(?:sk|pk)-/.test(id))
    throw Error('请填写百炼工作空间 ID，不要填写网址或密钥。');
  return 'https://'+id+'.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
}
function qwenWorkspace(url){
  if(url===qwenBase())return '';
  const m=/^https:\/\/([a-z0-9-]+)\.cn-beijing\.maas\.aliyuncs\.com\/compatible-mode\/v1$/.exec(url);
  if(!m||qwenBase(m[1])!==url)throw Error('请核对百炼北京工作空间地址。');
  return m[1];
}
function current(cfg){
  return cfg?.currentOnly && cfg.protocol==='chat' ? targetFor(cfg.profile,cfg.model):undefined;
}
const excluded=id=>/(?:^|\/)(?:xingchen(?:-?agi)?|xing\d+|meituan-longcat|longcat)(?:\/|[-.\d]|$)/i.test(id);
function assertSelected(cfg){
  const row=current(cfg);
  if(cfg.currentOnly&&cfg.profile==='siliconflow'&&!row)throw Error('硅基流动只使用本轮选定的四款对话模型，请刷新列表后选择。');
  if(row&&cfg.model!==row.id)throw Error('此连接只使用 '+row.name+'。请重新选择对应平台。');
  if(cfg.currentOnly&&excluded(cfg.model))throw Error('此型号已停用，请重新选择模型。');
}
function checkReply(cfg,reported){
  const row=current(cfg);
  if(!row)return;
  if(reported===row.id)return;
  if(cfg.profile==='deepseek'&&/^deepseek-v4\.1-flash(?:-1214)?$/i.test(reported))return;
  throw Error('返回的模型与 '+row.name+' 不一致或未注明型号，本次回答不采用。');
}
function controls(cfg){
  if(!current(cfg))return;
  const concise=cfg.audience==='beginner';
  if(cfg.profile==='qwen')return {enable_thinking:!concise,max_tokens:concise?2048:8192,
    ...(concise?{response_format:{type:'json_object'}}:{})};
  if(cfg.profile==='zhipu')return {thinking:{type:'enabled'},max_tokens:8192};
  if(cfg.profile==='moonshot')return {reasoning_effort:concise?'low':'high',max_tokens:8192};
}
module.exports={models,gateway,targetFor,current,qwenBase,qwenWorkspace,assertSelected,checkReply,controls,excluded};
