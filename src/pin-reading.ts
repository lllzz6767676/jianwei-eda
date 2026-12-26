import {type CircuitIndex,type Component,type Endpoint,type Net} from './circuit';
import {Wiring,installed,netLabel,capText,resistText,type Edge,type Terminal} from './rewire-graph';
import {reference,influence,type Influence} from './pin-physics';
import {feedback} from './pin-feedback';

export type Point={id:string;pin:string;net:string};
export type Step=Point & {label:string};
export type Trace={mode:'wire'|'series'|'bias'|'ac'|'switch'|'link';end:Step;
  via:Step[];nets:string[];values:string[];proof:string;caption:string};
export type Reading={
  at:Step;net:string;role:string;why:string;intent?:string;engineering?:string;check:string;paths:Trace[];
  notes:string[];risk:string[];blocked?:true;physics?:ReturnType<typeof influence>;related?:Step[];
};
const cached=new WeakMap<CircuitIndex,Wiring>();
export function graph(ix:CircuitIndex){
  let g=cached.get(ix);
  if(!g){g=new Wiring(ix,new Set(),true);cached.set(ix,g);}
  return g;
}
function step(p:Component,e:Endpoint,n:Net):Step{
  const name=e.pinName&&e.pinName!==e.pin?' / '+e.pinName:'';
  return {id:p.id,pin:e.pin,net:n.id,label:p.ref+'.'+e.pin+name};
}
export function starts(ix:CircuitIndex,key:string){
  const out:Step[]=[];
  const id=key.slice(key.indexOf(':')+1),component=key.startsWith('component:');
  const list=component?ix.netsFor(id):key.startsWith('net:')?[ix.nets.get(id)]:[];
  for(const n of list)if(n)for(const e of n.endpoints){
    if(component&&e.componentId!==id)continue;
    const p=ix.components.get(e.componentId);
    if(p&&e.pin)out.push(step(p,e,n));
  }
  return out;
}
export function rank(ix:CircuitIndex,x:Step,sameNet=false){
  const p=ix.components.get(x.id)!,n=ix.nets.get(x.net)!;
  const priority=(!installed(p)?100:0)+(!p.symbolConflict&&hint(x.label.split(' / ')[1])?0:5);
  if(sameNet)return priority;
  return priority+(reference(n,graph(ix))?40:0)+(n.endpoints.length<2?20:0)+
    (n.endpoints.some(e=>/^R\d/i.test(ix.components.get(e.componentId)?.ref||''))?0:2);
}
function asStep(t:Terminal){return step(t.part,t.pin,t.net);}
function valueOf(e:Edge){
  return e.type==='R'?e.value===undefined?'阻值待核':resistText(e.value):
    e.type==='C'?e.value===undefined?'电容':capText(e.value):
    e.type==='jumper'?'需闭合':e.type==='strap'?'0 Ω':e.type==='bead'?'磁珠':'保险丝';
}
function hint(name?:string){
  // Pin semantics only. A signal name often describes the other end of a cable.
  const v=(name||'').trim().toUpperCase().replace(/@[A-Z]?\d+$/,'');
  const roles=[...new Set(v.split(/[(),/|\s]+/).map(pinRole).filter((x):x is string=>!!x))];
  return roles.length===1?roles[0]:roles.length?'多功能接口':undefined;
}
function pinRole(v:string):string|undefined{
  v=v.replace(/^[!~#]|[!~#]$/g,'');
  if(/^(?:(?:[A-Z]\w*_)?US?ART\d*[_-]?)?TXD?\d*$/.test(v))return '串口发送';
  if(/^(?:(?:[A-Z]\w*_)?US?ART\d*[_-]?)?RXD?\d*$/.test(v))return '串口接收';
  if(/^(?:SDA|SCL)\d*$/.test(v))return v.startsWith('SDA')?'总线数据':'总线时钟';
  if(/^(?:[A-Z]\w*_)?(?:[NX]?RST|[NX]?RESET|RES)(?:_?N|B)?$/.test(v))return '复位';
  if(/^(?:[A-Z]\w*_)?(?:EN|ENABLE|CE|SHDN|SDN|OE)(?:_?N|\d+)?$/.test(v))return '使能或关断';
  if(/^(?:VBACKUP|VBAK|VBAT)$/.test(v))return '后备或电池供电';
  if(/^(?:[A-Z]\w*_)?USB[_-]?D[PM+-]$/.test(v))return 'USB 数据';
  if(/^(?:IN[+-]|[+-]IN)$/.test(v))return v.includes('+')?'同相输入':'反相输入';
  if(/^OUT[+-]$/.test(v))return '差分输出';
  if(/^(?:FB|VFB|FEEDBACK)\d*$/.test(v))return '反馈';
  if(/^(?:PROG|ISET|ILIM|SETI|RPROG)\d*$/.test(v))return '参数设置';
  if(/^X(?:IN|OUT)(?:32K?)?$/.test(v))return '振荡器';
  if(/^(?:ADC(?:\d+_)?(?:IN)?|AIN)\d*$/.test(v))return '模拟输入';
  if(/^(?:INT|IRQ|ALERT)(?:_?N|#|\d+)?$/.test(v))return '中断或告警';
  if(/^(?:SPI_)?(?:MISO|MOSI|SCK|SCLK|N?CSB?|SS)\d*$/.test(v))return '同步串行接口';
  if(/^(?:GND|VSS|VDD|VCC|VDDIO|VIN|AVDD|AGND|DVDD)\d*$/.test(v))return '电源相关';
}
const checks:Record<string,string>={
  '多功能接口':'先查固件中的引脚复用设置，再按实际协议核对数据、时钟与方向。',
  '复位':'核对复位有效极性和最短脉宽，再对照上电时这只脚的波形。仅凭 RC 不能确定复位时刻。',
  '使能或关断':'查手册的有效极性和门限，比较控制器初始化前后的电平。',
  '后备或电池供电':'核对电池类型、允许电压和电源切换条件。仅凭这条连接无法判断能否充电。',
  'USB 数据':'对照另一根数据线检查极性和串联器件。网表不包含走线阻抗。',
  '差分输出':'核对两端输出和负载接法。负端也可能由芯片驱动，不要把负号当成接地标记。',
  '同步数据':'核对接口模式和片选状态。数据方向可能随模式改变。',
  '反馈':'核对手册的反馈参考电压和采样点。闭环输出还取决于调节器状态。',
  '模拟输入':'核对输入范围、采样时间和允许源阻抗。采样时的负载可能拉动这个节点。',
  '中断或告警':'查输出类型和有效极性。开漏输出拉低后，要靠上拉支路才能回升。',
  '同步串行接口':'沿片选、时钟和数据逐一核对主从角色。仅凭脚名不能确定当前收发状态。',
  '电源相关':'对照手册确认电源域、允许电压与上电顺序。'
};
function describe(g:Wiring,e:Endpoint,n:Net,r:Reading){
  const pin=(e.pinName||'').toUpperCase(),group=g.parts.get(e.componentId)??[];
  const named=(name:string)=>group.find(t=>t.pin.pinName?.toUpperCase()===name);
  const serial=!!(named('SCK')&&named('SDI'));
  const busAlias=serial&&(pin==='SDI'&&/^SDA$/i.test(n.name)||pin==='SCK'&&/^SCL$/i.test(n.name));
  let role=busAlias?(pin==='SCK'?'总线时钟':'总线数据'):
    serial&&/^SD[IO]$/.test(pin)?'同步数据':hint(e.pinName);
  const other=pin==='OUT+'?named('OUT-'):pin==='OUT-'?named('OUT+'):undefined;
  if(role==='差分输出'&&!other)role=undefined;
  if(/^SQW\/INT$/i.test(pin))role='方波或中断';
  if(pin==='OUT'&&(named('+IN')||named('IN+'))&&(named('-IN')||named('IN-')))role='模拟或比较输出';
  if(/^X[12]$/.test(pin)&&named(pin==='X1'?'X2':'X1')&&g.here(n.id).some(t=>/^Y\d/i.test(t.part.ref)))role='振荡器';
  const conflict=g.ix.components.get(e.componentId)?.symbolConflict;
  if(conflict){r.risk.push(conflict);role=undefined;}
  const peers=r.paths.filter(p=>p.mode==='wire'||p.mode==='series');
  if(!conflict&&/^D[+-]$/.test(pin)&&named(pin==='D+'?'D-':'D+')&&peers.some(p=>{
    const far=g.ix.components.get(p.end.id);
    return far&&!far.symbolConflict&&p.end.label.endsWith(' / '+pin)&&
      /USB|TYPE[-_ ]?C/i.test([far.ref,far.model,far.description].join(' '));
  }))role='USB 数据';
  const bus=role==='总线时钟'||role==='总线数据';
  const key=(p:Trace)=>g.ix.components.get(p.end.id)?.symbolConflict?undefined:hint(p.end.label.split(' / ')[1]);
  const lead=peers.find(p=>role==='串口发送'?key(p)==='串口接收':role==='串口接收'?key(p)==='串口发送':key(p))
    ||peers.find(p=>/^(?:J|X|CN|USB)\d/i.test(g.ix.components.get(p.end.id)!.ref))
    ||peers.find(p=>p.end.label.includes(' / '))||peers[0];
  const type=reference(n,g);
  r.role=type?(type==='gnd'?'参考地网络候选':'供电网络候选'):role?role+'候选':lead?'对端连接':'局部支路';
  r.check=role&&checks[role]||'先核对两端的脚名、工作模式和电压域。网表只能证明连接，不能确定谁正在驱动。';
  if(type){
    if(role&&role!=='电源相关'){
      r.role=role+'候选';
      const purpose=/^[~!#]?OE[~!#]?$/.test(pin)?'输出使能':role;
      r.why='按脚名，这可能是'+purpose+'脚。它直接接在'+(type==='gnd'?'参考地':'电源')+'候选网 '+r.net+' 上。';
      if(role==='使能或关断'||role==='复位'){
        r.why+='该网稳定时，这只脚随它保持固定电平。是否有效还要看极性与门限。';
      }else if(role!=='后备或电池供电')r.check='核对该脚是否允许直接接到此电源或地，确认上电和复用条件。';
      return;
    }
    r.why=r.net+' 可能是'+(type==='gnd'?'公共参考地':'供电网络')+'。同网还有 '+(n.endpoints.length-1)+' 个端点。'+
      (!e.pinName?'仅凭这个网络无法区分供电脚和接固定电平的信号脚。':'追踪停在这里，避免把共用电源的器件连成信号通路。');
    r.check='核对电源域和回流路径。仅凭同网关系无法确定供电来源或走线连续性。';
    return;
  }
  const result=r.physics?.base.result;
  if(!conflict&&/^(?:LX|SW|PHASE)\d*$/.test(pin)&&g.here(n.id).some(t=>/^L\d/i.test(t.part.ref))){
    r.role='开关节点候选';
    r.check='核对电感两端及输入旁路回路。开关端可有脉冲，不能用输出电压代替这里的波形。';
  }
  const ac=r.paths.find(p=>p.mode==='ac'&&p.end.id!==p.via.at(-1)?.id)||r.paths.find(p=>p.mode==='ac'),sw=r.paths.find(p=>p.mode==='switch');
  const lines:string[]=[];
  if(role==='方波或中断')r.check='对照控制寄存器区分方波输出和中断模式。再核对上拉和输出类型。';
  if(role==='振荡器')r.check='核对晶体两端、负载电容和起振条件。连接本身不能证明已起振。';
  if(role==='参数设置')r.check='核对手册中的设定公式和允许范围，工作时芯片内部可能向这条支路提供电流。';
  if(role==='反相输入'||role==='同相输入')r.check='比较两个输入端的电压，再核对芯片类型、共模范围和反馈接法。';
  if(role==='模拟或比较输出')r.check='先核对芯片类型和反馈。若为开集电极输出，关断时由外部支路拉高，导通时电流流入输出脚。';
  if(other&&role==='差分输出')lines.push('同一器件的 '+asStep(other).label+' 接 '+netLabel(g.ix,other.net)+'，若为桥接输出，负载看两端电压之差。');
  if(!conflict&&busAlias)lines.push('脚名 '+pin+' 对应网名 '+r.net+'。若选用 I²C，按'+(pin==='SDI'?'数据线':'时钟线')+'核对。');
  if(!conflict&&serial&&/^(?:CSB?|SDO)$/.test(pin))r.check='结合片选和接口模式核对这只脚的用途。若支持 I²C，查手册确认模式或地址选择条件。';
  if(role&&/[(,)/|]/.test(e.pinName||''))lines.push('这个脚可能有多种用途，先核对实际配置。');
  if(lead){
    const who=lead.end.label;
    const via=lead.via.filter((_,i)=>i%2===0).map(x=>g.ix.components.get(x.id)!.ref);
    if(role==='串口发送'&&key(lead)==='串口接收'||role==='串口接收'&&key(lead)==='串口发送'){
      lines.push('按两端脚名，如果启用串口，'+(role==='串口发送'?r.at.label:who)+' 发送，'+(role==='串口发送'?who:r.at.label)+' 接收。');
      r.check='核对串口复用、逻辑电平和波特率，对照发送端与接收端的同一帧。';
    }else lines.push(via.length?'从这只脚经过 '+via.join('、')+' 可以追到 '+who+'。':'同一网络上还接着 '+who+'。');
    if(role==='串口发送'&&peers.some(p=>key(p)==='串口发送'))
      r.risk.push('路径两端都有发送脚名。若两端同时推挽输出且电平不同，会产生争用。请核对复用及串联阻值。');
  }
  if(bus){
    lines.push('如果这里工作在开漏模式，器件只能主动拉低，松开后的电平由外部支路决定。');
    r.check='检查总线上其他板卡的上拉和总电容，核对上升时间与低电平灌电流。';
  }
  if(result){
    const w=result.weights;
    if(result.ohms===0)lines.push('按理想导通处理，这里与 '+w[0].label+' 等电位。');
    else if(w.length===1){
      const path=r.paths.find(p=>p.mode==='bias'&&p.end.net===w[0].id);
      const pull=path?.via.filter((_,i)=>i%2===0).map(s=>g.ix.components.get(s.id)!.ref).join('、');
      lines.push('若其他引脚都不驱动，'+(pull?'经 '+pull+' 的支路':'电阻通路')+'会让这里的电压趋近 '+w[0].label+'。');
    }
    else lines.push('若其他引脚都不驱动，这里的电压由 '+w.map(p=>p.label).join('、')+' 共同决定。');
  }
  if(ac){
    const via=ac.via.filter((_,i)=>i%2===0).map(v=>g.ix.components.get(v.id)!.ref);
    lines.push('经 '+via.join('、')+' 到 '+netLabel(g.ix,g.ix.nets.get(ac.end.net)!)+' 的支路含电容。电压变化时能传递电流，稳定后理想电容隔断直流。');
  }
  const contacts=r.physics?.closed.filter(c=>c.after.result)??[];
  const contact=contacts.length===1?contacts[0]:undefined;
  for(const c of contacts){
    const v=c.after.result!;
    lines.push('仅闭合 '+c.contact+' 时，'+(v.ohms===0?'这里将接到 '+v.weights[0].label:
      (v.weights.length===1?'参考端为 '+v.weights[0].label+'，':'')+'等效电阻为 '+resistText(v.ohms))+'。');
  }
  if(contacts.length>1)lines.push('各项是分开计算的假设，请核对默认焊接和实际通断。');
  if(!contacts.length&&sw)lines.push('通往 '+sw.end.label+' 的触点是否闭合，需要另行确认。');
  if(!result&&!r.physics?.base.floating){
    const to=r.paths.find(p=>p.mode==='bias');
    if(to)lines.push('可沿电阻支路追到 '+netLabel(g.ix,g.ix.nets.get(to.end.net)!)+'，暂不能确定实际电平。');
  }
  const led=peers.find(p=>/^LED(?:\d|_)/i.test(g.ix.components.get(p.end.id)!.ref));
  if(led&&result)r.risk.push(led.end.label+' 在这条通路上。估算未计入发光二极管导通后的负载，实际电压可能偏离高阻结果。');
  if(!lines.length)lines.push(n.endpoints.length===1?'这个网只登记了这一只脚。':'暂未追到可确认的远端。','先核对图页、装配状态和未建模器件。');
  r.why=lines.join('');
  // Use observed change of state, not just the presence of a nearby part.
  const after=contact?.after.result;
  const fixed=(v:Influence|undefined)=>v?.weights.length===1?reference(g.ix.nets.get(v.weights[0].id)!,g):undefined;
  const release=r.physics?.drop.find(d=>!d.after.result&&d.after.floating);
  const base=result?.weights[0],alt=after?.weights[0];
  const loop=feedback(g,e,n);
  if(loop){
    r.role='负反馈候选';
    r.risk.push('高阻估算把芯片输出断开，不能用来判断闭环工作电压。');
    // Keep supply evidence local to this channel's package. Never traverse a
    // shared power net to collect unrelated devices for the model.
    const supply=(g.parts.get(e.componentId)||[]).filter(t=>
      /^(?:P\$)?(?:V[+-]|VCC|VDD|VSS|VEE|GND)$/i.test(t.pin.pinName||'')&&
      reference(t.net,g)&&!g.cautions(t.net.id).ambiguous);
    r.related=[asStep(loop.input),...supply.slice(0,4).map(asStep)];
    r.intent=loop.intent+loop.engineering;
    r.engineering=r.intent;
    r.check='先核对反馈支路的实装和触点，再比较同相端、反相端与输出。输出饱和时两输入端可能不等。';
  }else if(role==='参数设置'&&result&&base&&fixed(result)==='gnd'&&result.ohms>0&&release){
    r.intent=release.ref+' 所在支路从这里到地，等效电阻约 '+resistText(result.ohms)+'。按脚名可能用于设定参数，不能据此认定工作时是低电平。';
  }else if(result&&base&&result.ohms>0&&fixed(result)==='vcc'&&after&&alt&&after.ohms===0&&fixed(after)==='gnd'){
    const control=role==='复位'?'若这只脚低电平复位，闭合就能发出复位请求。':'可用这种接法把触点动作变成高低电平。';
    r.intent='其余引脚高阻时，'+contact!.ref+' 断开，'+(release?release.ref:'偏置支路')+' 把电压往 '+base.label+' 上拉。闭合时，触点把它拉到地。'+control;
    r.engineering='其余负载按高阻。闭合 '+contact!.contact+' 后，从偏置网络流入触点的估算电流为 [V('+base.label+') − V('+alt.label+')] / '+resistText(result.ohms)+'。';
  }else if(bus&&after&&alt&&after.ohms>0&&fixed(after)==='vcc'&&r.physics?.base.floating){
    r.intent='若这根线用开漏方式通信，'+contact!.ref+' 闭合才接通图中的上拉。断开后，先查板外是否还有上拉，否则松开总线时电平可能升不起来。';
    r.engineering='仅闭合 '+contact!.contact+' 后，上拉至 '+alt.label+' 的等效电阻为 '+resistText(after.ohms)+'。板外并联上拉会减小总阻值。';
  }else if(result&&result.weights.length>1){
    r.intent='若 '+result.weights.map(w=>w.label).join('、')+' 的电压固定，其余引脚高阻，多条电阻支路会在这里分压。各端的影响取决于整个电阻网络。';
    r.engineering='高阻条件下，开路电压约为 '+formula(result)+'。若从此点额外取出 1 µA，电压将下降约 '+Number((result.ohms*.001).toPrecision(4))+' mV。';
  }else if(result&&base&&result.seconds){
    r.intent='其余引脚高阻时，节点通过电阻给电容充放电，逐渐靠近 '+base.label+'。很短的变化可能来不及传过去。';
    r.engineering='按单极点模型，τ 为 '+timeText(result.seconds)+'，一阶阶跃响应从 10% 到 90% 约需 '+timeText(Math.log(9)*result.seconds)+'。';
  }else if(result&&release&&base&&result.ohms>0&&result.weights.length===1){
    const via=r.paths.find(p=>p.mode==='bias'&&p.end.net===base.id)?.via;
    const direct=via?.length===2&&via[0].id===release.id;
    r.intent='其他引脚高阻时，'+release.ref+(direct?'（'+resistText(result.ohms)+'）':' 所在的支路')+
      '把这里'+(fixed(result)==='gnd'?'下拉':'上拉')+'到 '+base.label+'。'+
      (bus&&fixed(result)==='vcc'?'若为开漏通信，松开后靠这条通路恢复高电平。':'去掉它，当前无源模型就失去了直流参考。');
    r.engineering='仅移除 '+release.ref+' 后，当前无源模型不再能确定静态电压。芯片内部偏置与板外负载需另查。';
  }
  if(!e.pinName&&peers.some(p=>p.mode==='series'&&p.end.id===e.componentId))
    r.risk.push('电阻通路回到同一器件的另一焊盘。请先核对是否存在反馈，不能由高阻估算推断工作电压。');
}
export const modelAssumption='仅估算无源网络。假定电源和地电压固定，芯片、二极管和外接负载均按高阻，开关与焊桥断开，磁珠和保险丝理想导通。';
export function formula(i:Influence){
  return i.weights.map(v=>(v.fraction===1?'':Number(v.fraction.toPrecision(5))+' × ')+'V('+v.label+')').join(' + ');
}
export function timeText(s:number){
  const [k,u]=s<1e-6?[1e9,'ns'] as const:s<1e-3?[1e6,'µs'] as const:s<1?[1e3,'ms'] as const:[1,'s'] as const;
  return Number((s*k).toPrecision(4))+' '+u;
}
export function readPin(ix:CircuitIndex,x:Point):Reading|undefined{
  const g=graph(ix),n=ix.nets.get(x.net),p=ix.components.get(x.id);
  if(!p||!x.pin||!n)return;
  const pins=n.endpoints.filter(e=>e.componentId===x.id&&e.pin===x.pin);
  if(pins.length!==1)return;
  const pin=pins[0],at=step(p,pin,n);
  const r:Reading={at,net:netLabel(ix,n),paths:[],notes:[],risk:[],role:'待核对',why:'',check:''};
  if(/\*(?:[2-9]|\d{2,})$/.test(pin.pin))
    r.risk.push('这个脚号可能合并了多个焊盘。请对照封装引脚映射核对实际焊盘号和数量。');
    if(n.endpoints.length===1&&/^\$\d+N\d+$/i.test(n.name)){
      r.blocked=true;
      r.why='自动命名的网络仅有一个端点，无法确认是否在导入时拆网。';
      r.check='请对照原始图纸或用原板核对接线。';r.risk.push(r.why);
      return r;
    }
  if(!installed(p)||ix.netsFor(p.id).some(net=>net!==n&&net.endpoints.some(e=>e.componentId===p.id&&e.pin===x.pin))||
      g.cautions(n.id).uncertain&&(!reference(n,g)||g.cautions(n.id).ambiguous)){
    r.blocked=true;
    r.why='已保留原始端点。装配状态或端点身份不明确，暂停路径推断。';
    r.check='核对位号、脚号和装配标记。';r.risk.push(...g.cautions(n.id).messages);
    return r;
  }
  const notes=new Set<string>();
  const label=(n:Net)=>netLabel(ix,n);
  type Visit={n:Net;edges:Edge[];ids:string[]};
  const queue:Visit[]=[{n,edges:[],ids:[n.id]}];
  const power=reference(n,g);
  let operations=0,limited=false;
  // Enumerate simple paths, retaining independent parallel and tapped branches.
  // A shared supply is never a transit vertex. A capacitor is never a DC path.
  loop:for(const v of queue){
    const here=v.n,info=g.cautions(here.id);
    for(const s of info.messages)notes.add(s);
    if(info.uncertain&&!power)continue;
    const edges=g.edges.get(here.id)??[];
    const connected=new Set(edges.map(e=>e.from.pin));
    const emit=(end:Terminal,path:Edge[],nets:string[],mode:Trace['mode'],caption:string)=>{
      const via=path.flatMap(e=>[asStep(e.from),asStep(e.to)]);
      const proof=[at.label,label(n)];
      for(const e of path)proof.push(asStep(e.from).label+' — '+valueOf(e)+' — '+asStep(e.to).label,label(e.to.net));
      if(end!==path.at(-1)?.to)proof.push(asStep(end).label);
      r.paths.push({mode,caption,via,nets,end:asStep(end),values:path.map(valueOf),proof:proof.join(' · ')});
    };
    for(const t of g.here(here.id)){
      if(++operations>600||r.paths.length>=48){limited=true;break loop;}
      if(t.pin===pin||!power&&connected.has(t.pin))continue;
      const ac=v.edges.some(e=>e.type==='C');
      emit(t,v.edges,v.ids,power||!v.edges.length?'wire':ac?'ac':'series',
        !v.edges.length?'同网端点':ac?'隔直支路':'跨件对端');
    }
    if(power)break;
    for(const edge of edges){
      if(++operations>600||r.paths.length>=48){limited=true;break loop;}
      const dest=edge.to.net;
      if(v.ids.includes(dest.id)||v.edges.some(e=>e.key===edge.key))continue;
      if(v.edges.length>=6||queue.length>=96){limited=true;continue;}
      const path=[...v.edges,edge],ids=[...v.ids,dest.id];
      const cap=path.some(e=>e.type==='C'),res=path.some(e=>e.type==='R');
      const boundary=reference(dest,g);
      if(edge.type==='jumper')emit(edge.to,path,ids,'switch','触点待定');
      else if(boundary){
        emit(edge.to,path,ids,cap?'ac':res?'bias':'link',
          cap?(boundary==='gnd'?'对地电容支路':'隔直支路'):res?'电阻到参考端':'低阻到参考端');
      }else {
        if(edge.type==='C')emit(edge.to,path,ids,'ac','隔直支路');
        else if(g.here(dest.id).length===1)emit(edge.to,path,ids,cap?'ac':'series','远端仅一脚');
        queue.push({n:dest,edges:path,ids});
      }
    }
  }
  if(limited)notes.add('仅展示部分路径。最多跨 6 件，不能据此排除其他通路。');
  if(!power){
    r.physics=influence(g,n,p.id);
    const base=r.physics.base;
    if(!base.result&&!base.floating)notes.add(base.error);
    if(!base.result&&base.floating)notes.add((r.physics.closed.length?'假设触点都断开时，':'')+'未找到符合条件的直流参考。内部偏置、板外连接或器件驱动仍可能决定电平。');
  }
  r.notes=[...notes];
  describe(g,pin,n,r);
  return r;
}

