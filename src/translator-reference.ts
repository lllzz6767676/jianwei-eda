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

/** Work only with visible, unambiguous endpoints. A resistor to a supply is not a signal route. */
function outputContacts(ctx: AnalysisContext) {
  const nets = ctx.nets.map(n => {
    const split = n.line.indexOf(' = ');
    const name = n.line.slice(0,split).replace(/ \[[^\]]*\]$/,'');
    const pins = n.line.slice(split + 3).split(' …')[0].split(/, (?![^(]*\))/);
    return { name, pins, pads:pins.map(p => p.split('(')[0]), complete:!n.line.includes(' …') };
  });
  const supply = (n:typeof nets[number]) => /(?:^|[_+\-])(?:GND|AGND|DGND|VSS|VCC\w*|VDD\w*|VBAT|VBUS|VSYS|\d+(?:V\d+|(?:\.\d+)?V))(?:$|_)/i.test(n.name);
  const socket = (pin:string) => /^(?:J|CN|P)\d+\w*\.[\w-]+$/i.test(pin);
  const results = new Map<string,string>();
  for (const n of nets) {
    if (!n.complete || supply(n)) continue;
    const output = n.pins.find(p => p.startsWith(ctx.target + '.') && /\(B[1-4]Y\)$/i.test(p));
    if (!output) continue;
    const contacts = new Set(n.pads.filter(socket));
    for (const pad of n.pads.filter(p => /^R\d+[A-Z]?\.[12]$/i.test(p))) {
      const otherPad = pad.slice(0,-1) + (pad.endsWith('1') ? '2' : '1');
      const other = nets.find(m => m !== n && m.pads.includes(otherPad));
      if (other?.complete && !supply(other)) for (const pin of other.pads.filter(socket)) contacts.add(pin);
    }
    if (contacts.size === 1) results.set(output.match(/\((B[1-4]Y)\)$/i)![1].toUpperCase(), [...contacts][0]);
  }
  return results;
}

export function translatorProtocol(ctx: AnalysisContext) {
  const part = selectedTranslator(ctx);
  if (!part) return '';
  const ports = part.kind === 'fixed-a-to-b' ? [...outputContacts(ctx).keys()].sort() : [];
  return '当前所选型号的原厂资料（引脚定义独立于本图接线）：' + part.family + '。' + part.text + ' ' + part.pdf + '#page=' + part.page +
    '\n另外返回 deviceCheck 对象。kind 取 fixed-a-to-b、i2c-bidirectional 或 other；oeActive 取 high 或 low。' +
    (ports.length ? 'contacts 对象内逐一填写 ' + ports.join('、') + ' 在当前网表上直接或经一颗串联电阻到达的接口脚，值用“位号.脚号”。不同通道可能到同一接口脚，不能根据网名补出端点。' : '') +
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
  if (roleError) warnings.push(part.family + ' 的原厂手册将它列为数字逻辑电平转换器。请按两侧实际供电复核芯片用途和电平。');
  if (clauses.some(s => !/并非|不是|不能说|关闭|关断|禁止|禁用|失能|复位期间|上电期间|高阻/.test(s) && enable.test(s)) ||
      disable.test(answer.replace(/\s/g,''))) warnings.push(part.family + ' 的 OE 极性与原厂手册不符。' + part.text);
  return warnings;
}

export function translatorCheckIssues(ctx: AnalysisContext, value: unknown) {
  const part = selectedTranslator(ctx);
  if (!part) return [];
  const check = record(value);
  const issues:string[] = [];
  if (check.kind !== part.kind || check.oeActive !== part.active)
    issues.push('请按 ' + part.family + ' 原厂手册复核 deviceCheck 的器件用途和 OE 有效电平。');
  if (part.kind === 'fixed-a-to-b') {
    const contacts = record(check.contacts);
    for (const [port, pad] of outputContacts(ctx)) {
      if (contacts[port] !== pad) issues.push('请从 ' + ctx.target + ' 的 ' + port + ' 沿本次网表逐脚复核 contacts 里的接口脚。');
    }
  }
  return issues;
}
