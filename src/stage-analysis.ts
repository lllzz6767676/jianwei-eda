import {networkReading,networkMetric,type Network} from './network-lessons';
import type {CircuitIndex, Component} from './circuit';
import type {Lesson, Step} from './circuit-lesson';
import {connections,kind} from './explanations';
import {Trace,type Pin,label,net,ground,high,logic,signal,resistance,distinct} from './branch-context';
import {dualProof} from './topology';
import {passiveValue} from './calculations';

export type Gain = {inverting:boolean;feedback:number;leg:number;cap?:number;rf:string;rg:string};
export type Filter = {ohms:number;farads:number;ref:string};
export type Switch = {pChannel:boolean;gate:string;source:string;drive:string;load:string};
export interface Stage {
  key:string;
  focus?:string;
  name:string;
  role:string;
  facts:string;
  loss:string;
  routes:{name:string;steps:Step[]}[];
  network?:Network;
  gain?:Gain;
  follower?:true;
  filter?:Filter;
  gate?:Switch;
  compare?:{source:string;ref:string;switch:string;control:string;threshold:number;sample:string;chip:string};
}
interface Reading {lesson:Lesson;beginner:string;engineer:string;evidence:string[];matched:true}
const one=<T>(a:T[])=>a.length===1?a[0]:undefined;
const part=(c:Component,caption=c.ref):Step=>({key:'component:'+c.id,label:caption});
const wire=(p:Pin):Step=>({key:'net:'+p.net.id,label:net(p)});
const contact=(c:Component,p:Pin)=>part(c,c.ref+'.'+(p.endpoint.pinName||p.endpoint.pin));
const uniquePins=(ps:Pin[])=>!ps.some(p=>!p.endpoint.pin)&&new Set(ps.map(p=>p.endpoint.pin)).size===ps.length;
const value=(c:Component)=>passiveValue(c.value||c.model,'R');
const populated=(t:Trace,p:Pin)=>p.net.endpoints.every(e=>{
  const c=t.index.components.get(e.componentId);
  return c&&!c.excluded;
});
const connected=(t:Trace,p:Pin)=>t.near(p).length>0;
function passive(t:Trace,p:Pin){
  const c=t.owner(p),ps=t.pinsOf(c);
  if(!c.excluded&&!c.resistorSections&&ps.length===2&&uniquePins(ps)&&distinct(...ps))return t.far(p);
}
const fmt=(v:number)=>String(Number(v.toPrecision(4)));
export function frequency(r:number,c:number){
  const hz=1/(2*Math.PI*r*c);
  return hz>=1e6?fmt(hz/1e6)+' MHz':hz>=1000?fmt(hz/1000)+' kHz':fmt(hz)+' Hz';
}
export const signedGain=(g:Gain)=>g.inverting?-g.feedback/g.leg:1+g.feedback/g.leg;
export interface AnalogChain {gain?:Gain;filter:Filter;output:string;target:string}
// Ideal small-signal magnitudes at the op amp output and the converter pin.
// For a non-inverting stage, the unity term is outside the parallel RC.
// At high frequency this model tends to one, not to zero.
export function chainAt(s:AnalogChain,hz:number){
  if(!Number.isFinite(hz)||hz<0)return;
  const omega=2*Math.PI*hz,g=s.gain;
  const x=g?omega*g.feedback*(g.cap??0):0;
  const y=omega*s.filter.ohms*s.filter.farads;
  const dc=g?signedGain(g):1;
  const amp=Math.hypot(dc,g?.inverting?0:x)/Math.hypot(1,x);
  const ratio=1/Math.hypot(1,y);
  if(![amp,ratio,x,y,amp*10].every(Number.isFinite))return;
  return {amp,ratio,combined:amp*ratio};
}
export function metric(s:Stage){
  if(s.network)return networkMetric(s.network);
  if(s.gain){
    const g=s.gain;
    return '理想低频增益 '+fmt(signedGain(g))+' 倍'+(g.cap?'，反馈极点约 '+frequency(g.feedback,g.cap):'');
  }
  if(s.compare)return s.compare.source+' 理想等压点约 '+fmt(s.compare.threshold)+' V';
  if(s.filter){
    const f=s.filter;
    return '时间常数 '+fmt(f.ohms*f.farads*1e6)+' µs，理想截止频率约 '+frequency(f.ohms,f.farads);
  }
  return '';
}
function reading(t:Trace,ps:Pin[],stage:Stage,plain:string,detail:string,check:string):Reading{
  const path=[...new Map(stage.routes.flatMap(r=>r.steps).map(s=>[JSON.stringify([s.key,s.label]),s])).values()];
  return {matched:true,lesson:{title:stage.role,path,check,stage},beginner:plain,engineer:detail,
    evidence:[...t.desc(...ps),stage.facts]};
}

