'use strict';
// Pick from the resolved model ID, not the initial gateway selection.
// No deployment-specific API flags here. Each protocol keeps its own envelope.
const families = [
  ['deepseek', /^deepseek(?:[-.:]|$)/i,
    '先沿同一根线找两端，再按每一节电阻的脚号查另一根线。计算前把每条支路的首尾对齐。算出总电阻后，检查大小是否合理。'],
  ['qwen', /^qwen(?:[-.:0-9]|$)/i,
    '分清正输入和负输入，看输出接回哪个输入。别把接回负输入直接叫作反相放大。先算电压比例，再代入数值。'],
  ['glm', /^glm(?:[-.:0-9]|$)/i,
    '回答控制在三句话左右。省略分析过程，保留关键接线和必要的计算。把理想估算和板上实际状态分开。'],
  ['kimi', /^(?:kimi|moonshot)(?:[-.:0-9]|$)/i,
    '一次只答当前问题。先检查数值和单位，再把结果写进一句完整的话。不要把改稿、备选结论或自问自答放进 JSON。'],
  ['xing', /^xing(?:[-.:0-9]|$)/i,
    '每节电阻按两个实际脚号查，通道字母不能当成脚号。先查分压电阻两端接的是哪两根线，再算中间电压。'],
  ['longcat', /^longcat(?:[-.:0-9]|$)/i,
    '先用芯片的 TX 和 RX 脚名判断发送和接收。网络名里的 TX 或 RX 不能代替芯片脚名。最后把数字代回原式核对。'],
  ['openai', /^(?:gpt|chatgpt|o\d)(?:[-.:0-9]|$)/i,
    '计量单位跟在数字后。把能从图上直接看出的接线与需要计算的部分分开说明。'],
  ['anthropic', /^claude(?:[-.:0-9]|$)/i,
    '直接输出约定的 JSON，省略开头、结语和代码框。用图上的两个端点解释结论。'],
  ['gemini', /^gemini(?:[-.:0-9]|$)/i,
    '用简短中文解释每根关键连线的作用。保留 +、− 和引脚编号，引用不要写成链接。'],
  ['doubao', /^doubao(?:[-.:0-9]|$)/i,
    '用一个电压升高或降低的例子解释信号变化，不使用比喻替代接线事实。'],
  ['hunyuan', /^hunyuan(?:[-.:0-9]|$)/i,
    '只解释本页能看到的电路。没有标注的芯片功能、固件状态和参数都要说明不确定。'],
  ['mistral', /^(?:mistral|ministral|mixtral)(?:[-.:0-9]|$)/i,
    '用中文按信号经过的顺序讲解，脚名和网名保留原文。'],
  ['xai', /^grok(?:[-.:0-9]|$)/i,
    '先查供电和回流路径，电源线和信号线分开讲。只给必要的接线依据。'],
  ['cohere', /^command(?:[-.:0-9]|$)/i,
    '用简体中文回答，citations 只写本题网表已有的 N 编号。'],
  ['nvidia', /^nemotron(?:[-.:0-9]|$)/i,
    '逐个核对输出接到哪个输入，最后只写作用和图上可复核的依据。']
];

function familyOf(cfg) {
  const id=String(cfg.model||'').split('/').pop();
  return families.find(([,pattern])=>pattern.test(id))?.[0] ||
    ({deepseek:'deepseek',qwen:'qwen',moonshot:'kimi',zhipu:'glm','openai-chat':'openai'})[cfg.profile] ||
    families.find(([name])=>name===cfg.profile)?.[0] || 'general';
}

