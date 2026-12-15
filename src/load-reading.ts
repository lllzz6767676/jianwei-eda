import {Trace,type Pin,distinct,ground,high,signal,id,net,label,logic,resistance,bridge} from './branch-context';
import {kind,ledPolarity} from './explanations';
import type {Component} from './circuit';

const npn=(d:Component)=>/\bNPN\b|TRANS_NPN/i.test(id(d));
const relay=(d:Component)=>/RELAY|继电器/i.test(id(d));
const buzzer=(d:Component)=>/BUZZER|蜂鸣器/i.test(id(d));
const coil=(d:Component,p:Pin)=>relay(d)&&/^COIL[12]$/.test(label(p));

function backup(t:Trace){
  const {part,pins}=t;
  const x=pins.find(p=>/RTC[_-]?(?:BAT|BACK)/i.test(net(p)));
  if(!x||pins.length!==2||!distinct(...pins))return;
  const isCell=(d:Component)=>/BATTERY|ML414|电池/i.test(id(d));
  const cell=isCell(part)?x:t.one(x,isCell);
  const r=resistance(part)?x:t.one(x,resistance);
  const diode=t.one(x,(d,p)=>/DIODE|SCHOTTKY|肖特基/i.test(id(d))&&label(p)==='A');
  if(!r||!cell||!diode||label(cell)!=='+'||![cell,r].includes(x))return;
  const v=t.far(r),g=t.far(cell),k=t.far(diode);
  if(!v||!high(v)||!k||k.net!==v.net||!/^[CK]$/.test(label(k))||!g||!ground(g))return;
  const a=t.owner(r).ref,b=t.owner(diode).ref,battery=cell===x;
  return t.make(battery?'时钟备用电池':'备用电池支路限流',[cell,g,r,v,diode,k],
    battery?'主电源断开后，这颗小电池可以给计时电路继续供电。具体能维持多久，还要看用电量。':
    '主电源电压高于小电池时，电流可以经这颗电阻流向电池。电阻让这股电流不至于太大。',
    net(x)+' 经 '+a+' 接 '+net(v)+'，'+b+' 从电池正端指向该电源网，与电阻并联。备用供电范围和允许充电条件需查实装型号。',
    (battery?'拿掉后，断电再开机可能需要重新校时。':'拿掉电阻仍有二极管这条路。')+'不要换成不能充电的电池。',
    '核对电池化学体系、充电限制、二极管方向和掉电电流。');
}

