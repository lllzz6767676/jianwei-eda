import {Trace,type Pin,ground,high,signal,id,distinct,net,label,resistance,bridge,logic,resetLabel,irqLabel} from './branch-context';
import {kind} from './explanations';
import {passiveValue} from './calculations';

const select=(s:string)=>/(?:^|[_!~/])(?:CS|NCS|CSB)(?:[!/_]|$)/i.test(s);
const enc=/ENCODER|旋转编码器/i;
const oled=/OLED|SSD130[569]/i;

function timing(t:Trace,x:Pin){
  const cap=t.one(x,(d,p)=>kind(d)==='capacitor'&&!!t.far(p)&&ground(t.far(p)!));
  if(!cap)return;
  const c=t.owner(cap),r=passiveValue(t.part.value,'R'),f=passiveValue(c.value,'C');
  const seconds=r&&f?r*f:undefined;
  let text='与 '+c.ref+' 构成 RC 网络。';
  if(seconds&&Number.isFinite(seconds)){
    const [n,u]=seconds>=1?[seconds,'s'] as const:seconds>=.001?[seconds*1e3,'ms'] as const:[seconds*1e6,'µs'] as const;
    text+='仅按图上两件的标称值，τ = '+t.part.ref+' × '+c.ref+' = '+t.part.value+' × '+c.value+' ≈ '+Number(n.toPrecision(4))+' '+u+'。';
  }
  return {cap,end:t.far(cap),text};
}

function steering(t:Trace,x:Pin,y:Pin){
  const j=t.one(x,bridge);
  if(!j||t.near(x).length!==1)return;
  const link=t.owner(j),pads=t.pinsOf(link),center=pads.find(a=>a.endpoint.pin==='2');
  if(pads.length===2){
    const v=t.far(j);
    const chip=t.one(y,logic);
    if(!v||!high(v)||!chip||!irqLabel(net(y))||!signal(y))return;
    return t.make('可断开的中断上拉',[j,v,chip],
      '芯片可以用这根线提醒主机。焊桥 '+link.ref+' 接通时，这颗电阻让没人拉低的信号线保持高电压。',
      t.endpoint(chip)+' 所在的 '+net(y)+' 通过 '+t.part.ref+' 和 '+link.ref+' 接到 '+net(v)+'，中断功能仍取决于程序。',
      '焊桥断开或少焊电阻，这一路都拉不高。如果没有其他上拉，主机可能收到错误提醒。','检查焊桥、输入模式和外部上拉。');
  }
  if(pads.length!==3||!center||center.net===x.net||!distinct(...pads)||!distinct(...pads,y))return;
  if(signal(center)&&(ground(y)||high(y))){
    const chip=t.one(center,(d,p)=>logic(d)&&/^(?:SDO\/)?(?:SA0|ADR|ADDR|A[01])$/.test(label(p)));
    const arm=pads.find(p=>p!==center&&p.net!==x.net)!;
    const peer=t.one(arm,resistance),other=peer&&t.far(peer);
    if(!chip||!peer||!other||!(high(y)?ground(other):high(other)))return;
    const level=high(y)?'高':'低';
    return t.make('地址选择焊桥的'+level+'电平支路',[j,center,chip,arm,peer,other],
      '多颗芯片共用两根通信线时，主机靠地址区分它们。把焊桥接到这一边，电阻就把地址脚拉'+level+'。',
      link.ref+' 中点接 '+t.endpoint(chip)+'。选中本侧才会经 '+t.part.ref+' 接 '+net(y)+'，另一侧经 '+t.owner(peer).ref+' 接 '+net(other)+'。未由封装名推定当前焊桥位置或地址。',
      '少装会失去这一档地址选择。若焊桥刚好选了这边，芯片可能不再回应原来的地址。','核对接口模式、焊桥实际位置和软件设置的地址。');
  }
  const bus=/(?:^|\/)(SCL|SDA)(?:$|\/)/i.exec(net(y))?.[1]?.toUpperCase();
  if(!high(center)||!signal(y)||!bus)return;
  const peer=t.near(y,(d,p)=>logic(d)||oled.test(id(d))||label(p)===bus)[0];
  const arm=pads.find(p=>p!==center&&p.net!==x.net)!;
  const other=t.one(arm,resistance),end=other&&t.far(other);
  if(!peer||!other||!end||!new RegExp('(?:^|/)'+(bus==='SCL'?'SDA':'SCL')+'(?:$|/)','i').test(net(end)))return;
  const hasMode=oled.test(id(t.owner(peer)));
  return t.make('经焊桥接入的总线'+(bus==='SDA'?'数据':'时钟')+'上拉',[j,center,peer,arm,other,end],
    '在两线通信模式下，'+(bus==='SDA'?'这根线传数据。':'这根线给出读写节奏。')+'焊桥 '+link.ref+' 接通这一侧时，电阻让信号在被放开后回到高电压。',
    t.endpoint(peer)+' 的 '+net(y)+' 通过 '+t.part.ref+' 接到 '+t.endpoint(j)+'。焊桥接向 '+net(center)+' 才提供 I²C 上拉，另一路是 '+net(end)+'。'+(hasMode?'显示器端口可复用，要先核实接口模式。':''),
    '拆掉后少了这一路上拉。没有别处的电阻帮忙，通信可能中断。','复核两侧焊桥、其他上拉的并联阻值和信号上升时间。');
}