// Accept a known op amp with explicit channel labels. A comparator with the
// same three pin names, or a numeric package pinout alone, proves no gain.
const op=/\b(?:OP[ _-]?AMP|LM(?:V)?(?:358|324|321)|TL0(?:7|8)[124]|MCP6(?:00|02)[124]|OPA(?:1|2|4)?(?:333|350|197|320|277|134))\w*|运算放大器/i;
function channel(p:Pin){
  const s=label(p).replace(/\s|_/g,'').replace(/−/g,'-')
    .replace(/^(IN)([ABCD1-4])([+-])$/,'$2$1$3');
  const m=/^([ABCD1-4]?)(OUT|VOUT|IN\+|IN-|\+IN|-IN|NONINV|INV|\+|-)([ABCD1-4]?)$/.exec(s);
  if(!m||m[1]&&m[3])return;
  const side=m[2].includes('OUT')?'out':m[2].includes('-')||m[2]==='INV'?'neg':'pos';
  return {side,unit:m[1]||m[3]||''};
}
interface Bound extends Reading {member:string}
function amplifiers(t:Trace){
  const c=t.part,ps=t.pins,results:Bound[]=[];
  if(!logic(c)||!op.test(c.model+' '+(c.value||''))||!uniquePins(ps)||
    /(?:COMPARATOR|比较器|LM(?:V)?(?:393|339)\b)/i.test([c.model,c.value,c.description].join(' ')))return results;
  const v=one(ps.filter(p=>/^(VCC\+?|VDD|V\+|VS\+|VDD\+)$/.test(label(p))));
  const g=one(ps.filter(p=>/^(GND|VSS|V-|VS-|VCC-)$/.test(label(p))));
  if(!v||!g||!high(v)||!ground(g)||!connected(t,v)||!connected(t,g))return results;
  for(const out of ps.filter(p=>channel(p)?.side==='out')){
    const unit=channel(out)!.unit;
    const ports=ps.filter(p=>channel(p)?.unit===unit);
    const neg=one(ports.filter(p=>channel(p)?.side==='neg'));
    const pos=one(ports.filter(p=>channel(p)?.side==='pos'));
    if(!neg||!pos||ports.length!==3||!(signal(out)||/^VOUT$/i.test(net(out)))||!(signal(neg)||neg.net===out.net)||!connected(t,pos))continue;
    if(!populated(t,neg)||!populated(t,out)||!populated(t,pos))continue;
    const who=c.ref+(unit?' 通道 '+unit:'');
    const name=who+' · ';
    const key=JSON.stringify(['amp',c.id,unit]);
    const check='核对 '+c.ref+' 的输入共模范围、输出摆幅、负载和增益带宽，再测输入与输出波形。';
    const opPin=(p:Pin)=>contact(c,p);
    const pins=[v,g,pos,neg,out];
    const feedPath=t.near(out,(a,p)=>resistance(a)&&passive(t,p)?.net===pos.net);
    if(feedPath.length||pos.net===out.net||pos.net===neg.net)continue;
    if(neg.net===out.net&&signal(pos)&&out.net.endpoints.length>=2){
      if(ps.some(p=>p!==neg&&p!==out&&p.net===out.net)||t.near(pos).some(p=>t.far(p)?.net===out.net))continue;
      results.push({member:c.id,...reading(t,pins,{key,focus:part(c).key,name:name+'电压跟随',follower:true,role:'电压跟随器',
        facts:t.endpoint(out)+' 与 '+t.endpoint(neg)+' 直接相连。',loss:'不装后会失去这一级缓冲。',
        routes:[{name:'输入到输出',steps:[wire(pos),opPin(pos),opPin(out),wire(out)]},{name:'直接反馈',steps:[opPin(out),opPin(neg)]}]},
        who+' 把输出直接送回负输入。它让输出电压跟着 '+net(pos)+' 变化，减轻后级对前级的负担。',
        t.endpoint(out)+' 直连 '+t.endpoint(neg)+'，信号接 '+t.endpoint(pos)+'。在线性区内理想电压增益为 1。','先查是否支持单位增益稳定。'+check)});
      continue;
    }
    if(!distinct(neg,out,v,g)||neg.net.endpoints.length<3||neg.net.endpoints.length>4)continue;
    const arms=t.near(neg);
    if(arms.length+1!==neg.net.endpoints.length||arms.some(p=>!passive(t,p)))continue;
    const back=one(arms.filter(p=>resistance(t.owner(p))&&t.far(p)?.net===out.net));
    const leg=one(arms.filter(p=>resistance(t.owner(p))&&t.far(p)?.net!==out.net));
    if(!back||!leg)continue;
    const parallel=arms.filter(p=>p!==back&&p!==leg);
    const fp=parallel[0];
    if(fp&&(kind(t.owner(fp))!=='capacitor'||t.far(fp)?.net!==out.net))continue;
    const other=t.far(leg)!;
    const isRef=(p:Pin)=>p.net===g.net||/^V(?:_|-)?REF$/i.test(net(p));
    const inv=isRef(pos)&&signal(other)&&!isRef(other);
    if(!inv&&!(isRef(other)&&signal(pos)&&!isRef(pos)))continue;
    if(!connected(t,other)||!populated(t,other)||!distinct(other,neg,out,pos))continue;
    if(ps.some(p=>p!==out&&p.net===out.net))continue;
    const rf=t.owner(back),rg=t.owner(leg),cf=fp?t.owner(fp):undefined;
    const a=value(rf),b=value(rg),cap=cf?passiveValue(cf.value||cf.model,'C'):undefined;
    if(!a||!b||cf&&!cap||!Number.isFinite(a/b)||cap&&!Number.isFinite(1/(a*cap)))continue;
    const input=inv?other:pos,ref=inv?pos:other;
    if(t.near(input).some(e=>passive(t,e)?.net===out.net))continue;
    // A second output on the op-amp output net can drive it independently.
    if(t.near(out).some(p=>logic(t.owner(p))&&channel(p)?.side==='out'))continue;
    const gain:Gain={feedback:a,leg:b,inverting:inv,rf:rf.ref,rg:rg.ref,...(cap?{cap}:{})};
    const direction=inv?'反相':'同相',type=direction+'放大';
    const feedback=rf.ref+' 把 '+net(out)+' 的变化送回 '+opPin(neg).label+'。';
    const implication=inv?'输入升高，输出相对参考点降低。':'输入升高，输出也升高。';
    const scope='参考电压固定、信号源阻抗可忽略且运放在线性区时';
    const eq='ΔVout/ΔVin = '+(inv?'−':'1 + ')+rf.ref+'/'+rg.ref+' = '+fmt(signedGain(gain));
    const routes=[
      {name:'信号',steps:inv?[wire(input),part(rg),opPin(neg),opPin(out),wire(out)]:[wire(input),opPin(pos),opPin(out),wire(out)]},
      {name:'负反馈',steps:[wire(out),part(rf),wire(neg),opPin(neg)]},
      {name:'参考',steps:inv?[wire(ref),opPin(pos)]:[wire(neg),part(rg),wire(ref)]}
    ];
    if(cf)routes.push({name:'并联电容',steps:[wire(out),part(cf),wire(neg)]});
    const facts=scope+'，'+eq+'。'+(cap?'反馈阻抗的极点 1/(2πRfCf) 约 '+frequency(a,cap)+'。':'');
    const parts=[...pins,...arms.flatMap(p=>[p,t.far(p)!])];
    const build=(role:string,loss:string,plain:string)=>{
      const stage:Stage={key,focus:part(rf).key,name:name+type,role,loss,routes,gain,facts};
      return reading(t,parts,stage,plain+implication+'在线性区内，低频输入每变化 10 mV，输出'+(inv?'反向':'同向')+'变化约 '+fmt(Math.abs(signedGain(gain))*10)+' mV。',
        who+' 为'+type+'接法。'+t.endpoint(pos)+' 接 '+net(pos)+'，'+t.endpoint(neg)+' 接 '+net(neg)+'。'+feedback+rg.ref+' 接到 '+net(other)+'。'+facts,
        check);
    };
    const loss='留空 '+rf.ref+' 会断开这条直流负反馈，输出可能靠近电源轨。';
    const result=build(type+'级','不装会失去这一级放大。',who+' 比较两个输入，借助 '+rf.ref+' 送回的信号调整输出。');
    const forPart=(target:Component,role:string,loss:string,plain:string)=>{
      const r=build(role,loss,plain);
      r.engineer=target.ref+' 是'+role+'。'+r.engineer;
      results.push({...r,member:target.id});
    };
    results.push({...result,member:c.id});
    forPart(rf,'负反馈电阻',loss,rf.ref+' 把输出的变化送回芯片，让芯片能据此调整输出。这叫负反馈。它和 '+rg.ref+' 一起决定放大倍数。增大 '+rf.ref+'，低频信号的变化会被放得更大。');
    forPart(rg,inv?'反相输入电阻':'反馈下臂电阻',inv?'不装后输入信号到不了反相端。':'不装后失去下臂，原来的放大倍数不再成立。',
      inv?rg.ref+' 让 '+net(input)+' 通过电阻把信号送到负输入。增大它，同样的输入变化引起的输出变化变小。':
      rg.ref+' 把负输入经电阻接到 '+net(ref)+'，和 '+rf.ref+' 一起把输出分出一部分送回来。增大它，放大倍数变小。');
    if(cf)forPart(cf,'反馈支路电容','不装后这条高频反馈路径消失，需要重查带宽和稳定性。',
      cf.ref+' 和 '+rf.ref+' 并联。快速变化时更多信号经电容反馈，放大作用减弱。直流增益仍主要由两颗电阻决定。');
  }
  return results;
}

