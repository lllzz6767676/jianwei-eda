import type {CircuitIndex,Component,Net} from './circuit';
import {kind,isRegulator} from './explanations';
import {graph,readPin,type Point} from './pin-reading';
import {netLabel,rail,installed,type Terminal} from './rewire-graph';
import {bridgeSheets,type BridgeSheet} from './bridge-facts';
import {stars} from './sense-star';
import type {Audit} from './change-proof';
import {analog,bundles,header,testPad,type Bundle} from './port-evidence';
import {bindManual} from './active-manual';
import {study,fmt} from './active-reading';
import {bindSwitch,describeSwitch,switchesAt,type SwitchMap} from './switch-path';

export type Port=Point&{ref:string;name:string;tag:string;signal:string};
export type Domain='执行'|'供电'|'控制'|'接口'|'指示'|'采样';
export type Stage={id:string;domain:Domain;label:string;about:string;check:string;regulator?:boolean;channel?:string;
 inputs:Port[];outputs:Port[];support:Port[];selector?:SwitchMap;sheet?:{name:string;document:string;url:string};
 charge?:{prog:Port;current:number;legs:Port[];doc:{name:string;document:string;url:string}};bus?:Bundle};
export type Path={ports:Port[];via:string[]};
export const keyOf=(p:Point)=>JSON.stringify([p.id,p.pin]);
const unique=<T>(a:T[])=>[...new Set(a)];
export const distinct=(a:Port[])=>[...new Map(a.map(p=>[keyOf(p),p])).values()];
export const endpoints=(s:Stage)=>distinct([...s.inputs,...s.outputs,...s.support]);
const port=(ix:CircuitIndex,t:Terminal):Port=>({id:t.part.id,ref:t.part.ref,pin:t.pin.pin,net:t.net.id,
 name:t.pin.pinName||'',tag:t.part.ref+'.'+t.pin.pin,signal:netLabel(ix,t.net)});
