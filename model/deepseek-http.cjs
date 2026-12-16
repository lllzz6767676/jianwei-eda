'use strict';
// Provider-specific controls must never leak to a reseller or local server.
function official(cfg){
  return cfg.protocol==='chat' && /^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(cfg.base);
}
function controls(cfg){
  const thinking=cfg.deepSeekMode==='deep';
  return {
    thinking:{type:thinking?'enabled':'disabled'},
    max_tokens:thinking?8192:cfg.boardAnalysis?2048:1536,
    response_format:{type:'json_object'}
  };
}

// Keep real data (even manual extracts) ahead of the variable question. Move
// the unique challenge to the tail, still different on every verification.
function prompt(circuit,question,appendix,branch,requestId,feedback){
  const ask='\n用户问题\n'+question.trim();
  const challenge='支路核对编号 '+requestId;
  const split=branch.startsWith(challenge+'\n');
  const ordered=circuit.endsWith(ask);
  return [
    (ordered?circuit.slice(0,-ask.length):circuit)+appendix,
    split?branch.slice(challenge.length+1):branch,
    ordered?ask.slice(1):'',
    feedback?'请独立复核后重新给出完整 JSON。上次回答需要核对的问题：'+feedback:'',
    split?challenge:''
  ].filter(Boolean).join('\n');
}

module.exports={official,controls,prompt};
