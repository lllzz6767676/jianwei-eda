'use strict';

// Only direct, explicitly selected hosted deployments. Preserve CLI controls,
// other providers, custom endpoints and the component reader's normal costs.
const latest=require('./current-models.cjs');
const readers = new Map([
  ['deepseek-ai/DeepSeek-V4-Pro',3072],
  ['zai-org/GLM-5.3',4096],
  ['Pro/moonshotai/Kimi-K2.6',2048],
  ['Qwen/Qwen3.6-27B',3072]
]);
function boardBudget(cfg) {
  if(latest.current(cfg))return cfg.profile==='siliconflow'?latest.current(cfg).boardBudget:undefined;
  return cfg.boardReader && cfg.profile==='siliconflow' && cfg.protocol==='chat' &&
    cfg.base==='https://api.siliconflow.cn/v1' && !cfg.siliconFlowMode ? readers.get(cfg.model) : undefined;
}
function focus(cfg,ctx){
  const budget=ctx.scope==='board' && boardBudget(cfg);
  if(!budget)return cfg;
  // The short explanation has one job. Keep the longer allowance for
  // engineering pin tables and give it room for the final JSON in both cases.
  const limit=ctx.audience==='beginner'?budget/2:budget;
  return {...cfg,boardBudget:limit};
}
function guidance(cfg,ctx){
  if(!supportsReading(cfg)||ctx.scope!=='board')return '';
  const n=ctx.nets.map(r=>r.line).join('\n'), info=ctx.components.join('\n');
  const advice={
    deepseek:'逐项核对提问中要求列出的脚号。信号从输出脚流向输入脚，切勿把同一个接口上的所有信号都当输入。勿编造保护用途。',
    zhipu:'核查必要工作条件。滤波只会减弱某些成分，避免“只剩、全部、一定”等过度承诺。给出简短完整的句子。',
    moonshot:'先按每个输入接口的实际脚号逐一与芯片脚配对。每次跨器件都要从原表检查两端，换网后不可照搬前一脚。不要猜测常通或使能。',
    qwen:'对照原表逐段核对去向。保留终点的通道标记。确认电源有没有真正经过某器件。接到地的电容不是串联供电路径。只写图上能确认的型号和后级。'
  };
  const profile=latest.current(cfg)?.provider;
  const selected=profile||['deepseek','zhipu','moonshot','qwen'][ids.indexOf(cfg.model)];
  const hints=[advice[selected],
    '问题里的每项要求优先。只答问题所需的支路。型号中 X 等占位符原样保留，不补成某个具体型号。原理图不能证明实物状态、软件设置或负载行为。'];
  if(/DRV8833/i.test(info)&&/\(NFAULT\)/i.test(n))hints.push('DRV8833 的 nFAULT 是向外报告故障的输出。如果只问控制线就聚焦控制输入，另从供电入口沿功率器件追到驱动器供电脚。');
  if(/\(OUT[LR]\)/i.test(n)&&/PCM510/i.test(info))hints.push('双声道数字音频共用数据线，声道选择信号区分左右。串联电阻与对地电容共同减弱高频成分，电路只追到线路输出。');
  if(/WIPER/i.test(n))hints.push('保留终点通道标记。滑动端电压到数字读数之间，要讲清谁把电压变为数字。跳线两边的脚绝不能交换。');
  hints.push(ctx.audience==='engineer'?
    '用“接口.脚号 → 芯片.脚号”逐对写全要求的通道，不用范围压缩对应关系。串联元件只写位号，要求时才列其脚号。最后给一项板上可操作的检查，避免延伸猜测。':
    '先讲它有什么用，再说输入如何经过哪些元件、结果怎么变化。位号紧挨中文名称。保留有意义的通道标记，省略引脚串和电路术语。给读者讲原理，无需写调试清单。');
  if(profile){
    hints.push('沿信号线读图时，同一网络上的器件已经直接相连。接到电源或地的电阻通常在旁边提供稳定电平，不能写成信号从这只电阻中穿过。不要靠电源网名认定开关管能够变压。');
    if(ctx.audience==='beginner')hints.push('保留图上从 0 开始编号的通道原名。每个术语都紧跟一句它能做什么。讲脉冲时说明持续时间怎样表示目标位置，具体角度由舵机规格决定。不要估计未给出的角度。');
  }
  if(ctx.audience==='beginner'){
    hints.push('这次给高中生。用三到五句，每句只讲一件事。直接从问题里的动作开始，按时间或电流经过的顺序讲到结果，尽量控制在 100 个汉字。正文省略 N 编号、网名表、规格、调试细节及未提问的支路。保留定位用的关键位号和目标通道。引用另列齐全。');
    // Choose once per deployment. Keep the voice consistent across all
    // projects. No lookup by board name, question or reference designator.
    const extended=selected==='zhipu'||selected==='moonshot';
    if(/\b(?:SCL|SCK)\b/.test(n)&&/\bSDA\b/.test(n))hints.push(extended?
      '在常规 I²C 读数中，发起读取的主控提供时钟，数据线来回传问题和读数。只说明两根线各自的作用，不把时钟说成从被询问的设备发出。不要臆测供电方向、软件状态。只问通信时不展开电阻和跳线。':
      '说明两根通信线时，用“控制器问、芯片答，数据线传内容，时钟线给节拍”。不要臆测谁给谁供电或软件已经完成哪些设置。只问通信时不展开电阻和跳线。');
    if(/\bINT[12]\b/.test(n))hints.push('把中断解释为“发生指定事件时用电信号提醒”。分清报告事件与读出具体数值，讲到加速度时可说速度大小或方向变化得有多快。');
    if(/\bPWM\d*\b/.test(n))hints.push('脉冲是短时间变高再变低的电信号。解释控制舵机时，说清每次维持高电压的时间长短有什么用。别漏掉经过的元件。');
    if(/WIPER/i.test(n))hints.push(extended?
      '旋钮中间脚在电阻上的位置改变时，它分到的电压也改变。用原图上的通道名定位终点并说清要查哪处连接。电位器阻值里的 k 是千欧，不表示功率。未问参数时省去数值。':
      '说明电压为什么会变。讲清哪段实物连接会影响结果，避免用抽头、数字码等新词。');
    if(extended&&/\bPWM\d*\b/.test(n)&&/MOSFET-P/i.test(info))hints.push('开关管在电源通路中负责通断，不能从电源线的名字推出它能升压、降压或稳压。不要臆测开关状态。不同位号的外接电容不能当成管内器件。只用一句交代电源，正文不列脚表或旁支。');
    if(profile&&/\bPWM\d*\b/.test(n))hints.push('题目问舵机怎样受控时，请照下面的次序写四句通俗的话。第一句先说原理，电压每次升高后保持多久，表示要转到什么位置。第二句写图上哪个接口把指令送给哪颗芯片。第三句写指定通道的信号经什么送到哪里。若还问供电，最后一句另写动力电流经过哪些元件。每一步都要保留器件位号，用“芯片＋位号”“电阻＋位号”帮助读者找图。不要列引脚号、规格和英文缩写。');
    if(profile&&/\bINT[12]\b/.test(n)&&/\bSDA\b/.test(n))hints.push('把三件事分别说清。数据线传问题和读数。时钟线只给节拍，告诉双方何时读每一位。事件线负责提醒。');
    if(profile&&/\bSDA\b/i.test(n)&&/^ADR\b/im.test(n)&&/^ADR\s.*JUMPER/im.test(info))
      hints.push('地址跳线供控制器选择通信地址，不能据此推断传感器的量程或检测结果。只问读数和提醒时，省略所有跳线、片选和上拉细节。讲明读数怎样传回，什么情况下才会提醒，软件设置不能从接线推断。');
    if(profile&&/WIPER/i.test(n)&&/\bAIN\d+/i.test(n))
      hints.push('输入有好几路。读者需要在图上找到旋钮接到哪一路，正文必须写出滑动端经过的跳线位号和目标输入的原始通道名与数字。跳线断开只说明这条路径断开。');
    if(profile&&/\bPWM\d*\b/.test(n))
      hints.push('若题目涉及舵机，回答前再检查正文里能不能找到“信号每次维持高电压的时间长短表示舵机要转到哪里”这个意思。只说信号有高低变化还不能说明它怎样指挥舵机。');
    if(/PCM510/i.test(info))hints.push('只讲数字怎样变成电压和电阻的作用。把滤波说成减弱快速抖动的干扰。');
  }
  if(ctx.audience==='engineer'&&/PCM510[012X]A/i.test(info)&&/\(XSMT\)/i.test(n))
    hints.push('按 PCM510xA 的 XSMT 定义，拉低进入软静音，拉高解除软静音。现场核对只建议测何处，不推测当前状态。量供电电压需通电，通断检查要断电。');
  return '\n'+hints.join('\n');
}
const ids=[...readers.keys()];
function supportsReading(cfg){return !!latest.current(cfg)||!!boardBudget(cfg);}
module.exports={boardBudget,focus,guidance,ids,supportsReading};
