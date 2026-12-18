import type {Component, CircuitIndex} from './circuit';
import type {Lesson, Step} from './circuit-lesson';
import type {Stage} from './stage-analysis';
import {Trace, type Pin, net, label, distinct, high, signal, ground, logic, resistance} from './branch-context';
import {connections, kind} from './explanations';
import {passiveValue, railVoltage} from './calculations';

export type Network =
  | {type:'shift'; line:string; tube:string; source:string; drain:string; lo:string; hi:string; rs:string; rd:string; a:number; b:number}
  | {type:'pull'; line:string; ohms:number; node:string; rail:string}
  | {type:'reset'; ohms:number; farads:number; node:string}
  | {type:'supply'; ref:string; farads:number; rail:string}
  | {type:'xtal'; a:number; b:number; first:string; second:string};
type Read={lesson:Lesson;beginner:string;engineer:string;evidence:string[];matched:true};
const one=<T>(a:T[])=>a.length===1?a[0]:undefined;
const part=(c:Component):Step=>({key:'component:'+c.id,label:c.ref});
const wire=(p:Pin):Step=>({key:'net:'+p.net.id,label:net(p)});
const fmt=(x:number)=>String(Number(x.toPrecision(4)));
const numbered=(ps:Pin[])=>ps.every(p=>p.endpoint.pin)&&new Set(ps.map(p=>p.endpoint.pin)).size===ps.length;
const busRail=(p:Pin)=>high(p)||/^(?:VCCIO|VCCA|VCCB|VIO|VLOGIC|HV|LV|VCCIO_\d+)$/i.test(net(p));
export function networkMetric(n:Network){
  if(n.type==='shift')return n.rs+' '+fmt(n.a)+' Ω，'+n.rd+' '+fmt(n.b)+' Ω';
  if(n.type==='pull')return '等效上拉 '+fmt(n.ohms)+' Ω';
  if(n.type==='supply')return n.ref+' 标称 '+fmt(n.farads*1e9)+' nF';
  if(n.type==='reset')return '时间常数 '+fmt(n.ohms*n.farads*1e3)+' ms';
  return '两颗外接电容的串联等效值 '+fmt(n.a*n.b/(n.a+n.b)*1e12)+' pF';
}
export function experiment(n:Network){
  const states:{title:string;run:()=>string}[]=[];
  let prompt='',note='';
  if(n.type==='shift'){
    prompt=n.line+' 线上的低电平怎样传到另一侧？';
    note='假设共地、两侧有电、源极侧电源较低且栅源驱动足够，器件只主动拉低。';
    states.push({title:'两侧松开',run:()=>n.rs+' 把 '+n.source+' 拉向 '+n.lo+'，'+n.rd+' 把 '+n.drain+' 拉向 '+n.hi+'。栅源电压接近零，'+n.tube+' 趋向关断。'},
      {title:'源极侧拉低',run:()=>n.source+' 降低，栅极仍接 '+n.lo+'。栅源电压增大，'+n.tube+' 导通后也把 '+n.drain+' 拉低。'},
      {title:'漏极侧拉低',run:()=>n.drain+' 降低，体二极管先让 '+n.source+' 下降。栅源电压足够后沟道导通，两侧一起变低。'});
  }else if(n.type==='pull'){
    prompt='假设总线电容改变，释放后升高要多久？';
    note='按钮是假设值。以单个 RC 估算从 30% 到 70% 的上升时间，外接上拉、缓冲器等会改变结果。';
    for(const c of [50,100,200])states.push({title:c+' pF',run:()=>n.node+' 上升约需 '+fmt(.8473*n.ohms*c/1000)+' ns。电容越大，上升越慢。'});
  }else if(n.type==='supply'){
    prompt='假设只有 '+n.ref+' 在 100 ns 内补充电流，会降多少电压？';
    note='仅估算单颗理想电容。按钮是假设的电流缺口，未计并联电容、走线、电源响应和寄生参数，不能当作实测压降。';
    for(const ma of [1,5,10])states.push({title:ma+' mA',run:()=>n.rail+' 上，'+n.ref+' 单独补充 '+ma+' mA、持续 100 ns，理想压降约 '+fmt(ma*1e-7/n.farads)+' mV。'});
  }else if(n.type==='reset'){
    prompt='从 0 V 松开，多久能升到假设的门限？';
    note='假设电源恒定且其余端点为高阻。门限比例仅供试算，芯片实际复位和启动时序请查手册。';
    for(const pct of [50,63.2,80])states.push({title:pct+'%',run:()=>n.node+' 升到电源的 '+pct+'% 约需 '+fmt(-Math.log1p(-pct/100)*n.ohms*n.farads*1e3)+' ms。'});
  }else{
    prompt='只改变 '+n.first+'，晶体看到的负载怎样变？';
    note='还需计入引脚和走线的等效杂散电容。不能直接据此推算频偏或判断能否起振。';
    for(const k of [1,2,.5])states.push({title:k===1?'原值':k===2?'加倍':'减半',run:()=>n.first+' 取 '+fmt(k*n.a*1e12)+' pF，'+n.second+' 不变。'+networkMetric({...n,a:n.a*k})+'。'});
  }
  return {prompt,note,states};
}

