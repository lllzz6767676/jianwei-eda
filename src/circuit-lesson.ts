import {stageReading,frequency,type Stage} from './stage-analysis';
import type {CircuitIndex,Component} from './circuit';
import {connections,kind,ledPolarity} from './explanations';
import {passiveValue} from './calculations';
import {Trace,type Pin,distinct,ground,high,net,id,label,logic,resistance as isR,signal} from './branch-context';

export interface Step {key:string;label:string}
export interface Divider {top:string;bottom:string;rTop:number;rBottom:number}
export interface Lesson {
  title:string;path:Step[];check:string;divider?:Divider;stage?:Stage;
}
export const partStep=(c:Component,caption=c.ref):Step=>({key:'component:'+c.id,label:caption});
export const wireStep=(p:Pin):Step=>({key:'net:'+p.net.id,label:net(p)});
export const fraction=(a:number,b:number)=>(100*b/(a+b)).toFixed(2)+'%';
const ohms=(c:Component)=>passiveValue(c.value||c.model,'R');
const resistance=(c:Component)=>isR(c)&&!logic(c)&&!/^X\d/i.test(c.ref);
const coil=(c:Component)=>/^L\d/i.test(c.ref)&&(/INDUCT|电感|\d\s*[µμunm]H\b/i.test(id(c))||c.model==='L');
const cap=(c:Component)=>kind(c)==='capacitor';
const indicator=(c:Component)=>!/(?:^|\s)(?:1N\d{3,}|BAT54|SS1[246]|TVS|SCHOTTKY)\w*/i.test(c.model+' '+c.value)
  &&(kind(c)==='led'||/\bLED(?:\b|[_-])/i.test(id(c)));
