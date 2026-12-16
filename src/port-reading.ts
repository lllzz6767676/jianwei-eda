import {type Pin,Trace,byName,distinct,ground,high,id,label,logic,net,signal,irqLabel,resetLabel,resistance} from './branch-context';
import {busLabel} from './i2c-signals';

export function portReading(t:Trace){
  const {part:c,pins:p}=t, model=id(c),ref=c.ref;
  if(c.excluded)return;
  const pad=(n:number)=>p.find(a=>a.endpoint.pin===String(n));
  const contact=(a:Pin)=>!/^(?:MT|MOUNT|SHIELD|TAB)\d*$/i.test(label(a));
  const g=p.find(a=>contact(a)&&ground(a)),v=p.find(a=>contact(a)&&(high(a)||/^VCCIO$/i.test(net(a))&&/^V\+$/.test(label(a))));
  const onPin=(x:Pin)=>t.one(x,logic)??t.near(x,(d,p)=>logic(d)&&resetLabel(label(p)))[0];
  const named=(pattern:RegExp)=>p.find(a=>pattern.test(net(a)));

  if(p.length===1&&/CONN_0?1\b|single[- ]pin|单针/i.test(model)){
    const x=p[0],chip=onPin(x);
    if(g&&t.near(g).length)return t.make('地线引出点',[],
      '这是把板上的地线引到外面的位置。测量电压时，表笔需要一个共同的零点，这里就能接地。',
      ref+' 只有一个接地端，可供外接电路或测量共地。图纸不说明它是否需要焊针。',
      '不焊接针，板内其他地线仍然相连，但这里就少一个方便接线的位置。','核对测试夹具以及外接信号的回流接点。');
    if(!chip||!signal(x))return;
    const point=t.endpoint(chip);
    if(resetLabel(label(chip)))return t.make('复位脚引出点',[chip],
      '这一个接点把芯片的复位脚引了出来，外面可以从这里让芯片重新启动。',
      ref+' 与 '+t.near(x,(d,p)=>logic(d)&&resetLabel(label(p))).map(a=>t.endpoint(a)).join('、')+' 同网，外接复位可能影响线上所有器件。',
      '不焊接针就少了从这里复位的办法，其他复位电路不会因此被拆掉。','核对下载器、外接按键及调试夹具是否需要此点。');
    if(irqLabel(label(chip))||irqLabel(net(x))){
      const alert=/ALERT/i.test(net(x)+label(chip));
      const temp=/TMP10[0-9]|TEMPERATURE/i.test(id(t.owner(chip)));
      const explicit=irqLabel(label(chip));
      const bias=t.near(x,resistance)[0];
      return t.make(alert?'报警信号引出点':'中断信号引出点',[chip,bias],
        (explicit?'芯片可以通过这根线通知外面的电路，有事件需要处理。':'这根线标作提醒信号，可以把芯片的通知送到外面，实际是否发送要看程序。')+
        (alert&&temp?'例如，温度报警是否启用取决于传感器设置。':''),
        point+' 接到 '+ref+'。'+(explicit?'器件引脚标有提醒功能。':'图上名称提示中断用途，控制器脚仍可复用。')+(bias?'同网还有 '+t.owner(bias).ref+'。':''),
        '不焊接针后，外部就不方便从这里接收提醒。通过其他线定时读取数据是否可行，要看程序。','确认信号极性、拉电阻和主机采用中断还是轮询。');
    }
  }

  if(/AVR[_ -]SPI[_ -]PROG|AVR.{0,12}ISP/i.test(model)&&p.length===6&&distinct(...p)){
    const [miso,supply,clk,mosi,rst,ret]=[1,2,3,4,5,6].map(pad);
    if(miso&&supply&&clk&&mosi&&rst&&ret&&ground(ret)&&high(supply)&&[miso,clk,mosi,rst].every(signal)&&
      (resetLabel(net(rst))||t.near(rst,(_,q)=>resetLabel(label(q))).length)){
      const device=t.near(rst,dev=>logic(dev)&&/AT(?:TINY|MEGA)|AVR/i.test(id(dev))).find(r=>
        [miso,clk,mosi].every(a=>t.near(a,d=>d===t.owner(r)).length===1));
      if(device){
        const dev=t.owner(device),shared=[clk,mosi,miso].filter(a=>t.near(a,d=>d!==dev).length);
        return t.make('控制器在板编程接口',[device,...[miso,clk,mosi].flatMap(a=>t.near(a,d=>d===dev))],
          '这是给控制芯片写入程序的接口。即使产品平时不用，第一次写程序或以后维修时也可能用到。',
          ref+' 是 '+dev.ref+' 的 AVR ISP 接口。时钟接 '+net(clk)+'，写入和读出分别走 '+net(mosi)+'、'+net(miso)+'，复位接 '+net(rst)+'。'+
          (shared.length?'这些线还接有其他负载，烧录时检查是否会对拉。':''),
          '不焊排针会失去这里的插接方式。先确认能用别的办法写程序。','确认烧录方式、复位功能、目标电压与共用引脚。');
      }
    }
  }
  const bus=(line:'SDA'|'SCL')=>p.find(a=>{
    const nl=busLabel(net(a)),pl=busLabel(label(a));
    if(nl&&nl.line!==line||pl&&pl.line!==line)return false;
    return (nl?.line===line||pl?.line===line)&&signal(a)&&t.near(a).length>0;
  });
  const data=bus('SDA'),clock=bus('SCL');
  if(data&&clock&&distinct(data,clock)){
    if(/QWIIC[_ -]CONNECTOR/i.test(model)&&pad(1)===g&&pad(2)===v&&pad(3)===data&&pad(4)===clock&&
      g&&v&&distinct(g,v,data,clock)){
      const peer=t.near(data,logic).find(a=>t.near(clock,d=>d===t.owner(a)).length);
      if(peer)return t.make('两线通信与供电接口',[peer,...t.near(clock,d=>d===t.owner(peer))],
        '这个插座给外接设备送电，还用两根线传数据和读写节拍。板上已有设备和它共用这两根线。',
        ref+' 引出 '+net(data)+'、'+net(clock)+'、'+net(v)+' 和地。两条通信线同时接到 '+t.owner(peer).ref+'。接口供电和总线上拉需分别确认。',
        '少装会失去这个外接入口。不能因为不用插座就删掉共用的通信线。','确认供电方向、其他总线设备和接线顺序。');
    }
    if(/FEATHERWING|HEADER[-_ ]?1X/i.test(model)&&named(/^USB$/i)&&named(/^VBAT$/)&&named(/^EN$/)){
      const companion=t.near(data,d=>/FEATHERWING|HEADER[-_ ]?1X/i.test(id(d))).find(q=>
        t.near(clock,d=>d===t.owner(q)).length);
      if(companion){
        const iface=/FEATHERWING/i.test(model);
        return t.make(iface?'主机扩展板接口':'主机侧扩展排针',[companion,named(/^EN$/),named(/^VBAT$/)],
          '这里用来把扩展板和主板接在一起。除了传数据的两根线，还带有电源和控制信号。',
          ref+' 与 '+t.owner(companion).ref+' 共用 '+net(data)+'、'+net(clock)+'，另引出 USB、VBAT 和 EN。'+
          (iface?'这是主机接口符号，先确认它和排针在装配清单中如何对应。':'只看这排无法确认供电方向或机械固定方式。'),
          '拿掉它可能让两块板之间的连接中断。先查清哪些接点用来供电和固定。','对照主机安装方向、排针和实际供电连接。');
      }
    }
    if(v&&g&&(!/STEMMA/i.test(model)||/^(?:GND|VSS)$/.test(label(g))&&/^(?:V\+|VDD|VIN|VCC)$/.test(label(v)))&&/STEMMA[_ -]I2C|I2C[_ -]STANDARD|QWIIC[_ -]CONNECTOR/i.test(model)&&distinct(v,g,data,clock)){
      const peers=t.near(data,d=>/STEMMA|I2C[_ -]STANDARD|QWIIC/i.test(id(d))).filter(a=>
        [clock,v,g].every(x=>t.pinsOf(t.owner(a)).some(z=>z.net===x.net)));
      const peer=peers[0],level=t.near(data,d=>/MOSFET|BSS138/i.test(id(d)))[0];
      const pwr=net(v);
      return t.make('两线通信与供电接口',[peer,level,...t.near(clock).slice(0,2)],
        '这个接口用两根线通信，一根传数据，另一根提供时钟，还接着 '+pwr+' 和地。'+
        (level?'外形相同的插座也可能接在不同电压的一侧，不能直接互相替代。':peer?'图上还有接口接在这四根线上，但插头尺寸和使用位置仍要确认。':''),
        ref+' 引出 I²C 总线的 '+net(data)+'、'+net(clock)+'，还接到 '+pwr+' 和地。'+
        (level?'数据侧接 '+t.endpoint(level)+'，需区分电平转换的两侧。':peer?'与 '+t.owner(peer).ref+' 共享四个网络，未据此假定线序、线束或供电可替代。':'检查供电方向和上拉来源。'),
        '不装就少了从这里接电或传数据的入口。先确认供电和下一个设备是否经过这里。','核对针序、总线电压、接线方式和调试用途。');
    }
    if(v&&g&&/\bATECC(?:108|508|608)/i.test(model)&&distinct(v,g,data,clock)){
      const ambiguous=/ATECC108/i.test(model)&&/ATECC608/i.test(model);
      return t.make('身份认证芯片',[...t.near(data).slice(0,1),...t.near(clock).slice(0,1)],
        '这颗芯片可帮设备证明自己的身份。主控通过两根通信线向它发出请求、读取结果。',
        ref+' 属于 ATECC 系列，供电接 '+net(v)+'，两线接口接 '+net(data)+' 和 '+net(clock)+'。'+
        (ambiguous?'符号名和数值栏分别写了 ATECC108 与 ATECC608，不能仅凭符号确定实装型号。':'实际配置需核对器件与固件。'),
        '如果程序启动或联网时要验证身份，不装可能让这一步失败。','核对物料型号、已启用的认证功能与主机依赖。');
    }
  }

  if(p.length===2&&distinct(...p)&&/TERMBLOCK|TERM(?:INAL)?[-_ ]?BLOCK|接线端子/i.test(model)){
    for(const a of p){
      const b=p.find(p=>p!==a)!;
      const plus=t.one(a,(d,x)=>/^V?IN\+$/.test(label(x))&&/INA(?:219|226|228)(?!\d)/i.test(id(d)));
      if(!plus)continue;
      const minus=t.one(b,(d,x)=>d===t.owner(plus)&&/^V?IN-$/.test(label(x)));
      const r=t.one(a,d=>resistance(d)&&t.pinsOf(d).some(e=>e.net===b.net));
      if(!r||!minus)continue;
      return t.make('被测电流接线端子',[plus,minus,r],
        '这两个接点要接在被测电流经过的路上。电流从一端进，经过 '+t.owner(r).ref+' 再从另一端出，芯片测电阻两端的电压差。',
        ref+' 引出 '+t.owner(plus).ref+' 的差分输入和 '+t.owner(r).ref+' 的两端。端子两侧之间已有采样电阻，不能按普通电源正负端理解。',
        '不焊端子就不能在这里夹线。需要测电流时，先确认是否还有合适的接线位置。','核对外接方向、端子载流能力和采样电阻额定功率。');
    }
  }
  if(/(?:SWITCH|SPST)[_ -]TACT|TACTILE/i.test(model)&&g&&new Set(p.map(a=>a.net.id)).size===2){
    const rst=p.find(x=>signal(x)&&resetLabel(net(x)));
    const chip=rst&&t.near(rst,(_,a)=>resetLabel(label(a)))[0];
    if(chip)return t.make('手动复位按键',[chip],
      '按下按钮，会把复位线接到地，让主板重新启动。松开后要靠板上的其他电路把电压升回去。',
      ref+' 跨接 '+net(chip)+' 与地，另一端引到 '+t.endpoint(chip)+'。多个焊脚归属同一对网络。',
      '不装会少一个手动重启的按钮，调试或下载程序需要它时应保留。','复核按键触点、主机的复位极性和松开后的上拉。');
  }
  if(/VREG|LDO|REGULATOR|稳压/i.test(model)&&g){
    const input=byName(p,/^(VIN|IN)$/),out=byName(p,/^(VOUT|OUT)$/),en=byName(p,/^(EN|ENABLE)$/);
    if(input&&out&&en&&distinct(input,out,g)&&input.net===en.net&&high(input)&&high(out)&&t.near(out).length)
      return t.make('常使能稳压输出',[...t.near(out).slice(0,2)],
        '这个稳压器把输入电压调到板上另一组零件需要的电压。开关控制脚接在输入电源上，通电时通常就开始工作。',
        '稳压器 '+ref+' 从 '+net(input)+' 向 '+net(out)+' 供电，EN 与输入同网。网名只代表标称电压，实际输出还取决于压差和负载。',
        '不装会少掉这路供电。直接用导线代替可能把输入电压送到低压器件上。','核实实装稳压器、输入范围、负载和温升。');
  }
  if(/CON_JST|JST[ -]?PH|Leiterplattenklemme|TERMBLOCK/i.test(model)&&v){
    const x=p.find(a=>signal(a)&&t.near(a,(d,b)=>/MOSFET[-_]N|AO34/i.test(id(d))&&/^[DG]$/.test(label(b))).length);
    const q=x&&t.near(x,(d,b)=>/MOSFET[-_]N|AO34/i.test(id(d))&&/^[DG]$/.test(label(b)))[0];
    if(x&&q&&t.pinsOf(t.owner(q)).some(a=>ground(a)&&label(a)==='S')){
      const input=label(q)==='G';
      if(input&&!g||!input&&g||p.some(a=>a.net!==v.net&&a.net!==x.net&&a.net!==g?.net))return;
      const loss=input?'不装就不能通过这个插座送入控制信号和电源。':'不装后就不能从这里接负载。';
      return t.make(input?'负载开关控制输入':'受控负载接线端子',[q],
        input?'这个插座把电源和控制信号送进板子。控制线上的电压能决定开关管是否导通。':
        '外接负载接在这两端。开关管导通后，电流能经过负载和开关管回到地。',
        net(x)+' 直连 '+t.endpoint(q)+'，另一侧是 '+net(v)+'。'+(input?'控制脚驱动栅极，需与板子共地。':'该端为低端开关的漏极，不能当成固定地线。'),
        loss,'核对供电和控制电平、外接方向以及替代接点。');
    }
  }
}