function lampPath(t:Trace,x:Pin,y:Pin){
  const link=t.near(x).length===1?t.one(x,bridge):undefined;
  const inner=link?t.far(link):x;
  if(!inner||!distinct(inner,y))return;
  const led=t.one(inner,d=>kind(d)==='led'&&!bridge(d));
  if(!led||t.near(inner).length!==1)return;
  const end=t.far(led),pol=ledPolarity(led.endpoint);
  if(!end||!pol||ledPolarity(end.endpoint)!==(pol==='A'?'K':'A')||!distinct(x,y,end)||!distinct(inner,y,end))return;
  // Never infer a connection across a jumper. Include the bridge condition
  // in both explanations and do not grant an omission proposal.
  const via=(p:Pin)=>{
    const j=signal(p)&&t.near(p).length===1?t.one(p,bridge):undefined;
    if(!j)return {p};
    const far=t.far(j);
    if(far)return {j,p:far};
  };
  const an=via(pol==='A'?y:end),ka=via(pol==='K'?y:end);
  if(!an||!ka||link&&(!signal(inner)||!signal(x))||[an.j,ka.j,link].filter(Boolean).length>1||!distinct(an.p,ka.p,x)||!distinct(an.p,ka.p,inner))return;
  const a=an.p,k=ka.p,j=an.j??ka.j??link;
  const ledRef=t.owner(led).ref;
  const drive=t.near(a,logic)[0],sink=t.near(k,logic)[0];
  const q=t.one(k,(d,p)=>npn(d)&&label(p)==='C');
  const winding=t.one(k,coil);
  const gate=t.one(a,(d,p)=>/MOSFET[-_]N|AO34/i.test(id(d))&&label(p)==='G');
  let mode='',info='',proof:Pin|undefined;
  if(high(a)&&ground(k)&&!j&&/3V3SW|EXT_PWR/i.test(net(a))){
    mode='受控电源指示';info='灯能反映这路电源上有没有电压，不能用来证明所有负载工作正常。';
  }else if(high(a)&&ground(k)&&j){
    mode='电源指示';info='接通电源时，灯可以亮起来。灯亮只能说明这条路有电流。';
  }else if(high(a)&&signal(k)&&sink&&label(sink)==='PGOOD'){
    mode='电源状态指示';proof=sink;info='芯片把状态脚拉低时灯可能点亮。灯亮代表什么，还要核对信号极性。';
  }else if(high(a)&&signal(k)&&q&&winding){
    mode='继电器驱动指示';proof=winding;info='它能显示控制线圈的开关是否在导通。灯亮也不能证明里面的金属触点已经接好。';
  }else if(high(a)&&signal(k)&&sink&&label(sink)==='STAT'&&/MCP738|CHARG/i.test(id(t.owner(sink)))){
    mode='充电状态指示';proof=sink;info='充电芯片把这根线拉低时，灯就有电流通过。它显示充电状态，不负责给电池充电。';
  }else if(high(a)&&signal(k)&&sink&&/(?:^|_)(?:RX|TX)\d*$/i.test(net(k))&&t.near(k,logic).some(p=>/(RX|TX)/.test(label(p)))){
    mode='串口活动指示';proof=sink;info='传数据时，信号电压降得足够低，灯就会有电流通过。灯闪不代表数据一定传对了。';
  }else if(ground(k)&&signal(a)&&j&&gate){
    mode='开关控制指示';proof=gate;info='灯跟着开关的控制信号亮灭。它不直接测量外接负载有没有工作。';
  }else if(ground(k)&&signal(a)&&drive&&(/(?:^|[_/])(?:STAT(?:_?LED)?|PWR_LED|STATUS|LED\d*)$/i.test(net(a))||/(?:^|[_/])(?:D\d+|GPIO\d+|P[A-Z]\d+)$/i.test(net(a)))){
    mode='控制器状态指示';proof=drive;info='由芯片控制灯的亮灭。具体表示哪种状态，要看程序。';
  }else return;
  const when=j?'焊桥 '+t.owner(j).ref+' 接通时，':'';
  return t.make(mode+'灯限流',[led,end,j,inner,a,k,proof,q],
    when+'这颗电阻限制流过 '+ledRef+' 的电流。'+info,
    when+'正向电流路径为 '+net(a)+' → '+(pol==='A'?t.part.ref+' → '+ledRef:ledRef+' → '+t.part.ref)+' → '+net(k)+'。'+
    (proof?'信号端接 '+t.endpoint(proof)+'。':'')+info,
    '留空会断开这一路指示。短接会失去限流，可能损坏灯或驱动脚。','核对指示需求、驱动能力和灯的正向压降。');
}

