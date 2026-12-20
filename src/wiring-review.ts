import { boardConflicts } from './board-check';
import { readingConflicts } from './reading-check';
import type { AnalysisContext } from './analysis';

type Row = { id: string; name: string };

// A voltage spelling is useful for spotting ambiguous hand-offs, never for
// joining nets. Match claims against the actual rows in this answer segment.
export function railConflicts(ctx: AnalysisContext, text: string): string[] {
  const rows = new Map<string,Row|null>();
  for(const {id,line} of ctx.nets){
    const name=line.split(' = ')[0].replace(/ \[[^\]]*\]$/,'');
    if(!/^[+-]?(?:\d+(?:\.\d+)?V|\d+V\d+)$/i.test(name))continue;
    const key=name.toUpperCase();
    rows.set(key,rows.has(key)?null:{id,name});
  }
  if(rows.size<2)return [];
  const volts=(name:string)=>Number(name.toUpperCase().replace(/V$/,'').replace('V','.'));
  const warnings=new Set<string>();
  for(const clause of text.split(/[。；;！？\n]/)){
    const hits=[...clause.matchAll(/(?<![\w.+-])[+-]?\d+(?:\.\d+V|V\d*)(?![\w.])(?:\s*[（(]N\d+[）)])?/gi)];
    for(let i=1;i<hits.length;i++){
      const a=hits[i-1],b=hits[i],row=(m:RegExpMatchArray)=>rows.get(m[0].split(/[\s(（]/)[0].toUpperCase());
      const left=row(a),right=row(b);
      if(!left||!right||left.id===right.id)continue;
      const before=clause.slice(Math.max(0,a.index!-32),a.index!);
      const between=clause.slice(a.index!+a[0].length,b.index!).replace(/\s/g,'');
      const after=clause.slice(b.index!+b[0].length,b.index!+b[0].length+40);
      if(/(?:假如|若|如果|假设|不能|不可|并非|未必|不应|没有证据|无法|误以为|切勿|是否|不能认定|不能说)[^。；]{0,28}$/.test(before)
        ||/^[^。；]{0,22}(?:是否|不一定|不能确认|尚未确认|不代表|不等于)/.test(after))continue;
      const direct=/^(?:与|和|、|跟|及)$/.test(between)&&/^\s*(?:(?:是|为|属于)(?:同一(?:个|条|张)?网|同一电源网)|直接相连|直连|短接在一起)/.test(after)
        ||/^(?:直接(?:连接|连|接)|直连|短接|等同于)(?:到|至|在)?$/.test(between);
      const handoff=volts(left.name)===volts(right.name)&&/(?:输出|稳压|降压)(?:端)?(?:为|成|至|到|接|接到)?\s*$/.test(before)
        &&/^[，,]?(?:再|然后|并)(?:由|通过|经)$/.test(between)&&/^\s*(?:给|为|向|供电)/.test(after);
      if(direct||handoff)warnings.add(left.name+'（'+left.id+'）和 '+right.name+'（'+right.id+'）在网表中是两条不同的网络。请核对中间器件或外部连线，不能据此认定直连。');
      if(warnings.size===2)return [...warnings];
    }
  }
  return [...warnings];
}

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
  const warnings = new Set<string>([...railConflicts(ctx, text),...boardConflicts(ctx,text),...readingConflicts(ctx,text)]);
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
          if(peer.id===actual.id)return;
          if(/→|->/.test(verb)){
            // A direct connector-to-chip pair should be on one row. Leave
            // two pads inside the same device and longer paths alone.
            const refs=[key,other].map(k=>upper(k.split('.')[0]));
            if(ctx.scope!=='board'||ctx.truncated||!refs.some(k=>/^(?:JP?|CN)\d+$/.test(k))||
              !refs.some(k=>/^(?:U|IC|X)\d+$/.test(k))||/路径示意|省略|简写/.test(clause))return;
          }
        } else if (name==='地' || /^(?:GND|VSS|AGND|DGND)$/i.test(name) && !ids) {
          if (/^(?:GND|VSS|AGND|DGND|PGND|0V|地)$/i.test(actual.name)) return;
        } else if (ids ? ids.has(actual.id) : !netLike.test(name)) return;
        warnings.add(key+' 实际接 '+actual.name+'（'+actual.id+'），请复核回答里的 '+name+'。');
      };
      // "从 X 的 R.1 接到 Y 的 R.2" traverses the verified resistor.
      // Only accept this when both named endpoints and the pad pairing agree.
      const pack=ctx.readingCheck?.channels;
      const nextPin=/^\s*的\s*([\w$-]+\.\d+)/.exec(clause.slice(match.index!+match[0].length))?.[1];
      const via=pack && nextPin && pins.get(upper(nextPin))?.name===other &&
        clause.slice(0,match.index).trimEnd().endsWith(actual.name+' 的') &&
        pack.sections.some(s=>s.pins.some(p=>pack.pack+'.'+p===key)&&s.pins.some(p=>pack.pack+'.'+p===nextPin));
      if(!via)check(other);
      if (alias && (/^N\d+$/i.test(other) || /^N\d+$/i.test(alias))) check(alias,true);
      if (/^N\d+$/i.test(other)) {
        const extra=/^\s*的\s*([+\-]?[\w$][\w$+./-]{0,74})/.exec(clause.slice(match.index!+match[0].length));
        if (extra) check(extra[1],true);
      }
      if (warnings.size >= 4) return [...warnings];
    }
  }
  if (ctx.packageSummary) packageConflicts(ctx,text,warnings);
  signalConflicts(ctx,normalized,warnings);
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

