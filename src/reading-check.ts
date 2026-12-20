import type { AnalysisContext } from './analysis';
import type { ArrayCircuit } from './resistor-arrays';
import type { Net } from './circuit';
import { groundName } from './explanations';
import { passiveValue } from './calculations';

type Channel = {name:string; pins:string[]; nets:string[]};
export interface ReadingCheck {
  channels?: {pack:string; ohms?:number; sections:Channel[]};
  comparison?: {supply:string; threshold:number; arms?:{
    top:string;bottom:string;reference:number;gate:string;upper:number[];lower:number[];
  }};
  follower?: boolean;
}
export function channelCheck(array:ArrayCircuit, ids:Map<Net,string>): ReadingCheck['channels'] {
  if (array.pack.excluded) return;
  const sections=array.sections.flatMap(s=>{
    const [a,b]=s.ends;
    if (!a||!b||!ids.has(a.net)||!ids.has(b.net))return [];
    return [{name:s.name,pins:s.pins,nets:[ids.get(a.net)!,ids.get(b.net)!]}];
  });
  const ohms=passiveValue(array.pack.value,'R');
  return {pack:array.pack.ref,sections,...(ohms && ohms>0 && Number.isFinite(ohms)?{ohms}:{})};
}

export function validReadingCheck(value:ReadingCheck,ctx:AnalysisContext) {
  if(!value || typeof value!=='object' || ctx.scope!=='component')return false;
  const {channels,comparison,follower}=value;
  if(follower!==undefined && typeof follower!=='boolean')return false;
  if(comparison!==undefined && (!comparison || !Number.isFinite(comparison.threshold)||comparison.threshold<=0||
      typeof comparison.supply!=='string'||!/^[\w$+.-]{1,60}$/.test(comparison.supply)))return false;
  if(comparison?.arms!==undefined){
    const a=comparison.arms;
    if(!a||typeof a.gate!=='string'||!/^[\w$-]{1,45}$/.test(a.gate)||!Number.isFinite(a.reference)||a.reference<=0||a.top===a.bottom||
      !ctx.nets.some(n=>n.id===a.top&&n.line.split(' = ')[0]===comparison.supply)||
      !ctx.nets.some(n=>n.id===a.bottom&&groundName.test(n.line.split(' = ')[0])))return false;
    const good=(p:number[])=>Array.isArray(p)&&p.length>0&&p.length<=4&&p.every(r=>Number.isFinite(r)&&r>0);
    if(!good(a.upper)||!good(a.lower))return false;
    const sum=(p:number[])=>p.reduce((x,y)=>x+y,0);
    if(!sameNumber(a.reference*(1+sum(a.upper)/sum(a.lower)),comparison.threshold))return false;
  }
  if(channels===undefined)return true;
  if(!channels||typeof channels.pack!=='string'||!/^[\w$-]{1,45}$/.test(channels.pack)||
    !Array.isArray(channels.sections)||channels.sections.length<1||channels.sections.length>16||
    (channels.ohms!==undefined&&(!Number.isFinite(channels.ohms)||channels.ohms<=0)))return false;
  const used=new Set<string>();
  return channels.sections.every(s=>s&&typeof s.name==='string'&&/^[A-Z]\d?$/.test(s.name)&&
    Array.isArray(s.nets)&&s.nets.length===2&&Array.isArray(s.pins)&&s.pins.length===2&&s.pins.every((p:string,i:number)=>{
      if(typeof p!=='string'||!/^\d{1,4}$/.test(p)||used.has(p))return false;
      used.add(p);
      const row=ctx.nets.find(n=>n.id===s.nets[i]);
      return !!row && row.line.split(' = ')[1]?.split(', ').some(token=>token.split('(')[0]===channels.pack+'.'+p);
    }));
}

export function parallelGroups<T extends {nets:string[]}>(rows:T[]){
  const grouped=new Map<string,T[]>();
  for(const row of rows){
    if(row.nets[0]===row.nets[1])continue;
    const key=JSON.stringify([...row.nets].sort());
    const group=grouped.get(key)??[];
    group.push(row);grouped.set(key,group);
  }
  return [...grouped.values()].filter(group=>group.length>1);
}