const transistor=(c:Component)=>/^[QT]\d/i.test(c.ref);
const pair=(t:Trace,c:Component)=>{
  const ps=t.pinsOf(c);
  return ps.length===2&&distinct(...ps)&&ps[0].endpoint.pin!==ps[1].endpoint.pin;
};
const alive=(t:Trace,p:Pin)=>t.near(p).length>0;
const describe=(t:Trace,p:Pin)=>t.owner(p).ref+'.'+(p.endpoint.pinName||p.endpoint.pin);
const at=(t:Trace,p:Pin)=>partStep(t.owner(p),describe(t,p));
const rail=(p:Pin)=>high(p)||/^(?:V_PU|VIOREF)$/i.test(net(p));
const terminal=(s:string)=>s.replace(/[!#/]/g,'');
function teach(t:Trace,title:string,path:Step[],pins:Pin[],plain:string,detail:string,check:string,divider?:Divider){
  const lesson:Lesson={title,path,check,...(divider?{divider}:{})};
  return {lesson,beginner:plain,engineer:detail,evidence:t.desc(...t.pins,...pins)};
}

// A feedback pin alone does not tell us which rail it samples. Require a
// return to the same converter, either directly or via a verified power stage.
export function outputPath(t:Trace,c:Component,dest?:Pin){
  const pins=t.pinsOf(c);
  const inputs=pins.filter(p=>/^(?:VIN|IN|PVIN)$/.test(label(p))&&!ground(p)&&alive(t,p));
  if(!inputs.length||!pins.some(p=>ground(p)&&/^(?:[AP]?GND|VSS)$/.test(label(p))))return;
  const input=inputs[0];
  if(inputs.some(p=>p.net!==input.net))return;
  const accept=(p:Pin)=>!ground(p)&&p.net!==input.net&&(!dest||dest.net===p.net)&&alive(t,p);
  const out=pins.filter(p=>/^(?:V?OUT|VO)$/.test(label(p)));
  if(out.length){
    if(out.every(p=>p.net===out[0].net)&&accept(out[0]))return {input,output:out[0],path:[input,out[0]]};
    return;
  }
  const sw=pins.find(p=>/^(SW|LX)$/.test(label(p)));
  if(!sw||ground(sw)||sw.net===input.net)return;
  const routes:Pin[][]=[];
  for(const leg of t.near(sw)){
    const dev=t.owner(leg),tail=t.far(leg);
    if(!tail||!accept(tail))continue;
    if(coil(dev))routes.push([input,sw,leg,tail]);
    if(/^D\d/i.test(dev.ref)&&!indicator(dev)&&ledPolarity(leg.endpoint)==='A'&&ledPolarity(tail.endpoint)==='K'){
      const feed=t.one(sw,(x,p)=>coil(x)&&t.far(p)?.net===input.net);
      if(feed)routes.push([input,t.far(feed)!,feed,sw,leg,tail]);
    }
  }
  if(routes.length===1)return {input,output:routes[0][routes[0].length-1],path:routes[0]};
}
function divider(t:Trace){
  const {part}=t;
  for(const mid of t.pins){
    if(ground(mid))continue;
    // Count all branches, including pads marked DNP. Never infer a ratio
    // from two chosen resistors on a loaded or configurable junction.
    const all=mid.net.endpoints.map(endpoint=>({net:mid.net,endpoint}));
    if(all.some(p=>!t.owner(p)||t.owner(p).excluded))continue;
    const rs=all.filter(p=>resistance(t.owner(p)));
    if(rs.length!==2||rs.some(p=>!pair(t,t.owner(p))))continue;
    const low=rs.find(p=>ground(t.far(p)!)),up=rs.find(p=>!ground(t.far(p)!));
    if(!low||!up)continue;
    const hi=t.far(up)!,lo=t.far(low)!,top=t.owner(up),bottom=t.owner(low);
    const rTop=ohms(top),rBottom=ohms(bottom);
    if(!rTop||!rBottom||!distinct(hi,mid,lo)||top===bottom)continue;
    const extra=all.filter(p=>!rs.includes(p));
    const bias=/^D[+-]$/.test(net(mid))&&extra.length===1&&/^(?:J|X|CN|USB)\d/i.test(t.owner(extra[0]).ref)&&
      [hi,lo].every(leg=>t.pinsOf(t.owner(extra[0])).some(p=>p.net===leg.net));
    const sense=extra.filter(p=>bias||(logic(t.owner(p))&&/^(?:FB|VFB|VSENSE|VBUS|ADC\d*|AIN\d*)$/.test(label(p))));
    const bypass=extra.filter(p=>cap(t.owner(p))&&t.far(p)?.net===hi.net);
    if(sense.length!==1||bypass.length>1||extra.length!==sense.length+bypass.length)continue;
    const receiver=sense[0],c=t.owner(receiver),fb=/^(V?FB)$/.test(label(receiver));
    if(t.pinsOf(c).filter(p=>label(p)===label(receiver)).length!==1||bias&&fb)continue;
    const stage=fb?outputPath(t,c,hi):undefined;
    if(fb&&(!stage||stage.input.net===mid.net||!t.pinsOf(c).some(p=>p.net===lo.net&&/^(?:[AP]?GND|VSS)$/.test(label(p)))))continue;
    if(!fb&&(!rail(hi)||!alive(t,hi)||!alive(t,lo)))continue;
    const a=top.ref,b=bottom.ref,upper=part===top,parallel=part!==top&&part!==bottom;
    if(parallel&&(!bypass.length||t.owner(bypass[0])!==part))continue;
    const d={top:a,bottom:b,rTop,rBottom},ratio=fraction(rTop,rBottom);
    const end=describe(t,receiver),source=net(hi),junction=net(mid);
    const why=bias?'这是外部设备没有拉动这条线时的偏置，接入设备后可能改变。':fb?'芯片靠这个比例判断输出偏高还是偏低。':'接收脚看到的是分压后的电压，是否适合还要看它的输入范围。';
    const check='沿 '+junction+' 找到 '+end+'，再核对 '+a+' 和 '+b+' 的实装阻值、输入负载'+(fb?'及手册中的反馈基准':'')+'。';
    const path=[wireStep(hi),partStep(top),wireStep(mid),partStep(bottom),wireStep(lo),at(t,receiver)];
    if(bypass.length)path.splice(2,0,partStep(t.owner(bypass[0]),'并联 '+t.owner(bypass[0]).ref));
    const plain=parallel
      ?part.ref+' 跨在 '+a+' 的两端。'+source+' 突然变化时，电容会把这次变化传给 '+end+'。等电压稳定后，取样比例仍主要由 '+a+' 和 '+b+' 决定。'
      :part.ref+(upper?' 是上臂，从 '+source+' 接到取样点 '+junction+'。'+b+' 从这里接到地。'
        :' 是下臂，把取样点 '+junction+' 接到地。'+a+' 从 '+source+' 接到这里。')+
        '两颗一起分压。忽略其他负载，'+end+' 看到原电压的约 '+ratio+'。'+why+'保持 '+source+' 不变，增大 '+part.ref+' 会让取样电压变'+(upper?'低':'高')+'。';
    return teach(t,parallel?'跨上臂的电容':(bias?'接口空载偏置':fb?'反馈分压':'电压取样')+' · '+(upper?'上臂':'下臂'),path,
      [hi,up,low,lo,...extra,...stage?.path??[]],plain,
      source+' 经 '+a+'（'+rTop+' Ω）到 '+junction+' / '+end+'，再经 '+b+'（'+rBottom+' Ω）到 '+net(lo)+'。忽略输入电流，直流取样比为 '+b+'/('+a+' + '+b+') = '+ratio+'。'+
      (bypass.length?t.owner(bypass[0]).ref+' 与上臂并联，影响瞬态响应。':'')+(fb?'实际输出还受基准、负载及工作状态影响。':''),check,d);
  }
}
function light(t:Trace,x:Pin,y:Pin){
  const {part:r}=t, em=t.near(x,(c,p)=>indicator(c)&&!!ledPolarity(p.endpoint));
  if(!em.length||!alive(t,y)||em.length!==t.near(x).length||!signal(x))return;
  const far=em.map(p=>t.far(p));
  if(far.some((p,i)=>!p||!alive(t,p)||p.net===y.net||!ledPolarity(p.endpoint)||ledPolarity(p.endpoint)===ledPolarity(em[i].endpoint)))return;
  const peers=t.near(y),other=peers[0],side=peers.length===1?describe(t,other):net(y);
  if(em.length>1){
    if(!logic(t.owner(other))||!em.some(p=>ledPolarity(p.endpoint)==='A')||!em.some(p=>ledPolarity(p.endpoint)==='K'))return;
    const refs=em.map(p=>t.owner(p).ref).join('、');
    return teach(t,'多灯共用的限流电阻',[wireStep(y),partStep(r),wireStep(x),...em.map(p=>at(t,p))],[...em,other],
      r.ref+' 给 '+refs+' 共用。灯有正接也有反接，控制脚之间的电压方向决定哪条路可能亮。断开它，经过这根线的灯都会受影响。',
      net(y)+' 经 '+r.ref+' 接到 '+net(x)+'，该节点同时接 LED 的正端和负端。单灯电流还取决于另一端的驱动和串联电阻。',
      '点一颗灯，沿另一端找回第二根控制线，再看软件如何切换两端的电平。');
  }
  const lamp=t.owner(em[0]),anode=ledPolarity(em[0].endpoint)==='A',tail=far[0]!;
  if((anode&&(ground(y)||rail(tail)))||(!anode&&(ground(tail)||rail(y))))return;
  const steps=[wireStep(y),partStep(r),partStep(lamp),wireStep(tail)];
  const route=anode?steps:steps.reverse();
  return teach(t,'指示灯串联限流',route,[em[0],tail,...peers.slice(0,1)],
    r.ref+' 和 '+lamp.ref+' 串在同一条路上。灯亮时，流过灯的电流也要经过它。其他条件相同，阻值越大，电流通常越小，灯也会暗一些。断开这颗电阻，这条路就不能点亮灯了。',
    r.ref+' 串在 '+lamp.ref+(anode?' 阳极':' 阴极')+' 一侧，另一端为 '+side+'。正向导通路径为 '+route.map(p=>p.label).join(' → ')+'。需扣除灯的正向压降和驱动压降再估算电流。',
    '点开 '+lamp.ref+'，沿正极到负极查完整回路。确认驱动脚能承担的电流和灯的规格。');
}

function pullRole(t:Trace,c:Component,p:Pin){
  const pin=terminal(label(p));
  if(pin==='D'&&transistor(c)&&/^S(?:DA|CL)(?:_|$)/i.test(net(p))){
    const g=t.by(c,/^G$/),s=t.by(c,/^S$/);
    if(g&&s&&high(g)&&distinct(g,s,p)&&net(s).slice(0,3)===net(p).slice(0,3)&&alive(t,s))
      return '电平转换管的总线侧引脚';
  }
  if(pin==='G'&&transistor(c)&&t.by(c,/^S$/)&&t.by(c,/^D$/))return '控制开关的栅极';
  if(!logic(c)&&!/^(?:X|MS|CN|LED)\d/i.test(c.ref))return;
  if(/^(?:(?:DISP|SD|CARD|TFT)_?)?(?:CS|NSS)\d*$/.test(pin))return '选择通信对象的片选脚';
  if(/^(?:N?RESET|N?RST|RES)$/.test(pin))return '复位脚';
  if(/^(?:INT[AB0-9]*|IRQ|DRDY|GPOUT|ALERT)$/.test(pin))return '通知主控的状态脚';
  if(/^(?:CHIP_)?(?:EN\d*|CE|OE|ENABLE|WAKE(_UP)?|SHDN)$/.test(pin))return '控制工作状态的引脚';
  if(/^(?:WP|WPN)$/.test(pin))return '写保护脚';
  if(/^(?:BOOT|BS|MODE|ADDR|SEL)\d*$/.test(pin))return '选择启动或工作模式的引脚';
  if(/^SDO(?:_?[A-Z]+)?$|^SDOSA[01O]$/.test(pin))return '串行数据输出或复用引脚';
  if(/^(?:SA[01]|A[012])$/.test(pin)&&t.by(c,/^SDA$/)&&t.by(c,/^SCL$/))return '可能复用为地址选择的引脚';
  if(/^(?:SD[AO]|SCL|DI|RXD?|HOTPLUG|USBID)$/.test(pin))return '接口信号脚';
}
function pull(t:Trace,x:Pin,y:Pin){
  const up=rail(y),r=t.part,value=ohms(r);
  if(!(up||ground(y))||ground(x)||(high(x)&&!/_EN(?:_INV)?$/i.test(net(x)))||!value||value<1000||/(?:_SENSE|_MON|_EN|_FB|_DET|_SW)$/i.test(net(y)))return;
  const targets=t.near(x,(c,p)=>!!pullRole(t,c,p));
  if(!targets.length)return;
  const parallel=t.near(x,c=>resistance(c)&&pair(t,c)).some(p=>{
    const q=t.far(p);return !q||ground(q)||rail(q);
  });
  if(parallel||t.near(x,(_c,p)=>/^(V?FB|V?OUT|VIN|VCC|VDD|SW)$/.test(label(p))).length)return;
  const p=targets[0],who=describe(t,p),role=pullRole(t,t.owner(p),p);
  const title=up?'上拉':'下拉',level=up?'高':'低',via=net(y);
  const other=t.near(x,c=>c!==t.owner(p))[0];
  const purpose=role?.includes('片选')?'片选就像点名，决定哪个器件要响应。':
    role?.includes('复位')?'复位信号决定芯片何时重新开始工作。':
    role?.includes('写保护')?'它会影响存储器是否允许写入。':
    role?.includes('栅极')?'这里的电压和源极电压一起决定开关是否导通。':
    role?.includes('状态脚')?'外部电路可以通过它得知状态变化。':'';
  const check='核对 '+who+' 的有效电平、内部上下拉'+(other?'，再查同线的 '+describe(t,other)+' 是否也在驱动':'')+'。';
  return teach(t,title+' · '+role,[wireStep(y),partStep(r),wireStep(x),at(t,p)],other?[p,other]:[p],
    who+' 是'+role+'。'+purpose+'当其他器件都松开这根线时，'+r.ref+' 把 '+net(x)+' 往'+level+'电平拉，让它有一个默认状态。断开后，如果没有别的偏置，这根线可能会受干扰而误变状态。',
    net(x)+' 经 '+r.ref+'（'+value+' Ω）接 '+via+'，为 '+who+' 提供'+title+'。此判断限于电源有效、其余驱动呈高阻时。'+check,check);
}

function drive(t:Trace,x:Pin,y:Pin){
  const r=t.part,device=t.one(x,(c,p)=>transistor(c)&&/^[BG]$/.test(label(p)));
  if(!device||!signal(x)||!alive(t,y)||t.near(x).length!==1||ground(y))return;
  const q=t.owner(device),base=label(device)==='B',a=t.by(q,base?/^C$/:/^D$/),b=t.by(q,base?/^E$/:/^S$/);
  if(!a||!b||!distinct(a,b,x)||!alive(t,a)||!alive(t,b)||y.net===a.net||y.net===b.net||(!base&&rail(y)))return;
  const who=describe(t,device),role=base?'基极':'栅极';
  return teach(t,role+'驱动电阻',[wireStep(y),partStep(r),at(t,device),wireStep(a)],[device,a,b],
    r.ref+' 接在 '+net(y)+' 和 '+q.ref+' 的控制脚之间。'+(base?'控制脚需要电流才能让三极管导通，这颗电阻限制送进去的电流。':'开关切换时要给栅极充放电，这颗电阻限制瞬间电流，让边沿变缓。')+'断开后，原来的控制信号就到不了这里。',
    net(y)+' 经 '+r.ref+' 串到 '+who+'。负载侧另查 '+describe(t,a)+' 所在的 '+net(a)+'，不能用控制侧电流代替负载电流。',
    '先看 '+who+' 和 '+describe(t,b)+' 之间的电压，再沿 '+net(a)+' 核对负载。');
}

function backlight(t:Trace,x:Pin,y:Pin){
  const k=t.one(x,(_c,p)=>/^LED-?K(?:@?\d+)?$/.test(label(p)));
  const sw=t.one(y,(c,p)=>transistor(c)&&/^[CD]$/.test(label(p)));
  if(!k||!sw||t.near(x).length!==1||!signal(x)||!signal(y))return;
  const q=t.owner(sw),g=t.by(q,label(sw)==='C'?/^E$/:/^S$/);
  if(!g||!ground(g))return;
  const who=describe(t,k),r=t.part;
  return teach(t,'背光支路限流',[at(t,k),partStep(r),at(t,sw),wireStep(g)],[k,sw,g],
    '屏幕里的背光从 '+who+' 引出负端。'+q.ref+' 导通时，这一路电流经过 '+r.ref+' 才能回到地。断开它会切断这一路，其他灯串要分开看。',
    who+' 经 '+r.ref+' 接 '+describe(t,sw)+'，'+describe(t,g)+' 接地。该阻值限制这一支路电流，亮度还取决于电源、灯串和驱动状态。',
    '在 '+net(y)+' 上找各路串联电阻，区分公共开关和单路限流。');
}

function series(t:Trace,x:Pin,y:Pin){
  if(!signal(x)||!signal(y))return;
  const r=t.part,v=ohms(r);
  if(!v||v>2200)return;
  const names=[['D+','USB 数据正线'],['D-','USB 数据负线'],['SCLK','串行时钟'],['MOSI','串行数据'],['TXD','串口发送']];
  for(const [name,role] of names){
    const source=t.one(x,(_c,p)=>label(p).replace(/^SPI_/,'')===name);
    const sink=t.one(y,(_c,p)=>(name==='TXD'?/^(?:GPIO)?RXD?$/.test(label(p)):label(p)===name));
    if(!source||!sink||t.owner(source)===t.owner(sink)||(!logic(t.owner(source))&&!logic(t.owner(sink))))continue;
    return teach(t,role+'串联电阻',[at(t,source),wireStep(x),partStep(r),wireStep(y),at(t,sink)],[source,sink],
      r.ref+' 像一段带阻力的连线，'+describe(t,source)+' 和 '+describe(t,sink)+' 要经过它才能沿这条路传递信号。它会限制切换瞬间的电流。断开它，这条'+role+'路径就断了。',
      describe(t,source)+' 经 '+r.ref+'（'+v+' Ω）接 '+describe(t,sink)+'。串阻可影响边沿和反射，仅凭网表无法确认阻抗匹配。',
      '沿 '+net(x)+' 和 '+net(y)+' 核对两端引脚、器件摆放和接口推荐阻值。');
  }
}
function uniquePair(t:Trace,c:Component){
  return pair(t,c)&&t.pinsOf(c).every(p=>p.endpoint.pin);
}
function lowPass(t:Trace){
  for(const mid of t.pins){
    if(!signal(mid)||mid.net.endpoints.length!==3)continue;
    const ps=mid.net.endpoints.map(endpoint=>({net:mid.net,endpoint}));
    if(ps.some(p=>!t.owner(p)||t.owner(p).excluded))continue;
    const a=ps.find(p=>resistance(t.owner(p))),b=ps.find(p=>cap(t.owner(p)));
    const sink=ps.find(p=>logic(t.owner(p))&&/^(?:AIN|ADC|AN|ADC_IN)\d*$/.test(label(p)));
    if(!a||!b||!sink)continue;
    const x=t.far(a),g=t.far(b),r=t.owner(a),c=t.owner(b);
    if(!x||!(signal(x)||/^VOUT$/i.test(net(x)))||!g||!ground(g)||!alive(t,x)||!alive(t,g))continue;
    const rv=ohms(r),cv=passiveValue(c.value||c.model,'C');
    if(!rv||!cv)continue;
    if(!uniquePair(t,r)||!uniquePair(t,c)||!Number.isFinite(1/(rv*cv))||!Number.isFinite(rv*cv*1e6))continue;
    const who=describe(t,sink);
    const facts='低源阻抗和高输入阻抗近似下，截止频率 1/(2πRC) 约 '+frequency(rv,cv)+'。';
    const item=teach(t,'采样前的 RC 低通',[wireStep(x),partStep(r),wireStep(mid),at(t,sink),partStep(c),wireStep(g)],[a,b,x,g,sink],
      (t.part===r?r.ref+' 限制给 '+c.ref+' 充放电的电流。':c.ref+' 能暂时存住电荷，电压来不及突然变化。')+
      '两颗配合，'+net(x)+' 上很短的尖峰到 '+who+' 时会变小。代价是真实变化也要等一会儿才能读准。',
      net(x)+' 经 '+r.ref+' 到 '+who+'，'+c.ref+' 从这里接地。忽略源阻抗和采样负载，时间常数 R×C 约 '+Number((rv*cv*1e6).toPrecision(3))+' µs。'+facts,
      '确认 '+who+' 配置为模拟输入，结合信号源阻抗、采样周期和输入电容复核建立时间。');
    item.lesson.stage={key:JSON.stringify(['filter',r.id,c.id,sink.endpoint.componentId,sink.endpoint.pin]),
      focus:partStep(r).key,name:who+' · 采样滤波',role:t.part===r?'采样串联电阻':'对地滤波电容',facts,
      loss:t.part===r?'不装会切断这一路采样输入。':'不装会失去这条滤除快速干扰的通路。',
      filter:{ohms:rv,farads:cv,ref:r.ref},
      routes:[{name:'采样信号',steps:[wireStep(x),partStep(r),wireStep(mid),at(t,sink)]},
        {name:'高频旁路',steps:[wireStep(mid),partStep(c),wireStep(g)]}]};
    return item;
  }
}
function interfaces(t:Trace){
  const c=t.part;
  if(/(?:SPST|TACT|按键)/i.test(id(c))&&new Set(t.pins.map(p=>p.net)).size===2){
    const g=t.pins.find(ground),x=t.pins.find(signal);
    if(g&&x&&alive(t,x)&&!t.pins.some(p=>p.net!==x.net&&p.net!==g.net)){
      const pin=t.near(x,(q,p)=>!!pullRole(t,q,p)||/^(?:GPIO|P[A-Z])\d/i.test(label(p)))[0];
      if(pin)return teach(t,'按键接地输入',[at(t,pin),wireStep(x),partStep(c),wireStep(g)],[pin,g,x],
        '触点闭合时，'+c.ref+' 把 '+net(x)+' 接到地，'+describe(t,pin)+' 就能读到低电平。松开后要靠上拉等电路让电平回升。',
        describe(t,pin)+' 与 '+c.ref+' 同接 '+net(x)+'，另一组触点接 '+net(g)+'。核对常开或常闭、输入配置与去抖。','沿 '+net(x)+' 查找外部上拉，若没有，再看芯片是否启用内部上拉。');
    }
  }
  if(/ENCODER|编码器/i.test(id(c))){
    const a=t.by(c,/^(?:P\$)?A$/),b=t.by(c,/^(?:P\$)?B$/),g=t.by(c,/^(?:P\$)?C$/);
    if(a&&b&&g&&ground(g)&&distinct(a,b,g)&&alive(t,a)&&alive(t,b))return teach(t,'旋转编码器的两路信号',[wireStep(a),partStep(c),wireStep(b)],[a,b,g],
      '转动 '+c.ref+'，'+net(a)+' 和 '+net(b)+' 会先后变化。控制器比较哪一路先变，就能分辨方向。少一路，方向就难以分清。',
      '公共端 '+describe(t,g)+' 接地，A、B 两路为 '+net(a)+'、'+net(b)+'。核对上拉、去抖和解码顺序。','分别点开两根信号线，确认它们到达不同的输入脚。');
  }
  if(/BATTERY|COIN_CELL|CR\d{4}/i.test(id(c))){
    const a=t.by(c,/^\+$/),b=t.by(c,/^-$/);
    const dest=a&&t.one(a,(_c,p)=>/^(?:V?BACKUP|VBK|VBAT)$/.test(label(p)));
    if(a&&b&&dest&&ground(b)&&!ground(a)&&/BACKUP|VBK/i.test(net(a)+label(dest)))return teach(t,'备用供电',[partStep(c),wireStep(a),at(t,dest)],[a,b,dest],
      '主电源断开后，'+c.ref+' 还能通过 '+net(a)+' 给 '+describe(t,dest)+' 供电，让芯片保留部分状态。具体能保留什么要看芯片手册。',
      describe(t,a)+' 接 '+describe(t,dest)+'，负端接 '+net(b)+'。这个支路的耗电决定了备用供电能坚持多久。','确认备用电源允许电压和其他支路的隔离方式。');
  }
}
export function circuitLesson(index:CircuitIndex,c:Component){
  if(c.excluded||c.resistorSections)return;
  const stage=stageReading(index,c);
  if(stage)return stage;
  const t=new Trace(index,c,connections(index,c));
  if((resistance(c)||cap(c))&&pair(t,c)){
    const shared=divider(t)??lowPass(t);
    if(shared)return {...shared,matched:true};
    if(resistance(c)){
      const settings=charging(t);
      if(settings)return settings;
    }
    if(resistance(c)&&ohms(c)){
      const [x,y]=t.pins;
      for(const match of [light,backlight,drive,series,pull]){
        const lesson=match(t,x,y)??match(t,y,x);
        if(lesson)return lesson;
      }
    }
  }
  if(cap(c)&&pair(t,c)){
    const v=t.pins.find(high),g=t.pins.find(ground),value=passiveValue(c.value||c.model,'C');
    if(v&&g&&value&&value<=1e-6&&distinct(v,g)&&!/_EN|_SENSE|_DET|_FB/i.test(net(v))){
      const feeds=t.near(v,(q,p)=>logic(q)&&/^(?:VCC|VDD|VDDA|VDDIO|AVDD)$/.test(label(p)));
      const load=feeds[0];
      const ret=load&&t.by(t.owner(load),/^(?:GND|VSS|AGND)$/);
      if(load&&ret?.net===g.net&&feeds.every(p=>t.owner(p)===t.owner(load))){
        const peer=t.owner(load);
        return teach(t,'供电去耦',[at(t,load),wireStep(v),partStep(c),wireStep(g),at(t,ret)],[load,ret],
          peer.ref+' 突然需要更多电流时，'+c.ref+' 能从储存的电荷里先补上一点，让 '+net(v)+' 的电压少抖一些。图上能看出并联关系，实际效果还要看电容离供电脚有多近。',
          c.ref+' 跨接 '+net(v)+' 和 '+net(g)+'，对应 '+describe(t,load)+' 与 '+describe(t,ret)+' 的供电网络。不能仅凭网表指定物理上最近的电容。',
          '在 PCB 上核对 '+c.ref+' 和 '+describe(t,load)+' 之间的走线及回流路径。');
      }
    }
  }
  const exact=namedCircuit(t);
  if(exact)return {...exact,matched:true};
  return interfaces(t);
}


function charging(t:Trace){
  const setting:Record<string,[string,string]>={
    ISET:['快充电流设定','电池充电时，芯片通过这个脚设定快充阶段的目标电流。'],
    ILIM:['输入限流设定','电源能给的电流有限。选择外接电阻模式时，芯片用这个脚确定从输入端最多取多少电流。'],
    TMR:['充电计时设定','芯片需要知道充电时间过长时何时停止。这个脚参与设定预充和快充计时。'],
    TS:['温度检测偏置','芯片通过这个脚的电压判断温度条件是否合适。仅凭这条线看不出实装的是热敏电阻还是固定电阻。']
  };
  const g=t.pins.find(ground),x=t.pins.find(signal);
  if(!g||!x)return;
  const chip=(c:Component,p:Pin)=>/\bBQ24075(?:[A-Z0-9-]*)\b/i.test(id(c))&&Object.hasOwn(setting,label(p));
  const direct=t.one(x,chip),link=t.one(x,c=>/JUMPER|焊桥/i.test(id(c))),through=link&&t.far(link);
  const e=direct??(through&&t.near(x).length===1?t.one(through,chip):undefined);
  if(!e)return;
  const q=t.owner(e),p=t.by(q,/^VSS$/);
  if(p?.net!==g.net||!t.by(q,/^BAT$/)||!t.by(q,/^IN$/))return;
  const [role,why]=setting[label(e)],who=describe(t,e),r=t.part;
  const via=link&&!direct?'仅当 '+t.owner(link).ref+' 连通时，':'';
  const caution='先查实装阻值和焊桥状态，再按 '+q.ref+' 的手册核对'+role+'。';
  return teach(t,role,[at(t,e),...(link?[partStep(t.owner(link))]:[]),partStep(r),wireStep(g)],
    [e,p,...link?[link]:[],...through?[through]:[]],why+via+r.ref+(via?' 才会把 ':' 把 ')+who+' 接到地。'+
    (ohms(r)?'还要看并联支路才知道实际效果。':'图中没有明确阻值，不能据此算出设定值。'),
    who+' 属于 '+role+' 支路。'+via+r.ref+' 接入 '+net(g)+'。'+caution,caution);
}

function namedCircuit(t:Trace){
  const c=t.part,code=id(c);
  if(!logic(c))return;
  const pin=(re:RegExp)=>t.by(c,re);
  const g=pin(/^(?:GND|VSS|AGND)$/);
  if(!g||!ground(g))return;
  const used=(...ps:Pin[])=>distinct(...ps,g)&&ps.every(p=>alive(t,p));
  const v=pin(/^(VDD|VCC)$/),sda=pin(/^SDA$/),scl=pin(/^SCL$/);
  if(/\bDS3502\b/i.test(code)&&v&&sda&&scl){
    const a=pin(/^RH$/),b=pin(/^RL$/),w=pin(/^RW$/);
    if(a&&b&&w&&used(v,sda,scl,a,b,w))return teach(t,'数字电位器',[wireStep(sda),wireStep(scl),partStep(c),wireStep(a),wireStep(w),wireStep(b)],[a,b,w,sda,scl],
      c.ref+' 是数字电位器，像一个用程序转动的旋钮。控制器通过 '+net(sda)+' 和 '+net(scl)+' 设定位置。'+net(a)+'、'+net(b)+' 是两端，'+net(w)+' 是能移动的取样端。两端电压不同时，改变位置就能改变取样电压。',
      'DS3502 数字电位器通过 I²C 控制滑动端 '+describe(t,w)+'。RH 接 '+net(a)+'，RL 接 '+net(b)+'，RW 接 '+net(w)+'。外接负载和端点接法决定输出。',
      '核对 RH、RL 接到的实际电压、VBIAS 供电和地址选择脚。');
  }
  if(/\bMCP2222\b/i.test(code)&&v&&sda&&scl){
    const dp=pin(/^DP$/),dm=pin(/^DM$/),tx=pin(/^TX$/),rx=pin(/^RX$/),ck=pin(/^SCK$/),mo=pin(/^MOSI$/),mi=pin(/^MISO$/);
    if(dp&&dm&&used(v,dp,dm,sda,scl)){
      const uart=tx&&rx&&used(tx,rx)?[tx,rx]:[],spi=ck&&mo&&mi&&used(ck,mo,mi)?[ck,mo,mi]:[];
      const more=[...uart,...spi];
      const extras=[uart.length?'串口':'',spi.length?'SPI':''].filter(Boolean);
      return teach(t,'USB 通信桥',[wireStep(dp),wireStep(dm),partStep(c),wireStep(sda),wireStep(scl),...more.map(wireStep)],[dp,dm,sda,scl,...more],
        c.ref+' 是 USB 桥接芯片。它把电脑的 USB 命令转成板上器件听得懂的 I²C 信号。电脑侧看 '+net(dp)+' 和 '+net(dm)+'，板子侧看 '+net(sda)+' 和 '+net(scl)+'。'+(extras.length?'这里还引出了 '+extras.join('、')+' 信号。':''),
        'MCP2222 负责 USB 桥接，将 USB 转换为 I²C、SPI 或 UART。'+[dp,dm,sda,scl,...more].map(p=>label(p)+' 接 '+net(p)).join('，')+'。具体通道是否工作取决于配置。',
        '沿 USB 差分对找到接口，再确认目标设备所在的总线、供电和逻辑电平。');
    }
  }
  if(/\bAT42QT1010\b/i.test(code)&&v){
    const sns=pin(/^SNS$/),k=pin(/^SNSK$/),out=pin(/^OUT$/);
    if(sns&&k&&out&&used(v,sns,k,out)){
      const cs=t.one(k,(p,q)=>cap(p)&&t.far(q)?.net===sns.net);
      const series=t.one(k,(p,q)=>resistance(p)&&!!t.far(q)&&alive(t,t.far(q)!));
      const pad=series&&t.far(series);
      if(cs&&series&&pad&&signal(pad)&&distinct(pad,sns,k,out))return teach(t,'电容触摸检测',
        [wireStep(pad),partStep(t.owner(series)),partStep(t.owner(cs)),partStep(c),wireStep(out)],[cs,series,pad,sns,k,out],
        c.ref+' 负责电容触摸检测。手指靠近感应区会改变电容。'+net(pad)+' 经 '+t.owner(series).ref+' 连到 '+c.ref+'，芯片借助 '+t.owner(cs).ref+' 检测这种变化，再用 '+net(out)+' 通知后面的电路。',
        'AT42QT1010 电容触摸检测电路的 SNSK 通过 '+t.owner(series).ref+' 接 '+net(pad)+'，'+t.owner(cs).ref+' 跨 SNS 与 SNSK，触摸结果从 '+describe(t,out)+' 引出。',
        '确认感应电极连接、采样电容和 SYNC/MODE 的设定。');
    }
  }
  if(/\bLT1302(?:-5)?\b/i.test(code)){
    const sns=pin(/^SNS$/),stage=sns&&outputPath(t,c,sns);
    if(sns&&stage&&stage.path.length===6){
      const l=t.owner(stage.path[1]),diode=t.owner(stage.output);
      return teach(t,'电感升压供电',[wireStep(stage.input),partStep(l),partStep(c),partStep(diode),wireStep(sns)],[...stage.path,sns],
        net(stage.input)+' 经过 '+l.ref+'，'+c.ref+' 反复开关，让电感先储能，再经过 '+diode.ref+' 把能量送到 '+net(sns)+'。这样就能把较低的输入电压升高。'+describe(t,sns)+' 负责查看输出。',
        'LT1302 升压级的 SW 接 '+net(stage.path[3])+'，'+l.ref+' 接输入，'+diode.ref+' 的阴极和 SNS 同接 '+net(sns)+'。网名只表示设计目标。','对照实装型号，核对开关节点、二极管方向和 SNS 取样。');
    }
  }
  if(/RESET[_ -]SUPERVISOR/i.test(code)&&v){
    const out=pin(/^OUT$/);
    if(out&&used(v,out)&&/RST|RESET/i.test(net(out)))return teach(t,'电源复位监控',[wireStep(v),partStep(c),wireStep(out)],[v,out],
      c.ref+' 监视 '+net(v)+'。电源还没准备好时，它通过 '+net(out)+' 让后级保持复位，减少上电时的误启动。',
      '复位监控器 VDD 接 '+net(v)+'，OUT 接 '+net(out)+'。阈值、释放延迟和输出极性取决于具体型号。','先确认复位有效电平和实际监控阈值。');
  }
  const fb=pin(/^V?FB$/);
  if(fb){
    const stage=outputPath(t,c);
    if(!stage)return;
    const arm=t.one(fb,(p,q)=>resistance(p)&&t.far(q)?.net===stage.output.net);
    if(!arm)return;
    const top=t.owner(arm);
    const result=divider(new Trace(t.index,top,t.pinsOf(top)));
    const d=result?.lesson.divider;
    if(result&&d)return teach(t,'输出反馈调节',[wireStep(stage.input),partStep(c),...result.lesson.path],[...stage.path,fb,arm],
      c.ref+' 负责稳压。它从 '+net(stage.input)+' 取电，向 '+net(stage.output)+' 供电。它要知道输出够不够，就让 '+d.top+' 和 '+d.bottom+' 分出一小部分电压送回 '+describe(t,fb)+'。芯片把它和内部参考值比较，再调节输出。',
      '稳压反馈环路中，'+describe(t,stage.input)+' 接 '+net(stage.input)+'。'+result.engineer,result.lesson.check,d);
  }
}