const normalized=(n:string)=>n.trim().toUpperCase().replace(/[!#~]/g,'');
const device=(p:Component)=>[p.model,p.value,p.partLabel].filter(Boolean).join(' ');
export const isSocket=(p:Component)=>/^(J|CN|P|CON|USB|X)\d/i.test(p.ref)||['usb','header'].includes(kind(p))||/connector|terminal.block|header/i.test(device(p));
const gate=(p:Component)=>kind(p)==='mcu'||/^(?:U|IC)\d/i.test(p.ref)||/processor|microcontroller|MCU/i.test(device(p));
const passive=(p:Component)=>['resistor','capacitor','bead','fuse'].includes(kind(p))||!!p.resistorSections;
const knownSignal=(s:string)=>{
 const n=normalized(s).replace(/^[+-]/,'');
 for(const [key,pattern] of [
  ['数据 SDA',/(^|[_/ -])SDA(?:\d+|$|[_/ -])/],['时钟 SCL',/(^|[_/ -])SCL(?:\d+|$|[_/ -])/],
  ['串行时钟',/(^|[_/ -])(SCK|SCLK|SPI_CLK|SD_CLK)(?:\d+|$|[_/ -])/],
  ['串行数据',/(^|[_/ -])(MOSI|MISO|COPI|CIPO|SDI|SDO|SPI_SDI|SPI_SDO)(?:\d+|$|[_/ -])/],
  ['收发信号',/(^|[_/ -])(TXD?|RXD?|UART_TXD?|UART_RXD?)(?:\d+|$|[_/ -])/],
  ['差分线',/^(?:USB[_-]?)?D(?:[+-]|P|M)$/],
  ['复位',/^(?:N?RESET|N?RST|RESET_N|RST_N|XRES|MCLR)(?:$|\/)/],
  ['使能',/^(?:N?EN|ENABLE|SHDN|SLEEP|NSLEEP|STBY|CE)(?:\d+|$|[_/])/],
  ['采样或反馈',/^(?:FB|VFB|ADJ|SENSE|VSENSE|ADC)(?:\d+|$|[_/])/],
  ['中断或状态',/^(?:N?INT|IRQ|DRDY|STAT|FAULT|NFAULT|PGOOD)(?:\d+|$|[_/])/],
  ['选通',/(?:^|[_/ -])(?:CS|SS|CSB|NCS)(?:\d+|$|[_/ -])/],
  ['调试',/(?:^|\/)(SWCLK|SWDIO|TMS|TCK|TDO|TDI)(?:$|\/)/],
  ['启动配置',/^BOOT[01]?$/],
  ['振荡',/^(?:XTAL|OSC|XIN|XOUT)(?:[12]|_IN|_OUT|32_IN|32_OUT)?$/],
  ['参考电压',/^(?:VREF[+-]?|AREF)$/],
 ] as const)if(pattern.test(n))return key;
};
const advice=(s:string)=>s.includes('SDA')||s.includes('SCL')?'对照数据和时钟两线，检查上拉、供电域及端口配置。':
 s==='启动配置'?'核对跳线、默认偏置和复位时的采样电平，再按芯片启动表判断启动源。':
 s==='复位'?'先核对有效极性、上电延时和复位源。':s==='差分线'?'同时核对另一极、连接器方向与回流。':
 s==='振荡'?'找另一只振荡脚，检查晶体、负载电容及回流。':s==='参考电压'?'核对基准来源、滤波和允许的外部负载。':
 s.includes('采样')?'复核分压比、输入范围和负载。':s.includes('时钟')?'核对时钟源、采样沿和频率。':
 '先核对复用功能、方向和接口电平，不能由网名确定固件状态。';
export function conflict(a:Audit|undefined,ids:string[]){
 if(!a)return [];
 return unique(ids).flatMap(id=>{
  const x=a.results.get(id);
  return x?.match&&!x.grouped?[]:[(x?.name||'图网')+' · '+(x?.reason||'合并脚或网络身份待核对')];
 });
}
function sheetFor(c:Component,pins:Port[]):BridgeSheet|undefined{
 const fields=[c.model,c.value,c.partLabel].filter((x):x is string=>!!x).map(s=>s.trim().toUpperCase());
 const sheets=bridgeSheets.filter(b=>fields.includes(b.name)&&b.package.test(c.footprint||''));
 if(sheets.length!==1||c.symbolConflict)return;
 const sheet=sheets[0];
 if(fields.some(f=>/^DRV\d{4}$/.test(f)&&f!==sheet.name))return;
 for(const p of pins){
  const expected=sheet.roles[p.pin];
  if(!expected&&/^\d+$/.test(p.pin))return;
  if(!expected||!p.name||p.name===p.pin)continue;
  const role=normalized(p.name).split('/')[0].replace(/^VSS$/,'GND');
  if(role!==expected)return;
 }
 if(Object.keys(sheet.roles).some(pin=>!pins.some(p=>p.pin===pin)))return;
 return sheet;
}
function make(ix:CircuitIndex){
 const g=graph(ix),byNet=new Map<string,Port[]>(),byPart=new Map<string,Port[]>(),byKey=new Map<string,Port>();
 const net=(id:string)=>ix.nets.get(id)!;
 const part=(p:Point)=>ix.components.get(p.id)!;
 const power=(p:Port)=>rail(net(p.net));
 const ambiguous=new Set<string>();
 const bad=(id:string)=>ambiguous.has(id)||g.cautions(id).ambiguous;
 for(const n of ix.nets.values()){
  const ps=g.here(n.id).map(t=>port(ix,t));byNet.set(n.id,ps);
  for(const p of ps){
   const key=keyOf(p),previous=byKey.get(key);
   if(previous){ambiguous.add(previous.net);ambiguous.add(p.net);}
   byKey.set(key,p);
   const rows=byPart.get(p.id)??[];rows.push(p);byPart.set(p.id,rows);
  }
 }
 const stages:Stage[]=[],notes=new Map<string,string>();
 const sampling=stars(ix);
 const add=(id:string,domain:Domain,label:string,about:string,check:string,inputs:Port[],outputs:Port[],support:Port[]=[],sheet?:BridgeSheet,regulator?:boolean,channel?:string)=>{
  if([...inputs,...outputs,...support].some(p=>bad(p.net)||!!part(p).symbolConflict))return;
  stages.push({id,domain,label,about,check,inputs,outputs,support,regulator,channel,...sheet?{sheet:{name:sheet.name,document:sheet.document,url:sheet.url}}:{}});
 };
 for(const [id,pins] of byPart){
  const c=ix.components.get(id)!;
  if(c.symbolConflict){notes.set(id,c.symbolConflict);continue;}
  const bound=bindSwitch(g,c,pins,byNet);
  if(bound){
   if(bound.note)notes.set(id,bound.note);
   const selector=bound.sw;
   if(selector)stages.push({id:JSON.stringify([id,'switch']),domain:'接口',selector,
    label:c.ref+' · 双路三选一开关',about:'两路双向通道共用选择信号。',inputs:selector.controls,outputs:[],
    support:[...selector.data,...selector.rails],check:'先确认供电和两根控制线的同一时刻电平。网名不能确定开关状态。'});
   continue;
  }
  const manual=bindManual(g,c,pins[0].pin);
  if(manual?.card.kind==='charge'){
   const at=(role:string)=>pins.find(p=>p.pin===manual.term.get(role)?.pin.pin);
   const prog=at('PROG'),vin=at('VDD'),bat=at('VBAT'),ref=at('VSS');
   if(manual.conflict){notes.set(id,manual.conflict);continue;}
   if(!prog||!vin||!bat||!ref)continue;
   const s=study(g,c,prog.pin);
   if(!s?.metric||s.warning)continue;
   const legs=s.terms.filter(t=>t.part!==c&&t.net.id===prog.net&&kind(t.part)==='resistor').map(t=>port(ix,t));
   if(!legs.length)continue;
   const count=stages.length;
   add(JSON.stringify([id,'charge']),'供电',c.ref+' · 充电电流设定',
    legs.map(l=>l.ref).join('、')+' 把 '+prog.tag+' 接到 '+ref.signal+'，设定恒流阶段的充电电流。',
    '改阻值后先核对恒流目标，再查供电、电池规格与热调节。不能据此确定实际电流或电池电压。',
    [vin,prog],[bat],[ref,...s.terms.filter(t=>t.part!==c).map(t=>port(ix,t))]);
   if(stages.length>count)stages[count].charge={prog,current:s.metric.values[0],legs,
    doc:{name:manual.mark,document:manual.card.source,url:manual.card.url}};
   continue;
  }
  const one=(re:RegExp)=>{
   const ps=pins.filter(p=>re.test(normalized(p.name)));
   return ps.length===1?ps[0]:undefined;
  };
  const sheet=sheetFor(c,pins);
  const recognized=bridgeSheets.some(s=>[c.value,c.model,c.partLabel].some(x=>x?.toUpperCase()===s.name));
  if(recognized&&!sheet){notes.set(id,'器件标注、封装或脚表不完整，暂停推断内部通道。');continue;}
  if(sheet){
   const role=(name:string)=>pins.find(p=>sheet.roles[p.pin]===name)!;
   const outPins=pins.filter(p=>/OUT[12]$/.test(sheet.roles[p.pin]||''));
   if(power(role('GND'))==='vcc'||['VM','VCC'].some(name=>role(name)&&power(role(name))==='gnd')){
    notes.set(id,'供电脚与地标识冲突，请先核对电源接线。');continue;
   }
   for(const ch of unique(Object.values(sheet.roles).filter(s=>/OUT1$/.test(s)).map(s=>s.slice(0,-4)))){
    const out=[role(ch+'OUT1'),role(ch+'OUT2')];
    const ins=[role(ch+'IN1'),role(ch+'IN2')];
    const support=['MODE','NSLEEP','VM','VCC','GND',ch+'ISEN'].map(role).filter(Boolean);
    if(out.some(x=>outPins.some(y=>x!==y&&x.net===y.net))||out.some(power)){
     notes.set(id,'桥的两端同网或输出直连电源类网络，先核对短接与实际接法。');continue;
    }
    add(JSON.stringify([id,'bridge',ch]),'执行',c.ref+' · '+ch+' 路电机驱动',
     '这两根输出共同驱动负载。沿控制线往前找，沿输出找电机接口。',sheet.mode,ins,out,support,sheet);
   }
   continue;
  }
  if(isRegulator(c)||/LDO|V_REG|^7[89][LM]?\d\d/i.test(device(c))||
    pins.length<=6&&one(/^(VIN|INPUT)$/)&&one(/^(VOUT|OUTPUT)$/)&&pins.some(p=>power(p)==='vcc'&&/^(VOUT|OUTPUT)$/.test(normalized(p.name)))){
   const a=one(/^(V?IN|VI|INPUT)$/),b=one(/^(V?OUT|VO|OUTPUT)$/),en=one(/^(EN|CE|ENABLE|SHDN)$/),ground=one(/^(GND|VSS)$/);
   if(a&&b&&ground&&power(ground)==='gnd'&&a.net!==b.net&&power(a)!=='gnd'&&power(b)!=='gnd'){
    add(JSON.stringify([id,'reg']),'供电',c.ref+' · 供电转换候选','输入和输出属于不同网络，核对电源变换方式及输出侧器件。',
     '确认使能、压差、负载电流和输出电容。不能由网名确定实际电压。',[a,...en?[en]:[]],[b],[ground],undefined,true);
   }
  }
  const ds=pins.filter(p=>/^D(?:RAIN)?$/.test(normalized(p.name)));
  const ss=pins.filter(p=>/^S(?:OURCE)?$/.test(normalized(p.name)));
  const ctrl=one(/^G(?:ATE)?$/);
  const emitter=one(/^E(?:MITTER)?$/),base=one(/^B(?:ASE)?$/),collector=one(/^C(?:OLLECTOR)?$/);
  if(emitter&&base&&collector&&pins.length===3&&new Set([emitter.net,base.net,collector.net]).size===3&&
    !power(base)&&(/NPN|PNP|BJT|TRANSISTOR/i.test(device(c))||/^Q\d/.test(c.ref)))
   add(JSON.stringify([id,'bjt']),'执行',c.ref+' · 三极管控制候选','基极电流可能改变集电极负载的工作状态。',
    '核对管型、基极限流、电流增益和负载续流。未确认饱和或截止。',[base],[collector],[emitter]);
  const coil1=one(/^COIL1$/),coil2=one(/^COIL2$/),com=one(/^(COM|MAIN)$/),no=one(/^NO$/),nc=one(/^NC$/);
  if(coil1&&coil2&&com&&no&&nc&&/RELAY|继电器/i.test(device(c))&&
    new Set([coil1.net,coil2.net,com.net,no.net,nc.net]).size===5)
   add(JSON.stringify([id,'relay']),'执行',c.ref+' · 继电器触点','线圈电流足够时，公共端可能由常闭触点切到常开触点。',
    '线圈与触点电气隔离。核对吸合与释放条件、续流器件和触点负载，不能由网名认定已吸合。',[coil1,coil2],[com,nc,no]);
  if(ds.length&&ss.length&&ctrl&&new Set(ds.map(v=>v.net)).size===1&&new Set(ss.map(v=>v.net)).size===1&&
    !power(ctrl)&&new Set([ds[0].net,ss[0].net,ctrl.net]).size===3){
   const high=power(ds[0])==='vcc'&&!power(ss[0]);
   add(JSON.stringify([id,'fet']),'执行',c.ref+' · 场效应管开关候选','栅极控制漏极与源极之间的导通状态。','核对管型和栅源电压。源极会随负载改变时，不能只看对地电压。',[ctrl],high?ss:ds,high?ds:ss);
  }
  // A letter or number must occur in a complete high/low pair on that very device.
  // Nets are never used as substitutes for missing pin names.
  for(const ch of unique(pins.map(p=>/^INH([A-Z0-9])$/.exec(normalized(p.name))?.[1]).filter(Boolean))){
   const match=(name:string)=>one(new RegExp('^'+name+ch+'$'));
   const hi=match('INH'),lo=match('INL'),gh=match('GH'),gl=match('GL'),phase=match('SH'),boost=match('BST');
   const supply=one(/^(GVDD|VCC|VDD)$/),ground=one(/^GND$/);
   if(!hi||!lo||!gh||!gl||!phase||!boost||!supply||!ground||power(ground)!=='gnd'||power(supply)==='gnd')continue;
   if(new Set([hi,lo,gh,gl,phase,boost,supply,ground].map(p=>p.net)).size!==8||
      [gh,gl,phase].some(power)){notes.set(id,'检查同一相的输入、栅极驱动和相节点是否误接。');continue;}
   for(const [level,input,out] of [['上',hi,gh],['下',lo,gl]] as const)
    add(JSON.stringify([id,'gate',ch,level]),'执行',c.ref+' · '+ch+' 相'+level+'管驱动候选',
     '按同相输入和栅极驱动脚名配对，输出沿栅极支路控制开关管。','核对同相另一管、驱动供电、自举条件及死区。未验证开关状态。',
     [input],[out],[supply,ground,...level==='上'?[boost]:[]],undefined,false,ch);
  }
  // Imported libraries can namespace symbols with an underscore (a regex word
  // character). Require both a device/footprint token and a complementary pair.
  const polarizedLamp=kind(c)==='unknown'&&/(?:^|[^A-Z0-9])LED(?:$|[^A-Z0-9]|\d{4}\b)/i.test([device(c),c.footprint].join(' '))&&
   one(/^(A|ANODE|PLUS|\+)$/)&&one(/^(K|C|CATHODE|MINUS|-)$/)&&!/TVS|ESD|DRIVER|PHOTOCOUPLER/i.test(device(c));
  if((kind(c)==='led'||polarizedLamp)&&pins.length===2&&pins[0].net!==pins[1].net)
   add(JSON.stringify([id,'led']),'指示',c.ref+' · 发光指示','沿灯的两端找到限流件和驱动端。','核对阳极、阴极、驱动极性和限流。',[...pins],[]);
 }
 const buses=bundles(byPart,byNet,p=>!power(p)&&!bad(p.net)&&!part(p).symbolConflict,
   p=>!passive(part(p))&&!testPad(part(p))&&!part(p).symbolConflict&&!notes.has(p.id),
   p=>header(part(p))||isSocket(part(p)));
 for(const bus of buses){
  const pins=bus.lanes.map(l=>l.pin);
  const peers=bus.lanes.flatMap(l=>l.peers.filter(p=>bus.remotes.includes(p.id)));
  stages.push({id:JSON.stringify(['bus',pins[0].id,bus.kind,pins.map(p=>p.pin)]),domain:'接口',label:bus.label,
   about:'同一器件的互补功能脚引向共同对端。',check:bus.tip,inputs:pins,outputs:[],support:peers,bus});
 }
 for(const n of ix.nets.values()){
  if(bad(n.id))continue;
  const ps=byNet.get(n.id)!.filter(p=>!part(p).symbolConflict);
  const pins=ps.filter(p=>!passive(part(p)));
  if(rail(n)){
   if(rail(n)==='vcc'&&pins.length>1)add(JSON.stringify([n.id,'supply']),'供电',netLabel(ix,n)+' · 供电候选',
    '同一电源网上的器件要一起核对。','确认电压、供电方向与旁路，禁止从共用供电推断信号关联。',
    pins.filter(p=>isSocket(part(p))),pins.filter(p=>!isSocket(part(p))));
   continue;
  }
  const k=knownSignal(n.name)||(!/^V(?:DD|CC|SS|IN|BAT|BUS)/i.test(n.name)&&pins.map(p=>!p.name.includes('/')&&knownSignal(p.name)).find(Boolean));
  if(k&&pins.length&&ps.length>=2){
   add(JSON.stringify([n.id,'function']),/复位|使能|中断|选通|调试|启动配置|振荡/.test(k)?'控制':k.includes('采样')?'采样':'接口',
    k+' · '+netLabel(ix,n),'按网名或脚名识别的候选路径。',advice(k),pins,[]);
  }
  const resistors=(g.edges.get(n.id)||[]).filter(e=>e.type==='R'&&e.value&&e.value>0);
  if(resistors.length===2&&resistors[0].to.net.id!==resistors[1].to.net.id&&pins.length){
   const extra:Port[]=[];
   const ends=resistors.map(e=>{
    const t=e.to;
    if(!rail(t.net)&&g.here(t.net.id).length===2){
     const open=(g.edges.get(t.net.id)??[]).filter(v=>v.key!==e.key&&
      (v.type==='strap'||v.type==='jumper'&&g.parts.get(v.from.part.id)?.length===2)&&rail(v.to.net));
     if(open.length===1){
      extra.push(port(ix,t),port(ix,open[0].from));return port(ix,open[0].to);
     }
    }
    return port(ix,t);
   });
   if(ends.some(p=>power(p)==='gnd')&&ends.some(p=>power(p)==='vcc'))
    add(JSON.stringify([n.id,'divider']),'采样',netLabel(ix,n)+' · 分压候选','两条电阻支路接向不同参考端。中点电压会随比例和负载改变。',
     (extra.length?'以 '+unique(extra.map(p=>p.ref)).join('、')+' 所在支路导通为条件。':'')+'固定参考端电压，核对额外负载与输入范围。',ends,pins,[...resistors.map(e=>port(ix,e.from)),...extra]);
  }
 }
 // Follow actual series parts, stop at rails, capacitors, ambiguous nodes and all IC boundaries.
 const trace=(start:Port,omit?:string,open?:string)=>{
  const paths:Path[]=[];
  const q=[{p:start,ports:[start],seen:[start.net],via:[] as string[]}];
  let limited=false;
  for(const v of q){
   if(bad(v.p.net))continue;
   const es=(g.edges.get(v.p.net)??[]).filter(e=>e.from.part.id!==omit&&e.key!==open);
   const previous=paths.length;
   for(const t of byNet.get(v.p.net)??[]){
    if(t.id===start.id||t.id===omit||t.id===v.p.id||v.ports.some(p=>p.id===t.id))continue;
    const c=part(t);
    if(passive(c)||c.symbolConflict||es.some(e=>e.from.part.id===t.id))continue;
    paths.push({ports:[...v.ports,t],via:v.via});
    if(paths.length>=40)return {paths,limited:true};
   }
   // Do not cross a receiving device or a fan-out and call it a series connection.
   // Shared sense ladders otherwise connect unrelated phases through their midpoint.
   if(power(v.p)||v.via.length&&(paths.length>previous||es.length>2))continue;
   for(const e of es){
    if(e.from.part.id===start.id||v.seen.includes(e.to.net.id)||e.from.part.symbolConflict||
      !['R','strap','bead','fuse'].includes(e.type)||e.type==='R'&&!(e.value!>0))continue;
    if(v.seen.length>4||q.length>=36){limited=true;continue;}
    const to=port(ix,e.to);
    if(power(to))continue;
    q.push({p:to,seen:[...v.seen,to.net],ports:[...v.ports,port(ix,e.from),to],via:[...v.via,e.from.part.ref]});
   }
  }
  return {paths,limited};
 };
 return {g,part,net,power,bad,byNet,byPart,byKey,stages,notes,trace,sampling};
}
const cache=new WeakMap<CircuitIndex,ReturnType<typeof make>>();
export function atlas(ix:CircuitIndex){
 const a=cache.get(ix)??make(ix);cache.set(ix,a);return a;
}
export function stagePorts(ix:CircuitIndex,s:Stage){
 const d=atlas(ix);
 if(s.selector)return {inputs:s.inputs,outputs:[],support:distinct([...s.support,...[...s.selector.peers.values()].flat()])};
 if(s.bus)return {inputs:distinct(s.bus.lanes.flatMap(l=>[l.pin,...l.peers])),outputs:[],support:s.support};
 if(s.charge)return {inputs:s.inputs,outputs:distinct([...s.outputs,...d.byNet.get(s.outputs[0].net)??[]]),support:s.support};
 const peers=(p:Port)=>d.power(p)&&!(s.regulator&&s.outputs.includes(p))?[]:d.trace(p).paths.flatMap(t=>t.ports.slice(1));
 const ports=(ps:Port[])=>distinct(ps.flatMap(p=>[p,...peers(p)]));
 return {inputs:ports(s.inputs),outputs:ports(s.outputs),support:ports(s.support)};
}
export function describePoint(ix:CircuitIndex,at:Point,audit?:Audit){
 const d=atlas(ix),n=ix.nets.get(at.net),c=ix.components.get(at.id);
 const p=d.byKey.get(keyOf(at)),r=readPin(ix,at);
 const signal=n&&netLabel(ix,n)||'未定位';
 const why=conflict(audit,[at.net]);
 if(r&&n&&c?.excluded==='dnp'&&!c.symbolConflict&&!why.length&&!d.bad(n.id)&&
    !ix.netsFor(c.id).some(z=>z!==n&&z.endpoints.some(e=>e.componentId===c.id&&e.pin===at.pin))){
  const steps=(d.byNet.get(n.id)??[]).filter(t=>!d.part(t).symbolConflict);
  const intro=c.ref+'.'+at.pin+' 标为不装。焊盘所在的 '+signal+(steps.length?' 还接到 '+steps.slice(0,5).map(t=>t.tag).join('、'):' 暂无可核实的在装对端')+'。';
  return {title:'不装件 · 仅查接线',intro,detail:intro,next:'请核对 BOM 版本和实装状态。暂停通过此器件推演。',steps,blocked:true,wiringOnly:true};
 }
 if(!p||p.net!==at.net||!n||!c||!r||!installed(c)||r.blocked||d.bad(at.net)||why.length){
  const text=why[0]||c?.symbolConflict||r?.why||'器件、装配或脚号未能唯一对应。';
  return {title:'暂缓判断',intro:text,detail:signal+' · '+text,next:'检查同版图板、封装与脚号，再重算。',steps:[] as Port[],blocked:true};
 }
 const peers=(d.byNet.get(at.net)??[]).filter(x=>keyOf(x)!==keyOf(p));
 const side=peers.find(x=>isSocket(d.part(x)))||peers.find(x=>gate(d.part(x)))||peers[0];
 const peer=side?.tag;
 const tag=at.pin;
 const role=knownSignal(n.name)||knownSignal(p.name)||peers.map(x=>!d.part(x).symbolConflict&&knownSignal(x.name)).find(Boolean);
 let title=role||r.role,steps=distinct([p,...side?[side]:[],...peers]).slice(0,6);
 let intro=r.intent||r.why,next=r.check,extra='';
 let sheet:Stage['sheet'];
 const uncertain=conflict(audit,r.paths.flatMap(a=>a.nets));
 const note=d.notes.get(at.id);
 const matched=d.stages.filter(s=>s.selector&&switchesAt(s.selector,p));
 const stage=matched.find(s=>s.selector?.owner===p.id)||(matched.length===1?matched[0]:undefined)||
  d.stages.find(s=>s.charge&&(s.charge.prog.net===p.net||endpoints(s).some(x=>keyOf(x)===keyOf(p))))||
  d.stages.find(s=>(s.sheet||s.channel)&&[...s.inputs,...s.outputs].some(x=>keyOf(x)===keyOf(p)))||
  d.stages.find(s=>(s.sheet||s.channel)&&[...s.inputs,...s.outputs].some(x=>x.net===p.net&&!d.power(x)))||
  d.stages.find(s=>!s.sheet&&['执行','采样','指示','供电'].includes(s.domain)&&endpoints(s).some(x=>x.id===p.id&&x.pin===p.pin))||
  (!d.power(p)&&kind(c)==='resistor'?d.stages.find(s=>s.domain==='指示'&&s.inputs.some(x=>!d.power(x)&&
   d.trace(x).paths.some(t=>t.via.length===1&&t.ports.some(y=>keyOf(y)===keyOf(p))))):undefined);
 if(stage){
  const bound=stagePorts(ix,stage),all=distinct([...bound.inputs,...bound.outputs,...bound.support]);
  const risk=conflict(audit,all.map(x=>x.net));
  if(risk.length)uncertain.push(...risk);
  else{
   title=stage.label;next=stage.check;sheet=stage.sheet;
   const other=bound.outputs.filter(x=>!stage.outputs.some(y=>y.id===x.id));
   const controls=bound.inputs.filter(x=>!stage.inputs.some(y=>y.id===x.id));
   if(stage.selector){
    const m=stage.selector;
    sheet=m.sheet;intro=describeSwitch(m,p);extra=sheet.name+' · '+intro+' 控制顺序 '+m.controls.map(t=>t.tag+' / '+t.signal).join('、')+'。';
   }else if(stage.charge){
    sheet=stage.charge.doc;
    intro=stage.about+'输入接 '+stage.inputs[0].signal+'，电池端为 '+stage.outputs[0].tag+' / '+stage.outputs[0].signal+'。恒流目标约 '+fmt(stage.charge.current)+' mA。';
    extra=sheet.name+' · '+intro;
   }else if(stage.sheet){
    const pair=stage.outputs.map(x=>x.tag).join(' 与 ');
    const output=stage.outputs.some(x=>x.net===p.net);
    const names=other.map(x=>x.tag).join('、');
    const main=unique(controls.map(x=>x.ref));
    intro=(output?'这是'+title+'的输出侧。':title+' · '+(stage.inputs.some(x=>x.net===p.net)?'控制输入。':'共用条件。'))+
     pair+' 需要成对看。'+(names?'输出沿线可到 '+names+'。':'输出侧未发现可确认的外接端。')+
     (main.length?'从 '+main.join('、')+' 核对控制信号。':'控制端的来源待查。');
    extra=stage.sheet.name+' · '+stage.inputs.map(x=>x.tag+' '+x.signal).join('、')+'。'+stage.check;
   }else if(stage.domain==='指示'&&kind(c)==='resistor'){
    title='指示灯串联电阻候选';
    intro=controls.filter(x=>x.id!==p.id).map(x=>x.tag).join('、')+' 经 '+c.ref+' 与 '+stage.inputs[0].ref+' 的指示支路相连。该电阻可能限制灯电流，亮灭还取决于驱动电平。';
    extra=intro;
   }else {
    intro=title+'。'+stage.about+(controls.length?'输入沿线有 '+controls.slice(0,4).map(x=>x.tag).join('、')+'。':'')+
      (other.length?'输出沿线有 '+other.slice(0,4).map(x=>x.tag).join('、')+'。':'');
    if(stage.channel||stage.regulator||stage.domain==='执行')
     extra=stage.inputs.map(x=>x.tag+' '+x.signal).join('、')+' → '+stage.outputs.map(x=>x.tag+' '+x.signal).join('、')+'。'+stage.check;
   }
   steps=distinct([p,...stage.charge?[stage.charge.prog,...stage.charge.legs,...stage.outputs,...stage.inputs,...stage.support]:[],...bound.outputs,...bound.inputs,...bound.support]).slice(0,14);
  }
 }
 if(!stage&&!r.intent){
  if(rail(n)){
   title=rail(n)==='gnd'?'参考地候选':'电源域候选';
   intro=kind(c)==='capacitor'&&d.byPart.get(c.id)?.some(x=>d.power(x)===(rail(n)==='vcc'?'gnd':'vcc'))?
     c.ref+' 跨接供电与地，可能用于就近旁路。核对供电对象和电容位置。':r.why;
  }else if(role){
   title=role+'候选';next=advice(role);
   intro='按脚名或网名，'+signal+' 可能承载'+role+'。'+(peer?'沿线核对 '+peer+'。':'图内缺少可确认的对端。');
  }else if(peer&&isSocket(c)){
   title='板外接口候选';intro=p.tag+' 接到 '+signal+'，板内可追到 '+peer+'。';next='先确认连接器朝向和外接设备，再判断信号方向。';
  }else if(peer&&side&&isSocket(d.part(side))){
   title='外接支路';intro=signal+' 经 '+peer+' 引出。板外设备可能改变该脚的电平或负载。';next='先查外接接口定义和工作电平。';
  }else if(!peer){
   title='单端网络';intro=p.tag+' 在 '+signal+' 上没有其他在装端点。';next='检查是否预留、单独测试点或导入时拆网。';
  }else if(/^同一网络上还接着 [^。]+。$/.test(intro)){
   title='端口互连';intro=p.tag+' 与 '+peer+' 共用 '+signal+'。仅能确认接线，驱动方向尚无依据。';
   next='核对两端脚位定义和复用设置，区分输入、输出和高阻。';
  }
 }
 if(!stage&&role==='启动配置'){
  const branches=d.trace(p).paths.filter(t=>t.via.length&&!conflict(audit,t.ports.map(x=>x.net)).length);
  if(branches.length){
   const b=branches[0];
   intro=signal+' 是启动配置候选脚。沿 '+b.via.join('、')+' 可追到 '+b.ports.at(-1)!.tag+'，接线本身不能确定启动电平。';
   steps=distinct([...steps,...b.ports]);
  }
  next=advice(role);
 }
 if(!stage&&role==='复位'&&r.intent)intro='这里是复位候选支路。'+intro;
 if(!stage&&!d.power(p)&&![p,...peers].some(x=>d.part(x).symbolConflict)){
  const bank=d.stages.filter(s=>s.sheet&&s.support.some(x=>x.net===p.net&&/^(MODE|N?SLEEP)$/i.test(x.name)));
  const sets=d.stages.filter(s=>s.bus?.lanes.some(l=>l.pin.net===p.net));
  const bus=sets.find(s=>s.inputs.some(x=>x.id===p.id))?.bus??sets[0]?.bus;
  const pad=[p,...peers].find(x=>testPad(d.part(x)));
  const adc=analog(p,[p,...peers],d.part,x=>isSocket(x)||header(x));
  if(bank.length){
   const control=bank[0].support.find(x=>x.net===p.net)!;
   const ends=distinct(bank.flatMap(s=>endpoints(s)));
   uncertain.push(...conflict(audit,ends.map(x=>x.net)));
   title=control.name+' · 驱动模式控制';
   intro=control.tag+' 与 '+[p,...peers].filter(x=>x!==control).map(x=>x.tag).join('、')+' 同网。涉及 '+bank.map(s=>s.label).join('、')+'。不能据此判定逻辑电平。';
   sheet=bank[0].sheet;next=bank[0].check;extra=intro+next;steps=distinct([p,...peers,...ends]);
  }else if(bus){
   const other=conflict(audit,bus.lanes.map(l=>l.pin.net));
   if(other.length){
    title='伴线待核';intro=signal+' 的接线可查，组合功能暂停。'+other[0];extra=intro;next='先核对缺失或并网的伴线。';
   }else{
    const selected=bus.lanes.find(l=>l.pin.net===p.net)!;
    const where=bus.remotes.map(id=>ix.components.get(id)!.ref).join('、');
    const lanes=[selected,...bus.lanes.filter(l=>l!==selected)];
    const text=lanes.map(l=>l.role+' '+l.pin.tag+' ↔ '+l.peers.filter(x=>bus.remotes.includes(x.id)).map(x=>x.tag).join('、')).join('。');
    const action:Record<string,string>={TX:'发送',RX:'接收',SDI:'数据输入',SDO:'数据输出',SCK:'时钟',SCL:'时钟',SDA:'数据',MOSI:'主发从收',MISO:'从发主收'};
    title=bus.kind+' 候选 · '+selected.role;
    intro=(pad?pad.tag+' 可测此线。':'')+'若 '+selected.pin.ref+' 使用 '+bus.kind+'，这根线用于'+action[selected.role]+'。整组接到 '+where+'。'+text+'。';
    next=bus.tip+'还需核对固件配置。';extra=intro+next;
    if(bus.annotation){
     title='SPI 标注组 · '+bus.annotation+' / '+selected.role;
     intro=selected.pin.ref+' 的端口名逐一对应三条网名，均引到 '+where+'。'+text+'。';
     next=bus.tip;extra=lanes.map(l=>l.pin.name+' ↔ '+l.pin.signal).join('、')+'。'+intro+next;
    }
    steps=distinct([p,...lanes.flatMap(l=>[l.pin,...l.peers.filter(x=>bus.remotes.includes(x.id))]),...peers]);
   }
  }else if(adc){
   ({title,intro,next,steps}=adc);extra=intro+next;
  }else if(pad&&peers.length){
   title='信号测试点';intro=pad.tag+' 引出 '+signal+'，同网可查 '+[p,...peers].filter(x=>x!==pad).map(x=>x.tag+' '+x.name).join('、')+'。';
   next='先核对测量参考地、允许电压与探头负载。测试点不能证明信号方向。';extra=intro+next;
  }
 }
 const star=d.sampling.find(m=>m.id===p.net||m.rows.some(r=>r.mid.id===p.net)||m.all.some(e=>e.from.part.id===p.id));
 if(star&&!stage&&!conflict(audit,star.deps).length){
  title='共用参考的多路分压';
  const center=netLabel(ix,d.net(star.id));
  intro='各路分压通过电阻汇到 '+center+'。改变一条支路也可能改变其余测点相对公共点的电压。';
  extra=star.rows.map(row=>row.signal.to.net.name+' 经 '+row.signal.from.part.ref+' 至 '+row.mid.name+'，再经 '+row.shared.from.part.ref+' 至 '+center).join('。')+'。';
  next='选中支路电阻改值或不装，查看各输入单独加 1 V 的复算。实板需核对输入阻抗与驱动波形。';
 }
 if(note||uncertain.length||c.symbolConflict){
  const text=note||c.symbolConflict||uncertain[0];
  return {title:'接线待核',intro:text,detail:p.tag+' · '+signal+' · '+text,next:'核对型号、引脚映射和配套原板。',steps:[] as Port[],blocked:true};
 }
 const names=peers.slice(0,5).map(x=>x.tag+(x.name?' / '+x.name:'')).join('、');
 const detail=[p.ref+'.'+tag+(p.name?' / '+p.name:'')+' · '+signal+' · '+(c.value||c.model||'未标值')+'。',extra||r.engineering||intro,
  names?'同网 '+names+(peers.length>5?' 等 '+peers.length+' 脚。':'。'):''].join(' ');
 return {title,intro,detail,next,steps,sheet,blocked:false,selector:stage?.selector};
}