const uncertain=/(?:假如|假设|如果|若|改接|改为|改成|原先|之前|误以为|并非|并不是|不能说|不能当|不是|不应|不等于|是否|会不会|不能按|而非)/;
const sameNumber=(x:number,y:number)=>Math.abs(x-y)<=Math.max(1e-8,.005*Math.abs(y));
const round=(n:number)=>Number(n.toPrecision(5));
const escapeName=(s:string)=>s.replace(/[.$+-]/g,'\\$&');

// An explicit question about a pair of resistors needs evidence for both
// endpoints. Avoid assuming which resistors generic or hypothetical questions mean.
function askedParallel(ctx:AnalysisContext,question:string){
  const channels=ctx.readingCheck?.channels;
  if(!channels?.ohms||!/多少欧|几欧|总阻值|等效电阻|总电阻/.test(question)||
    /(?:改成|更换|改接|换成|假设|如果|串口|断开|改为|拆掉|少装|去掉|留空)/.test(question))return;
  const groups=parallelGroups(channels.sections);
  if(groups.length!==1)return;
  const group=groups[0];
  const nets=group[0].nets;
  const names=group.map(s=>s.name);
  const named=names.every(n=>new RegExp('(?:^|[^a-zA-Z])'+n+'(?![a-zA-Z])').test(question));
  const led=ctx.components.filter(c=>{
    if(!/发光二极管|\bLED\b/i.test(c))return false;
    const id=c.split(' ')[0];
    return id && ctx.nets.some(n=>nets.includes(n.id)&&
      n.line.split(' = ')[1]?.split(', ').some(p=>p.startsWith(id+'.')));
  });
  const lamp=led.some(c=>new RegExp('(?:^|[^a-z0-9_$])'+escapeName(c.split(' ')[0])+'(?![a-z0-9_$])','i').test(question))
    || (led.length===1&&/电源灯|指示灯|发光二极管/.test(question));
  if(!named&&!lamp&&!/并联.{0,6}(?:两|2)(?:只|节|个)/.test(question))return;
  const total=channels.ohms/group.length;
  return {total,nets,names,ohms:channels.ohms,pack:channels.pack,led};
}

export function askedComparison(ctx:AnalysisContext,question:string){
  const c=ctx.readingCheck?.comparison;
  if(c && question.toUpperCase().includes(c.supply.toUpperCase()) &&
    /(?:等压|电压相等|电压一样|相同电压)/.test(question) && /(?:多少|几伏|多大)/.test(question) &&
    !/(?:改成|如果换|改为|换成|假设|改接)/.test(question))return c;
}

// Render locally, even if the remote service is unavailable. Do not add these
// computed values to the query, its evidence anchors or the model's answer.
export function readingHints(ctx:AnalysisContext,question:string) {
  const lines:string[]=[];
  const parallel=askedParallel(ctx,question);
  if(parallel){
    const {names,ohms,pack,total,nets}=parallel;
    const labels=nets.map(id=>ctx.nets.find(n=>n.id===id)!.line.split(' = ')[0]);
    lines.push(pack+' 的 '+names.join('、')+' 各接在 '+labels.join(' 和 ')+' 之间。电流分成 '+names.length+
      ' 路，每路都是 '+ohms+' 欧。并联后相当于 '+ohms+' ÷ '+names.length+' = '+round(total)+' 欧。');
  }
  const c=askedComparison(ctx,question);
  if(c)lines.push('按图上电阻和电源的标称值计算，两个输入脚的电压相等时，'+c.supply+' 约为 '+round(c.threshold)+' 伏。实际切换点还要测量。');
  if(ctx.readingCheck?.follower && /(?:B\s*路|第二路)/i.test(question) && /反过来|反相|跟随/.test(question) &&
    !/如果|假设|改接|断开|换成/.test(question))
    lines.push('B 路输出直接接回负输入脚。正常工作范围内，正输入电压升高，输出也升高，方向相同。');
  return lines;
}