// Require the polarity, G/S/D and a complete load path. A bare G label or
// a MOSFET used for level translation does not establish a power switch.
function polarity(c:Component){
  const desc=c.model+' '+(c.value||'')+' '+(c.description||'');
  if(!/^(?:Q|T|M)\d/i.test(c.ref))return;
  const has=(type:string)=>new RegExp('(?:^|[^A-Z0-9])'+type+'[ _-]?(?:MOS(?:FET)?|FET|CHANNEL|沟道)(?![A-Z])','i').test(desc);
  const n=has('N'),p=has('P');
  if(n!==p&&!/(?:depletion|耗尽型)/i.test(desc))return p;
}
function switchStage(t:Trace,pChannel:boolean):Bound[]{
  const q=t.part,ps=t.pins;
  if(ps.length!==3||!uniquePins(ps))return [];
  const gate=t.by(q,/^(G|GATE)$/),source=t.by(q,/^(S|SOURCE)$/),drain=t.by(q,/^(D|DRAIN)$/);
  if(!gate||!source||!drain||!distinct(gate,source,drain)||!signal(gate)||!signal(drain))return [];
  if(!(pChannel?high(source):ground(source))||!connected(t,source))return [];
  if(!populated(t,gate)||!populated(t,drain)||drain.net.endpoints.length!==2)return [];
  const load=t.one(drain,(c,p)=>resistance(c)&&!!value(c)&&!!passive(t,p));
  if(!load)return [];
  const far=t.far(load)!;
  if(!(pChannel?ground(far):high(far))||!connected(t,far))return [];
  const driver=(c:Component,p:Pin)=>logic(c)&&/^(?:(?:GPIO|IO|PA|PB|PC|PD|D)\d+|PWM\d*|DRV|GATE_DRV|OUT\d*)$/.test(label(p));
  const nodes=t.near(gate);
  if(nodes.length!==2||gate.net.endpoints.length!==3)return [];
  const pull=one(nodes.filter(p=>resistance(t.owner(p))&&passive(t,p)?.net===source.net&&value(t.owner(p))));
  if(!pull)return [];
  const control=nodes.find(p=>p!==pull)!;
  const via=t.owner(control);
  const feed=resistance(via)&&value(via)?passive(t,control):undefined;
  if(feed&&(!signal(feed)||feed.net===drain.net||feed.net.endpoints.length!==2||!populated(t,feed)))return [];
  const pin=feed?t.one(feed,driver):driver(via,control)?control:undefined;
  if(!pin)return [];
  const drive=t.owner(pin),r=t.owner(pull),z=t.owner(load);
  const driverPins=t.pinsOf(drive);
  if(!uniquePins(driverPins)||!driverPins.some(p=>ground(p)&&p.net===(pChannel?far.net:source.net))||
    !driverPins.some(p=>/^(VCC|VDD|VDDIO|VIN|V\+)$/.test(label(p))&&high(p)&&connected(t,p)))return [];
  const pos=pChannel?source:far,ret=pChannel?far:source;
  const dir=pChannel?'高边':'低边',on=pChannel?'低':'高',shift=pChannel?'拉低':'抬高';
  const labelQ=pChannel?'P 沟道':'N 沟道';
  const bias=pChannel?'上拉':'下拉';
  const routes=[
    {name:'控制',steps:[contact(drive,pin),...(feed?[wire(feed),part(via)]:[]),wire(gate),contact(q,gate)]},
    {name:'导通时的负载电流',steps:pChannel?[wire(pos),part(q),wire(drain),part(z),wire(ret)]:[wire(pos),part(z),wire(drain),part(q),wire(ret)]},
    {name:'驱动释放时',steps:[wire(gate),part(r),wire(source)]}
  ];
  const facts=t.endpoint(gate)+' 与 '+net(source)+' 之间有 '+r.ref+'。'+t.endpoint(source)+' 接 '+net(source)+'，'+t.endpoint(drain)+' 接 '+net(drain)+'。';
  const check='先量栅极相对源极的电压，再查实际驱动电压下的导通电阻、栅源耐压和负载功耗。'+(pChannel?'若控制端拉不到源极电位，关断可能不充分。':'');
  const name=q.ref+' · '+labelQ+dir+'开关';
  const pins=[...ps,pin,pull,t.far(pull)!,load,far,...(feed?[control,feed]:[])];
  const out:Bound[]=[];
  function add(member:Component,role:string,plain:string,loss:string){
    const stage:Stage={focus:part(q).key,name,role,routes,loss,facts,key:JSON.stringify(['mos',q.id]),gate:{pChannel,gate:net(gate!),source:net(source!),drive:contact(drive,pin!).label,load:z.ref}};
    const detail=member.ref+' 是'+role+'。'+facts+contact(drive,pin!).label+(feed?' 经 '+via.ref:' 直接')+' 控制栅极。VGS = VG − VS，栅极相对源极足够'+on+'时才有望充分导通。';
    out.push({member:member.id,...reading(t,pins,stage,plain,detail,check)});
  }
  add(q,labelQ+dir+'开关',q.ref+' 控制 '+z.ref+(pChannel?' 从电源取电的入口。':' 回到地的通路。')+
    '当 '+drive.ref+' 把栅极相对源极充分'+shift+'时，负载才有通路。控制脚松开时，'+r.ref+' 让它趋向关断。',
    '不装后这条受控负载通路断开。');
  add(r,'栅源'+bias+'电阻',r.ref+' 跨在 '+q.ref+' 的栅极和源极之间。控制脚变成高阻时，它会让两端电压逐渐靠拢，避免开关在上电时意外导通。',
    '不装后栅极在驱动释放时可能悬空，负载可能误动作。');
  if(feed)add(via,'栅极串联电阻',via.ref+' 在 '+drive.ref+' 和 '+q.ref+' 之间，限制栅极充放电的瞬时电流。它会影响开关速度，负载电流不经过它。',
    '留空会断开驱动。改成短接会改变开关边沿和振铃。');
  add(z,'受控支路负载电阻',z.ref+' 和 '+q.ref+' 串在电源与地之间。开关导通时，电流流过这颗电阻，电阻会发热。','留空会切断这条负载支路。');
  return out;
}

