import type {Proof} from './pin-proof';
import {unsupportedObservation} from '../pcb/src/unsupported';

// SI prefixes are case-sensitive. Keep capacitance, time and resistance in
// separate dimensions. A value belonging to a neighbor cannot validate a claim.
const scale:Record<string,number>={p:1e-12,n:1e-9,u:1e-6,μ:1e-6,m:1e-3,'':1,k:1000,K:1000,M:1e6,千:1000,兆:1e6,微:1e-6,纳:1e-9,毫:1e-3};
const quantity=/(?<![\w$.])(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*([pnuμmkKM千兆微纳毫]?)\s*(Ω|欧姆?|[Oo][Hh][Mm]s?|F|法|s|秒)(?![a-zA-Z0-9])/g;
const equals=(a:number|undefined,b:number)=>a!==undefined&&Number.isFinite(b)&&
  Math.abs(a-b)<=.001*Math.max(Math.abs(a),Math.abs(b));
const hypothetical=/(?:是否|若|假如|假定改|建议|未确认|不能|并非|不是|不应|不要|待核|改为|替换成|不等于|没有证据)/;
const symbol='[+\\-]?[\\w$][\\w.$+\\-/]*';
const direct=new RegExp('('+symbol+')\\s*(?:引脚|脚)?\\s*(?:已经?|直接)?(?:连[接到]?|接入?|直连|属于|接在|挂在|连在|位于)(?:到|至|在|于)?\\s*(?:网络|网名)?\\s*('+symbol+'|地)','gi');
const pair=new RegExp('('+symbol+')\\s*(?:和|与|跟|、|以及)\\s*('+symbol+')\\s*(?:均|都|共同)?(?:是|属于|在|为|处于|位于|接在|连接到)?(?:同一?(?:条|个|张)?(?:网|根线)|直接相连|直连|相互短接)','gi');
const through=new RegExp('('+symbol+')\\s*(?:通过|经由?|由)\\s*([\\w$-]+)\\s*(?:连接到?|接到?|到|至|连至|连到)\\s*('+symbol+'|地)','gi');
const factor=/(\d+(?:\.\d+)?)\s*(?:×|[xX*]|倍(?:的)?)\s*(?:V\()?([+\-\w$./]+)|([+\-\w$./]+)\s*(?:的|×|\*)\s*(\d+(?:\.\d+)?)\s*(%|倍)?/g;

export function checkClaims(p:Proof,answer:string,citations:string[],issues:Set<string>){
  const text=answer.normalize('NFKC').replace(/[＊\x60]/g,'').replace(/\*\*/g,'');
  const warning=unsupportedObservation(text);
  if(warning)issues.add(warning);
  const names=new Map<string,Set<string>>(),aliases=new Map<string,string>();
  // Some imports preserve both overbar delimiters, others drop the closing
  // delimiter. Never drop the leading marker or fold RESET into ~RESET.
  const spellings=(s:string)=>/[!~].+[!~]$/.test(s)?
    [s,s.slice(0,-1),s.replace(/~/g,'!'),s.replace(/!/g,'~')]:[s];
  for(const n of p.nets)for(const label of [n.id,...spellings(n.name),...n.pins,...(n.rail==='gnd'?['地']:[])]){
    const key=label.normalize('NFKC').toUpperCase();
    const values=names.get(key)||new Set<string>();
    names.set(key,values.add(n.id));
  }
  const resolve=(x:string)=>{
    const choices=names.get(x.toUpperCase());
    return choices?.size===1?[...choices][0]:undefined;
  };
  const requireNet=(id:string)=>{
    if(!citations.includes(id))issues.add('正文的接线缺少 '+id+' 引用');
  };
  const link=(a:string,b:string,via?:string)=>{
    const left=resolve(a),right=resolve(b);
    if(!left||!right){
      if(left&&/^(?:VCC|GND|VBAT|VDD|VSS|VREF|VUSB|VOUT|VIN|AVDD|N\d+)$/i.test(b)&&!names.has(b.toUpperCase()))
        issues.add('所述直连网络未列入摘录');
      return;
    }
    requireNet(left);requireNet(right);
    if(via){
      if(!p.legs.some(l=>l.ref===via&&((l.from===left&&l.to===right)||(l.to===left&&l.from===right))))
        issues.add('未找到所述 '+via+' 两端接线');
    }else if(left!==right)issues.add((aliases.get(a)||a)+' 与 '+(aliases.get(b)||b)+' 分属不同网络');
  };
  // Preserve punctuation in EDA names (active-low suffixes, percentages,
  // multiplexed functions, Chinese labels). Resolve literals longest first,
  // never use their contents as regular expressions or replacement patterns.
  let normalized=text;
  const exotic=[...new Set(p.nets.flatMap(n=>spellings(n.name.normalize('NFKC'))))]
    .filter(n=>n&&!/^[+-]?[\w$][\w$+./-]*$/.test(n)).sort((a,b)=>b.length-a.length);
  for(const [i,name] of exotic.entries()){
    const alias='__WIRE_'+i+'__';
    if(normalized.includes(alias)||names.has(alias))continue;
    const key=name.toUpperCase();
    const values=names.get(key)!;
    names.set(alias,values);
    aliases.set(alias,name);
    normalized=normalized.replaceAll(name,(literal:string,index:number,source:string)=>{
      if(/[\w$]/.test(source[index-1]||'')||/[\w$]/.test(source[index+name.length]||''))return literal;
      return alias;
    });
  }
  for(const clause of normalized.split(/[。；;，,\n!?]/)){
    if(hypothetical.test(clause))continue;
    for(const m of clause.matchAll(direct))link(m[1],m[2]);
    for(const m of clause.matchAll(pair))link(m[1],m[2]);
    for(const m of clause.matchAll(through))link(m[1],m[3],m[2]);
    for(const m of clause.matchAll(/\b(R\d+[A-Z]?)\s*(?:是|为|用作|作为|起到|负责)?(?:一个|一只)?(上拉|下拉)/gi)){
      const l=p.legs.find(l=>l.ref===m[1]&&l.kind==='R'&&l.from==='N1');
      const rail=p.nets.find(n=>n.id===l?.to)?.rail;
      if(rail&&(rail==='gnd')!==(m[2]==='下拉'))issues.add(m[1]+' 的上拉或下拉方向与接线不符');
    }
    if(/直流(?:电流)?.{0,10}(?:流过|流经|通过|经由?|穿过).{0,6}(?:电容|C\d+)|(?:电容|C\d+).{0,10}(?:导通直流|直流短路|允许直流通过)/i.test(clause)&&
      !/隔断|阻止|不会|无法|不流|漏电|不通过|不经过|不允许|阻断/.test(clause))
      issues.add('稳态下理想电容隔断直流');
    for(const m of clause.matchAll(quantity)){
      const value=Number(m[1])*scale[m[2]];
      const prefix=clause.slice(0,m.index).trimEnd().replace(/\s/g,'');
      const unit=m[3];
      if(unit==='s'||unit==='秒'){
        if(/时间常数|τ|单极点/i.test(prefix)&&!/上升时间|建立时间/.test(prefix)&&!equals(p.seconds,value))
          issues.add('时间常数与单极点计算不符或缺少依据');
        continue;
      }
      const kind=/F|法/.test(unit)?'C':'R';
      if(kind==='R'&&/(?:等效(?:电阻|阻值)?|戴维[南宁]电阻|Rth|源阻抗)(?:约|为|是|=|≈|:|等于|大约|约为)*$/i.test(prefix)&&
          !/(?:并联|反馈|移除|去掉|闭合|断开|改接)/.test(prefix)){
        if(!equals(p.ohms,value))issues.add('等效电阻与当前高阻模型不符或缺少依据');
        continue;
      }
      const ref=prefix.match(/(?:^|[^\w$])([RC]\d+[A-Z]?)(?:的|取值|标称|阻值|容值|电阻|电容|大小|是|为|约|等于|=|≈|:|\()*$/i)?.[1]||
        clause.slice(m.index!+m[0].length).match(/^\s*(?:的)?(?:电阻|电容)?\s*([RC]\d+[A-Z]?)(?![\w.])/i)?.[1];
      if(!ref)continue;
      const seen=p.legs.filter(l=>l.ref===ref);
      if(seen.length&&!seen.some(l=>l.kind===kind&&equals(l.value,value)))
        issues.add(ref+' 的标称值或量纲不符');
    }
    for(const m of clause.matchAll(factor)){
      const id=resolve(m[2]||m[3]);
      if(!id||id==='N1')continue;
      const w=p.weights.find(w=>w.ref===id);
      const coefficient=Number(m[1]||m[4])/(m[5]==='%'?100:1);
      if(!w||!equals(w.fraction,coefficient))issues.add('分压系数与该参考端的计算不符');
      if(!/(?:高阻|开路|理想|假设|空载|忽略.{0,6}(?:负载|输入电流))/.test(text)||/实际(?:工作)?电压|实测/.test(clause))
        issues.add('无源估算需要注明高阻条件，不能当作工作电压');
      requireNet(id);
    }
  }
}
