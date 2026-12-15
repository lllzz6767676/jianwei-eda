import {Trace,byName,logic,id,net,signal,high,ground,label,distinct,resistance} from './branch-context';
import type {Component} from './circuit';

const ir=(d:Component)=>/VSOP383/i.test(id(d));
const amp=(d:Component)=>/PAM8301/i.test(id(d));
const temp=(d:Component)=>/THERM(?:ISTOR)?\b|热敏电阻/i.test(d.value||d.model);
const rf=(d:Component)=>/AS179-92/i.test(id(d));
const capacitor=(d:Component)=>/^C\d/i.test(d.ref)&&!d.resistorSections;

function detector(t:Trace){
  const {part,pins}=t;
  if(pins.length===2&&distinct(...pins)&&(temp(part)||resistance(part))){
    const x=pins.find(signal);
    if(x){
      const top=temp(part)?x:t.one(x,temp);
      const low=temp(part)?t.one(x,resistance):x;
      const supply=top&&t.far(top),ret=low&&t.far(low),chip=t.one(x,(d,a)=>logic(d)&&/AIN|ADC/.test(label(a)));
      if(top&&low&&supply&&ret&&chip&&high(supply)&&ground(ret)&&distinct(supply,ret,x))
        return t.make('热敏电阻测温分压',[top,low,chip,supply,ret],
          '温度变化时，热敏电阻的阻值会变。两颗电阻分到的电压跟着变，芯片测中间的电压就能估算温度。',
          t.owner(top).ref+' 和 '+t.owner(low).ref+' 分压到 '+t.endpoint(chip)+'。测量电压取决于下臂阻值占总阻值的比例。温度换算还需要热敏电阻的特性曲线。',
          '少装会让读数偏到电源或地附近，失去正常测温能力。','核对阻温曲线、输入参考电压和自热影响。');
    }
  }
  if(ir(part)&&pins.some(ground)){
    const input=byName(pins,/^IN$/),out=byName(pins,/^OUT$/),vs=byName(pins,/^VS$/);
    if(input&&out&&vs&&distinct(input,out,vs)&&t.near(input).length&&t.near(out,logic).length)
      return t.make('红外遥控信号接收',[...t.near(input),...t.near(out,logic)],
        '遥控器发出看不见的红外光。感光元件把光变成微弱的电信号，这颗芯片再把它处理成主控容易读取的信号。',
        net(input)+' 接收前端信号，VSOP383 从 '+net(out)+' 送往主控。需要按实装后缀核对载波频率。',
        '少装会失去这一路遥控接收功能。红外发射是另一条路。','核对输入器件、载波和主控解码程序。');
  }
}

