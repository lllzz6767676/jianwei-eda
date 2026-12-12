import type { AnalysisContext } from './analysis';
import { record } from './circuit';
import { wiringConflicts } from './wiring-review';

export interface CardSummary {
  beginner: string;
  engineer: string;
  pins: {pin:string; net:string}[];
}

export const cardSummaryInstruction = '另外提供 cardSummary，专门解释当前所选器件。beginner 用两三句日常中文，直接讲什么信号或电流经过它、留空会失去哪条通路。不打比方，不堆网名。涉及整机、固件或用户操作的后果，只讲当前证据能支持的部分。数字脚号的功能以匹配型号和封装的手册引脚表为准。engineer 用两三句说明同一作用，原样写出支撑判断的网名和 位号.脚号。pins 列出对应的 {"pin":"脚号","net":"N编号"}，至少两条不同的实际网络（只有一条时列一条），都加入 citations。功能无法从数据判定时省略 cardSummary。装配建议须说明成立条件。';

function mentions(text: string, id: string) {
  let at = 0;
  while ((at = text.indexOf(id,at)) >= 0) {
    const before = text[at-1] ?? '', after = text[at + id.length] ?? '';
    if (!/[\w]/.test(before) && !/[\w]/.test(after)) return true;
    at += id.length;
  }
  return false;
}

/** A summary can replace a limited local explanation only if its cited pins belong to the selected part on this exact netlist. */
export function groundedCardSummary(raw: unknown, ctx: AnalysisContext, citations: string[]): CardSummary | undefined {
  if (ctx.scope !== 'component' || ctx.branchEvidence || ctx.shunt || ctx.packageSummary || !Array.isArray(citations) ||
    citations.some(id => !ctx.nets.some(row => id === row.id))) return;
  const summary = record(raw);
  const concise = (v:unknown, max:number): v is string => typeof v === 'string' && v.trim().length >= 12 &&
    v.length <= max && !/[<>\r\n]|直接(?:删除|短接|去掉)|放心(?:删|省)|随意(?:移除|短接)|无条件(?:删除|省)/.test(v);
  if (!concise(summary.beginner,180) || !concise(summary.engineer,340) || !Array.isArray(summary.pins) ||
    summary.pins.length < 1 || summary.pins.length > 8) return;
  const cited = new Set(citations);
  const prefix = ctx.target + '.';
  const direct = new Map<string,{name:string; pins:Set<string>}>();
  for (const n of ctx.nets) {
    const split = n.line.indexOf(' = ');
    if (split < 0) continue;
    const pins = n.line.slice(split + 3).split(', ').filter(v => v.startsWith(prefix))
      .map(v => v.slice(prefix.length).split(/[\s(]/,1)[0]);
    if (pins.length) direct.set(n.id,{name:n.line.slice(0,split).replace(/ \[[^\]]*\]$/,''),pins:new Set(pins)});
  }
  const pins:CardSummary['pins'] = [];
  const grounded = new Set<string>();
  for (const value of summary.pins) {
    const {net,pin} = record(value);
    if (typeof net !== 'string' || typeof pin !== 'string' || !cited.has(net)) return;
    const row = direct.get(net);
    if (!row || !row.pins.has(pin) || !row.name || !mentions(summary.engineer,row.name) || !mentions(summary.engineer,prefix + pin)) return;
    grounded.add(net);
    pins.push({pin,net});
  }
  if (!grounded.size || grounded.size < Math.min(2,direct.size)) return;
  if (wiringConflicts(ctx,summary.beginner+'。'+summary.engineer).length) return;
  return {beginner:summary.beginner.trim(),engineer:summary.engineer.trim(),pins};
}
