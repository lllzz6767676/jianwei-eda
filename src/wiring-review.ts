import type { AnalysisContext } from './analysis';

type Row = { id: string; name: string };

// Do not treat a list of existing pin and net names as evidence that the model
// paired them correctly. Only check explicit direct connections in this excerpt.
export function wiringConflicts(ctx: AnalysisContext, text: string): string[] {
  if (!text || !ctx.nets.length) return [];
  const pins = new Map<string,Row|null>(), names = new Map<string,Set<string>>();
  const upper = (s:string) => s.toUpperCase();
  const addName = (name:string, id:string) => {
    const ids = names.get(upper(name)) ?? new Set();
    names.set(upper(name),ids.add(id));
  };
  const addPin = (key:string, row:Row) => {
    const id=upper(key);
    pins.set(id,pins.has(id) && pins.get(id)?.id !== row.id ? null : row);
  };
  for (const {id,line} of ctx.nets) {
    const split = line.indexOf(' = ');
    if (split < 1) continue;
    const name = line.slice(0,split).replace(/ \[[^\]]*\]$/,'');
    addName(name,id);
    addName(id,id);
    for (const token of line.slice(split+3).split(', ')) {
      const match = /^([\w$-]+)\.([\w$-]+)(?:\(([A-Za-z][\w-]*)\))?/.exec(token);
      if (!match) continue;
      addPin(match[1]+'.'+match[2],{id,name});
      if (match[3]) addPin(match[1]+'.'+match[3],{id,name});
    }
  }
  const warnings = new Set<string>();
  const netLike = /^(?:GND|AGND|DGND|VSS|VCC|VDD|VBUS|[+-]?\d+(?:\.\d+)?V\d*|P[A-Z]\d+|GPIO\d+|IO\d+|N\$\d+)$/i;
  const hypothetical = /(?:如果|假设|假如|若|例如把|将来|原先|原来|改线前|此前|不要|并非|并不是|不能说|不是说|误以为|不再是|错误地认为|假定|是否|设想)[^，,；;。]{0,32}$/;
  const statement = /(?:^|[^\w$.-])([a-z_$][\w$-]{0,40}\.[\w$-]{1,24})\s*(?:[（(][^()（）,，。；;\n]{1,36}[）)]\s*)?(?:脚|引脚)?\s*(?:直接|实际|仍然|仍|已)?\s*(连接|接|连|直连|接入|→|->)(?:到|至|在|着|上|于)?\s*(?:网络|电源网|电源|地线)?\s*([+\-]?[\w$][\w$+./-]{0,74}|地)(?:\s*[（(\[]([+\-]?[\w$][\w$+./-]{0,74})[）)\]])?/gi;
  let normalized=text.replace(/[*｀\x60]/g,'');
  // Translate polarity into pin references only for a selected, identified LED.
  const target=upper(ctx.target);
  if (ctx.scope==='component' && /^\w+$/.test(target) && pins.get(target+'.A') && pins.get(target+'.K') &&
      ctx.components.some(line=>line.startsWith(ctx.target+' ') && /(?:\bLED\b|发光二极管)/i.test(line))) {
    const pole=new RegExp('(?:^|[^a-zA-Z0-9_.])('+target+')\\s*(?:的)?\\s*(正极|负极|阳极|阴极|[AK]端)','gi');
    normalized=normalized.replace(pole,(_,ref,name)=>' '+ref+(/正极|阳极|A/i.test(name)?'.A':'.K'));
  }
  for (const clause of normalized.split(/[。！？;；\n]/)) {
    for (const match of clause.matchAll(statement)) {
      const [,key,verb,other,alias] = match;
      const actual = pins.get(upper(key));
      if (!actual || hypothetical.test(clause.slice(0,match.index)) || /^(?:的话|时|后再|是否)/.test(clause.slice(match.index!+match[0].length))) continue;
      const check = (label:string, secondary=false) => {
        const name=label.replace(/\.$/,'');
        const peer=pins.get(upper(name));
        const ids = names.get(upper(name));
        if (peer && !secondary) {
          // A path arrow can traverse the inside of a component.
          if (/→|->/.test(verb) || peer.id===actual.id) return;
        } else if (name==='地' || /^(?:GND|VSS|AGND|DGND)$/i.test(name) && !ids) {
          if (/^(?:GND|VSS|AGND|DGND|PGND|0V|地)$/i.test(actual.name)) return;
        } else if (ids ? ids.has(actual.id) : !netLike.test(name)) return;
        warnings.add(key+' 实际接 '+actual.name+'（'+actual.id+'），请复核回答里的 '+name+'。');
      };
      check(other);
      if (alias && (/^N\d+$/i.test(other) || /^N\d+$/i.test(alias))) check(alias,true);
      if (/^N\d+$/i.test(other)) {
        const extra=/^\s*的\s*([+\-]?[\w$][\w$+./-]{0,74})/.exec(clause.slice(match.index!+match[0].length));
        if (extra) check(extra[1],true);
      }
      if (warnings.size >= 4) return [...warnings];
    }
  }
  if (ctx.packageSummary) packageConflicts(ctx,text,warnings);
  const pads = new Set(ctx.components.filter(c=>/^\S+ TP_SP$/i.test(c)).map(c=>upper(c.split(' ')[0])));
  if (pads.size) {
    for (const clause of text.split(/[。；;！？\n]/)) {
      const hit = /(?:可(?:以)?|能)(?:省装|省焊|少装|少焊|不装|不焊)[^。；;]{0,36}?\b(TP_\w+)\b/i.exec(clause);
      if (hit && pads.has(upper(hit[1])) && !/不能|不可|无需购买|不是需购买|并非|不是物料|裸铜/.test(clause))
        warnings.add(hit[1]+' 标为测试位置。请先核对 PCB 焊盘和物料表，不能直接计为省下的采购件。');
    }
  }
  return [...warnings].slice(0,4);
}

