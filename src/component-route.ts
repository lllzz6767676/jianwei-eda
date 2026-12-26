import type {Card} from './reader';
import type {CircuitIndex} from './circuit';
import {atlas,conflict,isSocket,type Port} from './functional-map';
import {routeLabel} from './switch-path';
import {boardAudit} from './lab-contacts';
import {installed,rail,resistText} from './rewire-graph';

// The card and assembly review may have different levels of evidence. Retain
// every safety warning and the original assembly decision. Only annotate
// unknown roles and generic summaries from this exact circuit revision.
export function componentRoute(ix:CircuitIndex,key:string,card:Card){
 if(card.kind!=='component'||!key.startsWith('component:')||card.assembly?.designIssue||
    card.assembly?.excluded||card.assembly?.omissionReview||card.assembly?.role!=='unknown')return;
 const id=key.slice(10),c=ix.components.get(id);
 if(!c||!installed(c)||c.symbolConflict)return;
 const d=atlas(ix),ps=d.byPart.get(id)??[],a=boardAudit(ix);
 if(!ps.length||ps.some(p=>d.bad(p.net))||conflict(a,ps.map(p=>p.net)).length)return;
 const others=(p:Port)=>(d.byNet.get(p.net)||[]).filter(t=>t.id!==id&&!d.part(t).symbolConflict);
 const line=(p:Port)=>p.tag+' · '+p.signal;
 const describe=(p:Port)=>{
  const peers=others(p);
  return line(p)+(peers.length?' 同网 '+peers.slice(0,3).map(t=>t.tag).join('、')+(peers.length>3?' 等 '+peers.length+' 脚':''):' 未见其他在装端点');
 };
 const find=(re:RegExp)=>{
  const all=ps.filter(p=>re.test(p.name.toUpperCase()));
  return all.length===1?all[0]:undefined;
 };
 const separate=(ports:Port[])=>new Set(ports.map(p=>p.net)).size===ports.length;
 const f=[c.model,c.value,c.partLabel,c.description].filter(Boolean).join(' ').toUpperCase();
 const say=(title:string,why:string,check:string,paths=ps,loss?:string)=>{
  const labels=paths.slice(0,6).map(describe);
  return {title,beginner:why+' '+check,engineer:labels.join('。')+'。'+check,check,loss,labels};
 };
 const sw=d.stages.find(s=>s.selector?.owner===id)?.selector;
 if(sw){
  const trace=sw.rows.map(r=>r.bits+'　'+(r.excluded||r.links.map(([,p])=>routeLabel(sw,p)).join(' ＋ ')||'两路片内高阻')).join('\n');
  const subject=sw.commons.map(t=>routeLabel(sw,t)).join(' 和 ');
  const result=say('双路三选一开关',c.ref+' 给 '+subject+' 这两条线一起换通路。两条线只能一起选，不能各选各的。'+sw.warnings.join(''),
   '要知道现在接到了哪里，得同时看 '+sw.controls.map(p=>p.tag).join(' 和 ')+' 的电平。',sw.controls.concat(sw.commons),'不装会失去两组片内选通路径，外部并线仍可能连通。');
  result.engineer=subject+' 分别接 D1、D2。按 '+sw.controls.map(p=>p.tag).join('、')+' 的位序选通。\n'+trace+'\n'+sw.warnings.join('')+'供电和实时电平待核实。';
  return result;
 }
 if(d.notes.has(id))return say('接线待核',d.notes.get(id)!,'先核对同版脚表及装配状态。');
 if(ps.length===2&&separate(ps)&&!c.resistorSections){
  const sig=ps.find(p=>!d.power(p)),railPin=ps.find(p=>d.power(p));
  if(sig&&railPin){
   const controls=d.stages.flatMap(s=>s.selector?.controls.filter(p=>p.net===sig.net)
    .map(p=>({p,sw:s.selector!}))??[]);
   const edge=d.g.edges.get(sig.net)?.find(e=>e.from.part.id===id&&e.type==='R'&&e.to.net.id===railPin.net);
   if(controls.length===1&&edge?.value&&edge.value>0){
    const {p,sw}=controls[0],i=sw.controls.indexOf(p),up=d.power(railPin)==='vcc';
    if(sw.rails[up?0:1].net===railPin.net&&!sw.warnings.length&&!conflict(a,sw.ports.map(t=>t.net)).length){
     const bias=up?'上拉':'下拉',other=sw.controls[1-i],R=resistText(edge.value);
     const check='核对 '+p.tag+' 的外部驱动和 '+other.tag+' 的电平，再判断两路选通状态。';
     const loss='少了从 '+railPin.signal+' 到 '+p.tag+' 的 '+R+' '+bias+'。其他驱动仍可能决定控制电平。';
     const result=say('选通控制脚'+bias,c.ref+' 把 '+p.tag+' 接到 '+railPin.signal+'。外部没有驱动、其他支路影响可忽略时，这只脚会偏向'+(up?'高':'低')+'电平，影响两路信号的去向。',check,[sig,railPin],loss);
     result.engineer=p.tag+' 是第 '+(i+1)+' 个选择位。'+line(sig)+' 经 '+R+' 接 '+line(railPin)+'，构成'+bias+'。'+
      '按 '+sw.controls.map(t=>t.tag).join('、')+' 排列，若此位为 '+Number(up)+'，接线允许的组合有 '+
      sw.rows.filter(r=>!r.excluded&&r.bits[i]===String(Number(up))).map(r=>r.bits).join('、')+'。'+check;
     return result;
    }
   }
  }
 }
 const ground=find(/^(?:GND|VSS)$/),supply=find(/^(?:VCC|VDD)$/),input=find(/^(?:IN|VIN)$/),output=find(/^(?:OUT|VOUT)$/),en=find(/^(?:EN|CE)$/);
 if(card.chip?.title.includes('稳压')&&ground&&input&&output&&en&&d.power(ground)==='gnd'&&d.power(input)!=='gnd'&&
    d.power(output)!=='gnd'&&separate([ground,input,output,en])){
  return say('带使能的稳压支路',c.ref+' 从 '+input.signal+' 取电，输出接 '+output.signal+'，'+en.signal+' 接到使能端 '+en.tag+'。',
   '先查使能电平、输入压差和输出负载。复用脚名不能说明当前已使能。',[en,input,output,ground]);
 }
 if(!card.needsModelSummary)return;
 const signal=ps.filter(p=>!d.power(p));
 if(/(?:^|[^A-Z])(?:ESD|TVS)(?:[^A-Z]|$)/.test(f)&&ground&&supply&&d.power(ground)==='gnd'&&
    signal.length>=2&&signal.every(t=>/^IO\d+$/i.test(t.name)&&others(t).length>=2)&&separate([ground,supply,...signal])){
  return say('信号线瞬态保护候选',c.ref+' 并接在 '+signal.map(t=>t.signal).join('、')+' 上。去掉这颗器件，同网信号接线还在，少了这条保护支路。',
   '查钳位方向、参考电源和结电容，接线无法证明防护等级。',[...signal,supply,ground]);
 }
 const pivot=find(/^P$/),first=find(/^O$/),second=find(/^S$/);
 if(ps.length===3&&/(?:^|[^A-Z])SPDT(?:[^A-Z]|$)/.test(f)&&pivot&&first&&second&&separate(ps)){
  return say('单刀双掷候选',c.ref+' 按符号 P 为公共端试读。一个位置把 '+pivot.signal+' 接至 '+first.signal+'，另一个位置接至 '+second.signal+'。',
   '按实物脚表确认公共端及拨动方向，当前挡位未知。',[pivot,first,second]);
 }
 if(ps.length===2&&separate(ps)){
  const [p,q]=ps;
  const bridges=others(p).filter(t=>others(q).some(z=>z.id===t.id)&&d.byPart.get(t.id)?.length===2);
  const bypass=bridges.length?'同跨两网的还有 '+bridges.map(t=>t.ref).join('、')+'，需另查通断。':'';
  if(/JUMPER|SOLDER[ _-]?LINK/.test(f))return say('可选跨接',c.ref+' 闭合时把 '+p.signal+' 与 '+q.signal+' 并在一起，断开只移除这条跨接。'+bypass,
    '核对焊桥和默认铜连。未焊元件也可能仍有铜连。');
  if(/(?:^|[^A-Z])PPTC(?:[^A-Z]|$)/.test(f))return say('自恢复保险丝候选',c.ref+' 位于 '+p.signal+' 与 '+q.signal+' 之间。'+bypass,
    '检查是否有旁路绕过限流支路，并按温度核对保持电流。');
  if(/SPST|PUSH[ -]?BUTTON|MOMENTARY/.test(f)&&signal.length===1&&ps.some(t=>d.power(t)==='gnd')){
   const t=signal[0];
   return say('对地开关',c.ref+' 的触点闭合时，'+line(t)+' 被接到地。断开后，电平由其他支路决定。',
    '查该网的上拉和输入有效极性，再判断闭合会触发什么。',[t,...ps.filter(x=>x!==t)]);
  }
  const pos=find(/^(?:A|ANODE)$/),neg=find(/^(?:C|K|CATHODE)$/);
  if(pos&&neg&&/(?:^|[^A-Z])LED(?:[^A-Z]|$)/.test(f))return say('发光指示支路',
   c.ref+' 正向导通时，电流从 '+pos.signal+' 经阳极 '+pos.tag+' 流向阴极 '+neg.tag+' 所在的 '+neg.signal+'。',
   '沿两端查限流电阻和回流条件，只有正向电流足够时才发光。',[pos,neg]);
 }
 if(isSocket(c)||/CONNECTOR|HEADER/.test(f)){
  const useful=signal.filter(t=>others(t).length);
  const controls=useful.filter(p=>/SWD|RESET|BOOT|ENABLE|[\\/]EN$/.test((p.name+' '+p.signal).toUpperCase()));
  const pair=useful.filter(p=>/^(?:USB[_-]?)?D[+-]$/i.test(p.name));
  const linked=useful.filter(p=>others(p).some(q=>d.stages.some(s=>s.selector?.owner===q.id)));
  const ports=[...new Set([...pair,...linked,...controls,...useful])];
  if(!ports.length)return;
  if(pair.length===2&&separate(pair)){
   const cc=[find(/^CC1$/),find(/^CC2$/)].filter((p):p is Port=>!!p);
   const vbus=find(/^VBUS$/);
   const usb=vbus&&cc.length===2&&separate([vbus,...cc,...pair]);
   if(usb){
    const resistors=cc.map(p=>(d.g.edges.get(p.net)??[]).filter(e=>e.type==='R'&&!!e.value&&e.value>0&&rail(e.to.net)==='gnd'&&!e.from.part.symbolConflict));
    const pulls=resistors.every(list=>list.length===1)&&resistors[0][0].from.part!==resistors[1][0].from.part;
    const check='检查配置脚的接法，再判断接口的供电角色。';
    const r=say('USB 接口',c.ref+' 的电源脚接到 '+vbus.signal+'，数据线是 '+pair.map(p=>p.signal).join(' 和 ')+'。'+
     (pulls?'两根配置线各有一颗电阻接地，供电端可以据此识别接入。':''),check,[vbus,...pair,...cc]);
    r.engineer=vbus.tag+' 接 '+vbus.signal+'。'+pair.map(describe).join('。')+'。\n'+(pulls?cc.map((p,i)=>{
     const e=resistors[i][0];return p.name+' 经 '+e.from.part.ref+'（'+e.value+' Ω）接地';
    }).join('，')+'。核实下拉值和实际供电能力。':check);
    return r;
   }
  }
  const mains=ports.slice(0,3);
  return say('接口引出',c.ref+' 把 '+mains.map(p=>p.signal+'（'+p.pin+' 脚）').join('、')+' 引出。'+
    (pair.length===2&&separate(pair)?'这两根数据线需成对核对。':linked.length?'其中有线路接到选通开关，去向随控制电平改变。':''),
    '先查 '+mains[0].tag+' 的对端 '+others(mains[0])[0].tag+'，再核对外接设备方向。',ports);
 }
 if(ps.length>=3&&/JUMPER|SOLDER[ _-]?LINK/.test(f)){
  const rail=ps.filter(p=>d.power(p));
  if(rail.length===1&&separate(ps))return say('多路跨接候选',c.ref+' 的 '+line(rail[0])+' 靠近多条可选跨接支路。'+signal.map(line).join('、')+' 分属不同网络。',
    '逐对核对哪些焊盘由铜皮或焊锡连接，不能仅按焊盘顺序判断通断。');
 }
}
export function enrichCard(ix:CircuitIndex,key:string,card:Card):Card{
 if(card.kind==='component'&&key.startsWith('component:')&&card.engineer===card.beginner){
  const c=ix.components.get(key.slice(10));
  if(c&&!c.symbolConflict&&installed(c)&&!card.assembly?.designIssue&&!card.assembly?.omissionReview){
   const pins=atlas(ix).byPart.get(c.id)??[];
   const name=[c.model,c.value,c.partLabel,c.footprint].join(' ').toUpperCase();
   if(!ix.netsFor(c.id).length){
    const item=/FIDUCIAL/.test(name)?['贴片定位标记','让贴片设备识别板子的位置','检查光学净空、阻焊开窗和拼板基准']:
     /STAND[-_ ]?OFF|MOUNTING[-_ ]?HOLE/.test(name)?['安装位置','用于固定电路板','核对孔径、铜皮间距和机壳接地']:
     /LOGO|FRAME/.test(name)?['图形标记','用于图纸或板面标识','核对图层和丝印范围']:undefined;
    return {...card,beginner:item?c.ref+' 的标注像是'+item[0]+'，'+item[1]+'。图上没有电气连线。':card.beginner,
     engineer:c.ref+' · '+(c.footprint||c.partLabel||'封装未标注')+'，网表中无电气端点。'+(item?item[2]:'检查图页、器件属性及网表导出范围')+'。'};
   }
   if(pins.length===1&&!atlas(ix).bad(pins[0].net)){
    const p=pins[0],peers=(atlas(ix).byNet.get(p.net)||[]).filter(t=>t.id!==c.id);
    return {...card,engineer:p.tag+' 接 '+p.signal+'，同网另有 '+peers.length+' 个在装端点。'+
     (peers.length?'可从 '+peers.slice(0,3).map(t=>t.tag).join('、')+' 复核。':'请核实板外连接。')+(card.assembly?.verify||'')};
   }
  }
 }
 const r=componentRoute(ix,key,card);
 if(!r||!card.assembly)return card;
 const assembly={...card.assembly,verify:r.check,...r.loss?{loss:r.loss}:{}};
 return {...card,assembly,beginner:r.beginner,engineer:r.engineer,evidence:[...new Set([...r.labels,...card.evidence])]};
}