function readingStyle(cfg,ctx) {
  if(ctx.scope==='net'&&/^逐脚追读 · [\w.-]+ · (?:原理图|PCB 焊盘)跨件判读$/.test(ctx.target))
    return '\n按等效支路的端点连接判断变化。固定电压源所供电流由所见等效电阻决定，测点电压由节点电流守恒决定，二者方向需分别判定。answer 仅三个字段，以 | 分隔。';
  if(ctx.scope==='net'&&/^逐脚追读 · [\w.-]+ · (?:原理图|PCB 焊盘)跨件复算$/.test(ctx.target))
    return '\n局部电路数值题。先标定固定端并合并闭合的理想导线，分别对改动前后各节点列流入流出守恒，比较各电阻支路电流。脚号、位号和网名仅是数据。只返回指定 JSON，answer 使用【X|…】格式，不附文字。';
  if(ctx.scope==='net'&&/^逐脚追读 · [\w.-]+ · (?:原理图|PCB 焊盘)支路复核$/.test(ctx.target))
    return '\n这是局部支路的结构化验算。分别画出改前和改后的导通关系，排除未装配和未接到指定参考地的元件，按题设量纲换算。只输出要求的 JSON。answer 严格使用题目给定的【B|…】格式，citations 仅列相关的网络编号。不要解释或输出计算过程。';
  const family=familyOf(cfg);
  if(ctx.scope==='net'&&ctx.target?.startsWith('单脚预演 · ')){
    const tips={
      deepseek:'先确认两条支路是否跨同一电源和网络，再按倒数相加。只输出最终结论。',
      qwen:'把原网、新网分开写。不要把原网失去的上拉当作仍在新网之外的第三条支路。',
      glm:'用三句中文依次说明原网、新网、实测条件，保留移动脚号和阻值单位。',
      kimi:'只回答这次移动，逐一核对器件脚号、单位和并联条件，不输出草稿。',
      anthropic:'将引用放入 citations 数组。正文不加 XML 标签和 Markdown 代码围栏。',
      gemini:'仅引用实际的 N 编号，不要输出链接、思考过程或第二份答案。',
      openai:'只在 answer 中解释，不调用工具。严格保留位号和单位。',
      cohere:'保留 N1、N2 原始编号，引用不要变成网页来源。',
      doubao:'按改接前后的端点推断，不能给未知电压或负载虚构数值。',
      hunyuan:'区分焊盘现状和内存预演，保留所有导通条件。',
      mistral:'用中文保留两个原始网名和元件编号，不翻译信号标签。',
      xai:'不要混淆上拉和供电，判断缺失路径时说明其他通路可能存在。',
      nvidia:'按接线逐个核实，无法判断的芯片方向标为待查。'
    };
    return '\n单脚改接任务。N1、N2 是移动前后的不同网络。区分原有支路与新增支路，路径箭头仅表示接线。'+
      (tips[family]||'先列网络变化，再列一个需要验证的条件。')+
      '只输出一个 JSON，字段为 answer 和 citations，不加题外文字。';
  }
  const tip=families.find(([name])=>name===family)?.[2] || '用引脚和连线核对每个结论。资料不够时只说已经知道的部分。';
  const packs=ctx.anchors.some(row=>row.startsWith('同一物理排阻 '));
  const dual=ctx.readingCheck?.comparison||ctx.readingCheck?.follower;
  const boardTips={
    deepseek:'先按接口位号筛选信号，同类信号可能来自别的接口。只写被问的主通路和对应器件。',
    qwen:'写出中间每个器件的位号与功能。按核心器件脚名选信号线，通道号从零开始时直接保留标签，不转换成第几路。',
    glm:'用三四句短话把题目要求答全。勿假设现场开关状态，勿补充断开后还剩哪些端点。',
    kimi:'只给最终结果，省略草稿。保留题目要求的准确位号。区别接通与使能，两路信号并在一起时勿把电压相加。',
    xing:'查跳线的两端才能得到来源和通道，严格核对通道下标。核对开关脚只写建议量哪里，不猜状态。入门题尽量不用脚号。',
    longcat:'按同一行查芯片与接插件的对应脚，不重复分配一个脚。跨过器件后要换网名。只答所问，不列旁路电容和假设断线的后果。'
  };
  const rules=[ctx.scope==='board'?(boardTips[family]||tip):family==='longcat'&&dual?'分别看两路输入和输出。无需列出电阻焊盘。避免把一根线上的两个焊盘当成一只电阻。':family==='xing'&&dual?'先认清已知的参考端和未知的供电端，只算问题要求的那一个电压。':tip];
  if(ctx.scope==='board'){
    const labels=ctx.nets.map(n=>n.line).join('\n'),info=ctx.components.join('\n');
    rules.push('只回答题目要求的通路。沿每个中间器件核对两端，不能跳过。保留关键位号和目标通道名，不写与问题无关的功能。接口的某一脚与整个接口要分开讲。不要把引用编号 N 加数字当成带美元符的电气网名。');
    if(/_?IN\d\)|NFAULT\)/.test(labels)&&/motor driver|电机驱动/i.test(info))
      rules.push('区分驱动器的控制输入、状态输出、给电机的输出和真正提供电流的电源。排针可能还引出了电源和地。电源路径只追到驱动器，不展开旁路电容。不要根据栅极接地推断一定导通，电流大小取决于电源与负载。');
    if(/DRV8833/i.test(info)&&/NSLEEP\)/i.test(labels))rules.push('读低有效引脚时先看被激活的功能。例如 nSLEEP 中的 n 指低有效，拉低激活的是休眠。核查时写“现场测休眠脚电平”即可。');
    if(/OUT[LR]\)/.test(labels))
      rules.push('区分数字音频的时钟、声道选择与数据脚。输出串接电阻且下游电容接地时，两者能一起减弱快速变化的干扰。不能确定负载类型或音量。供电从稳压器的输出查到芯片，区分模拟、数字和芯片自身的输出。');
    if(/WIPER\)/.test(labels))
      rules.push('WIPER 是旋钮的滑动端。沿它的线核对途经的跳线位号和最终通道。NC_TRACE 表示设计用铜线默认接通，要确认实物是否被割断，不需要假设额外焊锡。断开一条支路时，仍保留同一行的其他所有接口。SCL 给出节拍，SDA 传递数据。');
    if(ctx.audience==='engineer')rules.push('严格聚焦题目。用位号和实际脚号写短路径，不讨论未问的支路和并联元件。现场检查只说建议测哪里、测什么。测控制脚时不预言结果。');
    else rules.push('三到四个短句，每句尽量不超过 35 个字。用常用词讲清发生了什么。不要写英文脚名、芯片内部缩写、具体脚号、插座类型或未提问的工作条件。');
    if(family==='xing')rules.push('每项只举一条连接作为依据。不要主动讨论耳机、电流、故障、转向或未被问的排针。');
    if(ctx.audience!=='engineer')rules.push('讲清题目指定的因果，保留途中器件的位号以便在图上找到它。');
    rules.push('citations 必须覆盖题目各段，包括跨过电阻、开关、磁珠、跳线前后的两个编号，以及接口、供电和输入输出线。');
  }
  if(dual){
    if(require('./board-focus.cjs').supportsReading(cfg)){
      if(ctx.components.some(line=>line.startsWith(ctx.target+' ')&&/\bLMV?358/i.test(line)))
        rules.push('器件身份和电路用途要分开。LMV358 与 LM358 是双运算放大器。同一颗芯片的两路可以有不同接法。不要把其中一路的用法当成整颗芯片的类别。');
      rules.push('面向第一次学电路的读者，分成 A 路和 B 路两段。按图说明 A 路比较之后控制哪个开关、为什么等压时是这个数。B 路用电压怎样跟着输入变来解释。无需列引用行号和专业缩写。');
    }
    rules.push('每路运放都有自己的正输入、负输入和输出，必须按该路脚号分别检查。负输入是一个脚的名称，信号是否反相取决于接法。正输入接信号且输出直接接回负输入时，在线性范围内输出跟随输入。');
    if(family!=='xing')rules.push('先按两只电阻各自的两端找分压中点。忽略输入电流时，中间电压=输入电压×下方电阻÷上下电阻之和。+3V3 这样的电源名可以用作标称估算，要注明是假设。');
  }
  if(packs) rules.push('排阻里每行是一只独立电阻。两只电阻若一端同接一根线，另一端也同接另一根线，就是并联。相同阻值并联时，用单只阻值除以并联只数。脚号连续不代表两脚配成一对。');
  if(packs)rules.push('题目只问等效电阻时无需估算工作电流。算灯的电流还要知道灯两端的压降。');
  if(family==='xing' && dual) rules.push('分别找出题目要算的电源电压和中点电压。先写中点应等于哪个参考值，再用参考值除以分压比例，最后把结果代回原式。不要推测比较器此时的输出电压。');
  if(family==='longcat' && dual) rules.push('同一网络上的两个脚只是接在一起，不能把它们写成同一只电阻的两端。描述分压只写上下电阻的阻值和两端网名，无需枚举焊盘。');
  if(family==='qwen' && ctx.readingCheck?.channels) rules.push('只比较题目指定的电阻彼此如何连接。把两端网络分别列出来，先判别首尾是否都相同。不要把灯与整组电阻的关系套到两节电阻之间。');
  if(family==='longcat' && dual) rules.push('说明每路的作用时，分别指出输出实际接到哪个器件。');
  if((packs||ctx.scope==='board')&&ctx.nets.some(n=>/\b(?:TXD?|RXD?)\d?\b/i.test(n.line))) rules.push('串口看发送脚 TX 到接收脚 RX 的实际路径。若跨电阻，写清同一节的两个脚。');
  if(ctx.audience==='engineer'&&ctx.scope==='net'&&ctx.target?.startsWith('逐脚追读 · ')){
    rules.push('只解释所点引脚的用途、路径、成立条件和验证方法。保留相关位号、脚号和数值单位，控制在 280 字内。省略摘录未覆盖的供电信息，不能由局部节选推断全图缺脚、缺线。');
  }else if(ctx.audience==='engineer'){
    rules.push('给工程师快速查图。首句点明用途和核心位号，再分行写供电、信号从哪里到哪里、一个具体待查项。保留题目涉及的位号、脚号、网名和数值单位。只写图中能定位的内容，控制在 280 字以内。');
  }else{
    rules.push('让第一次学电路的高中生读懂。先用一句日常中文直接回答用途，再用短句讲一个输入怎样影响输出。术语第一次出现要紧跟通俗解释。少用英文缩写、脚号和括号，不抄接线表。引用的 N 编号只放在 citations。尽量在 150 字内，题目要求的计算和单位不可漏。');
    if(ctx.audience==='both')rules.push('最后另起一行给工程师列出关键位号、网名和需要进一步确认的条件。');
  }
  rules.push('只在明确提问时谈省装。回答与图纸有关的事实时，citations 列出相关的所有网络编号。');
  if(family==='longcat')rules.push('只输出合法 JSON。answer 用一段完整的中文字符串，引用编号只在 citations 数组中逐个写成双引号括起的字符串。禁止 Markdown 和注释。');
  return '\n'+rules.join('\n')+require('./board-focus.cjs').guidance(cfg,ctx);
}
// Transpose the wire table by device only. A pin is printed with its actual
// wire ID, never a guessed direction, expected voltage or reference answer.
function deviceRows(family,ctx,detailed=false){
  const parts=new Map();
  for(const n of ctx.nets){
    const [wire,pads]=n.line.split(' = ');
    if(!pads)continue;
    for(const pin of pads.split(', ')){
      const m=/^([a-z_$-]+\d+)\.([\w$+-]+)(?:\(([^,]{1,46})\))?(?: ….*)?$/i.exec(pin);
      if(!m)continue;
      if(!parts.has(m[1]))parts.set(m[1],[]);
      parts.get(m[1]).push({num:m[2],label:m[3],wire,id:n.id});
    }
  }
  const rows=[...parts.entries()].filter(([,pins])=>pins.length>2)
    .sort(([a,x],[b,y])=>y.length-x.length||a.localeCompare(b));
  const table=[];
  for(const [ref,pins] of rows){
    const named=pins.some(p=>p.label&&p.label!==p.num);
    if(!named&&!/^(?:JP?|CN|P)\d+$/i.test(ref))continue;
    const byPin=pins.slice().sort((a,b)=>a.num.localeCompare(b.num,'en',{numeric:true}));
    const cells=byPin.map(({num,label,wire,id})=>{
      const pin=ref+'.'+num+(label&&num!==label?'('+label+')':'');
      if(family==='glm')return num+(label?' '+label:'')+'='+id;
      if(family==='qwen'||family==='xing')return pin+' 接 '+wire+' ['+id+']';
      if(family==='longcat')return id+' '+wire+' ↔ '+pin;
      return pin+' ↔ '+wire+' ['+id+']';
    });
    const row=ref+'　'+cells.join('，');
    if(row.length>860||table.join('\n').length+row.length>2000)continue;
    table.push(row);
  }
  const end=p=>p.wire+' ['+p.id+']';
  const ground=p=>/^(?:[ADP]?GND|VSS)$/i.test(p.wire);
  const power=p=>/^(?:VCC|VDD|VIN|[AD]VDD|[+]?\d+(?:\.\d+)?V\d*)$/i.test(p.wire);
  for(const [ref,pins] of parts){
    if(pins.length!==2||pins[0].id===pins[1].id)continue;
    const info=ctx.components.find(s=>s.startsWith(ref+' '))||'';
    if(!/^(?:R|C|FB|L|F)\d+$/i.test(ref)&&!/JUMPER|跳线/i.test(info))continue;
    const [a,b]=pins;
    if(/^C/.test(ref)&&pins.some(ground)&&pins.some(power))continue;
    const style=/NC_TRACE/i.test(info)?'默认铜线，实物待查':/JUMPER|跳线/i.test(info)?'通断待查':'';
    const other=p=>ctx.nets.find(n=>n.id===p.id)?.line.split(' = ')[1]?.split(', ').filter(pin=>!pin.startsWith(ref+'.')).slice(0,6).join('、');
    const row=detailed?end(a)+' 接 '+ref+'.'+a.num+' / '+ref+'.'+b.num+' 接 '+end(b)+' '+style:end(a)+' ─ '+ref+' ('+a.num+' / '+b.num+')'+style+' ─ '+end(b);
    if(table.join('\n').length+row.length>3200)break;
    table.push(row);
    if(style&&table.join('\n').length<2800){
      const both=other(a)+' ['+a.id+'] ─ '+(detailed?ref+'.'+a.num+' / '+ref+'.'+b.num:ref)+' ─ ['+b.id+'] '+other(b);
      if(both.length<270)table.push(both);
    }
  }
  return table.length?'\n按器件查引脚（只列部分器件，仍以电气连接表为准）\n'+table.join('\n'):'';
}