function result(t:Trace,ps:Pin[],network:Network,keys:string[],focus:Component,name:string,role:string,
  routes:Stage['routes'],plain:string,facts:string,loss:string,check:string):Read{
  const path=[...new Map(routes.flatMap(r=>r.steps).map(s=>[s.key,s])).values()];
  const stage:Stage={key:JSON.stringify([network.type,...keys]),focus:part(focus).key,name,role,routes,network,loss,facts};
  return {matched:true,lesson:{title:role,check,stage,path},beginner:plain,engineer:role+'。'+facts+' '+networkMetric(network)+'。若不装 '+t.part.ref+'，'+loss,
    evidence:[...t.desc(...ps),facts,networkMetric(network)]};
}
// Always follow the original net objects, including both physical pads of
// every passive. Do not infer a path through an array or a DNP component.
function link(t:Trace,p:Pin,type:'R'|'C'){
  const c=t.owner(p),pins=t.pinsOf(c);
  if(c.excluded||c.resistorSections||pins.length!==2||!numbered(pins)||!distinct(...pins))return;
  if(type==='R'?!resistance(c):kind(c)!=='capacitor')return;
  const value=passiveValue(c.value||c.model,type);
  const other=t.far(p);
  if(value&&value>0&&Number.isFinite(value)&&other)return {c,p,other,value};
}
function all(t:Trace,p:Pin){
  return p.net.endpoints.map(endpoint=>({endpoint,net:p.net})).filter(q=>t.index.components.has(q.endpoint.componentId)&&!t.owner(q).excluded);
}
const cap=(t:Trace,p:Pin)=>one(all(t,p).flatMap(q=>{
  const x=link(t,q,'C');return x&&ground(x.other)?[x]:[];
}));
function pulls(t:Trace,p:Pin){
  const rs=all(t,p).filter(q=>kind(t.owner(q))==='resistor'||t.owner(q).resistorSections);
  const branches=rs.flatMap(q=>{const r=link(t,q,'R');return r&&busRail(r.other)?[r]:[];});
  if(branches.length===rs.length&&branches.length&&branches.every(x=>x.other.net===branches[0].other.net))return branches;
}
const names=(s:string)=>[...new Set(s.toUpperCase().split(/[^A-Z0-9]+/).flatMap(w=>{
  const m=/^(?:I2C\d*)?(SDA|SCL)\d*$/.exec(w);return m?[m[1]]:[];
}))];
function line(t:Trace,p:Pin){
  const hints=new Set([...names(net(p)),...all(t,p).flatMap(q=>names(label(q)))]);
  return one([...hints]);
}
const isTransistor=(c:Component)=>/^(?:Q|T|M)\$?\d/i.test(c.ref)||/MOSFET|[NP]-?MOS\b/i.test(c.model);
function channel(t:Trace,c:Component){
  const desc=[c.model,c.value,c.partNumber,c.description].join(' ').toUpperCase();
  if(!isTransistor(c)||c.excluded||!/BSS138|2N700[02]|N[_ -]?(?:MOS|CHANNEL)|MOSFET[_ -]?N(?:CHANNEL)?\b/.test(desc)||
    /PNP|NPN|BJT|P[_ -]?(?:MOS|CHANNEL)|MOSFET[_ -]?P\b|DEPLETION|耗尽/.test(desc))return;
  const pins=t.pinsOf(c);
  if(pins.length!==3||!numbered(pins)||!distinct(...pins))return;
  const g=t.by(c,/^(G|GATE)$/),s=t.by(c,/^(S|SOURCE)$/),d=t.by(c,/^(D|DRAIN)$/);
  if(!g||!s||!d||!busRail(g)||!signal(s)||!signal(d)||busRail(s)||busRail(d))return;
  const family=line(t,s);
  if(!family||line(t,d)!==family)return;
  const a=one(pulls(t,s)??[]),b=one(pulls(t,d)??[]);
  if(!a||!b||net(g).toUpperCase()===net(b.other).toUpperCase()||a.other.net!==g.net||b.other.net===g.net||!distinct(s,d,g,b.other))return;
  const lo=railVoltage(net(g)),hi=railVoltage(net(b.other));
  if(lo!==undefined&&hi!==undefined&&lo>=hi)return;
  // A second FET or a missing external device changes what can be proven.
  for(const p of [s,d]){
    const rest=all(t,p).filter(q=>![c,a.c,b.c].includes(t.owner(q)));
    if(!rest.length||rest.some(q=>isTransistor(t.owner(q)))||
      !rest.some(q=>logic(t.owner(q))||/^(?:JP?|P|X|CON|CN|HDR)\$?\d/i.test(t.owner(q).ref)||names(label(q)).includes(family)))return;
  }
  return {c,g,s,d,a,b,family};
}
function shift(t:Trace,c:Component):Read|undefined{
  const main=channel(t,c);
  if(!main)return;
  const {g,s,d,a,b,family}=main,member=t.part;
  if(![c,a.c,b.c].includes(member))return;
  const peers=t.near(g,(q,p)=>isTransistor(q)&&/^(G|GATE)$/.test(label(p))).flatMap(p=>{
    const k=channel(t,t.owner(p));
    return k&&k.family!==family&&k.b.other.net===b.other.net&&distinct(s,d,k.s,k.d)?[k]:[];
  });
  // Pair both wires at the same device. An unrelated bus on the same
  // supply must not provide a plausible-looking second channel.
  const mate=one(peers.filter(k=>[[s,k.s],[d,k.d]].some(([x,y])=>
    all(t,x).some(u=>all(t,y).some(v=>t.owner(u)===t.owner(v)&&
      ((names(label(u)).includes(family)&&names(label(v)).includes(k.family))||
       (logic(t.owner(u))&&names(net(x)).includes(family)&&names(net(y)).includes(k.family)&&
        [label(u),label(v)].some(w=>/^(?:SDA|SDIO|SCL|SCLK)$/.test(w)))))))));
  if(!mate)return;
  const n:Network={type:'shift',line:family,tube:c.ref,source:net(s),drain:net(d),lo:net(g),hi:net(b.other),rs:a.c.ref,rd:b.c.ref,a:a.value,b:b.value};
  const what=family==='SCL'?'时钟':'数据',local=member===a.c?a:b;
  const role=family+' '+(member===c?'双向电平转换':(member===a.c?'源极侧':'漏极侧')+'上拉电阻');
  const loss=member===c?'两侧的'+what+'线失去这条双向低电平通路。另一路仍连接也无法代替它。':
    net(local.p)+' 失去这条回到 '+net(local.other)+' 的上拉路径。若无其他上拉，松开后高电平就不可靠。';
  const intro=member===c?c.ref+' 给 I²C 的'+what+'线做双向电平转换。':
    member.ref+' 是 I²C '+what+'线的上拉。松开时，它把 '+net(local.p)+' 拉向 '+net(local.other)+'。';
  const plain=intro+'两边各用自己的电源表示高电平，一边拉低时由 '+c.ref+' 把低电平传过去。'+mate.c.ref+' 单独照顾'+(family==='SCL'?'数据':'时钟')+'线。';
  const facts=c.ref+' 的 G 接 '+net(g)+'，S 接 '+net(s)+'，D 接 '+net(d)+'。'+a.c.ref+'、'+b.c.ref+' 分别上拉到 '+net(g)+' 和 '+net(b.other)+'。'+mate.c.ref+' 对应 '+mate.family+'。按开漏方式分析。';
  return result(t,[g,s,d,a.p,a.other,b.p,b.other,mate.g,mate.s,mate.d],n,[c.id,mate.c.id,a.c.id,b.c.id],c,
    'I²C 双向电平转换 · '+family,role,[
      {name:'低电平可双向传递',steps:[wire(s),part(c),wire(d)]},
      {name:'两侧分别上拉',steps:[wire(g),part(a.c),wire(s)]},
      {name:'漏极侧',steps:[wire(b.other),part(b.c),wire(d)]},
      {name:'配对的 '+mate.family,steps:[wire(mate.s),part(mate.c),wire(mate.d)]}
    ],plain,facts,loss,'核实源极侧电源较低、栅源电压与导通能力，确认两边共地且为开漏输出。两边的上拉电流都可能流进拉低的引脚。');
}

