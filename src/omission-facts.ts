import {bindManual} from './active-manual';
import {atlas,type Port} from './functional-map';
import {unmatchedPath} from './lab-contacts';
import {installed,nominalOhms} from './rewire-graph';
import {kind} from './explanations';

type Board=ReturnType<typeof atlas>;
const named=(p:Port)=>!!p.name&&p.pin!==p.name;
const list=(ps:Port[])=>ps.map(p=>p.tag).join('、');

// Graph vertices are net IDs. A common power net must not pull the entire
// board into a request. First collect local peers, then close only their
// pins that land on a rail of the target. Never add a new net in this step.
export function removalFacts(d:Board,id:string,ids:string[]){
 const rows=ids.map(net=>{
  const all=d.byNet.get(net)!;
  const own=all.filter(p=>p.id===id);
  return {net,own,rail:!!d.power(own[0]),neighbors:all.filter(p=>p.id!==id)};
 });
 const stable=(p:Port)=>installed(d.part(p))&&!d.part(p).symbolConflict&&!d.notes.has(p.id);
 const spans=(p:Port)=>stable(p)&&d.byPart.get(p.id)!.some(x=>x.net!==p.net&&ids.includes(x.net));
 const priority=(p:Port)=>Number(spans(p))*4+Number(stable(p))*2+Number(named(p));
 const limited=(ports:Port[])=>ports.length<=6?ports:ports.slice().sort((a,b)=>priority(b)-priority(a)).slice(0,6);
 const locals=new Set(rows.flatMap(r=>r.rail?[]:limited(r.neighbors).map(p=>p.id)));
 const bridge=(p:Port)=>d.byPart.get(p.id)?.length===2&&['resistor','capacitor'].includes(kind(d.part(p)));
 const twin=(p:Port)=>{
  const legs=d.byPart.get(p.id)!;
  return legs.length===ids.length&&new Set(legs.map(t=>t.net)).size===ids.length&&legs.every(t=>ids.includes(t.net));
 };
 const slices=rows.map(({own,rail,neighbors})=>{
  const kept=limited(rail?neighbors.filter(p=>locals.has(p.id)&&stable(p)&&(bridge(p)||twin(p))):neighbors);
  return {own,rail,kept,shown:own.concat(kept),more:neighbors.length>kept.length,hidden:neighbors.length-kept.length};
 });
 const anchors=['只取消器件装配，全部焊盘及同网铜线保留。下列“失去”仅指器件本体的脚。其余器件按图，实际装配、固件和工作状态未经验证。'];
 // A cut that leaves exactly one physical terminal on a non-rail net
 // cannot close a DC loop through a two-terminal passive on that net.
 // Count the original endpoints as well as the active, bounded slice.
 const stubs:Port[]=[];
 const peers=new Map<string,Port[]>();
 for(const [i,s] of slices.entries()){
  anchors.push('N'+(i+1)+' '+s.own[0].signal+' 失去 '+list(s.own)+'，同网保留 '+(s.kept.length?list(s.kept):'焊盘')+(s.more?' 等，另有 '+s.hidden+' 个未展开端点':''));
  const lone=s.kept[0];
  if(lone&&!s.rail&&!s.more&&s.kept.length===1&&stable(lone)&&d.net(lone.net).endpoints.length===s.own.length+1&&
     d.byPart.get(lone.id)?.length===2&&d.byPart.get(lone.id)!.every(t=>!d.bad(t.net))&&
     (bridge(lone)||kind(d.part(lone))==='led'||/^(?:LED|D)\d+$/i.test(lone.ref)&&/^(?:A|K|C|ANODE|CATHODE)$/i.test(lone.name||lone.pin))){
   stubs.push(lone);
   anchors[anchors.length-1]+='。全图按此装配只剩 '+lone.tag+' 一个器件端点，该侧没有第二个器件端点。仅凭另一端接线不能使 '+lone.ref+' 形成稳态电流，外接及漏电另计';
  }
  for(const p of s.kept)peers.set(p.id,[...peers.get(p.id)??[],p]);
 }
 const pairs:{ref:string;ends:Port[]}[]=[];
 let jumperBias=false;
 const bridges:string[]=[],boundary:string[]=[],parallel:Port[]=[];
 const part=d.part(rows[0].own[0]),type=kind(part);
 for(const ps of peers.values()){
  const p=ps[0],legs=d.byPart.get(p.id)!;
  if(!stable(p))continue;
  if(new Set(ps.map(t=>t.net)).size===2&&bridge(p)){
   pairs.push({ref:p.ref,ends:ps});
   const resistor=kind(d.part(p))==='resistor';
   bridges.push(p.ref+(resistor?' 电阻':' 电容')+'的两端仍在 '+ps.map(t=>t.tag+' 所在 '+t.signal).join(' 和 '));
   if(resistor&&ids.length===2)parallel.push(p);
   continue;
  }
  // Off-slice boundary conditions: only net labels of the same peer.
  // No extra device, contact number or hidden board ID is disclosed.
  const outside=legs.filter(t=>!ids.includes(t.net));
  if(!outside.length||new Set(outside.map(t=>t.net)).size>3||boundary.length>=6||outside.some(t=>d.bad(t.net)||d.g.cautions(t.net).uncertain)||
     unmatchedPath(d.g.ix,outside.map(t=>t.net)).length)continue;
  if(legs.length===2&&ps.length===1){
   pairs.push({ref:p.ref,ends:legs});
   boundary.push(p.ref+' 两端网名为 “'+p.signal+'” 和 “'+outside[0].signal+'”');
  }else if(['G','D','S'].every(n=>legs.some(t=>n===t.name.toUpperCase()))){
   const terminals=['D','S'].map(n=>[...new Set(legs.filter(t=>t.name.toUpperCase()===n).map(t=>t.signal))]);
   if(terminals.every(a=>a.length===1))boundary.push(p.ref+' 漏极在 '+terminals[0][0]+'，源极在 '+terminals[1][0]+'，不假设导通');
  }else if(/jumper|跳线|焊桥/i.test([d.part(p).model,d.part(p).partLabel].join(' '))){
   const rails=outside.filter(t=>d.power(t)==='vcc'),other=outside.find(t=>!d.power(t));
   if(type==='resistor'&&rails.length===1&&ps.length===1&&outside.length===2&&!d.power(p)&&other&&legs.length===3&&new Set(legs.map(t=>t.net)).size===3){
    jumperBias=true;
    boundary.push(p.ref+' 跳线状态未知。仅在 '+p.signal+' 经该跳线接至 '+rails[0].signal+' 时，原电阻才可从该侧取得上拉。另一个端点在 '+other.signal+'，不将其视为上拉电源或串联必经点');
   }else boundary.push(p.ref+' 其他网络 '+outside.map(t=>t.signal).join('、')+'，跳线状态未知');
  }
 }
 if(bridges.length)anchors.push('仍跨两个网络的其他器件（不等于直连） '+bridges.join('，'));
 if(boundary.length)anchors.push('邻件的边界接线（只列网名，不提供额外脚号） '+boundary.join('，'));
 const conflicts=new Set<string>();
 for(const {ends} of pairs)for(const p of ends){
  const key=p.signal.replace(/[^A-Za-z0-9]/g,'');
  const i=ids.findIndex((_,j)=>'N'+(j+1)===key);
  if(i>=0&&ids[i]!==p.net)conflicts.add('“'+p.signal+'”是原始网名，绝不能写成引用号 '+key+'（'+rows[i].own[0].signal+'）');
 }
 if(conflicts.size)anchors.push('防止混淆 '+[...conflicts].join('。'));
 let prompt='',connection='',manual='';
 let group:{same:boolean;before:number;after:number;refs:string[]}|undefined;
 const legs=d.byPart.get(id)!;
 const setting=slices.find(s=>!s.rail&&s.kept.some(p=>/^(?:PROG|ISET|ILIM|SET|RSET)$/i.test(p.name)));
 const names=new Set(legs.map(p=>p.name.toUpperCase()));
 if(type==='resistor'&&legs.length===2&&ids.length===2){
  if(parallel.length){
   const other=parallel.map(t=>d.part(t)),values=[part,...other].map(c=>nominalOhms(c.value||c.partLabel));
   const refs=[part,...other].map(c=>c.ref).join('、');
   if(values.every((x):x is number=>x!==undefined&&x>0&&Number.isFinite(x))){
    const eq=(r:number[])=>Number((1/r.reduce((a,b)=>a+1/b,0)).toPrecision(5));
    const before=eq(values),after=eq(values.slice(1));
    if(Number.isFinite(after)&&before>0){
     const same=values.every(n=>n===values[0]);
     group={same,before,after,refs:[part,...other].map(c=>c.ref)};
     anchors.push((same?'单颗标称值相同，均为 '+values[0]+' Ω。':'')+'仅 '+refs+' 这组并联电阻，按标称值 1/Σ(1/R)，少装前 '+before+' Ω，少装后 '+after+' Ω。非整网等效或实测值。');
    }
   }
   prompt='给出这组电阻已知的标称等效变化，区分单颗阻值，不能外推到全网或排除其他路径。';
  }else if(rows.some(t=>t.rail)&&setting){
   if(!setting.more&&setting.kept.length===1&&d.net(setting.own[0].net).endpoints.length===2)
    anchors.push('图纸上 '+setting.own[0].signal+' 仅有本电阻和 '+setting.kept[0].tag+'。少装后该网无其他外接设定支路。芯片内部行为不在网表中。');
   prompt='解释设定脚的外接条件变化。核对手册中无外接电阻时的行为，不猜电流值或运行状态。';
   // Bind a real device rule only after checking the pin table, package,
   // unique endpoint, complete bias branch and the exact VSS return net.
   const peer=setting.kept[0],owner=d.part(peer);
   const b=bindManual(d.g,owner,peer.pin),rule=b?.card.floatingProgram;
   const other=legs.find(t=>t.net!==peer.net),ohms=nominalOhms(part.value||part.partLabel);
   if(rule&&b&&!b.conflict&&b.role==='PROG'&&stable(peer)&&!setting.more&&setting.kept.length===1&&
      d.net(peer.net).endpoints.length===2&&ohms!==undefined&&ohms>0&&other&&d.power(other)==='gnd'&&
      b.term.get('VSS')?.net.id===other.net&&['STAT','VBAT','VDD'].every(x=>b.term.has(x))&&
      [...b.term.values()].every(t=>!d.bad(t.net.id))&&!unmatchedPath(d.g.ix,[...b.term.values()].map(t=>t.net.id)).length){
    manual=rule.source;
    anchors.push('已按型号、封装和脚表匹配 '+b.mark+'，'+peer.tag+' 是 PROG，VSS 与本电阻接地端同网。'+manual+' 规定：'+rule.rule+' 实板有无外部连接仍需核对。');
    prompt='使用所给手册规则，必须写明若实板 PROG 浮置则该芯片禁用充电，核对有无外接设定。将手册条件与图纸事实分开，不报电流值。';
   }
  }else if(rows.some(t=>d.power(t.own[0])==='vcc')&&slices.some(s=>!s.rail&&s.kept.some(p=>/^(?:N?RST|N?RESET|RESET_N|MCLR)$/i.test(p.name)))){
   prompt='解释复位上拉少了一路，核对其他复位源及片内偏置。对其他供电与驱动不作结论。';
  }else if(rows.some(t=>t.rail)){
   prompt='若是供电到控制脚的电阻，说明少了哪条上拉偏置。若串在发光器件供电路径，说明限流供电改变。';
  }else if([...peers.values()].some(([p])=>/jumper|跳线|焊桥/i.test([d.part(p).model,d.part(p).partLabel].join(' ')))){
   // State both ends before considering any optional jumper position.
   connection=legs.map(t=>t.tag+' 所在网 '+t.signal).join(' 和 ');
   prompt=jumperBias?'写出原上拉需要通过跳线接通的两个网名。少装后核对信号侧有无外部偏置。':'指出跳线接通时原支路需要什么条件，少装后核对外部偏置。';
  }
 }else if(['G','D','S'].every(n=>names.has(n))){
  prompt='区分栅极控制和漏源功率路径。核对剩余的功率通路，外围阻容不能替代开关，少装后没有栅极可驱动。';
 }else if(['STAT','PROG','VBAT'].every(n=>names.has(n))){
  prompt='只讨论充电控制、设定及指示驱动，保留电池接入。核对电池网其他充电来源，不扩展芯片能力。';
 }else if(type==='regulator'){
  prompt='稳压器不在，使能脚也不存在，剩余偏置不提供稳压。核对输出网其他电源。';
 }else if(legs.some(p=>named(p))){
  prompt='结合型号和控制脚名解释功能，不把控制端算成供电路径。';
 }
 // A capacitor sharing the signal with a removed bias resistor can
 // affect transients. Its other rail may be outside the verified slice.
 // Never infer that hidden terminal or use it as a DC replacement.
 const capacitors=type==='resistor'&&legs.length===2&&ids.length===2&&rows.some(t=>t.rail)?
  [...new Set(slices.flatMap(t=>t.rail?[]:t.kept.filter(v=>stable(v)&&bridge(v)&&kind(d.part(v))==='capacitor').map(v=>v.ref)))]:[];
 if(capacitors.length){
  anchors.push('信号侧的 '+capacitors.join('、')+' 按理想电容分析，仅考虑充放电瞬态，直流稳态不提供偏置。实际漏电另计。其余电阻能否提供所需偏置取决于另一端及装配。');
  prompt+='明确电容不提供稳态直流偏置，只核对电阻或外部偏置来源，不把电容列为替代项。';
 }
 // Different two-terminal peers on the same net can easily be confused
 // when compressed into a coordinated sentence. Request independent facts.
 if(pairs.some((a,i)=>pairs.slice(i+1).some(b=>a.ends.filter(p=>b.ends.some(q=>q.net===p.net)).length===1&&
    a.ends.some(p=>!ids.includes(p.net))&&b.ends.some(p=>!ids.includes(p.net)))))
  prompt+='同网邻件若写另一端须逐件分句，禁用并列缩写。';
 const functional=(p:Port)=>/^(?:FB|VFB|VREF|PROG|SET|ISET|ADJ|RESET|EN|CE|G|B|IN|OUT|SDA|TX|RX|D\d+)$/i.test(p.name);
 const merit=(s:typeof slices[number])=>Number(!s.rail)*32+Number(s.own.some(functional))*16+Number(s.kept.some(functional))*8+Number(s.kept.some(p=>stable(p)&&named(p)))*4+
  Number(s.own.some(named))*2+Number(s.kept.length>0);
 const focus=slices.slice().sort((a,b)=>merit(b)-merit(a))[0].own[0];
 const dangling=stubs.filter(p=>!bridge(p));
 if(dangling.length){
  const item=dangling[0];
  prompt+='点明 '+item.ref+' 缺的是 '+item.tag+' 所在网 '+item.signal+' 这一侧的回路，避免用“该侧”指代。';
 }
 // Negation marks are part of the pin name. Avoid fusing the design
 // signal name with the manufacturer's port label.
 if(slices.some(s=>s.shown.some(p=>/[~!#]/.test(p.name))))prompt+='脚号后省略括号和别名，不要把网名拼进脚名。';
 return {slices,anchors,focus,prompt,pairs,group,dangling,connection,manual,capacitors};
}
