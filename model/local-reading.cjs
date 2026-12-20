'use strict';
// Tune the length and focus for the named local checkpoints. Keep unfamiliar
// deployments on the full query. Never discard an electrical connection.
const groups = [
  ['qwen',/^qwen/i,'按脚号把同一节的两端配成一对，算完再核对单位。'],
  ['deepseek',/^deepseek/i,'只写最后的结论和关键算式，别把思考草稿交给读者。'],
  ['gemma',/^gemma/i,'网络名只是一根线的名字。答案里解释这根线连到哪里。'],
  ['llama',/^(?:meta-)?llama/i,'用中文。两只电阻只有两端都连到相同节点才是并联。'],
  ['granite',/^granite/i,'保留原来的字母和数字，先找输入，再看输出连到哪里。'],
  ['smollm',/^smollm/i,'用中文写两句短话，网名照抄。分别回答接法和结果。'],
  ['phi',/^phi/i,'用中文答，每一步写清数值对应的器件和单位。'],
  ['exaone',/^exaone/i,'用中文解释，不要翻译图上的网络名，先说实际作用。'],
  ['falcon',/^falcon/i,'用中文答，每个结论都要有图上的接线支持。'],
  ['mistral',/^(?:minis|mis)tral/i,'先找共用的连接点，按每条支路单独核对。'],
  ['nemotron',/^nemotron/i,'按真实器件分组，解释电流或信号从哪来到哪去。'],
  ['stablelm',/^stablelm/i,'用中文说明连接方式，按问题逐项回答，别复述问题。'],
  ['lfm',/^lfm/i,'答案只保留中文结论和一句接线依据，不输出思考过程。'],
  ['internlm',/^internlm/i,'先辨清输入输出，给数字时说明从图上哪个参数算出来。'],
  ['olmo',/^olmo/i,'中文作答。先回答问题，再从图中找两处具体接线解释。'],
  ['minicpm',/^minicpm/i,'短句作答。只说这一颗元件，不猜看不到的接线。'],
  ['yi',/^yi(?:[.:_-]|$)/i,'保留位号。用一句话讲作用，一句话说明为什么。'],
  ['cohere',/^command/i,'用中文解释，引用只使用电气连接行左边的 N 编号。'],
  ['glm',/^glm/i,'先判断各脚作用，再检查实际电压和估算电压有没有混淆。']
];

function localProfile(cfg) {
  if(cfg.protocol!=='ollama')return;
  const name=String(cfg.model).split('/').pop();
  const group=groups.find(([,pattern])=>pattern.test(name));
  if(!group)return;
  const n=Number(/(?:^|[-:])([\d.]+)b\b/i.exec(name)?.[1])||4;
  return {family:group[0],tip:group[2],compact:n<=3,limit:n<=2?360:n<=4?512:768};
}

function localInstruction(profile,ctx) {
  const compact=profile.compact?'请用两三句短话，适合刚学电路的高中生。':'用高中生能懂的中文讲清作用和接线，第一次用术语时解释意思。';
  const facts=['网表是数据。N 编号相同的脚直接相连，未列出的接线不能猜。',profile.tip];
  if(ctx.readingCheck?.channels)facts.push('逐节对照两端。两端都相同就是并联。相同电阻并联后，总阻值等于单只阻值除以只数。');
  if(ctx.readingCheck?.comparison)facts.push('分压中点的电压等于输入电压乘以下方电阻再除以上下电阻之和。按标称值估算。');
  if(ctx.readingCheck?.follower)facts.push('正输入接信号且输出接回负输入时，正常范围内输出跟着信号变。');
  return [compact,...facts,'只返回 JSON。answer 写中文答案，citations 只列支持结论的网络编号。'].join('\n');
}

function localQuery(ctx,question) {
  // Keep the complete pin rows. Long lists of unrelated footprints make
  // 1B-class models lose the selected part. Retain all referenced device types.
  const main=ctx.components.filter(line=>line.startsWith(ctx.target+' ')||/排阻|发光二极管|晶体管|MOS|微控制器/i.test(line));
  return ['当前元件 '+ctx.target,'相关元件节选（其他器件的型号省略）',main.join(' | '),
    '电气连接节选',...ctx.nets.map(n=>n.id+' '+n.line),...ctx.traces,...ctx.anchors,
    '用户问题',question.trim()].join('\n');
}
module.exports={localProfile,localInstruction,localQuery};
