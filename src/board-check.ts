import type { AnalysisContext } from './analysis';
import {groundName} from './explanations';

// These are contradictions we can localize in a complete sheet. Never infer
// missing pins or a second connection from a cropped page or duplicate label.
export function boardConflicts(ctx:AnalysisContext,text:string):string[]{
  if(ctx.scope!=='board'||ctx.truncated||ctx.netCount!==ctx.nets.length)return [];
  const rows=ctx.nets.map(n=>{
    const [wire,pads]=n.line.split(' = ');
    return {wire,pads:pads?.split(', ')||[]};
  });
  if(rows.some(r=>!r.pads.length||r.wire.includes(' [')))return [];
  const names=new Set(rows.map(r=>r.wire.toUpperCase()));
  if(names.size!==rows.length)return [];
  const issues=new Set<string>();
  const sentences=text.split(/[。；;！\n]/).filter(s=>!/(?:假设|误以为|不要|不应|并非|不能|没有证据|并不|不是|改成|如果|原先|未必|不一定|能否|是否为)/.test(s));
  const facts=sentences.join('\n');
  for(const m of facts.matchAll(/(?<![\w$])N\$\d+(?![\w$])/gi)){
    if(!names.has(m[0].toUpperCase()))issues.add('本图没有 '+m[0]+' 这条网。请区分图上的网名与回答引用的行号。');
  }
  const parts=new Map<string,typeof rows>();
  for(const r of rows)for(const pad of r.pads){
    const ref=pad.split('.')[0];
    const ends=parts.get(ref)||[];
    ends.push(r);parts.set(ref,ends);
  }
  // On boards with a separate I²C address strap, distinguish addressing
  // the sensor from changing its measurement range or sampled quantity.
  if (parts.has('ADR') && ctx.components.some(s=>/^ADR\s.*JUMPER/i.test(s)) && rows.some(r=>/^SDA\b/i.test(r.wire)) &&
      rows.some(r=>/^SCL\b/i.test(r.wire)) && rows.some(r=>/^ADR\b/i.test(r.wire))) {
    const mistaken=sentences.some(s=>!/(?:不会|无关|不影响|不受|不取决于|无法|读不|通信故障|寻址|读取失败)/.test(s) &&
      /(?:测量(?:值|结果|范围)?|量程|灵敏度|加速度值?)\s*(?:还|也|直接)?(?:受|取决于|由|依赖于)\s*(?:地址跳线|ADR\b)|(?:地址跳线\s*(?:ADR\b)?|ADR\b)\s*(?:直接)?(?:决定|改变|设置|调整|控制)(?:了)?\s*(?:测量范围|量程|灵敏度|加速度值?)/i.test(s));
    if(mistaken)issues.add('请核实地址跳线 ADR 的作用。它用来选择控制器访问芯片的地址。图中没有证据说明它会改变量程或测量值。');
  }
  // A written consecutive net -> pin hop is checkable when the wire and
  // numbered terminal are unique. Do not interpret arbitrary path omissions.
  const pads=new Map<string,typeof rows>();
  for(const row of rows)for(const pad of row.pads){
    const key=pad.split('(')[0].toUpperCase();
    pads.set(key,[...(pads.get(key)||[]),row]);
  }
  for(const m of facts.matchAll(/(?<![\w$])(N\$\d+|[A-Z]+\d+\.\d+)\s*(?:→|->|直连)\s*(N\$\d+|[A-Z]+\d+\.\d+)(?![\w.])/gi)){
    const [a,b]=[m[1],m[2]].map(x=>x.toUpperCase());
    const [wire,pin]=a.startsWith('N$')?[a,b]:[b,a];
    const actual=pads.get(pin);
    if(!names.has(wire)||!wire.startsWith('N$')||actual?.length!==1)continue;
    if(actual[0].wire.toUpperCase()!==wire)
      issues.add(pin+' 在图上接 '+actual[0].wire+'。请检查 '+wire+' 一侧的脚号。');
  }
  const power=/^(?:[AD]?V(?:CC|DD)|[+]?\d+(?:\.\d+)?V\d*)$/i;
  // A shared power rail on a four-wire bus does not show which end supplies it.
  for(const sentence of sentences){
    if(/(?:若|可以|可能|假如|待查|需确认|请检查|无法确定|未确认|不一定|不代表|不说明|不能证明|是否)/.test(sentence))continue;
    const match=/(?:主控|控制器)\s*(?:通过|从|经由?)\s*(J(?:P)?\d+)\s*(?:接口)?\s*(?:取电|获得供电|获取电源)/i.exec(sentence);
    if(!match)continue;
    const lines=parts.get(match[1]);
    if(lines?.length===4&&lines.some(r=>power.test(r.wire))&&lines.some(r=>groundName.test(r.wire))&&
       lines.some(r=>/^SCL\b/i.test(r.wire))&&lines.some(r=>/^SDA\b/i.test(r.wire)))
      issues.add(match[1]+' 有电源和地线，但接线本身不能确定由哪一端供电。请核对供电方向。');
  }
  for(const [ref,ends] of parts){
    if(!/^[A-Z]+\d+$/i.test(ref))continue;
    const id='(?<![\\w$])'+ref+'(?![\\w$])';
    const info=ctx.components.find(c=>c.startsWith(ref+' '))||'';
    if(/TRIMPOT|POTENTIOMETER|电位器/i.test(info)&&/\b\d+(?:\.\d+)?k\b/i.test(info)&&
       /(?:千瓦|[kK][wW])\s*(?:的)?(?:旋钮|电位器)|(?:旋钮|电位器)(?:阻值|电阻)?(?:为|是|等于|约)?\s*[\d一二三四五六七八九十百点.]+\s*(?:千瓦|[kK][wW])/.test(facts)&&
       [...parts].filter(([key])=>ctx.components.some(c=>c.startsWith(key+' ')&&/TRIMPOT|POTENTIOMETER|电位器/i.test(c))).length===1)
      issues.add(ref+' 标注的是电阻值，k 表示千欧。功率需要另查规格。');
    if(/MOSFET-P|P-CHANNEL MOSFET/i.test(info)&&ends.some(e=>e.pads.some(p=>p.startsWith(ref+'.')&&p.endsWith('(S)')))&&(
      new RegExp(id+'(?:\\s*开关管)?\\s*(?:转成|转换成|变成|稳压为|降压到|升压到)\\s*(?:板上|板载)?\\s*[\\d.]+\\s*(?:V|伏)','i').test(facts)||
      ends.some(e=>e.pads.some(p=>p.startsWith(ref+'.')&&p.endsWith('(D)'))&&/^(?:PWRIN|VIN|VBUS)$/i.test(e.wire))&&
      ends.some(e=>e.pads.some(p=>p.startsWith(ref+'.')&&p.endsWith('(S)'))&&power.test(e.wire))&&
      new RegExp(id+'(?:\\s*开关管)?\\s*(?:直接|负责|进行|将电压)?(?:降压|升压|稳压|提升功率)(?!芯片|电路|模块)').test(facts)))
      issues.add(ref+' 标为开关管。电源网名是标称值，不能证明这只管子提供电压转换。');
    const g=ends.find(e=>groundName.test(e.wire)),v=ends.find(e=>power.test(e.wire));
    if(ends.length>=3&&g&&ends.some(e=>power.test(e.wire)||/^V(?:MOTOR|MOT|IN|BUS)$/i.test(e.wire))&&
        /HEADER|CONN|排针/i.test(info)&&new RegExp(id+'\\s*只(?:送|管|传|负责|用于|接)(?!口)[^。；，\\n]{0,22}(?:信号|控制|转|命令|指令)').test(facts))
      issues.add(ref+' 还接有电源和地。请把控制脚的用途和整个接口的用途分开。');
    if(/^C\d/.test(ref)&&!g&&ends.length===2&&ends[0]!==ends[1]&&new RegExp(id+'[^。，；\\n]{0,15}(?:并在|接在)[^。，；\\n]{1,14}(?:与|和|到)\\s*(?:[ADP]?GND|地)').test(facts))
      issues.add(ref+' 的两端是 '+ends.map(r=>r.wire).join(' 和 ')+'。请核对是否真的接到地。');
    if(ends.length!==2||ends[0]===ends[1])continue;
    if(/^R\d/.test(ref)&&!!g!==!!v&&new RegExp(id+'(?:\\s*\\(?\\d+(?:\\.\\d+)?\\s*[千kKΩ欧]*\\)?)?\\s*(?:电阻)?\\s*(?:作|做|接成|用作|为|是|将\\w+)?\\s*'+(g?'上拉':'下拉')).test(facts))
      issues.add(ref+' 的一端接 '+(g||v)!.wire+'。请核对'+(g?'下拉':'上拉')+'方向。');
    if(/^C\d/.test(ref)&&g&&new RegExp(id+'\\s*(?:电容)?\\s*(?:串联隔直|隔直|串接到输出|串联到输出)').test(facts))
      issues.add(ref+' 从 '+ends.find(e=>e!==g)!.wire+' 接到 '+g.wire+'。请核对它是在信号线上串接，还是从信号线接到地。');
    // A signal goes directly between two components on this row. A resistor
    // from the same row to ground is a branch, not a series element.
    if(/^R\d+$/i.test(ref)&&g&&!v){
      const line=ends.find(e=>e!==g)!;
      const peers=[...new Set(line.pads.map(p=>p.split('.')[0]).filter(x=>/^(?:U|IC|X|J|JP)\d+$/i.test(x)))];
      if(peers.length>=2&&peers.length<=8){
        const pins=peers.join('|');
        const path=new RegExp('(?<![\\w$])('+pins+')(?![\\w$])[^。；\\n]{0,34}?(?:经过|通过|经)\\s*(?:[\\d.kKΩ一二三四五六七八九十百千欧姆 ]{0,12})?(?:电阻)?\\s*'+id+'\\s*(?:直接)?(?:到达|到|传入|进入|接入|送到|送入|连接到|送往|接到)\\s*(?:主控|芯片|控制器|单片机|驱动器|接口|传感器|\\s){0,5}('+pins+')(?![\\w$])','i');
        const hit=path.exec(facts);
        if(hit&&hit[1].toUpperCase()!==hit[2].toUpperCase())
          issues.add(hit[1]+' 和 '+hit[2]+' 已通过 '+line.wire+' 直接相连。'+ref+' 从这根线接到地，请检查信号路径。');
      }
    }
    if(/NC_TRACE/i.test(info)){
      if(new RegExp(id+'[^。；，\\n]{0,10}(?:必须|需要|已|要先)(?:用)?焊(?:锡|接)(?!或)').test(facts))
        issues.add(ref+' 标为默认铜线接通。请核对实物通断，不能只看有没有焊锡。');
      for(const e of ends){
        const j=e.pads.filter(p=>/^(?:J|P|CN)\d+\.\d+$/.test(p));
        if(j.length<2)continue;
        for(const s of sentences){
          const only=/(?:只剩|仅剩|只由|仅由|只接|仅接)\s*([A-Z]+\d+\.\d+)/.exec(s);
          if(only&&j.includes(only[1])&&(new RegExp('(?:割断|断开|切断)\\s*'+id+'|'+id+'[^。；\\n]{0,65}(?:割断|断开|切断)').test(s)||s.includes(e.wire)&&s.includes(ref)&&/割断|断开|切断/.test(s)))
            issues.add(e.wire+' 同时接到 '+j.join('、')+'。断开 '+ref+' 时，这些引脚仍在同一根线上。');
        }
      }
    }
  }
  // In a trace jumper, both terminal rows and the slider label have to
  // be present before we can check a written channel assignment.
  for(const [ref,ends] of parts){
    if(ends.length!==2||ends[0]===ends[1]||!ctx.components.some(s=>s.startsWith(ref+' ')&&/JUMPER|跳线/i.test(s)))continue;
    const w=ends.find(e=>e.pads.some(p=>/\(WIPER\)$/i.test(p)));
    const dest=w&&ends.find(e=>e!==w);
    if(!dest||!facts.includes(ref))continue;
    const adc=dest.pads.map(p=>/^([\w$-]+)\.(\d+)\((AIN\d+)\)$/i.exec(p)).filter(m=>!!m);
    if(adc.length!==1)continue;
    const [,chip,num,input]=adc[0];
    // With channel labels starting at zero, natural-language ordinals can
    // refer to another channel. Point to the actual pad rather than guessing.
    const channel=Number(input.slice(3));
    if(channel>=1&&channel<=9&&rows.some(r=>r.pads.some(p=>p.startsWith(chip+'.')&&/\(AIN0\)$/i.test(p)))&&
       /滑动端|滑片|滑点|中间脚|旋钮/.test(facts)&&
       new RegExp('(?:'+chip+'|芯片|转换器)(?:\\s*的)?\\s*第\\s*(?:'+channel+'|'+'零一二三四五六七八九'[channel]+')\\s*路(?:模拟)?输入').test(facts))
      issues.add(chip+' 的输入从 AIN0 开始编号。请按图上标记找 '+dest.wire+'，它接到 '+chip+'.'+num+' 的 '+input+'。');
    for(const line of sentences){
      const hit=/(?:滑动端|旋钮|转动|中间脚|这[个一]电压|这根线)[^。；\n]{0,66}(?:到|接|连|送入|连入|进入)\s*(?:[\w$]+\s*的?\s*)?\b(AIN\d+)(?!\w)/i.exec(line);
      if(hit&&input.toUpperCase()!==hit[1].toUpperCase())
        issues.add('从滑动端经过 '+ref+' 到 '+dest.wire+'，接到 '+chip+'.'+num+' 的 '+input+'。请核对输入通道。');
    }
  }
  // Chip-specific direction is limited to a known pin, not guessed for
  // arbitrary nets named FAULT on other products.
  const fault=rows.some(r=>r.pads.some(p=>/\(NFAULT\)$/i.test(p)&&
    ctx.components.some(s=>s.startsWith(p.split('.')[0]+' ')&&/(?:^|[^A-Za-z0-9])DRV8833/i.test(s))));
  if(fault&&/给(?:电机)?驱动芯片[^。；\n]{0,20}发[^。；\n]{0,15}故障信号|(?:故障信号|NFAULT)(?:都|也|一起)?(?:从这里进|送给|传给|送入|输入到|是输入)|NFAULT[^。；\n]{0,20}(?:信号送进|送入|输入到)|送进电机[^。；\n]{0,15}故障信号/i.test(facts))
    issues.add('DRV8833 的 NFAULT 是芯片向外报告故障的输出脚。请核对信号方向。');
  if(fault&&rows.some(r=>r.pads.some(p=>/\(NSLEEP\)$/i.test(p)&&
    ctx.components.some(s=>s.startsWith(p.split('.')[0]+' ')&&/(?:^|[^A-Za-z0-9])DRV8833/i.test(s))))&&
    /(?:!?SLEEP|休眠脚)[^。；\n]{0,16}(?:低时|拉低|低电平)(?:芯片|器件|驱动|时|是否|将|会|被|使|可以){0,5}(?:唤醒|使能|工作|解除休眠)/i.test(facts))
    issues.add('DRV8833 的 nSLEEP 为低电平时进入休眠。请核对实际电平与唤醒条件。');
  if(ctx.components.some(c=>/MOSFET-P|P-CHANNEL MOSFET/i.test(c))&&
     /(?:栅极|\(G\))接地(?:\s*\[N\d+\])?(?:所以|使其|使P管|而|就|一定)(?:默认|始终|会)?(?:导通|常通)/i.test(facts)&&!/源极电压|栅源|VGS|正接|正常供电/.test(facts))
    issues.add('还要看源极电压。对 P 沟道管，仅凭栅极接地无法确定它一定导通。');
  if(ctx.components.some(c=>/(?:^|[^A-Za-z0-9])PCM510[012X]/i.test(c))&&rows.some(r=>r.pads.some(p=>/\(OUTL\)/i.test(p)))){
    if(ctx.components.some(c=>/\bPCM510[012X]A\b/i.test(c))&&rows.some(r=>r.pads.some(p=>/\(XSMT\)/i.test(p)))&&
       /(?:XSMT|静音控制|静音脚)[^。；\n]{0,68}(?:拉低|低电平)(?:时|以|可|会|将|来|后|能|就|便|则|即可|使芯片){0,3}(?:解除|取消|退出)静音/i.test(facts))
      issues.add('PCM510xA 的 XSMT 拉低进入软静音，拉高解除软静音。请核实引脚实际电平。');
    if(ctx.components.some(c=>/\bPCM510XA?\b/i.test(c))&&!ctx.components.some(c=>/\bPCM510[012]/i.test(c))&&
       /\bPCM510[012]A?\b/i.test(facts)&&!/可能|待查型号|举例|例如|待确认|具体型号/.test(facts))
      issues.add('图纸只标明 PCM510x 系列。请查实物丝印或物料表确认具体型号。');
    if(/(?:驱动耳机|耳机发声|喇叭的电压|送到喇叭|耳机里能听到|保护耳机|耳机能听)/.test(facts)&&
       !ctx.components.some(c=>/HEADPHONE AMP|SPEAKER|扬声器|耳放/i.test(c)))
      issues.add('图上可以追到线路输出。请确认外接负载和放大器，不能只凭插座判断能否推动耳机或喇叭。');
    if(/(?:左声道输出|电流变化)[^。；\n]{0,14}(?:经\s*R\d+\s*变成|转成[^。；\n]{0,12}电压变化)/.test(facts))
      issues.add('请区分芯片的电压输出和后面的滤波电阻。沿 OUTL 脚核对串联电阻与接地电容的位置。');
  }
  return [...issues].slice(0,3);
}