function packageConflicts(ctx:AnalysisContext,text:string,warnings:Set<string>) {
  const lines=ctx.anchors.map(line=>/^同一物理排阻 ([A-Za-z]\w*) 的 ([A-Z]) 通道：.+? → (\S+) \[N\d+\]；.+? → (\S+) \[N\d+\]$/.exec(line)).filter(m=>!!m);
  if (!lines.length) return;
  const ref=lines[0][1];
  const parts=text.replace(/\s/g,'').split(/[。！？；;\n]/);
  const skip=/(?:不可|不能|不应|无法|不可以|不要|不建议|不允许|不宜|不可能|并非|不能将|避免|不得|并不|不能说|禁止|不是|若|如果|假设|错误|无需省)/;
  const channel=new RegExp(ref+'(?:的|内部的?|[-_.])?[A-Z](?:[、和与及/，,](?:'+ref+'[-_.]?)?[A-Z])?(?![a-zA-Z0-9])(?:两?[个路]?通道|两?路|两?节)?','i');
  const omit=/(?:省[去掉略下焊装贴]?|少[装焊贴]|不[装焊贴]|去掉|移除|留空|删除)/;
  const serial = lines.filter(m=>/^((?:M\d+)?(?:RXD?|TXD?)\d*|IO\d+)$/i.test(m[3]) &&
    /^((?:M\d+)?(?:RXD?|TXD?)\d*|IO\d+)$/i.test(m[4]));
  for (const part of parts) {
    if (serial.length && /(?:可以|可|只需|可以把)[A-Z][、和与及/][A-Z]通道.{0,12}(?:留空|单独不装|省焊)/.test(part) &&
        !/不可|不能|无需|不要/.test(part)) warnings.add(ref+' 的各通道属于同一颗排阻，无法单独少焊其中几路。');
    for (const clause of part.split(/[，,]/)) {
      const hit=channel.exec(clause);
      if (hit && !skip.test(clause) && !/整颗|整个封装|整包|整组/.test(clause)) {
        const before=clause.slice(0,hit.index).slice(-10), after=clause.slice(hit.index+hit[0].length,hit.index+hit[0].length+28);
        if (omit.test(before) || omit.test(after)) warnings.add(ref+' 的各通道属于同一颗排阻，无法单独少焊其中几路。');
      }
      if (serial.length && /上拉/.test(clause) && !skip.test(clause) && !/其他上拉|内部上拉|额外上拉|外接上拉/.test(clause) &&
          (serial.some(m=>[m[3],m[4]].some(name=>clause.includes(name))) || /串口(?:线|信号)?(?:的)?上拉/.test(clause)) &&
          (clause.includes(ref) || /串口(?:线|信号)?(?:的)?上拉/.test(clause))) {
        warnings.add(ref+' 的 '+serial.map(m=>m[2]).join('、')+' 通道跨在信号之间，两端均未直接接电源。请复核上拉的说法。');
      }
    }
  }
}