function serialControl(t:Trace){
  const {part,pins}=t,model=id(part);
  const p=(re:RegExp)=>byName(pins,re);
  if(/IRIDIUM[_ -]?9603/i.test(model)&&pins.some(ground)){
    const tx=p(/^TX\(IN\)$/),rx=p(/^RX\(OUT\)$/),v=p(/^EXT_PWR/),en=p(/^ON\//);
    if(tx&&rx&&v&&en&&distinct(tx,rx,v,en)&&t.near(tx,logic).some(a=>t.near(rx,d=>d===t.owner(a)).length))
      return t.make('卫星通信模块接口',[...t.near(tx,logic),...t.near(rx,logic),...t.near(en,logic)],
        '这里接卫星通信模块。主控可以通过两根线发送指令、接收消息，还有单独的供电和开关控制。',
        '9603N 的输入接 '+net(tx)+'，输出接 '+net(rx)+'。供电走 '+net(v)+'，开关控制接 '+net(en)+'。要按模块方向核对收发。',
        '不装会失去这条通信通道，其他定位或传感功能要分开判断。','确认是否依赖卫星通信、供电能力和程序的失败处理。');
  }
  if(rf(part)&&pins.some(ground)){
    const paths=pins.filter(a=>/^J[123]$/.test(label(a)));
    const v1=p(/^V1$/),v2=p(/^V2$/);
    if(paths.length===3&&v1&&v2&&distinct(...paths,v1,v2)&&paths.every(a=>signal(a)&&t.one(a,capacitor)))
      return t.make('天线信号切换',[...paths.flatMap(a=>t.near(a,capacitor)),...t.near(v2,logic)],
        '这里有三条高频信号线。开关根据两根控制线的电压，决定哪两条可以传信号。',
        'AS179 的三个端口经电容耦合，控制端分别接 '+net(v1)+' 和 '+net(v2)+'。实际通路需用手册真值表和上电状态核对。',
        '留空会断开经过它的通路，直接把多路并在一起也会互相影响。','复核天线共用关系、控制波形及通道隔离。');
  }
  const and=/74(?:\*|[A-Z]+)08(?!\d)/i.test(model),inv=/74(?:\*|[A-Z]+)1G04/i.test(model);
  if((and||inv)&&pins.some(high)&&pins.some(ground)){
    const a=p(/^A$/),b=p(/^B$/),y=p(/^Y$/);
    if(a&&y&&signal(y)&&t.near(y).length&&distinct(a,y)&&(!and||b&&distinct(a,b,y)))
      return t.make(and?'两路条件合并':'控制信号反相',[...t.near(y).slice(0,2)],
        and?'两个输入都达到高电压时，输出才会变高。这样能让后面的开关等两个条件都满足再动作。':'它把高低电平对调。输入高时输出低，输入低时输出高。',
        net(y)+' = '+(b&&and?net(a)+' AND '+net(b):'NOT '+net(a))+'。逻辑关系以供电正常、输入满足电平要求为前提。',
        '少装会让后面的电路失去这一路控制，换成导线也不能实现同样的判断。','确认上电顺序、输入门限和下游控制要求。');
  }
}

function access(t:Trace){
  const {pins,part}=t,model=id(part);
  if(/ANTENNA[-_]GROUNDED/i.test(model)&&pins.some(ground)){
    const x=pins.find(a=>label(a)==='SIGNAL'&&signal(a));
    if(x&&t.one(x,capacitor))return t.make('天线信号与接地端',[t.one(x,capacitor)],
      '这里连接天线。信号从单独的一根线进出，旁边几只脚接地。',
      net(x)+' 接信号端并连接串联或匹配元件，地脚要单独核实。不能由网表判断天线效率。',
      '拿掉会失去这个天线连接位置。','核查实际天线形式、匹配网络和通信需求。');
  }
  if(pins.length!==1)return;
  const x=pins[0];
  if(ground(x)&&/STAND[-_ ]?OFF/i.test(model))return t.make('接地固定支柱',[],
    '这是安装时用来固定零件或支撑板子的金属柱，图上还把它接到了地。',
    part.ref+' 的唯一电气端接地。支撑高度、受力及与外壳的接触不在网表里。',
    '少装可能使板子固定不牢，也可能少一个接地点。','核对安装图、紧固方式和接地要求。');
  if(/CONN_01|^TP\b/i.test(model)){
    const power=t.one(x,(d,p)=>/LTC3225/.test(id(d))&&/^(COUT|CX)$/.test(label(p)));
    if(power){
      const middle=label(power)==='CX';
      return t.make(middle?'储能电容中点引出':'储能电容输出引出',[power,...t.near(x,capacitor)],
        middle?'这个接点连在两只串联电容中间，方便测每只电容分到了多少电压。':'这里引出储能电容组的输出，方便接线或测量剩余电压。',
        t.endpoint(power)+' 与 '+part.ref+' 共网。'+(middle?'中点和地的电压不同。':'注意电源断开后电容仍可能带电。'),
        '不焊针会少一个外接位置，电容之间的接线仍要保留。','确认测试夹具和外部储能器件接法。');
    }
    const cpu=t.one(x,logic);
    if(!cpu||!signal(x))return;
    const enable=label(cpu)==='EN',sound=/AUDIO/.test(net(x));
    if(enable||sound||/(?:^|[_/])(?:D|IO|GPIO)\d+$/i.test(net(x))&&/(?:~D|GPIO|IO)\d+/.test(label(cpu)))return t.make(enable?'稳压器开关控制引出':sound?'音频输出测试点':'可编程信号引出',[cpu],
      enable?'从这里能改变稳压器开关脚的电压，控制这一路电源。':sound?'这里可以测主控送出的声音信号，帮助区分声音源和放大电路的问题。':'主控把一个可以由程序控制的脚引到这里，方便外接设备或调试。',
      t.endpoint(cpu)+' 与此点直接相连。'+(enable?'外部控制需检查同网焊桥。':sound?'该处测得的是功放前的信号。':'复用脚的实际模式要查程序，不能从脚名确定收发方向。'),
      '省去这个接点会失去对应的接线或测试位置。','核对调试夹具、外接设备及实际信号范围。');
  }
}

function pull(t:Trace){
  const {pins,part}=t;
  if(pins.length!==2||!distinct(...pins))return;
  if(/PTCFUSE/i.test(id(part))){
    const junction=pins.find(a=>t.near(a,(d,p)=>/DIODE/.test(id(d))&&/^[CK]$/.test(label(p))).length>=2);
    const out=pins.find(high);
    if(junction&&out&&distinct(junction,out))return t.make('多路输入汇合后的过流保护',t.near(junction),
      '几条供电线路合在一起后，电流要经过这颗可恢复的保险丝。电流过大时，它会发热，电阻随之变大。',
      '二极管汇合点 '+net(junction)+' 经 PTC 到 '+net(out)+'。标注的电流需要按温度和器件曲线复核。',
      '留空会切断这条电源路，短接会失去这层保护。','检查维持电流、动作时间、温度和最大工作电压。');
  }
  if(!resistance(part))return;
  for(const x of pins.filter(signal)){
    const y=pins.find(a=>a!==x)!;
    if(high(y)){
      const p=t.one(x,(d,a)=>ir(d)&&label(a)==='VS'),cap=t.one(x,capacitor),other=cap&&t.far(cap);
      if(p&&cap&&other&&ground(other))return t.make('红外接收器供电滤波',[p,cap,other],
        '电源经过这颗电阻送到红外接收器。旁边的电容可以暂时补充电流，两者一起减小电源波动的影响。',
        net(y)+' 经 '+part.ref+' 到 '+t.endpoint(p)+'，'+t.owner(cap).ref+' 并到地。供电压降还取决于接收器电流。',
        '少装会断开这一路供电。短接可能让干扰更容易进来。','核实实际电流、压降和滤波要求。');
      const clk=t.near(x,(_,a)=>/SWCLK|SWDCLK/.test(label(a)))[0];
      if(clk){
        const sd=t.one(x,(d,a)=>amp(d)&&label(a)==='/SD');
        return t.make('调试时钟上拉',[clk,sd],
          '调试器没连接时，这颗电阻让时钟线保持高电压。'+(sd?'这根线还兼管声音放大器的开关。':''),
          t.endpoint(clk)+' 上拉到 '+net(y)+'。'+(sd?'同网还有 '+t.endpoint(sd)+'，调试时会同时改变关断输入。':'复核调试器驱动能力和内部上下拉。'),
          '去掉会改变空闲时的电压，可能影响调试或开机状态。','核对调试时钟波形和同网负载。');
      }
    }
    const selector=t.one(x,(d,a)=>rf(d)&&label(a)==='V2');
    if(selector&&ground(y))return t.make('信号开关控制下拉',[selector,...t.near(x,logic)],
      '控制芯片还没输出信号时，电阻让信号开关的这个控制脚保持低电压。',
      t.endpoint(selector)+' 下拉到地。实际通道还要结合另一只控制脚的状态。',
      '不装可能让开机时选中的通路不确定。','复核两个控制脚的上电电平。');
    const b=t.one(x,(d,a)=>/NPN/i.test(id(d))&&label(a)==='B'),cpu=signal(y)?t.one(y,logic):undefined;
    if(!b||!cpu||!signal(y))continue;
    const q=t.owner(b),collector=t.by(q,/^C$/),e=t.by(q,/^E$/);
    if(!collector||!e||!ground(e)||!distinct(collector,b,e,cpu))continue;
    const load=t.near(collector,(_,a)=>/^(?:LEDK|K|G)$/.test(label(a)))[0];
    if(!load)continue;
    const target=label(load)==='LEDK'?'屏幕背光':label(load)==='G'?'电源开关':'发光管';
    return t.make(target+'驱动限流',[b,cpu,collector,e,load],
      '芯片用开关管来控制'+target+'。这颗电阻限制从芯片流进开关管的电流。',
      t.endpoint(cpu)+' 经 '+part.ref+' 驱动 '+t.endpoint(b)+'，集电极接 '+t.endpoint(load)+'。电阻限制基极电流，负载电流另行核算。',
      '不装会断开这条控制线，换成导线可能让芯片输出电流过大。','核对基极电流、开关状态和负载。');
  }
  const v=pins.find(high),ret=pins.find(ground);
  if(v&&ret&&/V_?USB|VBUS/.test(net(v))){
    const gate=t.one(v,(d,a)=>/MOSFET/.test(id(d))&&label(a)==='G');
    const ic=t.one(v,(d,a)=>/MCP7383/.test(id(d))&&label(a)==='VIN');
    if(gate&&ic)return t.make('USB 电源检测与开关下拉',[gate,ic],
      'USB 接上时，这条线有电压。拔掉后，电阻让开关管控制脚的电压降下来，方便切换到另一种供电方式。',
      net(v)+' 与 '+t.endpoint(gate)+'、'+t.endpoint(ic)+' 同网。该电阻向地提供放电通路，实际切换还受电容、二极管和其他电源影响。',
      '不装可能使拔掉电源后切换变慢或不稳定。','核对切换时序、剩余电压及待机电流。');
  }
}

export function controlPaths(t:Trace){
  if(t.part.excluded)return;
  return detector(t)??serialControl(t)??access(t)??pull(t);
}
