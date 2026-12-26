import type {CircuitIndex, Component, Net} from './circuit';
import {kind} from './explanations';
import {Wiring, type Route, type Snapshot, type Terminal, pinTag, netLabel, rail, uncertainValue,
  resistText, capText} from './rewire-graph';

type Finding={code:string; text:string; priority:'risk'|'change'|'condition'};
export type ImpactSide={
  id:string; label:string; role:'原网'|'新网'|'关联';
  before:number; after:number; endpoints:string[]; lost:Route[]; added:Route[]; retained:Route[];
  findings:Finding[]; evidence:string[]; limits:string[];
  equivalents:{rail:string;ohms:number;conditional:boolean;refs:string[]}[];
};
export type MoveImpact={
  sides:ImpactSide[]; alerts:string[]; checks:string[]; limited:boolean;
  omitted:string[];
};
const label=(t:Terminal)=>(t.pin.pinName||t.pin.pin).trim();
const unique=(rows:string[])=>[...new Set(rows)];
const sample=(rows:string[],n=5)=>rows.slice(0,n).join('、')+(rows.length>n?' 等 '+rows.length+' 项':'');
const powerPin=/^(?:VDD(?:IO|A)?|VCC|[AD]VDD|VBUS|VBAT|VIN|VSS[A]?|[ADP]?GND)(?:[_@]?\d+)?$/i;
const groundPin=/^(?:VSS[A]?|[ADP]?GND)(?:[_@]?\d+)?$/i;
const driven=/^(?:OUT(?:PUT)?|DOUT|Q|TXD?|CLKOUT|VOUT|SWOUT)(?:[_@]?\d+)?$/i;
const asPin=(t:Terminal)=>pinTag(t)+(t.pin.pinName&&t.pin.pinName!==t.pin.pin?' / '+t.pin.pinName:'');
const resistor=(b:Route)=>b.kind==='up'||b.kind==='down';
const componentRefs=(b:Route)=>b.passives.length?b.passives:b.refs;
const concise=(paths:Route[])=>paths.filter(p=>p.kind!=='link'||
  !paths.some(q=>q.kind!=='link'&&q.parts[0]===p.parts[0]));
const describe=(b:Route)=>b.proof+(b.value?'（'+(b.capacitive?capText(b.value):resistText(b.value))+'）':'');
const direction=(b:Route)=>b.kind==='up'?'上拉':b.kind==='down'?'下拉':b.kind==='cap'?'电容':b.kind==='tie'?'低阻':'连接';
const tooMany=(s:Snapshot)=>s.limits.some(v=>v.includes('上限'));
const disjoint=(paths:Route[])=>{
  const parts=paths.flatMap(b=>b.parts), nodes=paths.flatMap(b=>b.intermediate);
  return new Set(parts).size===parts.length&&new Set(nodes).size===nodes.length;
};
function equivalent(paths:Route[]){
  if(!paths.length||!disjoint(paths)||paths.some(b=>!b.value||b.value<=0||b.value>1e12))return;
  const v=1/paths.reduce((sum,b)=>sum+1/b.value!,0);
  return Number.isFinite(v)&&v>0?v:undefined;
}
function requirements(paths:Route[]){
  const jumps=unique(paths.flatMap(b=>b.switches)).sort(),via=unique(paths.flatMap(b=>b.via)).sort();
  return '若所列支路均实装'+(jumps.length?'且焊桥 '+sample(jumps)+' 均接通':'')+
    (via.length?'且 '+sample(via)+' 导通并忽略其阻抗':'');
}

