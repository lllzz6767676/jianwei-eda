import {Trace,type Pin,id,net,label,byName,logic,high,ground,signal,distinct,resistance} from './branch-context';
import type {Component} from './circuit';

const screen=(d:Component)=>/DISP_LCD|LCD_PANEL|TFT_LCD/i.test(id(d));
const buffer=(d:Component)=>/74[A-Z]*1G125/i.test(id(d));
const pixel=(d:Component)=>/WS2812|SK6812/i.test(id(d));
const socket=(d:Component)=>/CON_JST_PH_3PIN/i.test(id(d));
const uniqueNets=(ps:Pin[])=>new Set(ps.map(p=>p.net.id)).size;

function screenCircuit(t:Trace){
  const {part,pins}=t;
  if(screen(part)&&pins.some(ground)&&pins.some(high)){
    const cs=byName(pins,/^[!#]?CS$/),reset=byName(pins,/^RESET$/),lamp=byName(pins,/^LEDK$/);
    const serial=pins.filter(p=>/^(DATA|CLOCK)$/.test(label(p)));
    const parallel=pins.filter(p=>/^DB[0-7]$/.test(label(p)));
    const data=parallel.length===8?parallel:serial;
    if(!cs||!reset||!lamp||data.length<2||!distinct(cs,reset,...data)||!data.every(signal))return;
    const host=t.near(cs,logic).find(a=>[...data,reset].every(p=>t.near(p,d=>d===t.owner(a)).length));
    if(!host)return;
    return t.make('显示屏和独立背光回路',[host,...t.near(lamp),...data.slice(0,2).flatMap(p=>t.near(p,d=>d===t.owner(host)))],
      '它把主控送来的数据显示成图像。屏幕显示什么和背后的灯亮不亮，分别由两组接线控制。',
      t.owner(host).ref+' 接 '+net(cs)+'、'+net(reset)+' 和 '+(data.length===8?'八根并行数据线':'串行数据及时钟线')+'。背光负端为 '+net(lamp)+'，信号模式还要查配置脚。',
      '拆掉会失去画面。即使不用屏幕，也要先查数据线还连到哪些设备。','复核接口配置、背光回路和其他共用接口。');
  }
  if(!resistance(part)||pins.length!==2||!distinct(...pins))return;
  for(const x of pins.filter(signal)){
    const y=pins.find(p=>p!==x)!;
    const anode=t.one(x,(d,p)=>screen(d)&&/^LEDA(?:@|$)/.test(label(p)));
    if(anode&&high(y)&&t.near(x).length===1)return t.make('显示屏背光分支限流',[anode],
      '这颗电阻限制流向屏幕后面一组灯的电流。它影响屏幕亮度，和传送画面的信号线分开。',
      net(y)+' 经 '+part.ref+' 到 '+t.endpoint(anode)+'。其他正端可能另有限流支路，不能只看总亮度。',
      '留空会切断这一路背光，亮度可能不均匀。短接可能使电流过大。','核对每路压降、灯电流和电阻功耗。');
    const cathode=t.one(x,(d,p)=>screen(d)&&label(p)==='LEDK');
    const drain=t.one(y,(d,p)=>/MOSFET/i.test(id(d))&&label(p)==='D');
    if(cathode&&drain&&signal(y)&&t.pinsOf(t.owner(drain)).some(a=>label(a)==='S'&&ground(a)))return t.make('显示屏背光回流电阻',[cathode,drain],
      '电流流过屏幕后面的灯，再经过这颗电阻和开关管回到地。这颗电阻限制背光电流。',
      t.endpoint(cathode)+' 经 '+part.ref+' 接 '+t.endpoint(drain)+'，开关管源极接地。',
      '留空会切断背光回路。即使屏幕还有图像，也可能看不清。','核实背光电流、压降和开关控制。');
  }
}

function alternate(t:Trace){
  const {part,pins}=t;
  if(buffer(part)){
    const a=byName(pins,/^A$/),y=byName(pins,/^Y$/),oe=byName(pins,/^!?OE$/);
    if(!a||!y||!oe||!pins.some(ground)||!pins.some(high)||!distinct(a,y,oe)||![a,y,oe].every(p=>signal(p)&&t.near(p).length))return;
    return t.make('共用数据线的三态缓冲器',[...t.near(a),...t.near(y).slice(0,3),...t.near(oe).slice(0,2)],
      '这是一个三态逻辑缓冲器。多颗芯片共用一根回传数据线时，它让选中的设备发送数据，未选中时释放这根线。',
      net(a)+' 经 1G125 三态逻辑缓冲器到 '+net(y)+'，低有效输出使能接 '+net(oe)+'。禁用时输出为高阻，仍需排查并联的旁路。',
      '拿掉会断开这路回传。直接连在一起可能让两个输出同时驱动一根线。','核实使能时序、各从机的输出释放和旁路的装配。');
  }
  if(!part.excluded||pins.length!==2||!distinct(...pins)||!pins.every(signal)||!resistance(part))return;
  for(const x of pins){
    const y=pins.find(a=>a!==x)!;
    const input=t.one(x,(d,p)=>buffer(d)&&label(p)==='A');
    const output=input&&t.one(y,(d,p)=>d===t.owner(input)&&label(p)==='Y');
    if(input&&output)return t.make('预留的缓冲器旁路',[input,output],
      '图上这颗电阻不装。两个焊盘分别在信号开关的前后，焊上就会多出一条绕过开关的路。',
      '此位标记不装，跨接 '+t.endpoint(input)+' 和 '+t.endpoint(output)+'。补装可能改变输出禁用时的隔离条件。',
      '按图留空不会断开原有芯片通路。不要把它当成漏装。','核实硬件版本、总线冲突和旁路意图。');
    const first=t.one(x,(d,p)=>pixel(d)&&label(p)==='DI'),last=t.one(y,(d,p)=>pixel(d)&&label(p)==='DO');
    const next=t.one(y,(d,p)=>pixel(d)&&label(p)==='DI');
    if(first&&last&&next&&t.one(x,logic))return t.make('预留的彩灯数据旁路',[first,last,next],
      '这颗电阻标为不装。它预留了一条从彩灯输入到后面一颗灯的近路。',
      'DNP 跨接 '+t.endpoint(first)+' 和 '+t.endpoint(next)+'。后一个节点还接有 '+t.endpoint(last)+' 的输出。',
      '按图留空保留原来的传递顺序。随意补装可能让两个输出互相影响。','核对哪些灯珠实际装配和数据发送顺序。');
  }
}

function link(t:Trace){
  const {part,pins}=t;
  if(!socket(part)&&!resistance(part))return;
  const port=socket(part);
  for(const x of pins.filter(signal)){
    const j=port?x:t.one(x,socket),r=port?t.one(x,resistance):x;
    if(!j||!r||label(j)!=='3'||t.near(x).length!==1)continue;
    const ps=t.pinsOf(t.owner(j)),v=ps.find(high),g=ps.find(ground);
    const far=t.far(r),cpu=far&&t.one(far,logic);
    if(!v||!g||!far||!cpu||!signal(far)||!distinct(v,g,far,x))continue;
    const clamp=t.one(far,(d,p)=>/ZENER/i.test(id(d))&&/^[CK]$/.test(label(p)));
    return t.make(port?'带供电的单信号接口':'外接信号串联电阻',[j,r,v,g,far,cpu,clamp],
      port?'这个插座有一根电源线、一根地线和一根传信号的线。信号还要经过一颗电阻才到主控。':
      '外接设备和主控之间的信号要经过这颗电阻。两边电压不一样时，电阻能限制这股电流。',
      t.endpoint(j)+' 经 '+t.owner(r).ref+' 接 '+t.endpoint(cpu)+'，供电为 '+net(v)+'。'+(clamp?'主控侧另接 '+t.endpoint(clamp)+'，需核实钳位电压。':'')+'不能仅凭接口供电推断信号耐压。',
      port?'不装就失去这里的供电和信号入口。':'留空会断开信号，短接会失去串联限流。','核实外接设备、信号方向和两边允许的电压。');
  }
}

function serialAdapter(t:Trace){
  const {part,pins}=t;
  const dual=(d:Component)=>/TRANS_NPN_DUAL/i.test(id(d));
  if(!(dual(part)||resistance(part)&&pins.length===2&&distinct(...pins)))return;
  const isPair=dual(part);
  const candidate=pins.flatMap(p=>t.near(p,(d,a)=>dual(d)&&label(a)==='B'));
  const d=isPair?part:candidate.length===1?t.owner(candidate[0]):undefined;
  if(!d)return;
  const ps=t.pinsOf(d),collectors=ps.filter(p=>label(p)==='C'),bases=ps.filter(p=>label(p)==='B');
  const emitters=ps.filter(p=>label(p)==='E');
  if(collectors.length!==2||bases.length!==2||emitters.length!==2||!distinct(...ps)||!collectors.some(p=>/RESET|RST/i.test(net(p))))return;
  const controls=emitters.map(p=>t.one(p,(d,a)=>logic(d)&&/DTR|RTS/.test(label(a))));
  if(!controls[0]||!controls[1]||t.owner(controls[0])!==t.owner(controls[1])||['DTR','RTS'].some(s=>!controls.some(p=>p&&label(p).includes(s))))return;
  const links=bases.map(p=>t.one(p,resistance));
  const ends=links.map(p=>p&&t.far(p));
  if(!emitters.every(p=>ends.some(a=>a?.net===p.net))||!isPair&&!links.some(p=>p&&t.owner(p)===part))return;
  return t.make(isPair?'串口自动复位和启动控制':'串口自动控制基极电阻',[...ps,...controls,...links,...ends],
    '电脑可以用串口的两根控制线，让板子重新启动或进入下载程序的状态。'+(isPair?'这对开关管负责改变两根输出线的电压。':'这颗电阻限制进入开关管控制脚的电流。'),
    t.owner(controls[0]).ref+' 的 DTR、RTS 经电阻和双管网络影响 '+collectors.map(net).join('、')+'。两个基极同名，需按封装配对复核，不能仅凭线名断言启动时序。',
    '不装可能让自动下载失效。手动按键能否代替，还要核对启动顺序。','核实引脚配对、复位脉冲和串口下载时序。');
}

export function interfacePaths(t:Trace){
  const {part,pins}=t,model=id(part);
  const bypass=alternate(t);
  if(bypass||part.excluded)return bypass;
  const fact=screenCircuit(t)??link(t)??serialAdapter(t);
  if(fact)return fact;
  if(/FEATHERWING|THING_PLUS_LOGICAL/i.test(model)&&pins.length>18&&pins.some(ground)&&pins.some(high)){
    const a=byName(pins,/^(GPIO)?SDA$/),b=byName(pins,/^(GPIO)?SCL$/),tx=byName(pins,/^(GPIO)?TX$/),rx=byName(pins,/^(GPIO)?RX$/);
    if(a&&b&&tx&&rx&&distinct(a,b,tx,rx)&&t.near(tx,logic).length)return t.make('主板扩展接口',[...t.near(tx,logic),...t.near(a,logic)],
      '这里把主板电源和多根信号线引到外面，方便再接一个模块。这些脚也可能同时连着板上原有的零件。',
      '引出串口 '+net(tx)+'、'+net(rx)+' 和总线 '+net(a)+'、'+net(b)+'。先核实接口符号是否对应实际排针或主板本体。',
      '少焊可能影响供电和外接设备。先查线束和固定方式。','确认引脚方向、内部共用信号和装配形式。');
  }
  if(/SEWTAP/i.test(model)&&pins.length===1){
    const x=pins[0],cpu=t.near(x,logic)[0];
    const rail=ground(x)||high(x);
    if(rail||cpu)return t.make(rail?'可缝接的供电触点':'可缝接的信号触点',[cpu],
      '这是留给导电线穿过的接点。'+(ground(x)?'接在地线上，给电流提供回去的路。':rail?'接在 '+net(x)+' 上，可以接电源。':'外面可以从这里和芯片交换信号。'),
      '触点接 '+net(x)+(cpu?'，同网有 '+t.endpoint(cpu):'')+'。缝接触点通常由板上的金属孔构成，不能按单独采购的零件估算。',
      '不接导电线只是不使用这个位置，删掉图形却可能失去连接孔。','核实连接方式、载流能力及共用信号。');
  }
  if(/ATSAMD\d+/i.test(model)&&pins.some(ground)){
    const reset=byName(pins,/RESET/),clock=byName(pins,/SWCLK/),v=byName(pins,/^VDDIN$/);
    if(reset&&clock&&v&&high(v)&&distinct(reset,clock,v))return t.make('运行程序的主控芯片',[...t.near(reset).slice(0,2),...t.near(clock).slice(0,2)],
      '它按程序读取按钮和传感器，再控制灯、声音或其他设备。通电后，它还需要正确的启动和复位信号。',
      part.ref+' 的输入电源为 '+net(v)+'，复位为 '+net(reset)+'，调试时钟为 '+net(clock)+'。实际引脚功能需核对程序。',
      '拿掉主控后，依靠程序的功能都不能工作。','核实供电、调试和程序下载。');
  }
  if(/MIC_PDM/i.test(model)&&pins.some(ground)&&pins.some(high)){
    const clock=byName(pins,/^CLK$/),data=byName(pins,/^DATA$/);
    if(clock&&data&&distinct(clock,data)&&t.near(clock,logic).some(a=>t.near(data,d=>d===t.owner(a)).length))
      return t.make('数字麦克风',[...t.near(clock,logic),...t.near(data,logic)],
        '它把声音变成一串电信号。芯片给出节拍，再按这个节拍读回声音数据。',
        'PDM 麦克风时钟接 '+net(clock)+'，数据接 '+net(data)+'。接口线名不能代替对采样模式的确认。',
        '不装会失去声音输入，和扬声器能否发声是两回事。','核实程序是否录音或检测音量。');
  }
  if(/SWITCH_SPDT|DPDT/.test(model)&&pins.some(ground)){
    const p=byName(pins,/^P$/),cpu=p&&t.one(p,logic);
    const q=p&&t.one(p,(d,a)=>/MOSFET/.test(id(d))&&label(a)==='G');
    if(p&&signal(p)&&(cpu||q))return t.make(q?'电源开关控制':'拨动开关输入',[cpu,q],
      q?'拨到不同位置，会改变开关管控制脚的电压，决定后面的电路能不能通电。':'拨动这个开关时，芯片能读到电压变化，用来选择不同的工作方式。',
      '公共端接 '+net(p)+'，连至 '+t.endpoint((q||cpu)!)+'。图上共有 '+uniqueNets(pins)+' 个不同的网络，需按触点表确认位置和状态。',
      '不装会失去手动切换能力，还要检查剩下的线能否保持正确的电压。','核对拨杆位置和开机默认状态。');
  }
}