function transistor(t:Trace,x:Pin,y:Pin){
  const base=t.one(x,(d,p)=>(npn(d)||/TRANS_PNP/i.test(id(d)))&&label(p)==='B');
  if(!base||t.near(x).length!==1||!signal(y))return;
  const io=t.one(y,logic);
  if(!io)return;
  const q=t.owner(base),pins=t.pinsOf(q),n=npn(q);
  const e=pins.filter(p=>label(p)==='E'),b=pins.filter(p=>label(p)==='B'),c=pins.filter(p=>label(p)==='C');
  if(!e.length||!e.every(n?ground:high)||!c.length||c.length!==b.length||!c.every(signal)||!distinct(...b,...c,y))return;
  const dual=c.length>1;
  const traced=c.map(p=>{
    const direct=t.one(p,d=>buzzer(d)||relay(d));
    if(direct)return {p,load:direct};
    const r=t.near(p,resistance).find(r=>{const s=t.far(r);return s&&t.one(s,buzzer);});
    const out=r&&t.far(r);
    if(out)return {p,load:t.one(out,buzzer),r,out};
  });
  const load=traced[0]?.load;
  if(!load||traced.some(z=>!z?.load||t.owner(z.load)!==t.owner(load)))return;
  const isRelay=relay(t.owner(load));
  if(isRelay&&!coil(t.owner(load),load))return;
  const target=isRelay?'继电器线圈':dual?'蜂鸣器音量':'蜂鸣器供电';
  return t.make(target+'驱动电阻',[base,io,...e,...traced.flatMap(v=>[v?.p,v?.load,v?.r,v?.out])],
    '芯片用一点小电流控制开关管，再由开关管控制'+(dual?'蜂鸣器的一档电流。':target+'。')+'这颗电阻限制从控制脚流入或流出的电流。',
    t.endpoint(io)+' 经 '+t.part.ref+' 接 '+t.endpoint(base)+'。'+(n?'NPN 发射极接地。':'PNP 发射极接 '+net(e[0])+'。')+
    (dual?'同一封装有多组管脚，集电极支路都通向 '+t.owner(load).ref+'，仅凭重复的 B、C 名称不能指定是哪一档。':'集电极接 '+t.endpoint(load)+'。'),
    '留空会切断这一路控制。直接短接可能让芯片引脚电流过大。','核实管脚配对、驱动电压、基极电流和开关管负载。');
}

function soundReturn(t:Trace,x:Pin,y:Pin){
  const c=t.one(x,(d,p)=>npn(d)&&label(p)==='C');
  if(!c||!signal(x)||!signal(y))return;
  const emitters=t.pinsOf(t.owner(c)).filter(p=>label(p)==='E');
  if(!emitters.length||!emitters.every(ground))return;
  const j=t.near(y).length===1?t.one(y,bridge):undefined;
  const p=j?t.far(j):y;
  if(!p||!distinct(x,p))return;
  const minus=t.one(p,(d,z)=>buzzer(d)&&z.endpoint.pin==='-');
  if(!minus)return;
  const parallel=t.near(x,(d,a)=>resistance(d)&&d!==t.part&&t.far(a)?.net===p.net)[0];
  const option=/^(USER|TBD)$/i.test(t.part.value||'');
  return t.make('蜂鸣器回流与音量选择',[minus,j,p,c,...emitters,parallel],
    (j?'焊桥 '+t.owner(j).ref+' 闭合后，':'')+'开关管导通时，蜂鸣器的电流可以经过这颗电阻回到地。换用不同的电阻支路，可以改变音量。',
    t.endpoint(minus)+' 经 '+(j?t.owner(j).ref+' 和 ':'')+t.part.ref+' 接 '+t.endpoint(c)+'。'+
    (option?'阻值由用户选定，不能据此计算实际电流。':'')+(parallel?'另有 '+t.owner(parallel).ref+' 跨接，须确认是否实装。':''),
    '少焊会失去这一条路，其他档位仍要分开看。不能由此断定整个蜂鸣器都不响。','核实各档电阻、焊桥、实装选择和控制程序。');
}