function comparison(t:Trace,member:Component):Reading|undefined{
  const u=t.part,proof=dualProof(t.index,u);
  if(!proof?.control)return;
  const {control,out,plus,minus,feedback,drive,signal:input,gnd,vcc,indicator,explanation}=proof;
  const {fet,source,drain,gate,threshold,divider:d}=control;
  const isSwitch=member===fet;
  if(!isSwitch&&member!==u)return;
  if(/depletion|耗尽型|(?:^|\W)N-?(?:MOS|CHANNEL)/i.test(fet.model+' '+(fet.description||'')))return;
  if(![gnd,vcc,minus,source,drain].every(p=>connected(t,p))||
    !distinct(source,drain,plus,minus,out)||!populated(t,out))return;
  const tip=(p:Pin)=>part(u,u.ref+'.'+p.endpoint.pin);
  const ref=net(minus),supply=d.high.net.name;
  const routes=[
    {name:'A 路 · 分压送到正输入',steps:[{key:'net:'+d.high.net.id,label:supply},
      ...[...d.high.path].reverse().map(r=>part(r.part,r.name)),wire(plus),tip(plus)]},
    {name:'分压下臂',steps:[wire(plus),...d.low.path.map(r=>part(r.part,r.name)),{key:'net:'+d.low.net.id,label:d.low.net.name}]},
    {name:'参考与控制',steps:[wire(minus),tip(minus),tip(out),wire(out),part(fet,fet.ref+'.'+gate.pin)]},
    {name:'开关连接的两侧',steps:[wire(drain),part(fet),wire(source)]}
  ];
  if(indicator&&!isSwitch){
    const {series,lamp}=indicator;
    routes.push({name:'B 路 · 缓冲与指示灯',steps:[wire(input),tip(input),tip(drive),wire(drive),part(series.part,series.name),wire(series.other),part(lamp)]},
      {name:'B 路 · 直接反馈',steps:[tip(drive),wire(drive),tip(feedback)]});
  }
  const who=u.ref+' 的 A 路';
  const facts=who+'比较 '+net(plus)+' 和 '+ref+'，经 '+net(out)+' 驱动 '+fet.ref+'。理想等压点为 '+supply+' ≈ '+fmt(threshold)+' V。';
  const detail=fet.ref+'.'+gate.pin+' 为栅极，接 '+u.ref+'.'+out.endpoint.pin+'。源极接 '+net(source)+'，漏极接 '+net(drain)+'。';
  const loss=isSwitch?'不装会断开这条受控供电支路。还要检查其他供电入口及体二极管方向。':explanation.loss!;
  const check='先核对参考电源、输入共模范围和输出摆幅。实测栅源电压，检查体二极管方向及反灌路径，等压点不能当作保证的切换电压。';
  const stage:Stage={key:JSON.stringify(['compare',u.id,fet.id]),name:u.ref+' → '+fet.ref+' · 供电选择',focus:part(u).key,
    role:isSwitch?'受比较输出控制的 P 沟道开关':explanation.feature!,facts,loss,routes,
    compare:{source:supply,ref,switch:fet.ref,control:net(out),threshold,sample:net(plus),chip:u.ref}};
  const plain=isSwitch?fet.ref+' 是一个电子开关，接在 '+net(drain)+' 和 '+net(source)+' 之间。'+who+'通过 '+net(out)+
    ' 控制开关。控制脚叫栅极。它的电压比源极低得足够多时，开关才可能导通。':explanation.beginner;
  const result=reading(t,[out,minus,plus,{endpoint:gate,net:out.net},source,drain],stage,plain,
    isSwitch?detail+explanation.evidence[0]:explanation.engineer,check);
  result.evidence.push(...explanation.evidence);
  return result;
}

