import type { AnalysisContext } from './analysis';
import { record } from './circuit';

const txuPdf = 'https://www.ti.com/lit/ds/symlink/txu0104.pdf';
const tcaPdf = 'https://www.ti.com/lit/ds/symlink/tca9406.pdf';
export const trustedTranslatorPdfs = [txuPdf, tcaPdf];

/** The two TXU variants share a PDF but have opposite enable polarities. Match an entire part number. */
export function translatorReference(model: string) {
  const name = model.trim().toUpperCase();
  if (/^TXUN?0104(?:(?:RUT|BQA|PW)(?:R|T)(?:G4)?(?:\.A)?)?$/.test(name)) {
    const active = name.startsWith('TXUN') ? 'low' : 'high';
    return { family:name.startsWith('TXUN') ? 'TXUN0104' : 'TXU0104', pdf:txuPdf, page:1,
      kind:'fixed-a-to-b', active, section:'TI · 器件说明及引脚表',
      text:'四路固定方向的数字逻辑电平转换器。A1 至 A4 分别送到对应的 B1Y 至 B4Y。两侧正常供电时，' +
        (active === 'high' ? 'OE 为高时传送，为低时输出高阻。' : 'OE 为低时传送，为高时输出高阻。') } as const;
  }
  if (/^TCA9406(?:(?:DCU|DCT|DQE|YZP)(?:R|T)(?:\.A)?)?$/.test(name)) {
    return { family:'TCA9406', pdf:tcaPdf, page:20, kind:'i2c-bidirectional', active:'high',
      section:'TI · 8.4 Device Functional Modes', text:'两路双向 I²C 电平转换，SDA_A 与 SDA_B 相连通，SCL_A 与 SCL_B 相连通。两侧正常供电时，OE 高电平允许传送，低电平使端口高阻。' } as const;
  }
}

export function selectedTranslator(ctx: AnalysisContext) {
  if (ctx.scope !== 'component') return;
  if (ctx.partModel !== undefined) return translatorReference(ctx.partModel);
  // Previously exported excerpts may only have the selected component row.
  const prefix = ctx.target + ' ';
  const row = ctx.components.find(line => line.startsWith(prefix));
  return row && translatorReference(row.slice(prefix.length).split(/\s+/,1)[0]) || undefined;
}

function observedNets(ctx: AnalysisContext) {
  return ctx.nets.filter(n=>n.line.includes(' = ')).map(n => {
    const split = n.line.indexOf(' = ');
    const name = n.line.slice(0,split).replace(/ \[[^\]]*\]$/,'');
    const pins = n.line.slice(split + 3).split(' …')[0].split(/, (?![^(]*\))/);
    return { id:n.id, name, pins, pads:pins.map(p => p.split('(')[0]), complete:!n.line.includes(' …') };
  });
}
type ObservedNet = ReturnType<typeof observedNets>[number];
const supply = (n:ObservedNet) => /(?:^|[_+\-])(?:GND|AGND|DGND|VSS|VCC\w*|VDD\w*|VBAT|VBUS|VSYS|\d+(?:V\d+|(?:\.\d+)?V))(?:$|_)/i.test(n.name);
const onPart = (n:ObservedNet, target:string, pin:RegExp) => n.pins.some(p=>p.startsWith(target + '.') && pin.test(p));

function resistorNeighbors(start: ObservedNet, nets: ObservedNet[]) {
  return start.pads.filter(pad=>/^R\d+[A-Z]?\.[12]$/i.test(pad)).flatMap(pad=>{
    const otherPad = pad.slice(0,-1) + (pad.endsWith('1') ? '2' : '1');
    const other = nets.find(n=>n !== start && n.pads.includes(otherPad));
    return other ? [{ref:pad.split('.')[0],other}] : [];
  });
}