// A voltage follower transfers a signal between distinct nets. A connector
// with only one visible contact gives no evidence of an attached cable or load.
function signalFacts(ctx:AnalysisContext) {
  if(ctx.scope!=='component'||!ctx.partModel)return;
  const model=ctx.partModel.trim();
  if(/^(?:KH-)?SMA[-_]KE5\.4$/i.test(model)&&ctx.nets.length===1){
    const [row]=ctx.nets;
    const endpoints=row.line.split(' = ')[1]?.split(', ');
    if(endpoints?.length===1&&endpoints[0].startsWith(ctx.target+'.'))return {kind:'contact' as const};
  }
  if(!/^TLV9062ID(?:R|T)?$/i.test(model))return;
  const followers:{input:string;output:string}[]=[];
  for(const [channel,out,minus,plus] of [['A','1','2','3'],['B','7','6','5']]){
    const find=(pin:string,name:string)=>{
      const rows=ctx.nets.filter(n=>n.line.split(' = ')[1]?.split(', ').some(value=>
        [ctx.target+'.'+pin,ctx.target+'.'+pin+'('+name+')'].includes(value)));
      return rows.length===1?rows[0].id:undefined;
    };
    const output=find(out,'OUT'+channel),neg=find(minus,'IN'+channel+'-'),input=find(plus,'IN'+channel+'+');
    const outputName=ctx.nets.find(n=>n.id===output)?.line.split(' = ')[0]||'';
    if(input&&output&&output===neg&&input!==output&&!/^(?:[ADP]?GND|0V|VCC|VDD|VSS|地|\+?\d+V\d*)$/i.test(outputName)){
      followers.push({input,output});
    }
  }
  const singleChannel=ctx.nets.every(n=>n.line.split(' = ')[1]?.split(', ').every(pin=>
    !pin.startsWith(ctx.target+'.') || /^(?:[1-4]|8)(?:\(|$)/.test(pin.slice(ctx.target.length+1))));
  if(followers.length)return {kind:'buffer' as const,followers,singleChannel};
}

export function signalLimit(ctx:AnalysisContext):string|undefined {
  if(signalFacts(ctx)?.kind==='contact'){
    return '这里只看到 '+ctx.target+' 的一个接点。少装会失去这个插口，整机能否继续通信，还要看外接设备和是否有其他通路。';
  }
}

export function signalCheckPrompt(ctx:AnalysisContext):string[] {
  const facts=signalFacts(ctx);
  if(facts?.kind==='contact')return ['把该类接口的一般用途与图中能证实的外接用途分开。只有一个接点时，只说明这个插口本身会失去什么。外设、芯线位置、信号类型和方向均未知，不能据此判断整机功能丧失。'];
  if(facts?.kind==='buffer')return ['区分信号传递与导线直连。先看输出是否直接反馈到反相输入，再推断闭环电压增益及去掉芯片后损失的功能。不能只按芯片的通用用途猜接法。'];
  return [];
}

function signalConflicts(ctx:AnalysisContext,text:string,warnings:Set<string>) {
  const facts=signalFacts(ctx);
  if(!facts)return;
  const clauses=text.replace(/\s/g,'').split(/[。！？；;，,]/);
  for(const clause of clauses){
    if(/不能判断|无法判断|无法证明|无法推断|无法确定|不能证明|不可|不应|不一定|不代表|并非|不是|没有|尚未|是否|未知|不确定|而非|并不|未必|不属于|可能|假设|如果|例如|需确认|需核对|若|不要|避免/.test(clause))continue;
    if(facts.kind==='contact'){
      if(/(?:整机|整个系统|系统|整板|全板|板子|产品)(?:将|会|就|因此|直接|完全){0,3}(?:失去|丧失|无法|不能|不再具备)/.test(clause))
        warnings.add(ctx.target+' 的单个接点不能证明整机功能丧失。请只说明这个插口的影响。');
      if(/不能|无法/.test(clause))continue;
      if(/(?:外接|连到|连接到|接入|接的是|直接接|接有)(?:了)?(?:外部)?(?:射频)?天线|(?:射频|天线)(?:信号)?(?:通道|链路|通路)(?:会|将|被|物理|直接)?(?:中断|断开|失效)|(?:\d+号?(?:脚|引脚)|引脚\d+)(?:就是|为|是)(?:同轴线)?(?:中心|芯线|外壳|屏蔽)/.test(clause))
        warnings.add(ctx.target+' 只显示一个接点。可确认少装后这里不能插接同轴线，具体信号、外接设备和触点用途仍需核实。');
    }else{
      if(/不能|无法/.test(clause))continue;
      if(facts.singleChannel&&/(?:作|用|成|是|为|实现|进行|提供|处于|属于)(?:一个|一种|电压)?(?:比较器|比较或放大|比较功能|比较电路|开环放大|正反馈|反相放大)/.test(clause))
        warnings.add(ctx.target+' 的 A 路输出直接反馈到反相输入。同相输入另接一路，在线性范围内应按单位增益缓冲复核。');
      for(const m of clause.matchAll(/(?:^|[^\w.])(N\d+)(?:与|和|同|、|到)(N\d+)(?:之间)?(?:本来|原本|会|被|直接|物理)?(?:断开|短接|直连|接通|相连|是同一(?:根线|个网))/gi)){
        const pair=facts.followers.find(p=>[p.input,p.output].every(id=>id===m[1].toUpperCase()||id===m[2].toUpperCase()));
        if(pair)warnings.add(pair.input+' 和 '+pair.output+' 是两条不同的网络。移除 '+ctx.target+' 会失去缓冲和信号传递功能，两网原本就没有用导线直连。');
      }
    }
  }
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