export function stageReading(ix:CircuitIndex,c:Component):Reading|undefined{
  if(c.excluded||c.resistorSections)return;
  const linked=networkReading(ix,c);
  if(linked)return linked;
  const choices=new Set<Component>();
  const consider=(x?:Component)=>{
    if(x&&!x.excluded&&(polarity(x)!==undefined||logic(x)&&op.test(x.model+' '+(x.value||''))))choices.add(x);
  };
  consider(c);
  const switchCandidate=/^(?:Q|T|M)\d/i.test(c.ref)&&/PMOS|P-?CHANNEL/i.test(c.model+' '+(c.description||''));
  if(resistance(c)||kind(c)==='capacitor'||switchCandidate){
    for(const p of connections(ix,c)){
      if(!signal(p)||p.net.endpoints.length>4||switchCandidate&&label(p)!=='G')continue;
      for(const e of p.net.endpoints)consider(ix.components.get(e.componentId));
    }
  }
  const found:Bound[]=[];
  for(const u of choices){
    const t=new Trace(ix,u,connections(ix,u)),type=polarity(u);
    if(type===undefined&&(c===u||switchCandidate)){
      const dual=comparison(t,c);
      if(dual){found.push({...dual,member:c.id});continue;}
    }
    found.push(...(type===undefined?amplifiers(t):switchStage(t,type)).filter(r=>r.member===c.id));
  }
  const only=one(found);
  if(only){
    const {member,...hit}=only;
    return hit;
  }
}