/** Work only with visible, unambiguous endpoints. A resistor to a supply is not a signal route. */
function outputContacts(ctx: AnalysisContext) {
  const nets = observedNets(ctx);
  const socket = (pin:string) => /^(?:J|CN|P)\d+\w*\.[\w-]+$/i.test(pin);
  const results = new Map<string,string>();
  for (const n of nets) {
    if (!n.complete || supply(n)) continue;
    const output = n.pins.find(p => p.startsWith(ctx.target + '.') && /\(B[1-4]Y\)$/i.test(p));
    if (!output) continue;
    const contacts = new Set(n.pads.filter(socket));
    for (const {other} of resistorNeighbors(n,nets))
      if (other.complete && !supply(other)) for (const pin of other.pads.filter(socket)) contacts.add(pin);
    if (contacts.size === 1) results.set(output.match(/\((B[1-4]Y)\)$/i)![1].toUpperCase(), [...contacts][0]);
  }
  return results;
}

/** One pin can carry only one voltage at a time, regardless of the signal names or firmware. */
export function sharedOutputFinding(ctx: AnalysisContext) {
  if (selectedTranslator(ctx)?.kind !== 'fixed-a-to-b') return;
  const byPad = new Map<string,string[]>();
  for (const [port,pad] of outputContacts(ctx)) {
    const ports = byPad.get(pad) ?? [];
    ports.push(port);
    byPad.set(pad,ports);
  }
  const groups = [...byPad].filter(([,ports])=>ports.length > 1);
  if (!groups.length) return;
  return groups.map(([pad,ports])=>ctx.target + ' 的 ' + ports.sort().join('、') + ' 都接到接口脚 ' + pad + '。').join('') +
    '图示支路都装上并使能时，同一个接口脚在同一时刻只有一个电压，不能分别传送两路独立信号。两个输出电平不同时还可能互相驱动。';
}

function i2cSides(ctx: AnalysisContext) {
  if (selectedTranslator(ctx)?.kind !== 'i2c-bidirectional') return [];
  const nets = observedNets(ctx);
  return ['A','B'].flatMap(side=>{
    const port = (name:string) => nets.find(n=>onPart(n,ctx.target,new RegExp('\\('+name+'_?'+side+'\\)$','i')));
    const clock = port('SCL'), data = port('SDA');
    return clock && data ? [{side,clock,data}] : [];
  });
}

export function i2cBusFinding(ctx: AnalysisContext) {
  const sides = i2cSides(ctx);
  if (!sides.length) return;
  const joined = sides.find(s=>s.clock.id === s.data.id);
  if (joined) return joined.side + ' 侧时钟脚与数据脚已经同接 ' + joined.clock.name + '，无法分别传送时钟和数据。请核对原图。';
  const pairs = sides.map(({side,clock,data})=>{
    const fixed = (n:ObservedNet)=>n.pads.filter(p=>!p.startsWith(ctx.target + '.') && /^U\d+\w*\./i.test(p)).map(p=>p.split('.')[0]);
    const peers = [...new Set(fixed(clock).filter(ref=>fixed(data).includes(ref)))];
    return side+' 侧的时钟是 '+clock.name+'（'+clock.id+'），数据是 '+data.name+'（'+data.id+'）。' +
      (peers.length ? '留空后，'+peers.join('、')+' 在这两根线上的原有接线仍保留。' : '');
  });
  return pairs.join('') + '只留空 '+ctx.target+' 会断开它提供的跨侧通信。需要这段通信就保留它。放弃这项功能后，还要检查两侧的上拉和其他设备能否正常工作。时钟和数据必须保持分开，无需跨接焊盘，也不要把信号线直接接到电源或地。';
}

