import type { CircuitIndex,Component,Endpoint } from './circuit';
import type { ConnectedPin,ComponentFunction } from './component-functions';
import { connections, groundName, supplyName, kind, isZeroOhm, resetInput } from './explanations';
import {passiveValue} from './calculations';
import {busPin,alternateBus} from './i2c-signals';

// Explanations require matching pin roles on the particular package and
// distinct nets. None of these rules authorize automatic removal.
export function peripheral(index:CircuitIndex,c:Component,pins:ConnectedPin[]):ComponentFunction|undefined{
  if(c.excluded||pins.length<2)return;
  const model=(c.model+' '+(c.value||'')).toUpperCase();
  const endpoint=(e:Endpoint)=>(index.components.get(e.componentId)?.ref??'?')+'.'+e.pin+(e.pinName?' ('+e.pinName+')':'');
  const label=(p:ConnectedPin)=>(p.endpoint.pinName||'').toUpperCase();
  const name=(p:ConnectedPin)=>p.net.name||p.net.id;
  const pin=(rx:RegExp)=>pins.find(p=>rx.test(label(p)));
  const grounded=(p:ConnectedPin)=>groundName.test(name(p));
  const signal=(p:ConnectedPin)=>!grounded(p)&&!supplyName.test(name(p));
  const actual=(e:Endpoint)=>{const x=index.components.get(e.componentId);return x&&!x.excluded&&x.id!==c.id;};
  const peers=(p:ConnectedPin)=>p.net.endpoints.filter(actual);
  const live=(p:ConnectedPin)=>p.net.endpoints.some(actual);
  const g=pins.find(grounded);
  const apart=(...ps:ConnectedPin[])=>new Set(ps.map(p=>p.net.id)).size===ps.length;
  function explain(ps:ConnectedPin[],feature:string,basic:string,technical:string,loss:string,verify:string):ComponentFunction {
    const evidence=ps.map(p=>endpoint(p.endpoint)+' → '+name(p)+(live(p)?' ↔ '+peers(p).slice(0,3).map(endpoint).join('、'):''));
    return {feature,beginner:basic+loss,engineer:technical+loss,evidence,loss,verify};
  }
  const trace=(...ps:ConnectedPin[])=>ps.map(p=>endpoint(p.endpoint)+' 接 '+name(p)).join('，')+'。';
  const v=pin(/^(?:VCC|VDD|V\+)(?:\*\d+)?$/);
  const ic=/^(?:U|IC)\d/i.test(c.ref);
  if(ic&&g&&v){
    const ck=pin(/(?:^|[/(])SW(?:CLK|DCK)(?:[)/]|$)/),io=pin(/(?:^|[/(])SWDIO(?:[)/]|$)/);
    const tx=pin(/(?:^|[/(])TX0(?:[)/]|$)/),rx=pin(/(?:^|[/(])RX0(?:[)/]|$)/);
    if(ck&&io&&tx&&rx&&apart(v,g,ck,io,tx,rx)&&[ck,io,tx,rx].every(p=>signal(p)&&live(p)))
      return explain([v,g,ck,io,tx,rx],'主控、调试与串口','这颗芯片同时接着下载调试线和收发数据的串口。',trace(ck,io,tx,rx)+'这些是芯片脚可用的功能，实际分配由程序决定。',
        '不需要某个接口时也别把它一起删掉，其他功能还要用它。','查复用设置、程序下载方式和调试需求。');
    const cs=pin(/^!?CS!?$/),clk=pin(/(?:^|\/)(SCLK|SCK)(?:$|\/)/),sdi=pin(/(?:^|\/)SDI(?:$|\/)/),sdo=pin(/(?:^|\/)SDO(?:$|\/)/);
    if(cs&&clk&&sdi&&sdo&&apart(cs,clk,sdi,sdo,v,g)&&[cs,clk,sdi,sdo].every(p=>signal(p)&&live(p))){
      const imu=/ICM[-_ ]?20|IMU|GYRO|陀螺/.test(model);
      return explain([v,g,cs,clk,sdi,sdo],imu?'运动传感器与串行接口':'带片选的串行外设',
        (imu?'它负责检测运动。':'')+'主控可以用一根线选中它，再按时钟节奏收发数据。',
        trace(cs,clk,sdi,sdo)+'这组引脚具有 SPI 功能，协议和采样时序仍要核对程序。',
        '少装会失去这颗芯片提供的数据。其他设备可能共用时钟线。','核对片选默认状态、通信模式和各侧电源。');
    }
  }
  if(ic&&g&&/MCP7383[12]/.test(model)){
    const prog=pin(/^PROG$/),stat=pin(/^STAT$/),vin=pin(/^(?:VIN|VDD)$/),bat=pin(/^VBAT$/);
    if(vin&&bat&&stat&&prog&&apart(g,vin,bat,stat,prog)&&[vin,bat,prog].every(live))
      return explain([vin,bat,prog,stat,g],'充电管理','它控制从输入电源到电池的充电过程。',trace(vin,bat,prog,stat)+'PROG 支路用于设置充电电流，STAT 反映状态。',
        '只想去掉充电指示灯时，充电芯片和设定电流的电阻仍要保留。','核对完整型号、充电条件、温升和电池规格。');
  }
  if(ic&&g&&v&&/SUPERVISOR/.test(model)){
    const out=pin(/^(?:VOUT|!?RESET!?)$/);
    if(out&&signal(out)&&live(out)&&apart(g,v,out))return explain([v,g,out],'供电监测','它盯着供电电压，电压变化到一定程度就通过输出脚通知其他芯片。',
      trace(v,out)+'输出极性和阈值需要查具体型号。','少装会失去这路电压监测，程序可能收不到掉电提示。','核对监测门限、输出类型和掉电处理。');
  }
  if(/PNP/.test(model)&&pins.length===3){
    const b=pin(/^B$/),e=pin(/^E$/),out=pin(/^C$/);
    if(b&&e&&out&&supplyName.test(name(e))&&signal(b)&&signal(out)&&apart(b,e,out)&&live(out)&&live(b)){
      const load=peers(out).find(p=>/BUZZER|蜂鸣器/i.test(index.components.get(p.componentId)?.model||''));
      if(load)return explain([e,b,out],'蜂鸣器供电控制','它像开关一样控制电流能不能从电源流向蜂鸣器。',
        trace(e,b,out)+'集电极接 '+endpoint(load)+'。PNP 管的基极需要比发射极电压低才可能导通。','少装会断开这条发声供电路径。','确认驱动电流、续流路径和告警需求。');
    }
  }
  if(kind(c)==='resistor'&&pins.length===2&&apart(...pins)&&!isZeroOhm(c)){
    for(const [a,b] of [[pins[0],pins[1]],[pins[1],pins[0]]]){
      if(!signal(a))continue;
      for(const ep of peers(a)){
        const dev=index.components.get(ep.componentId)!;
        const terminal=(ep.pinName||'').toUpperCase();
        if(terminal==='PROG'&&grounded(b)&&/MCP7383[12](?!\d)/i.test(dev.model)){
          const r=passiveValue(c.value,'R');
          const detail=r&&r>=2000&&r<=67000&&peers(a).length===1&&a.net.endpoints.length===2?
            '按 Microchip DS20001984H 的恒流设定关系，I_REG ≈ 1000 / R_PROG(kΩ) = 1000 / '+r/1000+' ≈ '+Number((1e6/r).toPrecision(3))+' mA。实际电流还受输入、温度和充电阶段限制。':
            '实际充电电流需结合 PROG 总阻值和具体型号核对。';
          return explain([a,b],'充电电流设置','充电芯片会根据这颗电阻的大小决定充电电流。',trace(a,b)+endpoint(ep)+' 经 '+c.ref+' 接地并设定充电电流。'+detail,
            '少装会改变充电设定。即便不需要充电指示灯，也应保留这颗电阻。','按充电芯片手册核对阻值和电池允许电流。');
        }
        if(terminal==='S'&&/MOSFET[-_]NCH/i.test(dev.model)){
          const other=connections(index,dev);
          const gate=other.find(p=>label(p)==='G'&&p.net.id===b.net.id),d=other.find(p=>label(p)==='D');
          if(gate&&d&&apart(a,b,d)&&live(d)&&peers(b).some(e=>/^(VDDIO|VDD|VCC|VOUT|OUT)$/i.test(e.pinName||'')))
            return explain([a,b],'电平转换侧上拉','这颗电阻给信号线提供一个回到高电压的通路。',
              trace(a,b)+endpoint(ep)+' 经 '+c.ref+' 接到栅极参考网 '+name(b)+'，漏极在 '+name(d)+'。','去掉后该侧的高电平可能变得不稳定。','核对两侧电源、驱动方式、等效阻值和上升时间。');
        }
        if(/^(?:!?RESET!?|!?RST!?|NRST)$/.test(terminal.replace(/^\((!?RESET!?)\)\d+$/,'$1'))&&!resetInput(dev,ep)&&supplyName.test(name(b))&&/^(?:IC|U)\d/i.test(dev.ref))
          return explain([a,b],'复位线的默认高电平','这颗电阻从 '+name(b)+' 给复位线提供上拉，让复位线没人控制时也能保持高电平。',trace(a,b)+endpoint(ep)+' 由 '+c.ref+' 上拉。',
            '少装可能让复位线受干扰，先保留。','检查复位极性、内部电阻和上电时序。');
      }
    }
  }

  if(/CH34[0-9]|CP210|FT23|USB[-_ ]?(?:UART|SERIAL)/.test(model)&&g){
    const dp=pin(/^(?:UD\+|D\+|DP|USBDP)$/),dm=pin(/^(?:UD-|D-|DM|USBDM)$/);
    const tx=pin(/^(?:TXD?|TXO)$/),rx=pin(/^(?:RXD?|RXI)$/);
    if(v&&dp&&dm&&tx&&rx&&apart(g,v,dp,dm,tx,rx)&&[dp,dm,tx,rx].every(p=>signal(p)&&live(p))){
      return explain([dp,dm,tx,rx,v,g],'USB 转串口',
        '它让电脑通过 USB 和板上的芯片收发数据。',trace(dp,dm,tx,rx)+c.ref+' 的 TX 发送到 '+name(tx)+'，RX 从 '+name(rx)+' 接收。',
        '少装会失去这条 USB 串口通道。若下载程序或看日志靠它，就要保留。','核对下载方式、复位控制和串口电平。');
    }
  }
  if(/MICRO[-_ ]?SD|TF[-_ ]?CARD/.test(model)&&g){
    const rail=v??pin(/^SD_VDD$/),ck=pin(/(?:^|\/)(?:SCK|SCLK|CLK)$/),cmd=pin(/^(?:CMD|MOSI|DATA_IN)(?:\/|$)/),data=pin(/^(?:DAT0|MISO|DATA_OUT)(?:\/|$)/);
    const cs=pin(/(?:^|\/)!?CS!?$/);
    if(rail&&ck&&cmd&&data&&[ck,cmd,data].every(p=>live(p)&&signal(p))&&apart(ck,cmd,data,g,rail)){
      const shared=peers(ck).length>1;
      const host=(p:ConnectedPin)=>peers(p).filter(e=>/^(?:IC|U)\$?\d/i.test(index.components.get(e.componentId)!.ref));
      const controlled=cs&&signal(cs)&&apart(cs,ck,cmd,data,g,rail)&&host(cs).some(h=>[ck,data,cmd].every(p=>host(p).some(q=>h.componentId===q.componentId)));
      if(cs&&!controlled)return explain([rail,cs,ck,cmd,data,g],'存储卡片选路径待核对',
        '这是存储卡的插座。时钟线和数据线还在，但没找到同一个主控能直接选中这张卡的接线。',
        trace(cs,ck,cmd,data)+'无法确认 SPI 片选回到同一主控。检查是否改用 SD 模式或经过其他器件。',
        '先别按通信正常来删减这一路。','核实片选、上拉和控制器工作模式。');
      return explain([rail,ck,cmd,data,g,...(cs?[cs]:[])],'存储卡接口','这个卡座让板子读写存储卡。'+(shared?'时钟线还连到其他零件，不能把整条线一起删掉。':''),
        trace(rail,ck,cmd,data,...(cs?[cs]:[]))+'时钟线还接有 '+peers(ck).map(endpoint).join('、')+'。SPI 或 SD 模式要查固件。',
        '不装卡座就不能在这里插卡保存数据。','核对日志、启动、升级需求和共用总线。');
    }
  }
  const reset=pin(/RESET|(?:^|!)RST/);
  if(/OLED/.test(model)&&g&&v&&reset){
    const clk=pin(/^D0(?:\/|$)/),data=pin(/^D1(?:\/|$)/);
    if(clk&&data&&apart(clk,data,g,v,reset)&&[clk,data].every(p=>signal(p)&&live(p)))
      return explain([v,g,clk,data,reset],'OLED 显示屏','这块屏把板子传来的数据显示出来。时钟线决定什么时候读，数据线送来要显示的内容。',
        trace(clk,data,reset)+'同网接口决定信号去向。仅凭 D0、D1 名称不能判定总线模式。',
        '需要在板上看内容就保留屏。去掉屏时，接口和总线上的电阻还可能被别的设备使用。','查模式选择脚、复位时序、供电和共用接口。');
  }
  if(/ENCODER/.test(model)&&g){
    const a=pin(/^A$/),b=pin(/^B$/),sw=pin(/^SW$/);
    if(a&&b&&apart(a,b,g)&&[a,b].every(p=>signal(p)&&live(p)))return explain([a,b,...(sw?[sw]:[]),g],'旋转编码器',
      '转动旋钮会让两根线先后改变电压。程序看哪一根先变化，就能判断旋转方向。',trace(a,b,...(sw?[sw]:[]))+'核对 A、B 脉冲相位和去抖。',
      '不装就不能用这个旋钮调节。'+(sw?'按下旋钮的功能也会一起失去。':''),'确认按压、背光、旋转是否共用一个封装。');
  }
  if(/SWITCH|PUSHBUTTON/.test(model)&&g){
    const anode=pin(/^A$/),cathode=pin(/^(?:K|C)$/),button=pins.find(p=>signal(p)&&/^\d+$/.test(label(p)));
    if(anode&&cathode&&button&&apart(anode,cathode,button)&&grounded(cathode)&&live(anode)&&live(button)&&
      pins.some(p=>grounded(p)&&/^\d+$/.test(label(p))))
      return explain([button,anode,cathode],'带灯按键','灯和按键在同一个零件里。按下时按键信号接到地，另一根线单独控制灯。',
        trace(button,anode,cathode)+'开关触点和灯脚共用封装。','只想关灯也要保留按键本体，否则连按键也不能用了。','检查程序能否关闭灯脚，单独核对限流。');
  }
  const gate=pin(/^(?:G|GATE)$/),source=pin(/^(?:S|SOURCE)$/),drain=pin(/^(?:D|DRAIN)$/);
  if(gate&&source&&drain&&apart(gate,source,drain)&&[gate,source,drain].every(live)){
    if(/MOSFET[-_]PCH|P.CHANNEL/.test(model)&&supplyName.test(name(source))&&signal(gate)&&!grounded(drain)){
      return explain([source,gate,drain],'受控供电开关','这颗管子控制后面一段电路能不能从 '+name(source)+' 取电。',trace(source,gate,drain)+'P 沟道管的栅极相对源极拉低时有可能导通，需核对 VGS 和导通电阻。',
        '不装会断开经过它的供电通路，后级还可能从别处得到电。','确认控制极启动电平、体二极管方向和其他供电路径。');
    }
    if(/MOSFET[-_]NCH|N.CHANNEL/.test(model)&&signal(source)&&signal(drain)){
      const rs=peers(source).filter(e=>{
        const r=index.components.get(e.componentId)!;
        return kind(r)==='resistor'&&!isZeroOhm(r)&&connections(index,r).length===2&&index.netsFor(r.id).includes(gate.net);
      });
      const ref=peers(gate).find(e=>/^(VDDIO|VDD|VCC|OUT|VOUT)$/.test((e.pinName||'').toUpperCase()));
      if(rs.length&&ref)return explain([gate,source,drain],'跨电压信号通路',
        '这颗管子把两边的信号连起来。一边把电压拉低时，另一边也可能跟着变低。',
        trace(gate,source,drain)+index.components.get(rs[0].componentId)!.ref+' 将源极拉向栅极参考网，参考端还有 '+endpoint(ref)+'。接线符合常见电平转换结构，需查两侧驱动方式。',
        '少装就切断了经过这颗管子的信号通路。','核对两侧上拉、驱动冲突、阈值和工作速率。');
    }
  }
  if(/V_REG|LDO|REGULATOR/.test(model)&&g){
    const vi=pin(/^(?:IN|VIN)$/),vo=pin(/^(?:OUT|VOUT)$/),en=pin(/^(EN|ENABLE)$/);
    if(vi&&vo&&en&&apart(g,vi,vo)&&live(vi)&&live(vo)&&!grounded(en))return explain([vi,vo,en,g],'可控稳压电源',
      '它把 '+name(vi)+' 送来的电变成后级要用的电压，'+name(en)+' 控制它是否工作。',
      trace(vi,vo,en)+'这是 '+name(vo)+' 的稳压通路。','不装会失去这一路供电，后面的器件可能无法工作。','核对使能极性、压差和负载电流。');
  }
  if(/BUZZER|蜂鸣器/.test(model)&&pins.length===2&&apart(...pins)&&pins.every(live)){
    const feed=pins.flatMap(p=>peers(p).filter(e=>/^(?:C|D|COLLECTOR|DRAIN)$/i.test(e.pinName||'')&&/^Q\d/i.test(index.components.get(e.componentId)!.ref)));
    if(feed.length)return explain(pins,'蜂鸣器发声','电流通过这个零件时，它能把电信号变成声音。',
      trace(...pins)+'同网开关管端点有 '+feed.map(endpoint).join('、')+'。仅凭网表无法判断实际音量或响铃条件。',
      '少装后听不到提示音。先确认它是否还要发出故障提醒。','核对报警要求、驱动方式和反向电压保护。');
  }
  if(kind(c)==='capacitor'&&pins.length===2&&apart(...pins)){
    const [a,b]=pins;
    const pos=peers(a).find(e=>/^C\d+[PN]$/i.test(e.pinName||''));
    const neg=pos&&peers(b).find(e=>e.componentId===pos.componentId&&e.pinName?.slice(0,-1)===pos.pinName?.slice(0,-1)&&
      /^C\d+[PN]$/i.test(e.pinName||'')&&e.pinName!==pos.pinName);
    if(pos&&neg&&pins.every(signal)&&/OLED/i.test(index.components.get(pos.componentId)!.model))
      return explain(pins,'屏幕升压用的电容','屏幕轮流给这颗电容充电、放电，把电荷送到需要更高电压的地方。',
        c.ref+' 跨接 '+endpoint(pos)+' 和 '+endpoint(neg)+'，接在同一组电荷泵引脚之间。','少装可能让显示屏无法正常点亮。','按屏幕手册核对电容值、耐压和升压模式。');
  }
  if(v&&g&&apart(v,g)&&/^(?:U|IC)\d/i.test(c.ref)){
    const data=pins.find(p=>busPin(label(p))?.line==='SDA');
    const clock=pins.find(p=>busPin(label(p))?.line==='SCL');
    const select=pin(/^!?(?:CS|CSB|NCS)!?$/);
    if(data&&clock&&select&&apart(v,g,data,clock)&&[data,clock].every(p=>live(p)&&signal(p))&&
       (alternateBus(name(data))||alternateBus(name(clock)))&&busPin(label(data))?.bus===busPin(label(clock))?.bus){
      return explain([data,clock,select,v,g],'可切换通信方式的外设',
        '这里的两根线可能有不同用法。看图能找到数据线和时钟线，要再看选择脚接在哪里、程序怎样设置，才能知道实际用哪种方式。',
        trace(data,clock,select)+'引脚和网名同时提示 I²C 与 SPI。通信模式还取决于片选、上电状态和固件。',
        '不装这颗芯片就不能再从它读取数据。不要顺带去掉共用的电阻。','核对模式选择脚、电平、地址和实际通信波形。');
    }
    const sda=pins.find(p=>busPin(label(p))?.line==='SDA'&&/(?:^|[_/])SDA\d*$/i.test(name(p)));
    const scl=pins.find(p=>busPin(label(p))?.line==='SCL'&&/(?:^|[_/])SCL\d*$/i.test(name(p)));
    if(sda&&scl&&apart(v,g,sda,scl)&&live(sda)&&live(scl)&&/\bMPR_SERIES_PRESSURE_I2C\b/.test(model)&&pin(/^EOC$/))
      return explain([sda,scl,v,g],'压力传感器','它把压力变化变成数字。主控用 SCL 约定读数的节奏，通过 SDA 读取测量结果。',
        trace(sda,scl,v,g)+'该器件用于压力测量。','这条测量通路要靠它提供压力数据。','量程和换算方式要查实际型号。');
    if(sda&&scl&&apart(v,g,sda,scl)&&live(sda)&&live(scl)&&busPin(label(sda))?.bus===busPin(label(scl))?.bus&&
      (busPin(label(sda))?.mux||busPin(label(scl))?.mux))return explain([sda,scl,v,g],'带可复用总线脚的控制芯片',
      '它接到了两根通信线。一根传数据，另一根给出读写节奏。',trace(sda,scl)+'引脚支持多种用途。要核对固件和其他总线设备。',
      '这些线要靠它收发数据时就要装。','检查实际工作模式、器件地址、总线上拉和供电。');
  }
}