export function stageChange(before:Stage,after?:Stage){
  if(!after||before.key!==after.key||before.role!==after.role)return before.name+'的接线或参数条件已改变。停用原计算和工作状态判断，重新检查这一级。';
  const a=metric(before),b=metric(after);
  if(a&&b&&a!==b)return '其余条件保持原样，'+a+' → '+b+'。';
  if(before.network)return '请重新核对 '+before.name+' 的电平、参数与连接条件。';
  if(before.gate)return '栅源电压取决于驱动能力和偏置。改值后要重新核对开关速度、静态电流和关断余量。';
  return '复核工作点和实际带宽。';
}

// A nearby feedback pin is worth pointing out even when the network cannot
// support a numerical conclusion. Never synthesize missing package pin names.
export function stageLimit(ix:CircuitIndex,c:Component){
  if(c.excluded)return;
  if(logic(c)&&op.test(c.model+' '+(c.value||''))&&!dualProof(ix,c))return '先逐通道核对正输入、负输入、输出与供电。反馈支路或通道不唯一时，不能给整颗运放套一个增益。';
  if(polarity(c)!==undefined)return '需核对栅、源、漏和负载回路。未确认驱动和偏置连接前，不能判断上电开关状态。';
  if(!resistance(c)&&kind(c)!=='capacitor')return;
  for(const p of connections(ix,c)){
    if(!signal(p))continue;
    for(const e of p.net.endpoints){
      const peer=ix.components.get(e.componentId);
      if(!peer||peer.excluded)continue;
      const point={endpoint:e,net:p.net};
      if(logic(peer)&&op.test(peer.model+' '+(peer.value||''))&&channel(point)?.side==='neg'){
        return net(p)+' 接到 '+peer.ref+'.'+(e.pinName||e.pin)+'。请确认反馈是否回到同一通道、此节点有无额外支路，并核实阻容值。暂不算增益。';
      }
      if(polarity(peer)!==undefined&&/^(G|GATE)$/.test(label(point)))
        return '先核对 '+peer.ref+' 的驱动脚、栅源偏置和负载是否完整，再判断通断。';
    }
  }
}