// Present the same physical pad observations in the order each reader needs.
// This is a projection of the question's own rows. It adds no solved values.
function organizeWiring(cfg,ctx,circuit) {
  const family=familyOf(cfg);
  const channels=ctx.readingCheck?.channels;
  const at=circuit.lastIndexOf('\n用户问题\n');
  if(at<0)return circuit;
  if(ctx.scope==='board'&&(cfg.profile==='siliconflow'||require('./board-focus.cjs').supportsReading(cfg))&&ctx.nets.length<=60)
    return circuit.slice(0,at)+deviceRows(family,ctx,!!require('./board-focus.cjs').supportsReading(cfg))+circuit.slice(at);
  if(ctx.readingCheck?.comparison||ctx.readingCheck?.follower){
    const rows=ctx.nets.flatMap(n=>n.line.split(' = ')[1]?.split(', ').map(p=>[p.split('(')[0],n.id+' '+n.line.split(' = ')[0]])||[]);
    const pin=n=>rows.find(r=>r[0]===ctx.target+'.'+n)?.[1];
    if([1,2,3,5,6,7].every(pin)){
      const ordered=(pads)=>pads.map((n,i)=>['正输入','负输入','输出'][i]+' '+ctx.target+'.'+n+' 接 '+pin(n)).join('，');
      const map='\n按当前芯片的脚号分组\nA 路 '+ordered([3,2,1])+'\nB 路 '+ordered([5,6,7]);
      const a=ctx.readingCheck?.comparison?.arms;
      if(!a)return circuit.slice(0,at)+map+circuit.slice(at);
      const terminal=id=>id+' '+ctx.nets.find(n=>n.id===id).line.split(' = ')[0];
      const resistors=ohms=>ohms.map(v=>v+' 欧').join(' 串接 ');
      const mid=pin(3);
      const table=[
        '沿分压电阻的实际两端查线（仅列连接和标称参数）',
        '上段 '+terminal(a.top)+' ─ '+resistors(a.upper)+' ─ '+mid,
        '下段 '+mid+' ─ '+resistors(a.lower)+' ─ '+terminal(a.bottom),
        '参考端 '+pin(2)+'，标称 '+a.reference+' 伏。忽略中点取电。',
        '若问两输入等压时的电源电压，按 V电源 = V参考 × (R上 + R下) ÷ R下 倒推，核对电源电压必须高于参考值。'
      ];
      const contact=label=>ctx.nets.find(n=>n.line.split(' = ')[1]?.split(', ').some(p=>p.startsWith(a.gate+'.')&&p.endsWith('('+label+')')));
      const s=contact('S'),d=contact('D');
      if(s&&d&&s!==d)table.push(a.gate+' 的开关通道仅在 S 脚 '+terminal(s.id)+' 和 D 脚 '+terminal(d.id)+' 之间。单独区分检测电压的分压线和实际开关通道。');
      table.push(a.gate+' 是 P 沟道场效应管，栅极相对源极足够低才导通。只问比较器用途时说清控制哪个电源开关即可，不要推断当时开关是否接通。');
      if(family==='xing'){
        const load=ctx.nets.find(n=>n.id===pin(1).split(' ')[0])?.line;
        table.push('问等压时，已知量是中点 '+mid+' 与 '+pin(2)+' 相等，即 '+a.reference+' 伏。唯一未知量是上端 '+terminal(a.top)+'。只写一条等式，从未知量的名字开始，禁止另设其他工况或另算中点。');
        table.push('A 路输出连接 '+load+'。用一小句讲 A 路比较两个电压并控制电源开关 '+a.gate+'，无需讨论高低电平。B 路用简单中文说清输出怎样随输入变。');
      }
      if(require('./board-focus.cjs').supportsReading(cfg)&&ctx.components.some(line=>line.startsWith(ctx.target+' ')&&/\bLMV?358/i.test(line))){
        table.push('复核 '+ctx.target+' 的双运放接法。回答直接以“A 路”开头，先写比较的作用和受控开关位号，再写等压条件与计算。S、D 只表示开关两端，不能据此确定谁给谁供电。不要断言临界点的输出状态。');
        if(family==='kimi'||family==='deepseek')table.push('分别讲两路，不需要介绍整颗芯片，更不要把芯片种类写成比较器。只讲控制开关的用途，不给电流画方向。');
        if(family==='qwen'||family==='glm')table.push('用一句日常中文说明两个相等的电阻为什么把电压平分。按理想条件估算，避免“始终、完全、必定”。');
      }
      if(ctx.readingCheck.follower)table.push('B 路的信号源是正输入 '+pin(5)+'。输出网 '+pin(7)+' 只是接回负输入。用“输入变化时输出如何变化”的一句话回答，明确跟随的信号源和是否反相。不要说输出跟随自身。');
      if(family==='longcat')table.push('上下两行各对应一段，分别连接到中点。只用两端网名描述，不复述中间的脚号。');
      return circuit.slice(0,at)+map+'\n'+table.join('\n')+circuit.slice(at);
    }
  }
  if(!channels)return circuit;
  const {pack,sections}=channels;
  const terminal=(s,i)=>{
    const row=ctx.nets.find(n=>n.id===s.nets[i]);
    const serial=row.line.split(' = ')[1].split(', ').filter(t=>/[(/](?:TXD?|RXD?)\d*(?=[)/])/i.test(t));
    return [s.nets[i],row.line.split(' = ')[0],...serial].join(' ');
  };
  const pairs=sections.map(s=>{
    const pin=i=>pack+'.'+s.pins[i];
    if(family==='qwen')return s.name+' 节 | 第一端 '+pin(0)+' 接 '+s.nets[0]+' | 第二端 '+pin(1)+' 接 '+s.nets[1];
    if(family==='xing')return [s.name+' 节',pin(0)+' 接 '+terminal(s,0),pin(1)+' 接 '+terminal(s,1)].join(' | ');
    if(family==='kimi')return s.name+' '+pin(0)+' 与 '+pin(1)+'，两端依次接 '+s.nets.join('、');
    if(family==='glm')return s.name+' '+s.nets[0]+' — '+pin(0)+' / '+pin(1)+' — '+s.nets[1];
    return s.name+'  '+terminal(s,0)+' → '+pin(0)+' [电阻] '+pin(1)+' → '+terminal(s,1);
  });
  if(['deepseek','longcat','qwen'].includes(family)){
    const entries=new Map();
    for(const s of sections)s.nets.forEach((n,i)=>{
      if(!entries.has(n))entries.set(n,[]);
      entries.get(n).push(pack+'.'+s.pins[i]);
    });
    for(const [n,pins] of entries)if(pins.length>1)pairs.push(n+' 上的脚 '+pins.join('、'));
  }
  const table='\n逐节核对 '+pack+'（箭头只表示连接）\n'+pairs.join('\n');
  if(table.length>1800)return circuit;
  return circuit.slice(0,at)+table+circuit.slice(at);
}
module.exports={familyOf,readingStyle,organizeWiring};
