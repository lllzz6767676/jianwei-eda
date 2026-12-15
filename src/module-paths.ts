import {Trace,type Pin,byName,id,label,logic,high,ground,signal,distinct,net,resistance} from './branch-context';
import type {Component} from './circuit';
import {passiveValue} from './calculations';

const radio=(d:Component)=>/^MDBT50/i.test(d.model);
const edge=(d:Component)=>/MICRO:BIT|MICROBIT/i.test(d.model);
const usb=(d:Component)=>/^(?:USB|CON_USB)/i.test(d.model);
const dataPin=(p:Pin)=>/^D[+-]$/.test(label(p));
const push=(d:Component)=>/SWITCH[-_](?:TACT|SPST)/i.test(d.model);
const rp=(d:Component)=>/RP2040/i.test(id(d));
const mos=(d:Component)=>/MOSFET[-_]P/i.test(d.model);
const matchedHost=(t:Trace,ps:Pin[])=>t.near(ps[0],logic).find(a=>ps.every(p=>t.near(p,d=>d===t.owner(a)).length));

function moduleDevice(t:Trace){
  const {part,pins}=t,model=id(part),g=pins.find(ground),v=pins.find(high);
  if(!g||!v)return;
  const pick=(re:RegExp)=>byName(pins,re);
  if(radio(part)){
    const io=pick(/^SWDIO$/),ck=pick(/^SWD?CLK$/),supply=pick(/^VDD$/),reset=pick(/\/RESET$/);
    if(io&&ck&&supply&&reset&&high(supply)&&distinct(io,ck,supply,reset,g))return t.make('无线主控模组',[...t.near(io).slice(0,2),...t.near(reset).slice(0,2)],
      '这个小模块负责运行程序、读写其他芯片，还能无线通信。即使产品不用无线功能，也要靠它执行程序。',
      'MDBT50 主控模块的电源接 '+net(supply)+'，复位接 '+net(reset)+'，调试口为 '+net(ck)+' 和 '+net(io)+'。实际无线协议取决于固件。',
      '不装会同时失去程序控制和无线能力。','核实完整模组型号、程序下载和外设分配。');
  }
  if(edge(part)){
    const data=pick(/\/SDA\//),clock=pick(/\/SCL\//);
    if(data&&clock&&distinct(data,clock,v,g)&&matchedHost(t,[data,clock]))return t.make('板边扩展触点',[...t.near(data,radio),...t.near(clock,radio)],
      '板子边上的一排金属触点，把电源和多根信号线引出来，可以插入扩展座。部分触点还和板上的传感器共用线路。',
      '边缘接口引出 '+net(data)+'、'+net(clock)+'、'+net(v)+' 和地等网络。触点名称和主控的实体脚号要分开核对。',
      '取消触点会影响插接和调试，不能直接按少买一个插座计算。','核对边缘接口定义、共用信号和使用方式。');
  }
  if(/BMP280/i.test(model)){
    const d=pick(/^SDI$/),s=pick(/^SCK$/),cs=pick(/^CSB$/),addr=pick(/^SDO$/);
    if(d&&s&&cs&&addr&&high(cs)&&(high(addr)||ground(addr))&&signal(d)&&signal(s)&&distinct(d,s)&&matchedHost(t,[d,s]))
      return t.make('气压和温度传感器',[...t.near(d,radio),...t.near(s,radio)],
        '这颗传感器测气压和温度。程序也可以用气压变化估算高度变化，但天气变化也会影响结果。',
        'BMP280 的 CSB 接 '+net(cs)+'，支持 I²C 接法。SDI、SCK 接 '+net(d)+'、'+net(s)+'，SDO 接 '+net(addr)+' 选择地址。',
        '不装会失去这颗传感器的气压和温度读数，其他传感器未必能代替。','检查地址、采样模式和程序中的高度换算。');
  }
  if(/DISP_LCD.*ST7789/i.test(model)){
    const data=pick(/^SDI$/),cs=pick(/^!?CS$/),reset=pick(/^!?RESET$/);
    if(data&&cs&&reset&&distinct(data,cs,reset,v,g)&&matchedHost(t,[data,cs,reset]))
      return t.make('彩色液晶屏',[...t.near(data,logic),...t.near(cs,logic)],
        '这块屏接收主控发来的画面数据。背光负责照亮屏幕，复位线让它重新开始工作。',
        'ST7789 屏的 SDI 接 '+net(data)+'，片选与复位分别接 '+net(cs)+' 和 '+net(reset)+'。部分引脚会随接口模式改变含义，按屏幕排线定义核对时钟和命令线。',
        '不装会失去画面。背光和主控的共用线路要分开核对。','核对接口模式、排线定义和背光电流。');
  }
  if(/VREG|LDO|RT9080/i.test(model)){
    const input=pick(/^(IN|VIN)$/),en=pick(/^EN$/),out=pick(/^(OUT|VOUT)$/);
    if(input&&en&&out&&high(input)&&high(out)&&distinct(input,en,out,g)&&signal(en)&&t.near(en).length&&t.near(out).length)
      return t.make('带独立使能的稳压供电',[...t.near(en).slice(0,2),...t.near(out).slice(0,1)],
        '它把电源电压调到后面零件需要的范围。还有一个单独的控制脚，可以让它开始或停止供电。',
        '输入 '+net(input)+'，输出 '+net(out)+'，使能脚接 '+net(en)+'。需要确认使能电平，不能仅凭电源线名认定已开启。',
        '不装会失去这路稳压电源，直接跨接可能把较高的电压送到低压器件上。','复核输入输出范围、使能、负载电流和温升。');
  }
  if(/CON_JST_PH_2PIN/.test(model)&&net(v)==='VBAT'&&pins.some(a=>label(a)==='1'&&ground(a))){
    const battery=t.one(v,(d,a)=>/MCP7383/.test(id(d))&&label(a)==='VBAT');
    if(battery)return t.make('电池充放电插座',[battery],
      '这只插座接电池。接入外部电源后，板上的充电芯片也通过这条线给电池充电。',
      net(v)+' 直达 '+t.endpoint(battery)+'，负极接地。插头能插入也要核对正负极顺序。',
      '不装就不能从这里接电池。即使只靠外部电源，也要验证断电后的功能。','复核电池规格、接头极性和充电要求。');
  }
}

function debugPoint(t:Trace){
  const {part,pins}=t;
  if(/CON_JST_SH_3PIN/.test(part.model)&&pins.some(ground)){
    const clk=pins.find(p=>/^SWD?CLK$/.test(net(p))),io=pins.find(p=>net(p)==='SWDIO');
    const host=clk&&io&&matchedHost(t,[clk,io]);
    if(host&&clk&&io&&distinct(clk,io))return t.make('程序下载和调试接口',[host,...t.near(io,logic)],
      '这里用两根信号线和一根地线连接调试器，方便给芯片写入程序、查看程序运行情况。',
      net(clk)+' 和 '+net(io)+' 接 '+t.owner(host).ref+'。这组接点没有单独引出目标板电源。',
      '少装会失去这个调试入口。先确认生产写程序和维修是否另有办法。','检查调试器电压参考和连接方向。');
  }
  if(pins.length!==1||part.model!=='TP')return;
  const x=pins[0],dev=t.near(x,(d,a)=>usb(d)&&dataPin(a))[0]??t.one(x,radio);
  if(!dev)return;
  const mismatch=/NFC\d/.exec(net(x))?.[0],conflict=mismatch&&!label(dev).includes(mismatch);
  const role=usb(t.owner(dev))?'USB 数据':mismatch?'近场通信引脚':'下载调试';
  if(!usb(t.owner(dev))&&!mismatch&&!/^SWD?(?:CLK|IO)$/.test(label(dev)))return;
  return t.make(role+'测试点',[dev],
    '这是给探针接触的位置，可以在这里查看信号。'+(conflict?'图上线的编号和芯片脚上写的编号不一样，测量前要查清对应关系。':''),
    net(x)+' 直连 '+t.endpoint(dev)+'。'+(conflict?'网名与脚名的 NFC 编号不一致，不据此确认天线接法。':'保留测试点和保留信号线是两件事。'),
    '去掉会少一个测试位置，不一定能省下采购费用。','核实测试夹具、调试步骤和阻抗要求。');
}

function startup(t:Trace){
  const {part,pins}=t;
  const r=resistance(part),sw=push(part);
  if(!r&&!sw||r&&pins.length!==2||new Set(pins.map(p=>p.net.id)).size!==2)return;
  const g=pins.find(ground),v=pins.find(high);
  for(const a of pins.filter(signal)){
    const b=pins.find(p=>p.net!==a.net)!;
    const cpu=t.one(a,radio);
    if(cpu&&g&&sw&&/BUTTON|SWITCH/.test(net(a)))return t.make('主控按键输入',[cpu],
      '按下时，按键把信号线接到地，电压降到接近零伏。松开以后，要靠其他电路或芯片内部把电压拉回去。',
      t.endpoint(cpu)+' 接 '+net(a)+'，按下时拉低。确认内部上拉和按键消抖设置。',
      '不装会失去这个手动输入。先确认菜单、配对或测试是否要用。','检查固件中的按键映射。');
    if(cpu&&g&&r&&/AIN\d+/.test(label(cpu))){
      const contact=t.one(a,edge);
      if(contact)return t.make('外接输入下拉',[contact,cpu],
        '外面没有接设备时，这颗电阻让信号线慢慢回到接近零伏，减少电压乱跳。',
        t.endpoint(contact)+' 与 '+t.endpoint(cpu)+' 同网。'+part.ref+' 下拉到地，阻值也会影响高阻信号源的测量。',
        '不装后空着的输入脚可能读到不稳定的数值。','确认输入模式、漏电和接入设备的输出能力。');
    }
    const run=t.one(a,(d,p)=>rp(d)&&/^[/!]?RUN$/.test(label(p)));
    if(run&&(sw&&g||r&&v))return t.make(sw?'主控复位按键':'主控运行脚上拉',[run],
      sw?'按下按钮，芯片的运行脚被接到地。松手后电压升回去，芯片重新启动。':'这颗电阻把芯片的运行脚拉高，让芯片在复位按钮松开后能继续运行。',
      t.endpoint(run)+' 为低电平复位输入。'+(sw?'按下将 '+net(a)+' 拉低。':part.ref+' 接到 '+net(b)+'，提供外部上拉。'),
      sw?'不装就少一个手动重启入口。':'不装会改变复位脚的偏置和抗干扰能力。','检查上电、手动复位和调试器控制。');
    const line=sw&&g?t.one(a,resistance):undefined;
    const pad=line?t.far(line):a;
    if(!pad||!signal(pad))continue;
    const flash=t.one(pad,(d,p)=>/SPIFLASH/i.test(id(d))&&label(p)==='SSEL');
    const master=t.one(pad,(d,p)=>rp(d)&&/QSPI_CS/.test(label(p)));
    if(!flash||!master)continue;
    const key=sw?a:t.near(b,push)[0];
    if(!key&&!v)continue;
    const pressed=key&&t.pinsOf(t.owner(key)).some(ground);
    if(!v&&!pressed)continue;
    return t.make(v?'启动闪存片选上拉':sw?'启动模式按键':'启动选择串联电阻',[flash,master,line,pad,key],
      v?'这颗电阻让存程序的芯片在没人控制时保持未选中状态。':'启动时按下这个按钮，可以把存储芯片的选择线拉低，让主控进入下载模式。',
      t.endpoint(master)+' 和 '+t.endpoint(flash)+' 共网。'+(v?'通过 '+part.ref+' 上拉到 '+net(v)+'。':'按键经 '+(line?t.owner(line).ref:part.ref)+' 拉低，启动后该线仍用于访问闪存。'),
      v?'拿掉会削弱片选线在启动时的稳定性。':'少装会断开这条手动选择路径，不能把共用的闪存线一起删掉。','核对启动采样时刻及其他程序下载办法。');
  }
}

function passive(t:Trace){
  const {part,pins}=t;
  if(pins.length!==2||!distinct(...pins)||!resistance(part))return;
  for(const a of pins){
    const b=pins.find(p=>p!==a)!;
    const cpu=signal(a)&&t.one(a,(d,p)=>radio(d)&&dataPin(p));
    const port=cpu&&t.one(b,(d,p)=>usb(d)&&label(p)===label(cpu));
    if(cpu&&port&&signal(b))return t.make('USB 数据线串联电阻',[cpu,port],
      '电脑和芯片传数据时，信号要经过这颗电阻。电阻能减轻电压快速变化时产生的反复波动。',
      t.endpoint(cpu)+' 经 '+part.ref+' 到 '+t.endpoint(port)+'。这是 USB 数据对中的一根，需同时核实另一根的阻值和驱动端要求。',
      '少装会断开这根数据线，短接又会改变信号质量。','核实收发器推荐阻值和两根信号的波形。');
    const gate=t.one(a,(d,p)=>/MOSFET/.test(id(d))&&label(p)==='G');
    if(gate&&high(b)){
      const d=t.owner(gate),src=t.by(d,/^S$/),out=t.by(d,/^D$/);
      if(src&&out&&ground(src)&&/BACKLIGHT/i.test(net(a)))return t.make('屏幕背光控制上拉',[gate,src,out],
        '芯片还没发出控制信号时，电阻先把开关管控制脚拉高，背光可能提前亮起。',
        t.endpoint(gate)+' 经 '+part.ref+' 上拉到 '+net(b)+'。源极接地，漏极接 '+net(out)+'，开关状态还受主控和栅极阈值影响。',
        '少装会改变刚开机时的背光状态。','核对使能电压和上电顺序。');
    }
    if(gate&&mos(t.owner(gate))&&t.by(t.owner(gate),/^S$/)?.net===b.net&&t.near(a,d=>/SWITCH_SPDT/.test(id(d))).length)
      return t.make('手动电源开关上拉',[gate,t.by(t.owner(gate),/^S$/)],
        '拨动开关断开时，电阻把控制脚拉回电源电压，使开关管关掉。',
        t.endpoint(gate)+' 通过 '+part.ref+' 接源极。拨动开关闭合到地时才拉低栅极。',
        '少装会使关断状态不可靠。','复核开关触点、栅源电压和上电过程。');
    const other=gate&&t.one(a,resistance),far=other&&t.far(other);
    if(gate&&mos(t.owner(gate))&&other&&far&&t.near(a).length===2&&(high(b)&&ground(far)||ground(b)&&high(far))){
      const u=high(b)?part:t.owner(other),l=ground(b)?part:t.owner(other);
      const r1=passiveValue(u.value,'R'),r2=passiveValue(l.value,'R');
      const src=t.by(t.owner(gate),/^S$/),out=t.by(t.owner(gate),/^D$/);
      if(src&&out&&distinct(src,out,a)&&r1&&r2)return t.make('电源切换栅极分压',[gate,other,far,src,out],
        '两颗电阻分配输入电压，中间的电压控制电源开关。它会影响哪一路电源接通。',
        t.endpoint(gate)+' 在 '+u.ref+'、'+l.ref+' 中点。忽略栅极漏电，V栅 ≈ '+net(high(b)?b:far)+' × '+l.value+' / ('+u.value+' + '+l.value+') ≈ 输入的 '+Number((100*r2/(r1+r2)).toPrecision(4))+'%。还需相对源极 '+net(src)+' 判断。',
        '少焊会改变开关条件，可能引起供电切换异常。','核实所有供电组合和反向电流。');
    }
    const xo=t.one(a,(d,p)=>rp(d)&&label(p)==='XOUT');
    const xt=xo&&t.one(b,d=>/CRYSTAL|XTAL/i.test(id(d)));
    const end=xt&&t.far(xt);
    const xi=end&&t.one(end,(d,p)=>d===t.owner(xo!)&&label(p)==='XIN');
    if(xo&&xt&&xi)return t.make('晶体振荡回路串联电阻',[xo,xt,end,xi],
      '芯片和晶体一起产生稳定的节拍。这颗电阻串在其中，限制送给晶体的能量。',
      t.endpoint(xo)+' 经 '+part.ref+' 和 '+t.owner(xt).ref+' 返回 '+t.endpoint(xi)+'。阻值影响驱动功率和起振余量。',
      '留空会断开这个节拍回路，短接又可能让晶体承受过大的驱动。','核对晶体驱动限制、启动时间和负载电容。');
    const lights=t.near(a,(d,p)=>/^LED/i.test(d.model)&&label(p)==='A');
    const host=lights.length===2&&t.one(b,radio);
    if(host&&lights.every(p=>{const k=t.far(p);return k&&ground(k)&&label(k)==='K';}))
      return t.make('两只并联灯共用限流电阻',[...lights,host,...lights.map(p=>t.far(p))],
        '两盏灯共用一颗电阻。它限制的是总电流，两盏灯分到的电流不一定一样。',
        t.endpoint(host)+' 经 '+part.ref+' 接 '+lights.map(p=>t.owner(p).ref).join('、')+' 的并联正端。不能假定均流。',
        '拿掉电阻会让两盏灯都失去这条通路，不能只算一盏。','复核驱动能力和两颗灯各自的电流。');
  }
}

export function modulePaths(t:Trace){
  const {pins,part}=t;
  if(part.excluded)return;
  const known=moduleDevice(t)??debugPoint(t)??startup(t)??passive(t);
  if(known)return known;
  if(/SWITCH_DPDT/.test(part.model)&&pins.length===6){
    const [p,q,a,b,c,d]=['P1','P2','O1','O2','S1','S2'].map(n=>byName(pins,new RegExp('^'+n+'$')));
    if(p&&q&&a&&b&&c&&d&&distinct(p,q,a,b)&&a.net===d.net&&b.net===c.net&&[p,q,a,b].every(signal))
      return t.make('双路交叉切换',[],
        '拨到另一边时，两根信号线的去向会互换。这样可以改变收发线的对应关系。',
        net(p)+'、'+net(q)+' 分别在 '+net(a)+' 与 '+net(b)+' 之间交叉选择，实际收发方向还要核对程序。',
        '留空会同时切断两条路，不能只拿掉开关而保留原来的连通。','检查开关两个位置和串口收发方向。');
  }
  if(/DCBARREL/.test(part.model)&&pins.some(ground)){
    const p=byName(pins,/^PWR$/),d=p&&t.one(p,(d,p)=>/DIODE/.test(id(d))&&label(p)==='A');
    if(p&&d&&signal(p))return t.make('外接直流电源插座',[d,t.far(d)],
      '外接电源从这里进来，电流先经过一颗二极管，再送到后面的电路。',
      t.endpoint(p)+' 接 '+t.endpoint(d)+'。插座的机械切换端和电源极性要按实物定义确认。',
      '不装会失去这一路直流输入，其他电源能否代替还要看电压和电流。','核实适配器和其他供电路径。');
  }
}