function pullStage(t:Trace,p:Pin):Read|undefined{
  const family=line(t,p),rs=pulls(t,p),members=all(t,p);
  if(!family||!rs?.some(x=>x.c===t.part)||members.some(q=>isTransistor(t.owner(q))))return;
  const other=family==='SCL'?'SDA':'SCL';
  const devices=members.filter(x=>logic(t.owner(x))&&names(label(x)).includes(family)&&
    t.pinsOf(t.owner(x)).some(q=>q.net!==p.net&&signal(q)&&names(label(q)).includes(other)&&line(t,q)===other&&all(t,q).length>=2));
  if(!devices.length)return;
  const eq=1/rs.reduce((v,x)=>v+1/x.value,0);
  if(!(eq>0&&Number.isFinite(eq)))return;
  const node=net(p),rail=net(rs[0].other),ref=t.part.ref;
  const n:Network={type:'pull',line:family,ohms:eq,node,rail};
  const role=family+(family==='SCL'?' 时钟':' 数据')+'上拉电阻';
  const peers=devices.map(q=>t.endpoint(q)).join('、'),values=rs.map(x=>x.c.ref+' '+fmt(x.value)+' Ω').join('、');
  const routes=rs.map(x=>({name:'从电源到总线',steps:[wire(x.other),part(x.c),wire(x.p)]}));
  routes.push({name:'接到这些器件',steps:devices.map(q=>part(t.owner(q)))});
  const loss=rs.length===1?node+' 失去这条上拉路径。还要查其他板卡和内部上拉，不能断言线路一定悬空。':
    '其余上拉仍在。少了 '+ref+'，等效阻值会升高，同样电容下回到高电平更慢。';
  return result(t,[...rs.flatMap(x=>[x.p,x.other]),...devices],n,[p.net.id,...rs.map(x=>x.c.id)],rs[0].c,
    'I²C · '+node+' 上拉',role,routes,ref+' 接在 '+rail+' 和 '+node+' 之间。I²C 设备只主动拉低，大家松手时，'+ref+' 帮'+
    (family==='SCL'?'时钟':'数据')+'线回到高电平。阻值过大升得慢，过小又让拉低的一方承受更大电流。',
    values+' 从 '+rail+' 上拉 '+node+'，接 '+peers+'。按开漏总线估算，tᵣ ≈ 0.8473 × R等效 × C总线。',loss,
    '确认复用脚已启用 I²C、上拉电压兼容，检查外部板卡上拉、总线电容和器件低电平灌电流限值。');
}

