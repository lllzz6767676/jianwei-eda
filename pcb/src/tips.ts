import { Part, widthText } from './model';
import { Study, Net, roles, Role, Signal, endName } from './study';
import { partAdvice, routeAdvice } from './coach';
import { portOf } from './edge';
import {netContext} from './circuit';
import {layerAdvice} from './multilayer';

const unique=<T>(items:T[])=>[...new Set(items)];
const names=(parts:Part[],count=3)=>unique(parts.map(p=>p.ref)).slice(0,count).sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true})).join('、');
const connected=(nets:Net[],p?:Part)=>unique(nets.flatMap(n=>n.ends.map(e=>e.part))).filter(t=>t!==p);
const partsOf=(s:Study,types:Role[])=>s.steps.filter(p=>types.includes(s.role(p)));
const byKind=(nets:Net[],kind:Signal)=>nets.filter(n=>n.kind===kind);
const padName=(p:Part,pads:string[])=>p.ref+' 的 '+unique(pads).join('、')+' 脚';
const pickAnchor=(s:Study,p:Part)=>{
  const ends=s.anchors(p),first=ends[0];
  if(!first)return '';
  const pads=ends.filter(e=>e.part===first.part&&e.pad.net&&!/^([ADP]?GND|VSS)/i.test(e.pad.net)).map(e=>e.pad.num).filter(Boolean);
  return pads.length?padName(first.part,pads.slice(0,3)):first.part.ref;
};
const isTypeC=(p:Part)=>/TYPE[\s_-]?C|USB[\s_-]?C/i.test(p.model+' '+p.value+' '+p.footprint);
const usb=(p:Part)=>isTypeC(p)||/USB/i.test(p.ref+p.model+p.footprint);
function sensitive(s:Study,except?:Part){
  const targets=partsOf(s,['crystal','feedback','filter']).filter(t=>t!==except);
  const crystals=targets.filter(t=>s.role(t)==='crystal');
  return crystals.length?'晶振 '+names(crystals,2)+' 和模拟输入':targets.length?'采样或反馈器件 '+names(targets,2):'晶振和模拟输入';
}
function noisy(s:Study){
  const fast=s.routes.filter(n=>['时钟','开关节点'].includes(n.kind)).map(n=>n.name);
  const coils=partsOf(s,['coil']).filter(p=>s.for(p).some(n=>n.kind==='开关节点'));
  return [...fast.slice(0,2),...(coils.length?['电感 '+names(coils,2)]:[])].join('、')||'时钟、PWM 和开关电源';
}
function realConflict(s:Study,n:Net){
  const parallel=s.findings.find(f=>(f.net===n.name||f.other===n.name)&&f.title.includes('近距离并行'));
  if(!parallel)return '';
  const other=parallel.net===n.name?parallel.other:parallel.net;
  return other?'已发现与 '+other+' 靠得很近的平行段，尽量拉开或缩短。':'';
}
export function partTip(s:Study,p:Part){
  const role=s.role(p),a=partAdvice(s,p),anchor=pickAnchor(s,p),port=portOf(p);
  const links=s.for(p),diff=byKind(links,'差分'),osc=byKind(links,'晶振');
  const related=(kind:Role,nets=links)=>connected(nets,p).filter(t=>s.role(t)===kind);
  const chips=connected(diff,p).filter(t=>['mcu','chip'].includes(s.role(t)));
  const crystals=related('crystal',osc),caps=related('load',osc).filter(c=>!c.assembly);
  const smdPort=role==='port'&&usb(p);
  const header=role==='port'&&p.pads.length>1&&p.pads.every(pin=>pin.drill)&&/排针|排母|HEADER|HDR-|PZ2|^H\d|^J\d/i.test(p.ref+' '+p.footprint+' '+p.model+' '+p.value);
  let label:string=roles[role],where=a.where,avoid=a.avoid,wire=a.extra,why=a.why;
  if(smdPort){
    label=isTypeC(p)?'Type-C 接口':'USB 接口';
    const vertical=/立贴|立式|垂直|vertical|top.entry/i.test(p.value+p.model+p.footprint);
    where=vertical?'放在上方能插线的位置，给插头留出高度。':'放在方便插线的板边，开口朝外。';
    avoid='插头前方别放排针和高元件，留意外壳凸台。';
    wire=diff.length?'D+、D− 成对走'+(chips.length?'到 '+names(chips,1):'')+'，绕开'+sensitive(s)+'。':
      '电源和地就近引出，避开晶振和小信号线。';
    why='接口先对齐外壳开口，再看插头能否完整插入和拔出。';
  }else if(header){
    const long=p.pads.length>=8;
    const peers=related('port').filter(t=>t.model===p.model&&t.pads.length===p.pads.length);
    label=port?.kind==='bent'?'弯排针':long?'排针':'直排针';
    where=port?.kind==='bent'?'放在方便接线的板边，弯针朝外。':long?
      '沿板边放，'+(peers.length?'与 '+names(peers,1)+' 平行，':'')+'对齐底板孔位。':
      '放在便于插拔跳线帽的位置，给手指留空间。';
    const sockets=partsOf(s,['port']).filter(t=>t!==p&&usb(t));
    avoid='别挡住'+(sockets.length?' '+names(sockets,2)+' 的插拔通道':'相邻接口和安装孔')+'。';
    wire=diff.length?(diff.some(n=>/USB|^D[+-]/i.test(n.name))?'USB ':'')+'差分线也接到这里，先核对是否需要这条支路。':
      osc.length?'晶振网络也接到这里，核对是否需要引到排针。':
      '给电源和信号各留出口，别让信号绕过整排焊盘。';
  }else if(role==='mcu'){
    const ports=related('port',diff).filter(usb);
    where='优先放在板中部，给四周引脚留出走线空间。';
    if(crystals.length)where='放在板中部，给 '+names(crystals,2)+' 留出紧挨振荡脚的位置。';
    avoid='别让大电流回路或开关电源穿过晶振和采样区。';
    wire=ports.length?'让 USB 信号朝 '+names(ports,1)+' 引出，去耦电容贴近各个电源脚。':'先接去耦和时钟，再从各侧引出普通信号。';
  }else if(role==='crystal'||role==='load'){
    where=role==='crystal'?(anchor?'靠近 '+anchor:'靠近芯片的振荡脚')+(caps.length?'，和 '+names(caps,2)+' 放在一起。':'。'):
      (anchor?'靠近 '+anchor:'贴近振荡脚')+(crystals.length?'，紧挨 '+names(crystals,1)+'。':'，紧挨对应晶振。');
    avoid='远离 '+noisy(s)+'，别让高速线从晶振下方穿过。';
    wire=role==='load'?'接到对应的晶振线上，地端就近回地。':'两条振荡线尽量短，少打过孔，不绕远路。';
  }else if(role==='reset'){
    where=anchor?'贴近 '+anchor+'，放在芯片端。':'贴近芯片的复位输入脚。';
    avoid='复位线别与 '+noisy(s)+' 长距离并排。';
    wire='复位脚与电容之间用短线，电容另一端就近接地。';
  }else if(role==='decouple'){
    const target=s.anchors(p)[0];
    where=anchor&&target&&s.role(target.part)!=='port'?'优先靠近 '+anchor+'，电源端朝向该脚。':'紧靠所服务的电源脚，先核对对应负载。';
    if(target&&s.role(target.part)==='mcu'&&target.part.pads.filter(a=>a.net===target.pad.net).length>1)
      where='分散放在 '+target.part.ref+' 的各个电源脚旁，优先贴近供电脚。';
    avoid='别隔着排针或一排过孔，也别挤占晶振区。';
    wire='电源脚到电容尽量短，地端就近接到地平面。';
    if(target&&s.outputEnd(target)){
      where='先核对电感输出端 '+endName(target)+' 到电容及地的回路，按稳压器手册检查反馈取样点。';
      wire='电感输出到电容的回路要紧凑，反馈取样线避开开关节点。';
    }else if(target&&s.role(target.part)==='port'){
      where='同网邻近接口为 '+endName(target)+'。先确认是否用于接口端滤波，再核对供电与回地路径。';
    }
  }else if(role==='ldo'){
    where='放在电源入口和负载之间，留出散热空间。';
    avoid='远离'+sensitive(s)+'，别让大电流经过采样区。';
    wire='输入、输出电容分别贴近对应引脚，回地路径要短。';
  }else if(role==='button'){
    where='放在手能按到的位置，对齐外壳按键。';
    avoid='避开插头、排针和过高的器件，留出按压行程。';
    wire=links.some(n=>n.kind==='复位')?'复位线远离 '+noisy(s)+'，滤波电容放在芯片端。':'控制线尽量短，远离快速时钟。';
  }else if(role==='control'&&anchor){
    where='优先靠近 '+anchor+'，先核对电阻的用途。';
    avoid='给'+sensitive(s)+'留出空间。';
    wire=diff.length?'检查差分线上的支路，尽量缩短分叉。':'支路尽量短，给主信号留出通道。';
  }else if(role==='limit'){
    where=anchor?'放在 '+anchor+' 附近。':'靠近对应的指示灯。';
    avoid='不要挤占晶振、去耦和接口的空间。';
  }
  const conflict=s.portIssues.get(p.id);
  if(conflict)avoid=conflict+'。';
  if(p.locked&&!where.startsWith('已锁定'))where='已锁定，先核对结构要求。'+where;
  const nets=unique([...diff,...osc,...links.filter(n=>n.kind==='复位'),...s.related(p),...links]);
  return {label,where,avoid,wire,why,nets,path:a.path};
}
export function netTip(s:Study,n:Net){
  const guide=routeAdvice(n),ends=connected([n]);
  const ofRole=(r:Role)=>ends.filter(p=>s.role(p)===r);
  const sockets=ofRole('port').filter(usb),headers=ofRole('port').filter(p=>!usb(p));
  const chip=ofRole('mcu')[0]||ofRole('rtc')[0]||ofRole('chip')[0];
  const legs=chip?n.ends.filter(e=>e.part===chip).map(e=>e.pad.num):[];
  const source=chip?padName(chip,legs):'芯片引脚';
  const pin=(part?:Part)=>{
    const end=part&&n.ends.find(e=>e.part===part);
    return end&&end.pad.num?endName(end):part?.ref;
  };
  const twoEnds=n.ends.length===2?n.ends.map(endName).join(' 和 '):'';
  const crystal=ofRole('crystal')[0];
  let how=guide.how,avoid=guide.avoid,width=guide.width,why='';
  if(n.kind==='差分'){
    const pair=n.pair?(n.inferredPair?'按网名推测与 ':'与 ')+n.pair+' 成对':'两根线成对';
    const link=sockets[0]&&chip&&legs.length===1?sockets[0].ref+' 到 '+pin(chip)+'，':'';
    how=link+pair+'同层走，间距稳定，地平面连续。';
    avoid='绕开'+sensitive(s)+'，不跨地缝。';
    if(sockets.length&&headers.length)avoid+=' 核对到 '+names(headers,2)+' 的支路。';
    width='按实际叠层和差分阻抗定线宽、线距。';
    why='两条线经过相似的环境，有助于减少不对称干扰。';
  }else if(n.kind==='晶振'){
    const cap=ofRole('load').find(c=>!c.assembly);
    how=source+'到 '+(pin(crystal)||'晶振')+' 尽量短直，'+(cap?pin(cap)+' 就近接入。核对振荡回路、负载电容与接地，':'核对振荡回路，')+'少打过孔。';
    avoid='远离 '+noisy(s)+'，别并排走。';
    if(headers.length)avoid+=' 核对到 '+names(headers,2)+' 的支路。';
    why='长支路会增加寄生电容，也更容易引入干扰。';
  }else if(n.kind==='复位'){
    const cap=ofRole('reset').find(c=>!c.assembly);
    how=cap&&cap.pads.length===2&&s.for(cap).some(t=>t.kind==='地')?
      '用短线连接 '+source+'和 '+pin(cap)+'，'+cap.ref+' 另一端就近接地。':'复位线尽量短，滤波元件靠近复位脚。';
    avoid='别和 '+noisy(s)+' 长距离并排。';
    why='复位线受到干扰可能引起误复位。';
  }else if(n.kind==='时钟'||n.kind==='开关节点'){
    avoid='绕开'+sensitive(s)+'，不要贴着复位线走。';
    if(n.kind==='时钟'&&twoEnds)how=twoEnds+' 之间尽量短直，下方保持连续地平面。';
  }else if(n.kind==='模拟'||n.kind==='反馈'){
    avoid='远离 '+noisy(s)+'，不要贴着大电流回路走。';
  }else if(n.kind==='供电'){
    how='先走电源主干，再从主干分到各个负载，减少绕行。';
    avoid='别从晶振、反馈或模拟采样区穿过。';
    const alias=s.findings.find(f=>(f.net===n.name||f.other===n.name)&&f.title.includes('是不同网络'));
    if(alias)avoid=alias.title+'，避免误接。绕开模拟采样区。';
    width='按实际电流、铜厚、温升和压降定宽。';
  }else if(n.kind==='数字'){
    if(twoEnds)how=twoEnds+' 之间尽量直连，保持回流路径连续。';
    if(/SWDIO/i.test(n.name))avoid='别和调试时钟长距离紧贴并行，绕开'+sensitive(s)+'。';
    else if(/BOOT/i.test(n.name))avoid='远离时钟和开关节点，别让启动配置脚受到干扰。';
    else if(/(?:UART|USART).*RX/i.test(n.name))avoid='避开时钟和开关节点，接到接口前核对对端 TX。';
    else if(/(?:UART|USART).*TX/i.test(n.name))avoid='绕开'+sensitive(s)+'，接到接口前核对对端 RX。';
    else avoid='绕开'+sensitive(s)+'，减少与时钟线并行。';
  }else if(n.kind==='普通'){
    if(twoEnds)how='先核对 '+twoEnds+' 的用途与电流，再确定路径。';
    width='确认用途和电流后再定宽。';
  }
  const rule=n.rule?.def;
  if(['数字','时钟','晶振','复位','模拟'].includes(n.kind)){
    width=rule?'工程默认 '+widthText(rule)+'，按信号要求复核。':'先查工程规则和器件手册。';
  }
  const real=realConflict(s,n);
  if(real)avoid=real;
  const context=netContext(s,n);
  if(n.inferredPair)why='按网名和接线推测配对，请在 EDA 核对实际差分规则。'+why;
  if(n.inferredKind&&n.kind==='开关节点')why='依据电感与电源芯片接线推测，请先核对开关脚。'+why;
  if(n.gate)width='按栅极脉冲电流与回路电感核对，避免沿用逻辑线默认值。';
  return {how:(context||how)+layerAdvice(s,n),avoid,width,why,specific:!!context,parts:ends,ends:n.ends.map(endName)};
}
