import type { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { connections, groundName, kind, ledPolarity, supplyName, type Explanation } from './explanations';
import { passiveValue, railVoltage } from './calculations';

type Tap={net:Net;endpoint:Endpoint};
const label=(e:Endpoint)=>e.pinName?.trim().toUpperCase()||'';
const pin=(part:Component,p:Endpoint)=>part.ref+'.'+p.pin;
const single=<T>(rows:T[])=>rows.length===1?rows[0]:undefined;
function actual(index:CircuitIndex,net:Net){
  return net.endpoints.filter(e=>{
    const c=index.components.get(e.componentId);
    const probe=c?.model==='SmartPrj_TP_SP_'&&c.description==='测试点'&&e.pin==='X'&&label(e)==='TESTP';
    return !c||!((c.bareTestPad||/^TP[_-]/i.test(c.ref)&&(probe||/^TP[_-]|^TESTPOINT/i.test(c.model)))&&connections(index,c).length===1);
  });
}

// A resistor array is a package, never a single resistor across arbitrary pins.
function edge(index:CircuitIndex,end:Endpoint){
  const c=index.components.get(end.componentId);
  if(!c||c.excluded)return;
  const pads=connections(index,c),sections=c.resistorSections;
  let other:Tap|undefined,name=c.ref;
  if(sections){
    const section=single(sections.filter(s=>s.pins.includes(end.pin)));
    if(!section)return;
    const next=section.pins.find(p=>p!==end.pin);
    if(!next||sections.filter(s=>s.pins.includes(next)).length!==1)return;
    other=single(pads.filter(p=>p.endpoint.pin===next));
    name+=section.name;
  }else if(kind(c)==='resistor'&&pads.length===2){
    other=single(pads.filter(p=>p.endpoint.pin!==end.pin));
  }
  const value=passiveValue(c.value,'R');
  if(!other||!value||!Number.isFinite(value)||pads.filter(p=>p.endpoint.pin===end.pin).length!==1)return;
  return {part:c,name,value,other,proof:name+'（'+end.pin+' ↔ '+other.endpoint.pin+'，'+c.value+'）'};
}
type Edge=NonNullable<ReturnType<typeof edge>>;
function arm(index:CircuitIndex,mid:Net,first:Endpoint){
  const path:Edge[]=[];
  const seen=new Set([mid.id]);
  let endpoint=first;
  for(let step=0;step<4;step++){
    const r=edge(index,endpoint);
    if(!r||seen.has(r.other.net.id))return;
    path.push(r);
    const net=r.other.net;
    seen.add(net.id);
    if(groundName.test(net.name)||supplyName.test(net.name)||/^VIN$/i.test(net.name)){
      return {net,path,sum:path.reduce((a,b)=>a+b.value,0)};
    }
    const peers=actual(index,net);
    if(peers.length!==2)return;
    const next=single(peers.filter(p=>p.componentId!==r.part.id||p.pin!==r.other.endpoint.pin));
    if(!next)return;
    endpoint=next;
  }
}
function divider(index:CircuitIndex,mid:Net,input:Endpoint){
  if(groundName.test(mid.name)||supplyName.test(mid.name))return;
  const ends=actual(index,mid).filter(e=>e!==input);
  if(ends.length!==2)return;
  const a=arm(index,mid,ends[0]),b=arm(index,mid,ends[1]);
  if(!a||!b||groundName.test(a.net.name)===groundName.test(b.net.name))return;
  const [high,low]=groundName.test(a.net.name)?[b,a]:[a,b];
  const chain=[...high.path].reverse().concat(low.path);
  if(new Set(chain.map(r=>r.part.id+':'+r.other.endpoint.pin)).size!==chain.length)return;
  return {high,low,chain};
}
const rounded=(n:number)=>Number(n.toFixed(5)).toString();
export function sensingDivider(index:CircuitIndex,part:Component):Explanation|undefined{
  const sensePin=/^(V?SENSE|SENSE[12])$/;
  if(part.excluded||kind(part)!=='resistor'&&!connections(index,part).some(p=>sensePin.test(label(p.endpoint))))return;
  const found=[];
  // Follow only uninterrupted, two-terminal series joints, never a whole supply bus.
  const possible=new Set(index.netsFor(part.id));
  for(const net of possible){
    if(possible.size>10)return;
    if(net.endpoints.length===2&&!supplyName.test(net.name)&&!groundName.test(net.name)){
      for(const e of net.endpoints){
        const next=edge(index,e);
        if(next)possible.add(next.other.net);
      }
    }
    if(net.endpoints.length!==3)continue;
    const sense=single(net.endpoints.filter(p=>sensePin.test(label(p))));
    const chip=sense&&index.components.get(sense.componentId);
    if(!sense||!chip||chip.excluded||!/^U\d|^IC\d/i.test(chip.ref))continue;
    const d=divider(index,net,sense);
    if(!d||d.chain.some(r=>r.part.resistorSections)||chip!==part&&!d.chain.some(r=>r.part===part))continue;
    const {high,low}=d;
    const top=[...high.path].reverse(),upper=top.map(x=>x.name).join('、'),lower=low.path.map(x=>x.name).join('、');
    const input=pin(chip,sense),v=railVoltage(high.net.name);
    const route=[high.net.name,...top.map(e=>e.name),net.name,...low.path.map(e=>e.name),low.net.name].join(' → ');
    const reset=single(connections(index,chip).filter(p=>p.endpoint.pin==='6'&&/^!?RESET#?$/.test(label(p.endpoint))));
    const supervisor=/^TPS389001DSE[RT]?$/i.test(chip.model)&&sense.pin==='1'&&reset&&reset.net!==net&&
      !groundName.test(reset.net.name)&&!supplyName.test(reset.net.name);
    const k=1+high.sum/low.sum;
    const threshold=supervisor?'按 TI TPS3890 表 5 与式 (2)，电源下降到约 '+rounded(k*1.15)+' V 时触发复位，回升到约 '+rounded(k*1.157)+' V 后还要等复位延时。'+chip.ref+'.6 接 '+reset.net.name+'。':'';
    const at=part.ref+' 和其余电阻一起';
    const feature=high.net.name+(supervisor?' 的复位检测分压':' 的电压检测分压');
    const loss=chip===part?'去掉整颗芯片会失去这一路检测，还需核查它的其他功能。':
      '少装 '+part.ref+' 会断开分压器的'+(high.path.some(r=>r.part===part)?'上半段':'下半段')+'，芯片可能读错电压。';
    const formula='V检测 = V输入 × '+low.sum+' / ('+high.sum+' + '+low.sum+')'+(v?' ≈ '+rounded(v*low.sum/(high.sum+low.sum))+' V（按网名 '+v+' V）':'，输入电压待确认')+'。';
    found.push({functional:true as const,feature,loss,verify:'复核检测阈值、输入电流、电阻误差和实测电压，不能仅凭分压值判定触发条件。',
      beginner:(supervisor?'电源电压太低时，'+chip.ref+' 会发出复位信号。':'')+(chip===part?'这个脚读到的电压比 '+high.net.name+' 低。':at+'把 '+high.net.name+' 的电压按比例降低，送给 '+chip.ref+' 检测。')+loss+'建议保留。',
      engineer:route+'。'+input+'（'+label(sense)+'）接 '+net.name+'。上臂 '+upper+' 共 '+high.sum+' Ω，下臂 '+lower+' 共 '+low.sum+' Ω。忽略输入电流时，'+formula+(threshold||'检测阈值需另查手册。'),
      evidence:[route,input+'（'+label(sense)+'）接 '+net.name,...d.chain.map(e=>e.proof),formula,...(threshold?['TPS389001 标称下降与上升阈值分别为 1.15 V、1.157 V，乘以 (1 + 上臂/下臂)。TI SLVSD65A，第 3、13 页。']:[])]});
  }
  return single(found);
}

// TI LMV358, DGK package, datasheet table 5-1. Require all labelled physical
// pins to agree. A shared net name or a part's location on the page is not proof.
export function dualChannel(index:CircuitIndex,c:Component):Explanation|undefined{
  return dualProof(index,c)?.explanation;
}
// Keep the same physical-pin proof for prose, clickable routes and reverse
// lookup from the controlled device. Never parse labels out of prose.
export function dualProof(index:CircuitIndex,c:Component){
  if(c.excluded||![c.model,c.value].some(v=>/^LMV358IDGK[RT]?$/i.test(v?.trim()||'')))return;
  const pads=connections(index,c);
  if(pads.length!==8)return;
  const map=new Map(pads.map(p=>[p.endpoint.pin,p]));
  const names=[/^(?:1?OUT|OUTA|OUT1)$/, /^(?:-IN|1?IN-|INA-|IN1-)$/, /^(?:\+IN|1?IN\+|INA\+|IN1\+)$/,
    /^(?:GND|V-|VEE|VSS)$/, /^(?:\+IN|2?IN\+|INB\+|IN2\+)$/, /^(?:-IN|2?IN-|INB-|IN2-)$/, /^(?:2?OUT|OUTB|OUT2)$/, /^(?:VCC\+?|V\+|VDD)$/];
  if(names.some((r,i)=>{const p=map.get(String(i+1));return !p||!r.test(label(p.endpoint).replace(/[−–]/g,'-'));}))return;
  const [out,minus,plus,gnd,signal,feedback,drive,vcc]=names.map((_,i)=>map.get(String(i+1))!);
  if(!groundName.test(gnd.net.name)||!supplyName.test(vcc.net.name)||out.net===drive.net)return;
  const facts:string[]=[],plain:string[]=[],effects:string[]=[];
  const d=divider(index,plus.net,plus.endpoint),ref=railVoltage(minus.net.name);
  let control:{threshold:number;reference:number;fet:Component;source:Tap;drain:Tap;gate:Endpoint;divider:NonNullable<typeof d>}|undefined;
  let indicator:{series:Edge;lamp:Component}|undefined;
  const gate=single(actual(index,out.net).filter(p=>p.componentId!==c.id));
  const fet=gate&&index.components.get(gate.componentId);
  const fp=fet&&connections(index,fet);
  if(d&&ref&&Number.isFinite(ref)&&gate&&fet&&!fet.excluded&&/PMOS|P-?CHANNEL/i.test(fet.model+' '+fet.description)&&label(gate)==='G'&&fp?.length===3&&
    fp.some(p=>label(p.endpoint)==='D')&&fp.some(p=>label(p.endpoint)==='S')&&new Set(fp.map(p=>p.net.id)).size===3&&
    !supplyName.test(out.net.name)&&!groundName.test(out.net.name)&&fp.every(p=>!groundName.test(p.net.name))&&
    new Set([out.net,minus.net,plus.net,d.high.net,gnd.net]).size===5&&actual(index,out.net).length===2){
    const threshold=ref*(d.high.sum+d.low.sum)/d.low.sum;
    if(Number.isFinite(threshold)&&threshold>0&&new Set(fp.map(p=>p.endpoint.pin)).size===3){
      control={threshold,reference:ref,fet,source:fp.find(p=>label(p.endpoint)==='S')!,
        drain:fp.find(p=>label(p.endpoint)==='D')!,gate,divider:d};
    }
    facts.push('A 路 '+c.ref+'.3 接 '+plus.net.name+'，由 '+d.high.net.name+' 经 '+d.chain.map(r=>r.proof).join('、')+' 分压。'+c.ref+'.2 接 '+minus.net.name+'，'+c.ref+'.1 经 '+out.net.name+' 接 '+pin(fet,gate)+' 栅极。忽略输入电流与误差，两端等压时 '+d.high.net.name+' ≈ '+ref+' × ('+d.high.sum+' + '+d.low.sum+') / '+d.low.sum+' = '+rounded(threshold)+' V。');
    const sample=d.high.sum===d.low.sum?'两边的电阻相同，中间的电压约为 '+d.high.net.name+' 的一半。':
      '电阻把 '+d.high.net.name+' 的电压分小，送到第 3 脚。';
    plain.push(sample+'A 路把这个电压和 '+ref+' 伏比较，控制电源开关 '+fet.ref+'。按标称值估算，两边电压相等时 '+d.high.net.name+' 约为 '+rounded(threshold)+' 伏');
    effects.push('电源开关的控制');
  }else facts.push('A 路同相输入 '+plus.net.name+'，反相输入 '+minus.net.name+'，输出 '+out.net.name+'。现有接线不足以判定切换条件。');
  const follower=feedback.net===drive.net&&signal.net!==drive.net&&!groundName.test(signal.net.name)&&!supplyName.test(signal.net.name)&&
     drive.net!==minus.net&&drive.net!==plus.net&&!groundName.test(drive.net.name)&&!supplyName.test(drive.net.name);
  if(follower){
    let load='';
    const tap=single(actual(index,drive.net).filter(p=>p.componentId!==c.id));
    const r=tap&&edge(index,tap);
    if(r&&r.other.net!==drive.net){
      const lamp=single(actual(index,r.other.net).filter(e=>e.componentId!==r.part.id));
      const led=lamp&&index.components.get(lamp.componentId);
      const ends=led&&connections(index,led);
      if(lamp&&led&&!led.excluded&&kind(led)==='led'&&ends?.length===2&&ledPolarity(lamp)==='A'&&actual(index,r.other.net).length===2&&
          ends.some(p=>ledPolarity(p.endpoint)==='K'&&groundName.test(p.net.name))){
        indicator={series:r,lamp:led};
        load='，经 '+r.name+' 驱动 '+led.ref+' 指示灯';
      }
    }
    facts.push('B 路 '+c.ref+'.5 接 '+signal.net.name+'，'+c.ref+'.7 输出与 '+c.ref+'.6 反相输入同接 '+drive.net.name+load+'。线性范围内为电压跟随器，Vout ≈ Vin。');
    plain.push('B 路让输出电压跟着 '+signal.net.name+' 变化'+(indicator?'。这样由芯片给灯 '+indicator.lamp.ref+' 提供电流，减轻信号线的负担':''));
    effects.push('信号缓冲');
  }else facts.push('B 路同相输入 '+signal.net.name+'，反相输入 '+feedback.net.name+'，输出 '+drive.net.name+'。不能确认电压跟随。');
  const loss=effects.length===2?'少装整颗会同时失去'+effects.join('和')+'，不能为省一盏灯去掉整颗芯片。':'少装整颗会同时移除两路电路。需要分别核对用途。';
  const explanation:Explanation={functional:true,feature:effects.length===2?'电源切换控制与信号缓冲':'双路运放的接线复核',
    beginner:'这颗芯片里有两路电路。'+(plain.length?plain.join('。')+'。':'有些接线还要确认。')+(effects.length===2?'拆掉芯片会同时失去电源开关的控制和信号缓冲。':''),loss,
    engineer:facts.join('')+'两路共用同一封装。',verify:'复核供电、输入共模范围和输出摆幅。等压估算不能代替实际开关阈值测试。',
    evidence:[...facts,'引脚定义来自 TI LMV358 手册表 5-1，DGK 封装。电阻和网名取自当前网表。']};
  return {explanation,control,indicator,out,plus,minus,feedback,drive,signal,gnd,vcc,follower};
}