function encoder(t:Trace,x:Pin,y:Pin){
  const sw=t.one(x,d=>enc.test(id(d)));
  if(!sw||!signal(x)||t.part.excluded&&!/^-[RGB]$/.test(label(sw)))return;
  const c=t.owner(sw),plus=t.by(c,/^\+$/),common=t.by(c,/^C$/),ch=label(sw);
  if(!common||!ground(common)||!t.by(c,/^A$/)||!t.by(c,/^B$/))return;
  if(ch==='SW'&&ground(y)&&plus&&high(plus)){
    const cpu=t.one(x,logic);
    if(cpu)return t.make('旋钮按键下拉',[sw,cpu,plus],
      '旋钮除了能转，还能按。松开时，电阻把按键信号拉到接近零伏，方便芯片分辨是否按下。',
      t.endpoint(sw)+' 与 '+t.endpoint(cpu)+' 共网，'+t.part.ref+' 提供按键下拉。该脚与旋转用的 A、B 脚分开。',
      '少焊后若没有其他下拉，松开时也可能被读成按下。','核对按键触点、内部下拉和松开电压。');
  }
  if(/^[AB]$/.test(ch)){
    if(high(y))return t.make('旋转编码器 '+ch+' 相上拉',[sw,common],
      '转动旋钮时，两组触点先后通断，芯片靠这个先后顺序判断转向。这颗电阻让其中一组触点断开时，电压能升回去。',
      t.endpoint(sw)+' 由 '+net(y)+' 上拉，公共触点 '+t.endpoint(common)+' 接地。'+ch+' 相触点闭合时拉低。',
      '没有其他上拉时，少焊可能导致漏计步数或认错方向。','复核两相信号顺序、内部上拉和最高转速。');
    const cpu=t.one(y,logic),rc=timing(t,y);
    if(rc&&cpu&&signal(y))return t.make('旋转编码器 '+ch+' 相滤波',[sw,common,cpu,rc.cap,rc.end],
      '旋钮里的金属触点刚碰上时，可能接通又弹开好几次。这颗电阻和电容让电压变化慢一点，减少把一步读成好几步的机会。',
      t.endpoint(sw)+' 经 '+t.part.ref+' 到 '+t.endpoint(cpu)+'，'+rc.text+'实际充放电时间还受上拉电阻和触点状态影响。',
      '留空会断开这一路信号，可能无法判断转向。短接会削弱滤波。','核对最高转速、触点抖动和程序采样间隔。');
  }
  if(!plus||!high(plus)||!/^-[RGB]$/.test(ch)||!distinct(plus,x))return;
  const color=ch==='-R'?'红':ch==='-B'?'蓝':'绿';
  if(t.part.excluded&&ground(y)){
    const r=t.one(x,resistance),other=r&&t.far(r),cpu=other&&t.one(other,logic);
    if(r&&cpu&&other&&signal(other))return t.make('预留的'+color+'灯对地电阻',[sw,plus,r,other,cpu],
      '图上标明这颗电阻不装。它给旋钮的'+color+'灯留了一条可以单独通到地的路。现在控制灯的线还经过 '+t.owner(r).ref+'。',
      '此位标记不装（DNP），不能把它计作已接通。'+t.endpoint(sw)+' 仍经 '+t.owner(r).ref+' 接 '+t.endpoint(cpu)+'。',
      '按图留空不会切断原来的控制线。补装反而可能让灯微亮，或增加耗电。','核对实装状态、亮度和关灯时的电流。');
  }
  const cpu=t.one(y,logic);
  if(!t.part.excluded&&cpu&&signal(y)&&distinct(plus,y)){
    const isp=t.near(y,d=>/AVR_SPI_PROG/i.test(id(d)))[0];
    return t.make('旋钮'+color+'灯串联电阻',[sw,plus,cpu,isp],
      '旋钮里装着几种颜色的灯。这颗电阻串在'+color+'灯上，点亮时限制流过它的电流。',
      '公共正端接 '+net(plus)+'，'+t.endpoint(sw)+' 经 '+t.part.ref+' 接 '+t.endpoint(cpu)+'，由控制端吸收电流。'+(isp?'该线和 '+t.endpoint(isp)+' 共用，需检查编程时的负载。':''),
      '留空会断开这一路控灯信号，混出的颜色也会变。不能用导线代替限流电阻。','核对各色灯压降和驱动脚允许的电流。');
  }
}