// Only a question about equal inputs fixes the midpoint to the nominal reference.
// A number inside an unevaluated expression is not its result.
function equalityIssues(ctx:AnalysisContext,text:string,question:string):string[]{
  const c=askedComparison(ctx,question);
  if(!c?.arms)return [];
  const pinNet=(pin:string)=>ctx.nets.find(n=>n.line.split(' = ')[1]?.split(', ').some(p=>p.split('(')[0]===ctx.target+'.'+pin));
  const mid=pinNet('3')?.line.split(' = ')[0];
  if(!mid||!/^[\w$+.-]{1,60}$/.test(mid))return [];
  const reference=c.arms.reference;
  const issues=new Set<string>();
  const eq=new RegExp('(?:^|[^\\w$])('+escapeName(mid)+'|'+escapeName(c.supply)+')\\s*(?:电压)?\\s*(?:约为|约是|大约是|约等于|约|是|为|等于|=|≈)\\s*(.*)','i');
  for(const part of text.split(/[，,。！？；;\n]/)){
    if(/如果|假如|若改|原先|当作|并非|不是|假定/.test(part))continue;
    const match=eq.exec(part.replace(/\*\*/g,''));
    if(!match)continue;
    const expr=match[2].replace(/（(?:忽略|按标称|理想).*$/,'');
    const last=expr.split(/[=≈]/).at(-1)!.trim();
    const value=/^(\d+(?:\.\d+)?)\s*(mV|毫伏|V|伏)(?![\w.])/i.exec(last);
    if(!value||/^\s*(?:[×÷*/+\-]|乘以|除以)/.test(last.slice(value[0].length)))continue;
    const top=match[1].toLowerCase()===c.supply.toLowerCase();
    const volts=Number(value[1])/(value[2]==='毫伏'||value[2].toLowerCase()==='mv'?1000:1);
    if(!sameNumber(volts,top?c.threshold:reference))issues.add('两边电压相等时，中点 '+mid+' 约为 '+round(reference)+' 伏。分压前的 '+c.supply+' 应约为 '+round(c.threshold)+' 伏。');
  }
  return [...issues];
}