export function loadReading(t:Trace){
  const {part,pins}=t;
  if(part.excluded)return;
  const bat=backup(t);
  if(bat)return bat;
  if(bridge(part)&&/MEAS/i.test(id(part))&&new Set(pins.map(p=>p.net.id)).size===2&&pins.every(high)){
    const v=pins.find(a=>/^VIN$/i.test(net(a))),from=pins.find(a=>v&&a.net!==v.net);
    const input=v&&t.near(v,(d,p)=>logic(d)&&/^V?IN$/.test(label(p)))[0];
    if(v&&from&&input)return t.make('输入电流测量连接点',[input],
      '这里是电源路上留出的测量位置。两边连通时，电流可以从 '+net(from)+' 流到后面的供电电路。',
      '测量焊桥跨接 '+net(from)+' 与 '+net(v)+'，下游包括 '+t.endpoint(input)+'。同网焊盘不等于两侧已接通。',
      '断开会切断这一路供电。只是不焊针，印在板上的铜线可能仍连着。','确认焊桥实物、其他电源入口与测量位置。');
  }
  if(relay(part)){
    const com=t.by(part,/^(MAIN|COM)$/),no=t.by(part,/^NO$/),nc=t.by(part,/^NC$/),a=t.by(part,/^COIL1$/),b=t.by(part,/^COIL2$/);
    if(!com||!no||!nc||!a||!b||!distinct(com,no,nc,a,b))return;
    const q=t.one(b,(d,p)=>npn(d)&&label(p)==='C');
    const supply=t.one(a,(d,r)=>resistance(d)&&!!t.far(r)&&high(t.far(r)!));
    const emitter=q&&t.by(t.owner(q),/^E$/);
    if(q&&emitter&&ground(emitter)&&(high(a)||supply))return t.make('继电器线圈和转换触点',[q,emitter,supply,supply&&t.far(supply)],
      '线圈里有电流时，磁力会把里面的触点拨到另一边，让外面的电路切换。控制线和外面的开关接点是两组不同的脚。',
      '线圈一端接 '+t.endpoint(q)+'。公共端 '+net(com)+' 在释放时连常闭端 '+net(nc)+'，吸合时连常开端 '+net(no)+'，线圈网不代表触点实际状态。',
      '不装会让两组触点都缺失，连平时接通的那条路也没了。','核对线圈供电、触点形式、负载及释放状态。');
  }
  if(/ATTINY/i.test(id(part))&&pins.some(ground)&&pins.some(high)){
    const data=pins.find(p=>net(p)==='SDA'),clock=pins.find(p=>net(p)==='SCL');
    for(const x of pins.filter(signal)){
      const r=t.one(x,resistance),end=r&&t.far(r);
      const b=end&&t.one(end,(d,p)=>npn(d)&&label(p)==='B');
      if(!data||!clock||!r||!end||!b||!distinct(data,clock,x,end))continue;
      const c=t.by(t.owner(b),/^C$/),e=t.by(t.owner(b),/^E$/),w=c&&t.one(c,coil);
      if(c&&e&&ground(e)&&w)return t.make('继电器控制器',[r,end,b,c,e,w,data,clock],
        '这颗芯片接着两根通信线，还通过开关管控制继电器。它可以按程序决定什么时候切换外部电路。',
        t.endpoint(x)+' 经 '+t.owner(r).ref+' 驱动 '+t.endpoint(b)+'，集电极接 '+t.endpoint(w)+'。SDA、SCL 也接在控制器上，协议和动作时序取决于固件。',
        '不装就没有这一路控制信号，继电器不能按程序切换。','核对控制程序、上电默认状态和在板编程方式。');
    }
  }
  if(!resistance(part)||pins.length!==2||!distinct(...pins))return;
  for(const [x,y] of [pins,[pins[1],pins[0]]]){
    if(!signal(x))continue;
    const lamp=lampPath(t,x,y)??transistor(t,x,y)??soundReturn(t,x,y);
    if(lamp)return lamp;
    const w=t.one(x,coil);
    if(!w||!high(y))continue;
    const z=t.by(t.owner(w),label(w)==='COIL1'?/^COIL2$/:/^COIL1$/);
    const q=z&&t.one(z,(d,p)=>npn(d)&&label(p)==='C');
    if(z&&q&&distinct(x,z,y)&&t.pinsOf(t.owner(q)).some(p=>label(p)==='E'&&ground(p)))return t.make('继电器线圈串联电阻',[w,z,q],
      '电源经过这颗电阻送到继电器的线圈。电阻会分走一部分电压，影响线圈里的电流。',
      net(y)+' 经 '+part.ref+' 接 '+t.endpoint(w)+'，线圈另一端接 '+t.endpoint(q)+'。计算吸合余量还需要线圈电阻和开关管压降。',
      '留空会断开线圈的供电。换成导线又会改变线圈电流，不能随意替换。','复核电源范围、吸合电压和电阻功耗。');
  }
}