function i2cBridgeIssues(ctx: AnalysisContext, answer: string) {
  const sides=i2cSides(ctx);
  if (!sides.length) return [];
  const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const tokens=(list:string[])=>'(?<![A-Za-z0-9_])(?:'+[...new Set(list)].sort((a,b)=>b.length-a.length).map(escape).join('|')+')(?![A-Za-z0-9_])';
  const identifiers = (type:'clock'|'data') => {
    const generic = type === 'clock' ? ['SCL','时钟线','时钟'] : ['SDA','数据线','数据'];
    const aliases = sides.flatMap(s=>[s[type].id,s[type].name,(type==='clock'?'SCL':'SDA')+'_'+s.side]);
    return tokens([...aliases,...generic]);
  };
  const clock=identifiers('clock'), data=identifiers('data');
  const join='(?:[（(][^()（）]{0,32}[）)])?(?:这?两?(?:条|根)?(?:网络|线|焊盘|脚)?)?(?:短接|跨接|桥接|直接连|连)?(?:和|与|到|至|跟|及|、|/|↔|→|&|同)';
  const pair=new RegExp(clock+join+data+'|'+data+join+clock,'i');
  const nets=observedNets(ctx);
  const rails=tokens([...nets.filter(n=>supply(n)||onPart(n,ctx.target,/\((?:VCC[AB]|GND)\)$/i)).flatMap(n=>[n.id,n.name]),'地','地线','电源','3.3V','3.0V','1.8V','VCC','GND']);
  const signal='(?:'+clock+'|'+data+')';
  const signalToRail=new RegExp(signal+join+rails+'|'+rails+join+signal,'i');
  // Lists such as N7↔N3、N8↔N4 describe two separate signal paths.
  const pathMark='(?:↔|→|<->|[-–—~～])';
  const sameSignalPairs=new RegExp(clock+pathMark+clock+'|'+data+pathMark+data,'gi');
  const warnings=new Set<string>();
  for (const clause of answer.split(/[，,。；;！？!?\n]/)) {
    const s=clause.replace(/[\s*`]/g,'').replace(sameSignalPairs,'□');
    if (!/(?:短接|跨接|桥接|短路|连在一起|连起来|连到一起|并在一起|直接(?:接至|接到|接地))/.test(s)) continue;
    if (/严禁|禁止|不应|不能|不可|不要|不需要|不是把|并非将|不(?:必|用|可)|无需|无须|切勿|避免|勿将|别把|切忌|不短接/.test(s)) continue;
    if (/(?:如果|假设|若).*?(?:短接|跨接)|(?:短接|跨接).*?(?:会导致|将导致|会造成|会让|是错误|是危险|后果|风险|就会)/.test(s) && !/必须|建议|应当/.test(s)) continue;
    if (signalToRail.test(s)) warnings.add('回答建议把 I²C 信号直接接至电源或地，会把线固定在一个电平。留空转换器无需这样跨接；请沿现有上拉电阻复核。');
    const separate=/分别|逐路|各自/.test(s) && /两侧|[AB]侧/.test(s) && !/互相|彼此|相互|同一根|N\d+/.test(s);
    if (!separate && pair.test(s)) warnings.add('回答建议跨接两种不同的 I²C 信号。SCL 是时钟，SDA 是数据，必须保持分开。请按同侧其余端点重新核对省装后果。');
  }
  const hasPullup=(n:ObservedNet)=>resistorNeighbors(n,nets).some(r=>onPart(r.other,ctx.target,/\(VCC[AB]\)$/i));
  if (sides.some(side=>hasPullup(side.clock)&&hasPullup(side.data)) &&
      /(?:两侧|外部|全部|所有)的?上拉电阻(?:会|都|均|全部)?(?:失效|消失|被移除)/.test(answer))
    warnings.add('网表里时钟和数据各有外部电阻接到供电。留空芯片只移除芯片内部的上拉，板上的独立电阻仍在。');
  return [...warnings];
}

function enableWiring(ctx: AnalysisContext) {
  const nets = observedNets(ctx);
  const oe = nets.find(n=>onPart(n,ctx.target,/\(OE\)$/i));
  if (!oe) return;
  const rail = (n:ObservedNet) => onPart(n,ctx.target,/\(GND\)$/i) || /^(?:[ADP]?GND|VSS|0V|地)$/i.test(n.name) ? 'ground' :
    onPart(n,ctx.target,/\(VCC[AB]\)$/i) ? 'supply' : undefined;
  const connection = rail(oe) ?? 'separate-net';
  const pulls = resistorNeighbors(oe,nets).flatMap(({ref,other})=>rail(other) ? [{ref,to:rail(other)!}] : []);
  const biases = new Set(pulls.map(p=>p.to));
  return {oe,connection,bias:biases.size === 1 ? [...biases][0] : undefined};
}

export function translatorProtocol(ctx: AnalysisContext) {
  const part = selectedTranslator(ctx);
  if (!part) return '';
  const ports = part.kind === 'fixed-a-to-b' ? [...outputContacts(ctx).keys()].sort() : [];
  const wiring = enableWiring(ctx);
  const i2c = i2cSides(ctx);
  const power = observedNets(ctx).flatMap(n=>n.pins.filter(p=>p.startsWith(ctx.target + '.') && /\(VCC[AB]\)$/.test(p))
    .map(p=>p + ' 接 ' + n.name + '（' + n.id + '）'));
  return '当前所选型号的原厂资料（引脚定义独立于本图接线）：' + part.family + '。' + part.text + ' ' + part.pdf + '#page=' + part.page +
    '\n另外返回 deviceCheck 对象。kind 取 fixed-a-to-b、i2c-bidirectional 或 other；oeActive 取 high 或 low。' +
    (ports.length ? 'contacts 对象内逐一填写 ' + ports.join('、') + ' 在当前网表上直接或经一颗串联电阻到达的接口脚，值用“位号.脚号”。不同通道可能到同一接口脚，不能根据网名补出端点。' : '') +
    (wiring ? '在 deviceCheck 中同时填写 oeNet（OE 的 N编号）和 oeConnection（与本芯片电源脚同网填 supply，与地同网填 ground，其余填 separate-net）。' +
      (wiring.bias ? 'oeBias 填写从 OE 经一颗电阻可到的地或本芯片电源，取 ground 或 supply。' : '') : '') +
    (sharedOutputFinding(ctx) ? '对 contacts 的接口脚逐项比较。在 deviceCheck.samePadIndependent 填写同一接口脚能否在同一时刻传送两路独立电平（布尔值）。在正文回答这一点；涉及分时复用或选装时，给出图中支持该说法的器件或控制信号。' : '') +
    (i2c.length ? '在 deviceCheck.clockDataBridge 填布尔值：单独留空所选器件后，为维持本侧其他设备通信，是否应该把 I²C 时钟和数据两条线相互短接？分别沿 SCL 和 SDA 查找同侧余下的设备，区别同一信号跨电压域和把不同信号接到一起。' : '') +
    (power.length ? '本图的供电脚为 ' + power.join('，') + '。信号脚的逻辑电压范围与引脚直接接电源是两回事。' : '') +
    '把“怎样才使能”与“图上是否始终使能”分开。独立控制网可能随时间改变，电阻只能提供默认偏置。同网的信号从导线直达芯片脚；并接到地或电源的电阻是支路。若整颗留空，芯片内部的上下拉和输出级也同时移除。' +
    '上述字段要和正文一致。上拉、下拉与信号通路分开描述；留空后只说明失去的通路，跨接的后果另述。';
}

export function translatorTextIssues(ctx: AnalysisContext, answer: string) {
  const part = selectedTranslator(ctx);
  if (!part) return [];
  const clauses = answer.split(/[，,。；;！!？?\n]/).map(s => s.replace(/\s/g,''));
  const wrong = part.active === 'high' ? '低' : '高';
  const right = part.active === 'high' ? '高' : '低';
  const enable = new RegExp('(?:OE|使能脚|使能端)(?:引脚|脚)?(?:必须|需|需要|应|要求)?(?:驱动|拉|置|保持|设置|设)?(?:在|到|为|成|至|=|＝)?' + wrong + '(?:电平)?(?:才(?:能|会)|时|为)?(?:有效|启用|使能|导通|传送)|(?:OE|使能端)(?:引脚|脚)?(?:必须|需|需要|应)(?:拉|置|保持|设)?(?:在|到|为|成|至)?' + wrong + '电平','i');
  const disable = new RegExp('(?:OE|使能脚|使能端)(?:引脚|脚)?(?:=|＝|为|置|拉|保持)?' + right + '(?:电平)?(?:时|则|后)?(?:[，,])?(?:各|全部|所有)?(?:输出|端口|芯片|器件)?(?:为|是|进入|呈|转为|被置为|处于)?(?:高阻|关闭|禁用)','i');
  const roleError = clauses.some(s => /(?:是|属于|用作|转(?:换|成|为)|所需的|输出)(?:一[种颗个])?(?:四|4)?(?:通道|路)?(?:的)?RS[-–]?232(?:电平|收发|驱动|接口)?/i.test(s) &&
    !/并非|并不|不是|不能|不可|不应|非RS|而非/i.test(s));
  const warnings:string[] = [];
  warnings.push(...i2cBridgeIssues(ctx,answer));
  if (roleError) warnings.push(part.family + ' 的原厂手册将它列为数字逻辑电平转换器。请按两侧实际供电复核芯片用途和电平。');
  if (clauses.some(s => !/并非|不是|不能说|关闭|关断|禁止|禁用|失能|复位期间|上电期间|高阻/.test(s) && enable.test(s)) ||
      disable.test(answer.replace(/\s/g,''))) warnings.push(part.family + ' 的 OE 极性与原厂手册不符。' + part.text);
  const wiring = enableWiring(ctx);
  if (wiring?.connection === 'separate-net') {
    const assertsFixed = /(?:直(?:接|连)|硬(?:接|连)|固(?:定|接)|接(?:至|到|在)?|始终(?:为|保持)|恒为|一直为)(?:逻辑)?(?:高|低)电平(?:网络)?/;
    if (clauses.some(s => (s.includes('OE') || s.includes(wiring.oe.name)) && assertsFixed.test(s) &&
        !/若|如果|当|假设|上拉|下拉|条件|只有|需要|必须|尚未|不能|并非|不是|未(?:接|能)|才能|时/.test(s)))
      warnings.push(ctx.target + ' 的 OE 与芯片电源和地均不同网。请区分原厂要求的有效电平、外部偏置与固件实际输出。');
    if (wiring.oe.pins.some(p=>!p.startsWith(ctx.target + '.') && /\((?:GPIO\d+|P[A-Z]\d+|MTMS|[AB]\d?Y|OUT)\)$/i.test(p)) &&
        clauses.some(s=>/(?:当前|现在|目前|实际)(?:接法|配置|状态|电路|图上)?(?:下|中)?[^，。]{0,12}(?:处于|已|始终)(?:开启|关闭|使能|禁用|关断)/.test(s) &&
          !/尚未驱动|默认|如果|未使能时|取决于/.test(s)))
      warnings.push(wiring.oe.name + ' 除偏置电阻外还接到控制引脚。实际是否已使能需知道控制端当时的电压。');
  }
  const nets = observedNets(ctx);
  for (const side of ['A','B']) {
    const pinName = '(VCC' + side + ')';
    const rail = nets.find(n=>n.pins.some(p=>p.startsWith(ctx.target + '.') && p.endsWith(pinName)));
    if (!rail) continue;
    const direct = new Set(rail.pads.filter(p=>p.startsWith(ctx.target + '.')).map(p=>p.slice(ctx.target.length+1)));
    const claim = new RegExp(side + '侧[（(](?:引脚|脚|管脚)([\\d、,，和及与 ]+)[）)](?:直接)?接(?:到|至)?[^。；，,]{0,12}电源','gi');
    if ([...answer.replace(/\s/g,'').matchAll(claim)].some(m=>m[1].match(/\d+/g)?.some(pin=>!direct.has(pin))))
      warnings.push(ctx.target + ' 的 ' + pinName + ' 接 ' + rail.name + '。请分别核对供电脚号与信号脚号。');
  }
  if (answer.split(/[。；;！？\n]/).some(s=>/(?:若|只把|如果)?(?:留空|不装|不焊|移除)/.test(s) &&
      ['由于','依靠','通过','仍有','仍由','仍靠'].some(word=>s.replace(/\s/g,'').includes(word + ctx.target + '内部')) &&
      /内部.{0,6}(?:[上下]拉|驱动)/.test(s) && !/随之消失|一并消失|也消失|也移除|不再|失去内部/.test(s)))
    warnings.push('整颗 ' + ctx.target + ' 留空时，其内部上下拉及输出级也会移除。请沿仍装在板上的器件核对剩余电平。');
  for (const n of nets.filter(n=>onPart(n,ctx.target,/\((?:A[1-4]|S(?:DA|CL)_[AB])\)$/i))) {
    for (const {ref,other} of resistorNeighbors(n,nets).filter(r=>supply(r.other))) {
      const inSeries = new RegExp('(?:经(?:过)?|通过|→)' + ref + '(?![A-Za-z0-9])(?:[（(][^（）()]{1,15}[）)])?(?:(?:上拉|下拉)(?:至|到)?|[→后])?(?:进入|到达|送到|到|至|→)?' +
        ctx.target.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '\\.','i');
      if (clauses.some(s=>inSeries.test(s)))
        warnings.push(ref + ' 的另一端在 ' + other.name + ' 上。请把输入信号的直接接线与该电阻的偏置支路分开描述。');
    }
  }
  if (sharedOutputFinding(ctx) && /复用|分时|共享模式/.test(answer) &&
      !/(?:不能|无法|不可能|不能够|不具备|没有|失去|未形成|不再).{0,18}(?:独立|分别|同时)|(?:不能|无法)各自|(?:不可|不支持)同时/.test(answer))
    warnings.push('接口脚号相同。请明确两条通道能否同时传送独立信号，并说明原图能证实哪些复用条件。');
  return warnings;
}

export function translatorCheckIssues(ctx: AnalysisContext, value: unknown) {
  const part = selectedTranslator(ctx);
  if (!part) return [];
  const check = record(value);
  const issues:string[] = [];
  if (check.kind !== part.kind || check.oeActive !== part.active)
    issues.push('请按 ' + part.family + ' 原厂手册复核 deviceCheck 的器件用途和 OE 有效电平。');
  if (i2cSides(ctx).length && check.clockDataBridge !== false)
    issues.push('请核对 clockDataBridge，两种不同的 I²C 信号不应互相短接。');
  const wiring = enableWiring(ctx);
  if (wiring && (check.oeNet !== wiring.oe.id || check.oeConnection !== wiring.connection ||
      (wiring.bias && check.oeBias !== wiring.bias)))
    issues.push('请沿 OE 所在网络核对 oeNet、oeConnection 和偏置电阻另一端。网表中的控制网络只证明连接关系。');
  if (part.kind === 'fixed-a-to-b') {
    const contacts = record(check.contacts);
    for (const [port, pad] of outputContacts(ctx)) {
      if (contacts[port] !== pad) issues.push('请从 ' + ctx.target + ' 的 ' + port + ' 沿本次网表逐脚复核 contacts 里的接口脚。');
    }
    if (sharedOutputFinding(ctx) && check.samePadIndependent !== false)
      issues.push('请核对 samePadIndependent。同一接口脚在给定时刻只能有一个电压。');
  }
  return issues;
}