export function readingQuestionIssues(ctx:AnalysisContext,text:string,citations:string[],question:string) {
  if(!ctx.readingCheck||!question)return [];
  const parallel=askedParallel(ctx,question);
  const issues=equalityIssues(ctx,text,question);
  if(/高中|中文|通俗|白话/.test(question)&&(text.match(/[\u4e00-\u9fff]/g)?.length??0)<5)
    issues.push('这份回答没有用中文讲清原理。请先看图旁的入门讲解。');
  if(!parallel)return issues;
  const {total,nets,names,pack,ohms,led}=parallel;
  for(const line of led){
    const lamp=line.split(' ')[0];
    const pin=(row:{line:string},re:RegExp)=>row.line.split(' = ')[1]?.split(', ').some(p=>p.startsWith(lamp+'.')&&re.test(p.slice(lamp.length+1)));
    const anode=ctx.nets.find(n=>nets.includes(n.id)&&pin(n,/^A(?:\(|$)/i));
    const cathode=ctx.nets.find(n=>groundName.test(n.line.split(' = ')[0])&&pin(n,/^[CK](?:\(|$)/i));
    if(!anode||!cathode||anode===cathode)continue;
    const name=anode.line.split(' = ')[0];
    if(/^[\w$+.-]{2,60}$/.test(name)){
      const alt='(?:'+escapeName(name)+'|'+anode.id+')(?![\\w$])';
      const wrongGround=new RegExp('(?:地线|地端|GND)\\s*[（(]'+alt+'|'+alt+'\\s*(?:是|为|就是|直连|直接接到)\\s*(?:地线|地端|GND)','i');
      if(wrongGround.test(text))issues.push(name+' 接在 '+lamp+' 的正极。要先经过灯，才到接地的负极。');
    }
    if(/(?:流过|保护|点亮|烧坏|灯的)灯丝/.test(text))issues.push(lamp+' 是发光二极管，通电后由内部的半导体发光，没有灯丝。');
  }
  const found=[...text.matchAll(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(k|千)?\s*(?:Ω|欧|ohms?)/gi)]
    .some(m=>sameNumber(Number(m[1])*(m[2]?1000:1),total));
  const denied=/(?:它们|这两(?:只|个|节)电阻|两个电阻|两只电阻)\s*(?:并不是|不是|没有|并非)\s*(?:直接)?并联/.test(text);
  if(denied||!found||!/并联|并接|电流分成|分两路/.test(text))
    issues.push(pack+' 的 '+names.join('、')+' 两端接在同一对线上。每节 '+ohms+' Ω，并联后是 '+round(total)+' Ω。请核对接法和阻值。');
  if(!nets.every(id=>citations.includes(id)))issues.push('回答的接线依据不完整。请一起核对电阻两端的 '+nets.join(' 和 ')+'。');
  return issues;
}

export function readingConflicts(ctx:AnalysisContext,text:string) {
  const issues=new Set<string>();
  if(!ctx.readingCheck)return [];
  const {channels,comparison,follower}=ctx.readingCheck;
  const sentences=text.replace(/(?:并非|不是|不代表)实测(?:值)?/g,'').split(/[。！？；;\n]/).map(s=>s.trim()).filter(Boolean);
  if((comparison||follower)&&ctx.components.some(line=>line.startsWith(ctx.target+' ')&&/\bLMV?358/i.test(line))
    &&sentences.some(s=>!uncertain.test(s)&&/(?:是|为|属于|采用|内含|集成)\s*(?:一[颗个片])?\s*(?:双(?:路|通道)?|两(?:路|个)(?:独立)?的?)(?:电压)?比较器/.test(s)))
    issues.add(ctx.target+' 是双运算放大器。请把芯片的类型与其中一路用来比较电压的接法分开。');
  if(channels){
    const {pack,sections,ohms}=channels;
    const groups=parallelGroups(sections);
    const ref=escapeName(pack);
    const pattern=new RegExp('(?:^|[^\\w$])'+ref+'\\.(\\d+)\\s*(?:↔|→|->|—|–|至|、|\\/|和|与|-)\\s*'+ref+'\\.(\\d+)(?!\\d)','gi');
    for(const sentence of sentences){
      if(uncertain.test(sentence))continue;
      for(const part of sentence.split(/[，,]/)){
        for(const group of groups){
          const names=group.map(s=>s.name);
          const named=names.every(n=>new RegExp('(?:^|[^a-zA-Z])'+n+'(?![a-zA-Z])').test(part));
          const pair=named || (groups.length===1&&/(?:两|这几|2)\s*(?:只|节|个|路|段|颗|条)/.test(part)&&
            !/(?:串口|数据|收发|信号线|各自|分别)/.test(part));
          const series=pair && /(?:电阻|两节|两只|两路|通道|支路|段|[A-Z])(?:电阻)?\s*(?:是|为|呈|作|构成|采用|形成|相互|互相|接成|彼此|成|的|属于|按|相|在一起)?\s*串联/.test(part)
            && !/与灯|再|后|和灯|串联在|串联到.*串口/.test(part);
          const value=part.match(/(?:等效(?:电阻|阻值)?|总电阻|总阻值|合起来|合成电阻)\s*(?:为|是|约为|约|等于|=|≈|只有|相当于|约等于|变为)?\s*(?:一只|一个)?\s*(\d+(?:\.\d+)?)\s*(k|千)?\s*(?:Ω|欧|ohms?)/i);
          const expression=value && /^\s*(?:[*/÷×+\-]|除以|乘以|并联|串联)/.test(part.slice(value.index!+value[0].length));
          const wrong=ohms&&value&&!expression&&(named||groups.length===1&&!/串口|整板|其他|其余|总线/.test(sentence))&&
            !sameNumber(Number(value[1])*(value[2]?1000:1),ohms/group.length);
          if(series||wrong)issues.add(pack+' 的 '+names.join('、')+' 两端分别接在相同的两根线上，属于并联。'+
            (ohms?'这几节各为 '+ohms+' Ω，合起来是 '+round(ohms/group.length)+' Ω。':''));
        }
      }
      for(const m of sentence.matchAll(pattern)){
        const left=sections.find(s=>s.pins.includes(m[1])),right=sections.find(s=>s.pins.includes(m[2]));
        if(!left||!right||left===right||/分别|各自|列出/.test(sentence))continue;
        if(left.nets[left.pins.indexOf(m[1])]===right.nets[right.pins.indexOf(m[2])])continue;
        issues.add(pack+' 的 '+m[1]+' 脚和 '+m[2]+' 脚属于不同的电阻。'+left.name+' 节的两个脚是 '+left.pins.join(' 和 ')+'。');
      }
    }
  }
  // A divider midpoint can have two pads from different resistors in one
  // package. Do not treat those pads as the ends of one pull-up or pull-down.
  if(comparison?.arms){
    const gate=comparison.arms.gate;
    const name=escapeName(gate);
    const contact=(role:string)=>ctx.nets.find(n=>n.line.split(' = ')[1]?.split(', ').some(p=>p.startsWith(gate+'.')&&p.endsWith('('+role+')')))?.line.split(' = ')[0];
    const s=contact('S'),d=contact('D');
    if(s&&d&&s!==d&&[s,d].every(x=>x!==comparison.supply&&/^[\w+.$-]{2,50}$/.test(x))){
      const top=escapeName(comparison.supply),path='(?:'+escapeName(s)+'|'+escapeName(d)+')';
      const thru=new RegExp('(?:通断|接通|切断|导通|断开|开关连接)\\s*(?:从\\s*)?(?:'+top+'\\s*(?:到|与|和|至|→)\\s*'+path+'|'+path+'\\s*(?:到|与|和|至|→)\\s*'+top+')(?![\\w$])','i');
      for(const clause of text.split(/[，,。；\n]/)){
        if(!uncertain.test(clause)&&!/不会|并未|无法|不能/.test(clause)&&thru.test(clause))
          issues.add(gate+' 的开关通道两端是 '+s+' 和 '+d+'。'+comparison.supply+' 接分压检测支路。');
      }
    }
    const highOn=new RegExp('(?:输出(?:为|变|拉)?高(?:电平)?|栅极(?:为|变|拉)?高(?:电平)?|高电平驱动)[^。；\\n]{0,26}(?:打开|接通|导通|开启|闭合)(?!条件)','i');
    const lowOff=/(?:栅极|输出)(?:为|变|拉)?低(?:电平)?[^。；\n]{0,22}(?:关断|关闭|截止|切断)/;
    for(const clause of text.split(/[。；\n]/)){
      if(!new RegExp(name+'(?![\\w$])|[Pp]沟道|PMOS|电源开关').test(clause))continue;
      if(!/不一定|无法|不能|未必|不代表|不会|并非|避免|误以为/.test(clause)&&(highOn.test(clause)||lowOff.test(clause)))
        issues.add(gate+' 是 P 沟道开关管。控制脚的电压要比源极低得足够多才会导通。请核对开关方向。');
    }
  }
  if(comparison){
    const pair=new Map<string,string>();
    for(const row of ctx.anchors){
      const found=/^同一物理排阻 ([\w$-]+) 的 \w+ 通道：(\1\.\d+).*；(\1\.\d+)/.exec(row);
      if(found){pair.set(found[2],found[3]);pair.set(found[3],found[2]);}
    }
    for(const clause of text.split(/[，,。！；;\n]/)){
      if(uncertain.test(clause))continue;
      const two=/([\w$-]+\.\d+)(?:\(\d+\))?\s*[与和、]\s*([\w$-]+\.\d+)(?:\(\d+\))?\s*(?:是|为|组成|构成)[^，。]{0,16}(?:上拉|下拉)/.exec(clause);
      if(!two||!pair.has(two[1])||!pair.has(two[2])||pair.get(two[1])===two[2])continue;
      const together=ctx.nets.some(row=>{
        const ends=row.line.split(' = ')[1]?.split(', ').map(p=>p.split('(')[0]);
        return ends?.includes(two[1])&&ends.includes(two[2]);
      });
      if(together)issues.add(two[1]+' 和 '+two[2]+' 都在分压的中点。它们属于两只不同的电阻，另一端分别是 '+pair.get(two[1])+' 和 '+pair.get(two[2])+'。');
    }
  }
  for(const sentence of sentences){
    if(follower){
      const pinNet=(pin:string)=>ctx.nets.find(n=>n.line.split(' = ')[1]?.split(', ').some(p=>p.split('(')[0]===ctx.target+'.'+pin));
      const a=pinNet('3'),b=pinNet('5'),out=pinNet('7');
      if(b&&out&&b!==out){
        const name=out.line.split(' = ')[0];
        if(/^[\w$+.-]{2,50}$/.test(name)){
          const self=new RegExp('输出(?:电压|信号)?\\s*(?:会|也)?\\s*(?:跟随|随|跟着)\\s*'+escapeName(name)+'(?![\\w$])','i');
          if(self.test(sentence))issues.add('B 路输入来自 '+b.line.split(' = ')[0]+'。'+name+' 是输出线，不能用输出自己解释输入变化。');
        }
      }
      if(uncertain.test(sentence))continue;
      if(a&&b&&a!==b){
        for(const [channel,expected,opposite] of [['A',a,b],['B',b,a]] as const){
          const signal=opposite.line.split(' = ')[0];
          if(!/^[\w+.$-]{2,50}$/.test(signal))continue;
          const other='(?:'+escapeName(signal)+'|'+opposite.id+')(?![\\w$])';
          const assertion=new RegExp(channel+'\\s*(?:路|通道)[^，,。；]{0,20}(?:同相端|正输入端?|同相输入端?|输入|比较)\\s*(?:接|是|为|连到|接到)?\\s*'+other,'i');
          if(assertion.test(sentence))issues.add(channel+' 路正输入接 '+expected.line.split(' = ')[0]+'。两路的输入脚不能互换。');
        }
      }
    }
    if(uncertain.test(sentence))continue;
    if(follower&&/(?:B\s*(?:路|通道)|第[二2]路|反馈|跟随|输出接回)/i.test(sentence)&&
      /(?:反相器|反相放大|信号反相|反相输出|输出反相|把信号反过来|相位反转)/.test(sentence.replace(/(?:不会|不把|不发生|不作|不做|没有|并不|未将)[^，,。]{0,15}(?:反相输出|反相放大|反相器|反过来|反相|反转)/g,'')))
      issues.add('这里的输出接回负输入端。正常工作时输出电压跟着正输入变，信号不会因此反过来。');
    if(comparison&&/(?:等压|相等|平衡|阈值|切换点|临界|分压|相同|一样)/.test(sentence)){
      if(/(?:两只|两节|两个|两颗).{0,9}电阻并联.{0,32}分压/.test(sentence))
        issues.add('请检查分压电阻的两端。它们只有中点相连，另一端分别通向电源和地。');
      const value=new RegExp('(?:^|[^\\w])'+escapeName(comparison.supply)+'\\s*(?:约为|约|是|为|达到|=|≈)\\s*(\\d+(?:\\.\\d+)?)\\s*(?:V|伏)(?!\\d)','i').exec(sentence);
      const intermediate=value&&/^\s*(?:[×÷*/+\-]|乘以|除以)/.test(sentence.slice(value.index+value[0].length));
      if(value&&!intermediate&&!sameNumber(Number(value[1]),comparison.threshold))issues.add('根据这张图上的分压电阻，两边电压相等时 '+comparison.supply+' 约为 '+round(comparison.threshold)+' V。请核对计算。');
    }
  }
  return [...issues].slice(0,3);
}