function resetStage(t:Trace,p:Pin):Read|undefined{
  const rs=pulls(t,p),b=cap(t,p);
  const a=rs&&one(rs);
  if(!a||!b||![a.c,b.c].includes(t.part))return;
  const parts=all(t,p).filter(q=>![a.c,b.c].includes(t.owner(q)));
  const sink=one(parts.filter(q=>logic(t.owner(q))&&/^(?:[!~#/]?(?:N?RST|N?RESET)(?:B|_N|#|!)?|EN|CHIP_EN|CHIP_PU)$/.test(label(q))));
  if(!sink||all(t,p).some(q=>kind(t.owner(q))==='capacitor'&&t.owner(q)!==b.c)||parts.some(q=>q!==sink&&!/^(?:JP?|P|TP|SW|KEY|BTN|RST|RESET|S)\$?\d*$/i.test(t.owner(q).ref)))return;
  if(parts.some(q=>q!==sink&&/^(?:SW|KEY|BTN|RST|RESET|S)\d*$/i.test(t.owner(q).ref)&&
      !t.pinsOf(t.owner(q)).every(e=>e.net===p.net||e.net===b.other.net)))return;
  const input=t.owner(sink);
  if(!t.pinsOf(input).some(q=>q.net===b.other.net&&/^(?:GND|VSS)(?:@\d+)?$/.test(label(q))))return;
  const enabled=/^(?:EN|CHIP_EN|CHIP_PU)$/.test(label(sink)),site=net(p),rail=net(a.other),r=t.part===a.c;
  const use=enabled?(/RESET|RST/i.test(site)?'复位线上使能':'使能'):'复位';
  const name=use+'脚的 RC 网络',role=use+(r?'上拉电阻':'延时电容');
  const n:Network={type:'reset',node:site,ohms:a.value,farads:b.value};
  const loss=r?site+' 失去这条上拉路径。只靠电容无法维持稳定的高电平。':'少了这部分储能，释放时上升更快，短暂干扰也更容易改变脚上电压。';
  return result(t,[a.p,a.other,b.p,b.other,sink],n,[a.c.id,b.c.id,input.id,p.net.id],a.c,name,role,[
    {name:'释放后充电',steps:[wire(a.other),part(a.c),wire(p),part(b.c),wire(b.other)]},
    {name:'观察节点',steps:[wire(p),part(input)]}],
    (r?a.c.ref+' 从 '+rail+' 给 '+b.c.ref+' 充电。':b.c.ref+' 要先存下电荷，电压才会升高。')+
    '当 '+site+' 从低电平被松开，'+input.ref+' 的 '+label(sink)+' 脚会逐渐升高。电阻或电容越大，升得越慢。',
    t.endpoint(sink)+' 接 '+site+'。'+a.c.ref+' 上拉至 '+rail+'，'+b.c.ref+' 接 '+net(b.other)+'。由零充电时 V(t) ≈ V电源 × (1 − exp(−t/RC))。',loss,
    '检查引脚有效极性、门限、最小脉宽、内部上下拉、外部驱动和电源斜率。RC 时间常数不能直接当作复位时长。');
}
const crystal=(c:Component)=>/^(?:Y|X|XTAL)\$?\d/i.test(c.ref)&&/CRYSTAL|XTAL|晶体/i.test(c.model+' '+c.value)&&!/OSCILLATOR|有源/i.test(c.model+' '+c.value);
function clockStage(t:Trace,c:Component):Read|undefined{
  const ps=t.pinsOf(c);
  if(c.excluded||!crystal(c)||ps.length!==2||!distinct(...ps)||!numbered(ps)||!ps.every(signal))return;
  const [x,y]=ps,a=cap(t,x),b=cap(t,y);
  if(!a||!b||a.c===b.c||a.other.net!==b.other.net||a.value>1e-9||b.value>1e-9)return;
  const rest=(p:Pin)=>all(t,p).filter(q=>![c,a.c,b.c].includes(t.owner(q)));
  const [left,right]=[rest(x),rest(y)];
  const u=one(left.filter(q=>logic(t.owner(q)))),v=one(right.filter(q=>logic(t.owner(q))));
  if(!u||!v||t.owner(u)!==t.owner(v)||u.endpoint.pin===v.endpoint.pin)return;
  const pairs=[['XTAL1','XTAL2'],['XTALI','XTALO'],['XI','XO'],['XIN','XOUT'],['XIN32','XOUT32'],['X1','X2'],['XC1','XC2'],['XL1','XL2'],['OSC_IN','OSC_OUT'],['OSCIN','OSCOUT'],['OSC1','OSC2']];
  const [l,r]=[u,v].map(q=>label(q).split(/[^A-Z0-9_]+/));
  if(!pairs.some(([i,o])=>l.includes(i)&&r.includes(o)||l.includes(o)&&r.includes(i)))return;
  const between=left.filter(q=>q!==u);
  const rb=between.length===1?link(t,between[0],'R'):undefined;
  if(left.length!==right.length||between.length>1||between.length&&(!rb||rb.other.net!==y.net))return;
  if(![c,a.c,b.c,rb?.c].includes(t.part))return;
  const ic=t.owner(u),n:Network={type:'xtal',a:a.value,b:b.value,first:a.c.ref,second:b.c.ref};
  const isY=t.part===c,isR=t.part===rb?.c;
  const role=isY?'外部无源晶体':isR?'晶体两端的跨接电阻':'晶体负载电容';
  const plain=isY?c.ref+' 给 '+ic.ref+' 的振荡电路提供频率基准。':isR?t.part.ref+' 连在晶体两端，为两脚之间提供直流通路。':
    t.part.ref+' 从 '+net(t.part===a.c?x:y)+' 接地，和另一侧的 '+(t.part===a.c?b.c.ref:a.c.ref)+' 一起影响晶体看到的负载。';
  return result(t,[x,y,u,v,a.p,a.other,b.p,b.other,...(rb?[rb.p,rb.other]:[])],n,[c.id,a.c.id,b.c.id,ic.id,rb?.c.id??''],c,
    c.ref+' · 晶体振荡回路',role,[
      {name:'晶体跨接两个振荡脚',steps:[part(ic),wire(x),part(c),wire(y),part(ic)]},
      {name:'两侧各有一颗负载电容',steps:[wire(x),part(a.c),wire(a.other),part(b.c),wire(y)]},
      ...(rb?[{name:'直流跨接',steps:[wire(x),part(rb.c),wire(y)]}]:[])],
    plain+' '+a.c.ref+' 和 '+b.c.ref+' 分别接在晶体两端，算负载时不能把两颗电容直接相加。',
    c.ref+' 跨接 '+t.endpoint(u)+' 和 '+t.endpoint(v)+'。'+a.c.ref+'、'+b.c.ref+' 回到 '+net(a.other)+'。'+(rb?rb.c.ref+' 与晶体并联。':'')+'CL ≈ C1 × C2 / (C1 + C2) + C杂散。',
    isY?'这一路失去晶体频率基准。芯片有无备用时钟取决于配置。':isR?'移除后直流偏置条件可能改变，需复核芯片内部偏置。':'外部负载不再对称，可能改变频率和起振裕量。',
    '对照晶体标称负载、ESR、板上杂散和芯片振荡器要求，核对时钟配置。试算只考虑外接电容。');
}


// A named supply rail and an actual return on the same IC are required.
// Connectivity does not reveal which of several chips owns a nearby capacitor.
function supplyStage(t:Trace):Read|undefined{
  const [v,g]=[one(t.pins.filter(busRail)),one(t.pins.filter(ground))];
  if(!v||!g||!distinct(v,g)||/(?:^|_)(?:EN|SENSE|DET|FB|REF|ADC)(?:_|$)/i.test(net(v)))return;
  const local=link(t,v,'C');
  if(!local||local.value<1e-9||local.value>1e-6)return;
  const feeds=t.near(v,(c,p)=>logic(c)&&/^(?:VCC|VDD|VDDA|VDDIO|AVDD|VCCA|VDDD|DVDD|V\+)(?:@\d+)?$/.test(label(p)));
  const loads=new Map<string,{load:Pin;ret:Pin}>();
  for(const p of feeds){
    const c=t.owner(p);
    const ret=t.pinsOf(c).find(q=>q.net===g.net&&/^(?:GND|VSS|AGND|DGND|V-)(?:@\d+)?$/.test(label(q)));
    if(ret&&!loads.has(c.id))loads.set(c.id,{load:p,ret});
  }
  if(!loads.size)return;
  const ends=[...loads.values()].slice(0,4),peer=ends.map(x=>t.owner(x.load).ref).join('、');
  const also=t.near(v,(c,p)=>kind(c)==='capacitor'&&t.far(p)?.net===g.net).map(x=>t.owner(x).ref);
  const r=t.part.ref,rail=net(v),groundName=net(g);
  const outputs=t.near(v,(c,p)=>logic(c)&&/^VOUT(?:\d+)?$/.test(label(p)));
  const shared=loads.size>1||outputs.length;
  const related=outputs.length?'它还和 '+t.endpoint(outputs[0])+' 的输出同网，需兼顾稳压器对输出电容的要求。':'';
  const name=shared?'共用电源去耦':'供电去耦';
  const parallel=also.length?'同网还有 '+also.slice(0,4).join('、')+(also.length>4?' 等':'')+'，位置和回流路径需查 PCB。':'在 PCB 上检查它和供电脚之间的距离及回流路径。';
  const n:Network={type:'supply',ref:r,farads:local.value,rail};
  const path=[{name:'电容跨接电源和地',steps:[wire(v),part(t.part),wire(g)]},
    ...ends.map(({load,ret})=>({name:t.endpoint(load)+' 和 '+t.endpoint(ret),steps:[wire(v),part(t.owner(load)),wire(g)]}))];
  return result(t,[v,g,...ends.flatMap(x=>[x.load,x.ret]),...outputs.slice(0,2)],n,[t.part.id,v.net.id,g.net.id],t.part,
    r+' · '+rail+' 供电去耦',name,path,
    peer+(loads.size>ends.length?' 等器件':'')+' 从 '+rail+' 取电。电流突然增大时，'+r+' 能先放出一点电荷，减小电源电压的瞬间波动。'+
    (shared?'这条线由多处共用，不能仅凭原理图把它分给某一颗芯片。':'')+related,
    t.endpoint(v)+' 接 '+rail+'，'+t.endpoint(g)+' 接 '+groundName+'。'+ends.map(x=>t.endpoint(x.load)+' 和 '+t.endpoint(x.ret)).join('、')+' 与这两端同网。'+related+'理想近似 ΔV = ΔI × Δt / C。',
    '供电连线仍在，但少了 '+r+' 的瞬时储能，负载突变时电压可能波动更大。'+parallel,
    parallel+'核对直流偏压下的有效容量、ESR、ESL、芯片手册和电源瞬态。');
}

export function networkReading(ix:CircuitIndex,c:Component):Read|undefined{
  if(c.excluded||c.resistorSections)return;
  const r=resistance(c),cap=kind(c)==='capacitor';
  if(!r&&!cap&&!crystal(c)&&!isTransistor(c))return;
  const t=new Trace(ix,c,connections(ix,c));
  if(crystal(c))return clockStage(t,c);
  if(isTransistor(c))return shift(t,c);
  if(t.pins.length!==2||!numbered(t.pins)||!distinct(...t.pins))return;
  if(cap){const supply=supplyStage(t);if(supply)return supply;}
  for(const p of t.pins.filter(q=>signal(q)&&!busRail(q))){
    if(p.net.endpoints.length>64)continue;
    const q=t.far(p)!;
    if(r&&busRail(q)&&line(t,p)){
      const trans=t.near(p,isTransistor);
      if(trans.length)return trans.length===1?shift(t,t.owner(trans[0])):undefined;
      return pullStage(t,p);
    }
    if(ground(q)||busRail(q)){
      const rc=resetStage(t,p);
      if(rc)return rc;
    }
    const y=t.one(p,crystal);
    if(y)return clockStage(t,t.owner(y));
  }
}

// The netlist may show an oscillator without its external load capacitors,
// or a reset signal with another active driver. Preserve what can be traced
// and withhold the experiment rather than invent a value or pin pairing.
export function conditionalReading(ix:CircuitIndex,c:Component){
  if(c.excluded||c.resistorSections||!(kind(c)==='capacitor'||isTransistor(c)||crystal(c)))return;
  const ps=connections(ix,c),t=new Trace(ix,c,ps);
  if(!numbered(ps)||!distinct(...ps))return;
  const tell=(more:Pin[],beginner:string,detail:string,check:string)=>({
    beginner,engineer:detail+' '+check,check,evidence:t.desc(...ps,...more)
  });
  if(crystal(c)&&ps.length===2&&ps.every(signal)){
    const ends=ps.map(p=>{
      const direct=all(t,p).filter(q=>t.owner(q)!==c);
      const choices=direct.flatMap(q=>{
        const other=t.owner(q);
        const clk=(v:Pin)=>/^(?:X[IO]|X(?:IN|OUT)(?:32)?|X[CL][12]|XTAL[12IO]|OSC[12]|OSC_?(?:IN|OUT))$/.test(label(v).split('/').at(-1)!);
        if(clk(q))return [{contact:q,via:[] as Pin[]}];
        const r=link(t,q,'R');
        if(!r||!signal(r.other)||r.value>10000)return [];
        const dest=t.one(r.other,(_peer,v)=>clk(v));
        return dest?[{contact:dest,via:[q,r.other]}]:[];
      });
      return one(choices);
    });
    const [a,b]=ends;
    if(!a||!b||t.owner(a.contact)!==t.owner(b.contact)||a.contact.net===b.contact.net||a.contact.endpoint.pin===b.contact.endpoint.pin)return;
    const names=[a,b].map(x=>label(x.contact).split('/').at(-1)!).sort().join('/');
    if(!/^(?:XI\/XO|XIN32\/XOUT32|XIN\/XOUT|XC1\/XC2|XL1\/XL2|XTAL1\/XTAL2|XTALI\/XTALO|OSC1\/OSC2|OSC_?IN\/OSC_?OUT)$/.test(names))return;
    const chip=t.owner(a.contact),via=[...a.via,...b.via];
    const extra=via.length?'路径还经过 '+[...new Set(via.map(q=>t.owner(q).ref))].join('、')+'。':'';
    return tell([a.contact,b.contact,...via],
      c.ref+' 跨接到 '+chip.ref+' 的两个振荡脚，为这一路提供晶体时钟基准。'+extra+'不装它会失去这条外部时钟路径，能否运行要看时钟配置。',
      t.endpoint(a.contact)+' 与 '+t.endpoint(b.contact)+' 通过晶体支路相连。'+extra,
      '未确认简单的双电容负载。核对片内电容、外接阻容、起振条件和时钟配置，不估算负载。');
  }
  if(kind(c)==='capacitor'&&ps.length===2){
    const node=ps.find(signal),g=ps.find(ground);
    if(!node||!g||!/(?:^|[!_/#-])N?(?:RST|RESET)(?:$|[_#-])/i.test(net(node)))return;
    const drivers=all(t,node).filter(q=>/^(?:[!#/]?N?(?:RST|RESET)(?:_N|#)?|CHIP_PU|CHIP_EN|EN)$/.test(label(q))&&
      (logic(t.owner(q))||/^(?:ESP|NRF|STM32)/i.test(t.owner(q).model)));
    if(drivers.length!==1)return;
    const dest=drivers[0],powerReturn=t.pinsOf(t.owner(dest)).find(q=>q.net===g.net&&/^(?:GND|VSS)(?:@\d+)?$/.test(label(q)));
    if(!powerReturn)return;
    const peers=all(t,node).filter(q=>![c,t.owner(dest)].includes(t.owner(q)));
    const ids=[...new Set(peers.map(q=>t.owner(q).ref))];
    if(!ids.length)return;
    return tell([dest,powerReturn,...peers.slice(0,6)],
      c.ref+' 把 '+net(node)+' 接到地，靠充放电减慢复位线的电压变化。少装它，短暂干扰更容易改变这根线的电压。其他器件也会影响释放时间。',
      t.endpoint(dest)+' 接 '+net(node)+'，'+c.ref+' 回到 '+net(g)+'。同网还有 '+ids.slice(0,5).join('、')+'。',
      '需核对其他驱动、排阻分段及引脚门限，不给出确定的复位时间。');
  }
  if(!isTransistor(c)||ps.length!==3||!/(?:BSS138|2N700[02]|MOSFET[-_ ]?N(?:CHANNEL)?\b|N[-_ ]?MOS)/i.test(c.model+' '+c.value)||
     /(?:PNP|NPN|P[-_ ]?MOS|MOSFET[-_ ]?P|耗尽|depletion)/i.test(c.model+' '+c.value+' '+c.description))return;
  const s=t.by(c,/^S$/),g=t.by(c,/^G$/),d=t.by(c,/^D$/);
  if(!s||!g||!d||!busRail(g)||!signal(s)||!signal(d)||busRail(s)||busRail(d))return;
  const name=line(t,s);
  if(!name||name!==line(t,d)||!names(net(s)).includes(name)||!names(net(d)).includes(name))return;
  if([s,d].some(p=>p.net.endpoints.some(e=>ix.components.get(e.componentId)?.excluded)))return;
  const a=all(t,s),b=all(t,d);
  const arrays=[...a,...b].filter(q=>!!t.owner(q).resistorSections||/RESISTOR.?[24]PACK|RESISTOR.ARRAY/i.test(t.owner(q).model));
  const direct=pulls(t,s),other=pulls(t,d);
  if(direct&&direct[0].other.net!==g.net||other&&other[0].other.net===g.net)return;
  if(!arrays.length&&(!direct||other))return;
  if(![a,b].every(side=>side.some(q=>t.owner(q)!==c&&!resistance(t.owner(q))&&!arrays.includes(q)&&kind(t.owner(q))!=='capacitor')))return;
  const note=arrays.length?'涉及 '+[...new Set(arrays.map(q=>t.owner(q).ref))].join('、')+'，须按封装核对排阻的独立通道。':'漏极侧的独立上拉未确认。';
  return tell(arrays.slice(0,4),
    c.ref+' 位于 '+name+' 的两段线路之间，栅极接 '+net(g)+'。这里可能用来做双向电平转换。少装它会断开这条信号通路。'+note,
    'G 接 '+net(g)+'，S 接 '+net(s)+'，D 接 '+net(d)+'。'+note,
    '仅确认跨接关系。两侧上拉和电压条件不足，不能断言低电平一定能双向传递。');
}