function addSide(g:Wiring,h:Wiring,id:string,role:ImpactSide['role'],owner:Component,pin:string,checks:Set<string>){
  const from=g.ix.nets.get(id)!,to=h.ix.nets.get(id)!;
  const name=netLabel(h.ix,to);
  const focus={id:owner.id,pin};
  const before=g.trace(from,focus),after=h.trace(to,focus);
  const old=new Set(before.paths.map(p=>p.key)),now=new Set(after.paths.map(p=>p.key));
  const lost=before.paths.filter(p=>!now.has(p.key)),added=after.paths.filter(p=>!old.has(p.key));
  const retained=after.paths.filter(p=>old.has(p.key));
  const here=h.here(id), others=here.filter(t=>t.part.id!==owner.id||t.pin.pin!==pin);
  // Copper still exists when an assembly is optional or unconfirmed.
  // Keep these pin numbers visible, without admitting them to the active graph.
  const activePins=new Set(here.map(t=>t.pin));
  const endpoints=others.map(asPin);
  for(const e of to.endpoints){
    if(activePins.has(e)||e.componentId===owner.id&&e.pin===pin)continue;
    const part=h.ix.components.get(e.componentId);
    if(!part)continue;
    const state=h.omitted.has(part.id)?'按选择不装配':part.excluded==='no-bom'||uncertainValue(part)?'装配待确认':'不计装配';
    endpoints.push(asPin({part,pin:e,net:to})+'（'+state+'）');
  }
  const side:ImpactSide={id,label:name,role,before:before.nodes,after:after.nodes,
    endpoints,lost,added,retained,findings:[],evidence:[],
    limits:unique([...before.limits,...after.limits]),equivalents:[]};
  const say=(code:string,text:string,priority:Finding['priority']='change')=>{
    if(!side.findings.some(f=>f.text===text))side.findings.push({code,text,priority});
  };
  const truncated=tooMany(before)||tooMany(after);
  const moved=owner.ref+'.'+pin;
  const neighbors=others.filter(t=>t.part.id!==owner.id&&!t.part.bareTestPad);
  const devices=neighbors.filter(t=>!['capacitor','resistor'].includes(kind(t.part)));
  if(role==='原网'){
    if(!after.nodes)say('vacant','改后没有联网端点。','risk');
    else if(after.active<2)say('isolated',after.active?'只剩 '+sample(others.map(asPin))+' 一个在装端点，核对悬空或外接条件。':'剩余端点均未确认在装。','risk');
  }
  if(role==='新网'&&after.active<2)say('unloaded','新网没有确认在装的对端，不能认定已接通。','risk');
  if(role!=='关联'&&!rail(to)&&devices.length){
    const ends=sample(devices.map(asPin),3);
    if(role==='原网')say('peers-lost',moved+' 与 '+ends+' 之间的直接连线断开。');
    else say('peers-added',moved+' 加入 '+ends+' 所在的网络。');
  }
  // Show the far endpoint even if the changed pin belongs to a connector
  // or a chip. This is reachability through passive elements, not direction.
  if(!rail(to)&&role!=='关联'){
    const graph=role==='原网'?g:h;
    const staticLinks=retained.filter(p=>p.kind==='link'&&!p.switches.length);
    const far=staticLinks.flatMap(p=>{
      if(!p.passives.length&&!p.via.length)return [];
      if(p.capacitive)return [];
      const ends=graph.here(p.endId).filter(t=>!p.refs.includes(t.part.ref)&&
        !['resistor','capacitor'].includes(kind(t.part))&&!t.part.bareTestPad);
      return ends.length?[p.proof+' → '+sample(ends.map(asPin),3)]:[];
    });
    if(far.length){
      side.evidence.push(...far.slice(0,4).map(s=>'沿线复核 · '+s));
      checks.add('沿保留的串联支路核对远端电平和方向，不从相连关系推定驱动方向。');
    }
  }
  if(!truncated){
    for(const [delta,paths] of [['lost',lost],['added',added]] as const){
      for(const type of ['up','down','cap','tie','link'] as const){
        const matches=concise(paths).filter(p=>(p.capacitive?'cap':p.kind)===type);
        if(!matches.length)continue;
        const verbs=delta==='lost'?'不再沿用':'新增';
        const verb=delta==='lost'?'少了':'多了';
        const parts=unique(matches.flatMap(componentRefs));
        const refs=sample(parts),rails=sample(unique(matches.map(p=>p.end)));
        const hints=matches.some(p=>p.switches.length)?'，需核实焊桥状态':'';
        if(matches.every(p=>!p.refs.includes(owner.ref))){
          say(delta+'-indirect',delta==='lost'?'分支条件改变，不能继续确认经 '+refs+' 到 '+rails+' 的原等效路径。':
            '端点变化后可追到经 '+refs+' 至 '+rails+' 的路径，需核对实际负载。','condition');
          continue;
        }
        if(type==='link'){
          if(role!=='关联'&&matches.some(p=>p.refs[0]===owner.ref))
            say(delta+'-link',verbs+'经 '+refs+' 到 '+rails+' 的接线，核对信号方向与接收端。');
        }else if(type==='cap'){
          say(delta+'-cap',verb+'经 '+refs+' 到 '+rails+' 的电容支路'+hints+'。');
          checks.add('复查去耦、滤波和边沿，不能把电容当作直流通路。');
        }else if(type==='tie'){
          const danger=delta==='added'&&!!rail(to)&&matches.some(p=>p.endId!==id);
          say(delta+'-tie',verb+'经 '+refs+' 到 '+rails+' 的低阻路径'+hints+'。'+
            (danger?'不同电源或地网可能被连在一起，先核对短接与回灌。':''),danger?'risk':'change');
        }else{
          if(!rail(to)){
            if(matches.some(p=>p.value!==undefined&&p.value<1))
              say('low-ohm',refs+' 涉及低于 1 Ω 的支路。上拉或下拉仅描述连接方向，复查采样、电流回路和功耗。','risk');
            const remain=delta==='lost'?after.paths.filter(p=>p.kind===type):[];
            const tail=remain.length?'仍有 '+sample(unique(remain.flatMap(p=>p.refs)))+' 候选支路。':'';
            say(delta+'-'+type,verb+'经 '+refs+' 到 '+rails+' 的本地'+direction(matches[0])+'路径'+hints+'。'+tail);
            checks.add('确认实际装配、焊桥与外部偏置，复测高低电平和上升、下降时间。');
          }else say(delta+'-resistor',verb+'经 '+refs+' 接至 '+rails+' 的电阻支路。核对压差、功耗和额定值。');
        }
      }
    }
  }else{
    // A truncated scan cannot justify absence or a complete equivalent. A
    // witnessed route beginning at this moved pin is still a positive fact.
    if(role==='新网'){
      const found=after.paths.filter(p=>p.kind==='tie'&&p.refs[0]===owner.ref);
      if(found.length)say('added-tie',requirements(found)+'，该脚可沿低阻路径到达 '+
        sample(unique(found.map(p=>p.end)))+'。先核对短接、回灌和驱动冲突。','risk');
    }
    say('bounded','追踪达到上限，仅核对端点和列出的局部证据。','condition');
  }

  const pulls=after.paths.filter(resistor),caps=after.paths.filter(p=>p.kind==='cap');
  const ties=after.paths.filter(p=>p.kind==='tie');
  const refs=unique(pulls.map(p=>p.endId));
  const newBranches=[...lost,...added];
  const changed=newBranches.some(resistor);
  const wasCap=newBranches.some(p=>p.kind==='cap');
  const stopped=truncated||side.limits.some(v=>!v.includes('按不装配'));
  if(!rail(to)&&!truncated){
    if(refs.length>1&&(changed||role==='新网')){
      const same=unique(pulls.map(p=>p.kind)).length===1;
      say('different-rails',same?'路径通向不同电源或不同地网，不能合并为同电源并联。':
        '同时存在上拉与下拉，核对分压、输入门限和直流负载。','risk');
    }
    if(new Set(ties.map(p=>p.endId)).size>1&&added.some(p=>p.kind==='tie')){
      say('rail-conflict',requirements(ties)+'，不同电源或地网 '+sample(unique(ties.map(p=>p.end)))+
        ' 可能通过此网低阻相连。先核对短接与回灌。','risk');
    }
    if(ties.length&&(pulls.length||role==='新网')){
      say('clamp','可能经 '+sample(unique(ties.flatMap(p=>p.refs)))+' 直接接到 '+sample(unique(ties.map(p=>p.end)))+'。先查钳位与驱动冲突。','risk');
    }
    if(changed&&pulls.length>=2&&refs.length===1&&!ties.length){
      const eq=stopped?undefined:equivalent(pulls);
      const fixed=pulls.filter(p=>old.has(p.key));
        const keep=fixed.length?'原有 '+sample(unique(fixed.flatMap(componentRefs)))+' 的引脚接线未改。':'';
      if(eq!==undefined){
        const b=pulls[0],switched=pulls.some(x=>x.switches.length||x.via.length);
        side.equivalents.push({rail:b.end,ohms:eq,conditional:switched,refs:unique(pulls.flatMap(componentRefs))});
        const oldGroup=before.paths.filter(resistor);
        const prev=!before.paths.some(p=>p.kind==='tie')&&oldGroup.every(p=>p.endId===b.endId)?equivalent(oldGroup):undefined;
        const oldText=prev&&oldGroup.every(p=>now.has(p.key))?'，原支路为 '+resistText(prev):'';
        say('parallel',keep+requirements(pulls)+'，至 '+b.end+' 的 '+sample(pulls.map(p=>componentRefs(p).join(' + ')+' '+resistText(p.value!)))+
          ' 并联约为 '+resistText(eq)+oldText+'。仅计所列支路。','condition');
      }else say('unknown-parallel',keep+'支路阻值、连接或独立性未确认，暂不计算并联值。','condition');
    }
    if((changed||wasCap)&&!stopped){
      const grounded=caps.filter(p=>rail(h.ix.nets.get(p.endId)!)==='gnd');
      const singleGround=new Set(grounded.map(p=>p.endId)).size===1;
      const vc=singleGround&&grounded.every(p=>p.value)&&disjoint(grounded)?grounded.reduce((s,p)=>s+p.value!,0):0;
      if(vc&&wasCap&&grounded.length>1)
        say('cap-total',requirements(grounded)+'，所列对地电容合计 '+capText(vc)+'。','condition');
      const eq=refs.length===1&&!ties.length?equivalent(pulls):undefined;
      const branches=[...pulls,...caps];
      const extraLink=after.paths.some(p=>p.kind==='link'&&!branches.some(b=>p.parts.every((key,i)=>key===b.parts[i])));
      if(eq&&vc&&caps.length===grounded.length&&disjoint(branches)&&!extraLink){
        const t=eq*vc;
        const time=t>=1?Number(t.toPrecision(4))+' s':t>=.001?Number((t*1e3).toPrecision(4))+' ms':Number((t*1e6).toPrecision(4))+' µs';
        say('rc',requirements([...pulls,...caps])+'、电源为理想源且其他端点高阻，局部 RC 时间常数约 '+time+'（'+resistText(eq)+' × '+capText(vc)+'）。','condition');
      }
    }
  }
  if(rail(to)&&wasCap&&!truncated){
    const left=caps.filter(p=>rail(h.ix.nets.get(p.endId)!)!==rail(to));
    if(rail(to)==='vcc'){
      say('bypass',left.length?'仍有 '+sample(unique(left.flatMap(p=>p.refs)))+' 候选去耦支路，位置和回流路径需复核。':'未追到其他对地电容，复查局部供电去耦。','condition');
    }
  }
  if(role==='新网'){
    const outs=here.filter(t=>driven.test(label(t)));
    if(outs.length>1&&outs.some(t=>t.part.id===owner.id&&t.pin.pin===pin))
      say('drivers','存在多个输出标记 '+sample(outs.map(asPin))+'，核对开漏、三态和同时驱动条件。','risk');
    if(rail(to)&&outs.some(t=>t.part.id===owner.id&&t.pin.pin===pin))
      say('output-rail','输出标记脚改接电源或地，需先核对引脚方向与驱动方式。','risk');
  }
  const pins=unique([...g.here(id),...here].flatMap(t=>[label(t),t.net.name])).join(' ');
  if(/\b(?:SCL|SDA|I2C|SMBCLK|SMBDAT)\d*\b/i.test(pins))checks.add('核对总线上拉电压、灌电流、总线电容与目标速率。');
  if(/(?:^|[\W_])(?:N?RST|N?RESET|BOOT\d*|EN(?:ABLE)?)(?:[\W_]|$)/i.test(pins))checks.add('复查复位、启动或使能脚的默认电平与上电时序。');
  if(/(?:^|[\W_])(?:FB|VSENSE|SENSE|AD[0-9]+|ADC\d*|VREF)(?:[\W_]|$)/i.test(pins))checks.add('重新核算反馈与取样比，确认输入负载、基准和允许电压。');
  if(/(?:^|[\W_])(?:GATE|VGS|G)(?:[\W_]|$)/i.test(pins))checks.add('核对栅源电压、关断偏置和驱动回路。');
  for(const t of [...g.here(id),...here]){
    if(kind(t.part)==='tvs')checks.add('核对保护器件是否仍跨接被保护网络与正确回流端，复核钳位电压。');
    if(kind(t.part)==='led')checks.add('核对发光器件极性、限流支路和驱动电流。');
  }
  if(role==='原网'&&!side.findings.length)say('removed','原网的其余器件不再通过此网直接连接该脚。');
  if(role==='新网'&&!side.findings.length)say('joined','该脚加入新网，复核新增负载与电平兼容性。');
  side.findings.sort((a,b)=>Number(b.priority==='risk')-Number(a.priority==='risk'));
  const relevant=retained.filter(b=>b.kind!=='link'&&(!rail(to)||b.kind==='cap'&&wasCap));
  for(const [s,list] of [['改前',concise(lost)],['改后',concise(added)],['保留',relevant]] as const){
    for(const route of list.slice(0,8))side.evidence.push(s+' · '+describe(route));
    if(list.length>8)side.evidence.push('另有 '+(list.length-8)+' 条'+s+'路径未展开。');
  }
  return side;
}

