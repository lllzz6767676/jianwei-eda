import type { AnalysisContext } from './analysis';
import { record } from './circuit';
import { wiringConflicts } from './wiring-review';

export interface CardSummary {
  capability?:string;
  beginner: string;
  engineer: string;
  pins: {pin:string; net:string}[];
}

// A raw net name can be used only when there is exactly one complete,
// unscoped match. Reserved N numbers are always request-local identifiers.
export function netReference(value:unknown,ctx:AnalysisContext):string|undefined {
  if (typeof value!=='string'||!value||value.length>=90) return;
  if (/^N\d{1,4}$/.test(value)) return ctx.nets.find(n=>n.id===value)?.id;
  if (ctx.truncated || /^N\d| = |[\[\]\r\n]/.test(value)) return;
  const hits=ctx.nets.filter(n=>n.line.startsWith(value+' = ')||n.line.startsWith(value+' ['));
  if (hits.length===1 && hits[0].line.startsWith(value+' = ')) return hits[0].id;
}

export function canonicalPins(raw:unknown,ctx:AnalysisContext) {
  const summary=record(raw);
  if (!Array.isArray(summary.pins)||summary.pins.length>8) return raw;
  return {...summary,pins:summary.pins.map(item=>{
    const row=record(item);
    return {...row,net:netReference(row.net,ctx)??row.net};
  })};
}

export const cardSummaryInstruction = '另外提供 cardSummary，专门解释当前所选器件。beginner 用两三句日常中文，先写作用，再讲信号或电流从哪里来、往哪里去。第一次提到专业词时用普通话解释含义。不打比方，不堆网名。涉及整机、固件或用户操作的后果，只讲当前证据能支持的部分。数字脚号的功能以匹配型号和封装的手册引脚表为准。engineer 用两三句说明同一作用，原样写出支撑判断的网名和 位号.脚号。pins 列出对应的 {"pin":"脚号","net":"N编号"}，至少两条不同的实际网络（只有一条时列一条），都加入 citations。功能无法从数据判定时省略 cardSummary。装配建议须说明成立条件。';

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
export function groundedCardSummary(raw: unknown, ctx: AnalysisContext, citations: string[], allowNamedPins = true): CardSummary | undefined {
  if (ctx.scope !== 'component' || ctx.branchEvidence || ctx.shunt || ctx.packageSummary || !Array.isArray(citations) ||
    citations.some(id => !ctx.nets.some(row => id === row.id))) return;
  const summary = record(raw);
  const concise = (v:unknown, max:number): v is string => typeof v === 'string' && v.trim().length >= 12 &&
    v.length <= max && !/[<>\r\n]|直接(?:删除|短接|去掉)|放心(?:删|省)|随意(?:移除|短接)|无条件(?:删除|省)/.test(v);
  if (!concise(summary.beginner,180) || !concise(summary.engineer,340) || !Array.isArray(summary.pins) ||
    summary.pins.length < 1 || summary.pins.length > 8) return;
  const cited = new Set(citations);
  const prefix = ctx.target + '.';
  const direct = new Map<string,{name:string; pins:Map<string,string>}>();
  for (const n of ctx.nets) {
    const split = n.line.indexOf(' = ');
    if (split < 0) continue;
    const pins = new Map<string,string>();
    for (const endpoint of n.line.slice(split + 3).split(', ')) {
      if (!endpoint.startsWith(prefix)) continue;
      const exact = endpoint.slice(prefix.length);
      const pad = exact.split(/[\s(]/,1)[0];
      if (!pad) continue;
      pins.set(pad,pad);
      // Accept 8(VDD) only if the supplied endpoint on THIS net is literally
      // U1.8(VDD). Never strip arbitrary labels such as 8(GND) or infer a pad.
      if (allowNamedPins) {
        pins.set(prefix+pad,pad);
        if (exact.startsWith(pad+'(') && exact.endsWith(')')) {
          pins.set(exact,pad);
          pins.set(prefix+exact,pad);
        }
      }
    }
    if (pins.size) direct.set(n.id,{name:n.line.slice(0,split).replace(/ \[[^\]]*\]$/,''),pins});
  }
  const pins:CardSummary['pins'] = [];
  const grounded = new Set<string>();
  for (const value of summary.pins) {
    const {net,pin} = record(value);
    if (typeof net !== 'string' || typeof pin !== 'string') return;
    const key = direct.has(net) ? net : allowNamedPins && [...direct].find(([id,row])=>
      net===id+' ('+row.name+')' || net===id+'('+row.name+')')?.[0];
    if (!key || !cited.has(key)) return;
    const row = direct.get(key);
    const pad = row?.pins.get(pin);
    if (!row?.name || !pad || !mentions(summary.engineer,row.name) || !mentions(summary.engineer,prefix + pad)) return;
    grounded.add(key);
    pins.push({pin:pad,net:key});
  }
  if (!grounded.size || grounded.size < Math.min(2,direct.size)) return;
  if (wiringConflicts(ctx,summary.beginner+'。'+summary.engineer).length) return;
  const capability=summary.capability;
  return {beginner:summary.beginner.trim(),engineer:summary.engineer.trim(),pins,
    ...(typeof capability==='string' && capability.length<=30 && summary.beginner.includes(capability) &&
      summary.engineer.includes(capability) ? {capability} : {})};
}