export function biasReading(t:Trace){
  const {pins,part}=t;
  if(!resistance(part)||pins.length!==2||!distinct(...pins))return;
  for(const [x,y] of [pins,[pins[1],pins[0]]]){
    if(!signal(x))continue;
    const knob=encoder(t,x,y);
    if(knob)return knob;
    if(part.excluded)continue;
    const jm=steering(t,x,y);
    if(jm)return jm;
    if(!high(y)&&!ground(y))continue;
    const display=t.one(x,d=>oled.test(id(d)));
    if(display){
      if(ground(y)&&label(display)==='IREF')return t.make('显示屏电流基准',[display],
        '屏幕用这颗电阻设定发光电流的基准。它会影响亮度，也影响耗电。',
        t.endpoint(display)+' 通过 '+part.ref+' 接地。实际像素电流还取决于屏幕内部电路和对比度设置。',
        '不焊会丢掉这个基准，显示可能异常。不要直接换成导线。','核对显示屏控制器的 IREF 推荐值及允许范围。');
      const b=t.one(x,bridge),far=b&&t.far(b);
      if(high(y)&&/D\/!?C/.test(label(display))&&b&&far&&ground(far))return t.make('显示屏模式相关的地址上拉',[display,b,far],
        '电阻平时把这个脚拉高，焊桥接通后可以把它拉低。屏幕用两根线通信时，这个电平通常用来选择地址。',
        t.endpoint(display)+' 由 '+net(y)+' 上拉，'+t.owner(b).ref+' 可将它拉低。I²C 模式检查地址位，SPI 模式检查数据与命令选择。',
        '少焊后若焊桥也断开，这个脚的电压可能不确定，主机就可能找不到屏幕。','复核接口模式、焊桥位置及程序地址。');
    }
    const gate=t.one(x,(d,p)=>/MOSFET[-_]N|AO340[06]/i.test(id(d))&&label(p)==='G');
    const source=gate&&t.by(t.owner(gate),/^S$/);
    if(ground(y)&&gate&&source&&ground(source))return t.make('低端开关栅极下拉',[gate,source],
      '控制线没有接好或芯片刚通电时，这颗电阻把开关的控制脚拉到接近零伏，让负载默认关着。',
      t.endpoint(gate)+' 通过 '+part.ref+' 下拉，源极接地。该电阻还为栅极电荷提供释放通路。',
      '少装后控制脚可能留下电荷，让负载在不该工作时通电。','核对上电、断电和控制线拔掉时的栅极电压。');
    const cpu=display??t.one(x,logic);
    if(!cpu)continue;
    const chip=t.owner(cpu),pin=label(cpu),point=t.endpoint(cpu);
    const other=t.one(x,resistance),rail=other&&t.far(other);
    if(other&&rail&&t.near(x).length===2&&/^(?:AD(?:C)?\d+|AIN\d+)(?:[(\/_]|$)/.test(pin)&&
      (high(y)&&ground(rail)||ground(y)&&high(rail))){
      const top=high(y)?part:t.owner(other),bottom=ground(y)?part:t.owner(other),vin=high(y)?y:rail;
      const r=passiveValue(top.value,'R'),s=passiveValue(bottom.value,'R');
      if(r&&s&&r>0&&s>0)return t.make('电压采样分压器'+(part===top?'上臂':'下臂'),[cpu,other,rail],
        '两颗电阻把电源电压按比例变小，让芯片从中间的接点测量。忽略测量时吸取的电流，这里约为输入电压的 '+Number((100*s/(r+s)).toPrecision(3))+'%。',
        top.ref+' 与 '+bottom.ref+' 分压到 '+point+'。按图上标称值，V中 = '+net(vin)+' × '+bottom.value+' / ('+top.value+' + '+bottom.value+') ≈ '+Number((s/(r+s)).toPrecision(5))+' × '+net(vin)+'。未计采样负载，不能据此确认程序已启用 ADC。',
        part===top?'少焊后断开这条采样输入，测量可能接近零。':'少焊后中点可能被拉到接近输入电压，超过芯片允许的电压。','核对输入范围、采样时间、漏电及电阻误差。');
    }
    if(ground(y)&&/^A[01]$/.test(pin)&&/INA(?:219|226)/i.test(id(chip))){
      const j=t.one(x,bridge),v=j&&t.far(j);
      if(j&&v&&high(v))return t.make('采样芯片地址下拉',[cpu,j,v],
        '这颗电阻给芯片选地址。焊桥断开时，这只脚接近零伏。接通焊桥就能换成高电压。',
        point+' 由 '+part.ref+' 下拉，'+t.owner(j).ref+' 可改接 '+net(v)+'。地址还取决于其他地址位。',
        '如果焊桥断开又没装电阻，主机可能找不到芯片。','检查地址组合、焊桥和主机实际访问的地址。');
    }
    if(ground(y)&&/(^|[~!_/])BOOT\d*(?:\(|$)/.test(pin)){
      const cap=t.one(x,d=>kind(d)==='capacitor'),far=cap&&t.far(cap),rts=far&&t.one(far,(_,p)=>/RTS/.test(label(p)));
      if(cap&&far&&rts&&signal(far))return t.make('启动模式下拉',[cpu,cap,far,rts],
        '平时这颗电阻把启动选择脚拉低。电脑发来的信号发生变化时，旁边的电容可以让这个脚的电压短暂变化。',
        point+' 通过 '+part.ref+' 下拉，'+t.owner(cap).ref+' 另一端接 '+t.endpoint(rts)+'，属于交流耦合，不能按接地电容计算上电延时。',
        '少装可能让板子开机时进错模式，或影响自动下载程序。','复核启动采样时刻、内部拉电阻和下载控制时序。');
    }
    if(!high(y))continue;
    if(pin==='EN'&&/REG|AP2112|LDO/i.test(id(chip))&&t.pinsOf(chip).some(z=>/^(IN|VIN)$/.test(label(z))&&z.net===y.net))
      return t.make('稳压器使能上拉',[cpu,t.by(chip,/^(IN|VIN)$/)],
        '电源接上时，这颗电阻把稳压器的开关脚拉高。外部控制线也能把它拉低。',
        point+' 经 '+part.ref+' 上拉到稳压器输入 '+net(y)+'，实际启动还取决于输入电压和使能阈值。',
        '没有其他控制信号时，少焊可能导致稳压器不开启，后面一整路都没电。','检查外部控制线状态、内部偏置和 EN 开启阈值。');
    const isp=t.near(x,(d,p)=>/AVR_SPI_PROG/.test(id(d))&&p.endpoint.pin==='5')[0];
    if(resetLabel(pin)&&/!|^N|#|_N$/.test(pin)||isp&&resetLabel(net(x))&&/ATTINY/i.test(id(chip))){
      const rc=timing(t,x);
      return t.make('复位上拉'+(rc?'与充电延时':''),[cpu,isp,rc?.cap,rc?.end],
        '把复位线拉低可以让芯片重新启动。这颗电阻让复位线在松开后升回高电压。'+(rc?'还要给电容充电，所以电压会慢慢升高。':''),
        point+' 由 '+net(y)+' 经 '+part.ref+' 上拉。'+(rc?rc.text+'实际复位时长还要看输入阈值。':'复核上电电压和复位释放阈值。'),
        '少装后若没有别的上拉，芯片可能一直处在复位状态。','复核输入极性、拉电阻和复位波形。');
    }
    const drain=t.one(x,(d,p)=>/MOSFET[-_]N/i.test(id(d))&&label(p)==='D');
    const src=drain&&t.by(t.owner(drain),/^S$/),g=drain&&t.by(t.owner(drain),/^G$/);
    const far=src&&t.one(src,(d,p)=>logic(d)&&(irqLabel(label(p))||select(label(p))));
    if(drain&&src&&g&&far&&distinct(x,y,src,g)&&t.near(g,d=>d===t.owner(far)).some(p=>/^V(?:DD|CC)/.test(label(p)))){
      const cs=select(label(far));
      if(!(cs?select(net(x)):irqLabel(net(x))))continue;
      return t.make((cs?'片选':'中断')+'电平转换上拉',[cpu,drain,src,g,far],
        '这根线在两边的芯片之间传递'+(cs?'选中设备的信号。':'事件提醒。')+'两侧各有自己的电源，这颗电阻帮本侧恢复到高电压。',
        point+' 和 '+t.endpoint(drain)+' 同网，由 '+net(y)+' 上拉。开关管另一侧接 '+t.endpoint(far)+'，栅极接 '+net(g)+'。两侧的上拉不能当作直接并联。',
        '去掉可能让这一侧的信号升不上去，另一侧的电阻不一定能补上。','核实两侧供电、上拉方式和电平转换波形。');
    }
    if(drain)continue;
    if(select(pin))return t.make('片选上拉',[cpu],
      '芯片靠这只脚判断主机是否在叫它。这颗电阻让这只脚在没人控制时保持高电压。',
      point+' 经 '+part.ref+' 上拉到 '+net(y)+'。低有效片选在空闲时解除选中，部分器件也用该脚决定通信模式。',
      '少焊后它可能在开机时被误选中，或选错通信方式。','核对芯片的接口模式、片选极性和内部上拉。');
    if(irqLabel(pin)||irqLabel(net(x))&&t.near(x,d=>/CONN_01/.test(id(d))).length)return t.make('报警或中断上拉',[cpu],
      '芯片能用这根线提醒主机。这颗电阻让信号线在没人拉低时回到高电压，主机才能分辨下一次变化。',
      point+' 所在的 '+net(x)+' 经 '+part.ref+' 接 '+net(y)+'。若输出只能主动拉低，就需要上拉来恢复高电平，实际触发条件看器件配置。',
      '少装且没有其他上拉时，主机可能漏掉提醒或读到错误信号。','核实输出模式、上拉电压及主机输入阈值。');
  }
}