// The old and new circuits are immutable. A moved pin can also change a branch
// at the far end of a resistor, connector strap or decoupling capacitor.
export function analyzeMove(ix:CircuitIndex,next:CircuitIndex,target:{id:string;pin:string},
  origin:Net,destination:Net,omitted:ReadonlySet<string>=new Set()):MoveImpact{
  const owner=ix.components.get(target.id)!;
  const g=new Wiring(ix,omitted),h=new Wiring(next,omitted);
  const alerts:string[]=[], checks=new Set<string>();
  const sides=[addSide(g,h,origin.id,'原网',owner,target.pin,checks),addSide(g,h,destination.id,'新网',owner,target.pin,checks)];
  const name=owner.ref+'.'+target.pin;
  const leg=g.here(origin.id).find(t=>t.part.id===owner.id&&t.pin.pin===target.pin);
  if(!leg)alerts.push('该脚未确认在装，以下仅核对网表变化。');
  if(leg&&powerPin.test(label(leg))){
    const want=groundPin.test(label(leg))?'gnd':'vcc';
    if(rail(destination)!==want)alerts.push(name+' 有供电或接地标记，目标网络的电源属性不匹配或未确认。');
    else if(origin.id!==destination.id)alerts.push(name+' 切换了供电或回流网络，复核电压域和回流路径。');
  }
  const nameMatch=origin.name===destination.name;
  if(nameMatch)alerts.push('两网同名但标识不同，按各自作用域核对，未将它们合并。');
  const own=(g.parts.get(owner.id)??[]).filter(t=>t.pin.pin!==target.pin);
  const collapse=own.filter(t=>t.net.id===destination.id);
  if(collapse.length){
    const pair=(g.edges.get(origin.id)??[]).find(e=>e.from.part===owner&&e.from.pin.pin===target.pin&&e.to.net.id===destination.id);
    alerts.push(name+' 与 '+sample(collapse.map(pinTag))+' 同网。'+(pair?'这两个端点之间的支路被旁路，原作用不再成立。':'核对是否允许这些脚并接。'));
  }
  if(rail(origin)&&rail(destination)&&rail(origin)!==rail(destination))
    alerts.push('引脚在供电和地之间切换，复核极性、绝对最大额定值和回流。');
  const seen=new Set([origin.id,destination.id]);
  const queue=[...seen];
  // Walking backwards also finds a rail-side rewire, e.g. moving a jumper or
  // the high pin of a pull resistor. Do not fan out across a shared supply.
  while(queue.length&&seen.size<=14){
    const net=queue.shift()!;
    for(const graph of [g,h]){
      for(const edge of graph.edges.get(net)??[]){
        if(seen.size>14)break;
        const far=edge.to.net.id;
        if(seen.has(far)||rail(edge.to.net))continue;
        if(edge.from.part.id!==target.id&&(rail(edge.from.net)||graph.here(net).length>3))continue;
        seen.add(far);queue.push(far);
      }
    }
  }
  for(const id of [...seen].slice(2,14)){
    const side=addSide(g,h,id,'关联',owner,target.pin,checks);
    if((side.lost.length||side.added.length)&&side.findings.length)sides.push(side);
  }
  if(seen.size>14)alerts.push('关联网络较多，仅追踪前 12 条，请继续查图。');
  const limited=seen.size>14||sides.some(s=>s.limits.some(x=>!x.includes('按不装配')));
  if(!checks.size)checks.add('核对两端的引脚方向、供电域、驱动能力与接收条件。');
  return {sides,alerts,checks:[...checks],limited,omitted:[...omitted]};
}
