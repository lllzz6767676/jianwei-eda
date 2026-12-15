import {Trace,type Pin,byName,id,high,ground,signal,net,label,distinct,logic,resistance,bridge} from './branch-context';
import {passiveValue} from './calculations';
import type {Component} from './circuit';

const backupCell=(d:Component)=>/ML414|BATTERY|后备电池/i.test(id(d));
const diode=(d:Component)=>/DIODE|SCHOTTKY|肖特基/i.test(id(d));
const pChannel=(d:Component)=>/MOSFET[-_]P(CH)?\b/i.test(id(d));
const charger=(d:Component)=>/LTC3225/i.test(id(d));
const control=(d:Component)=>/ADM4210/i.test(id(d));

function reserve(t:Trace){
  const {part,pins}=t;
  if(pins.length!==2||!distinct(...pins))return;
  const x=pins.find(a=>/^(?:V_?BCKP|VBACKUP|BACKUP_BAT)$/i.test(net(a)));
  if(!x)return;
  const cell=backupCell(part)?x:t.one(x,backupCell),r=resistance(part)?x:t.one(x,resistance);
  const out=t.one(x,(d,p)=>diode(d)&&label(p)==='A');
  if(!cell||!r||!out||label(cell)!=='+'||![cell,r].includes(x))return;
  const ret=t.far(cell),feed=t.far(r),k=t.far(out);
  if(!ret||!ground(ret)||!feed||!k||!/^[CK]$/.test(label(k))||!distinct(k,feed,x,ret))return;
  const load=t.one(k,(d,p)=>logic(d)&&/^(V_BCKP|VBAT|VBACKUP)$/.test(label(p)));
  const cathode=t.one(feed,(d,p)=>diode(d)&&/^[CK]$/.test(label(p)));
  const a=cathode&&t.far(cathode);
  if(!load||!cathode||!a||label(a)!=='A'||ground(a)||!distinct(a,x,k,feed))return;
  const battery=x===cell;
  return t.make(battery?'备用电池与保持供电':'备用电池充电支路限流',[cell,ret,r,feed,cathode,a,out,k,load],
    battery?'主电源关掉后，这颗备用电池可以让 '+t.owner(load).ref+' 的一小部分电路继续有电。它能保留什么信息，还要看芯片。':
      '电源电压足够高时，电流能经过二极管和这颗电阻流向小电池。这颗电阻限制这股电流。',
    '备用电池正端经 '+t.owner(out).ref+' 到 '+t.endpoint(load)+'。另一路由 '+net(a)+' 经 '+t.owner(a).ref+' 和 '+t.owner(r).ref+' 接电池正端。两条路的二极管方向不同，不能将两条路当成普通并联。',
    battery?'少装后断电保持时间可能变短，重新启动也可能等得更久。':'少焊会断开这条补电通路。不要改用不能充电的电池。',
    '核实电池型号、允许充电条件、掉电负载及保持内容。');
}

function controller(t:Trace){
  const {part,pins}=t;
  const on=(pattern:RegExp)=>byName(pins,pattern);
  if(charger(part)&&pins.some(ground)){
    const input=on(/^VIN$/),out=on(/^COUT$/),mid=on(/^CX$/),prog=on(/^PROG$/);
    if(!input||!out||!mid||!prog||!high(input)||!distinct(input,out,mid,prog))return;
    const top=t.one(out,d=>/^C\d/.test(d.ref)&&t.pinsOf(d).some(p=>p.net===mid.net));
    const bottom=t.one(mid,d=>/^C\d/.test(d.ref)&&t.pinsOf(d).some(ground));
    if(top&&bottom)return t.make('串联储能电容充电与均压',[top,bottom,t.far(top),t.far(bottom)],
      '两颗大电容串起来储存电能。它给电容充电，还会照看中间接点的电压，减少其中一颗分到过高电压的机会。',
      'LTC3225 从 '+net(input)+' 取电，COUT 接 '+net(out)+'。CX 接 '+t.owner(top).ref+' 与 '+t.owner(bottom).ref+' 的中点 '+net(mid)+'，PROG 接 '+net(prog)+'。',
      '不装会失去这条充电和均压通路，后面的负载可能在用电高峰时掉电。','复核输出选择、两只电容的电压、容量和充电电流。');
  }
  if(control(part)&&pins.some(ground)){
    const v=on(/^VCC$/),s=on(/^SENSE$/),gate=on(/^GATE$/);
    if(!v||!s||!gate||!distinct(v,s,gate))return;
    const r=t.one(s,d=>resistance(d)&&t.pinsOf(d).some(p=>p.net===v.net));
    const g=t.near(gate,resistance).find(a=>{const end=t.far(a);return end&&t.near(end,(_,q)=>label(q)==='G').length;});
    if(r&&g)return t.make('供电开关和电流监测',[r,t.far(r),g,t.far(g)],
      '这颗芯片测量小电阻两端的电压差，判断有多大电流流向负载，同时控制供电开关。',
      'VCC 和 SENSE 跨接 '+t.owner(r).ref+'。GATE 经 '+t.owner(g).ref+' 控制开关管，允许电流和动作时间需结合实际型号核算。',
      '不装会失去这路开关控制和电流监测，不能按普通导线处理。','复核采样压降、启动时间和开关管额定值。');
  }
  if(pins.length!==2||!distinct(...pins)||!resistance(part))return;
  for(const x of pins){
    const y=pins.find(a=>a!==x)!;
    const ic=t.one(x,control);
    if(ic){
      const chip=t.owner(ic);
      if(label(ic)==='SENSE'&&t.by(chip,/^VCC$/)?.net===y.net){
        const r=passiveValue(part.value,'R');
        const drop=r&&r<1?'按图上阻值 '+r+' Ω，每流过 1 A 压降约 '+Number((r*1000).toPrecision(4))+' mV（ΔV = I × R）。':'';
        return t.make('供电通路电流采样',[ic,t.by(chip,/^VCC$/)],
          '电流流过这颗小电阻时，两端会有一点电压差。旁边的芯片用它判断电流大小。',
          t.endpoint(ic)+' 与 VCC 跨接该电阻。'+drop+'这只表示换算关系，不能用来推断允许电流。',
          '留空会断开供电。换成导线会让芯片测不到这段压降。','核对采样阈值、电阻误差和额定功率。');
      }
      if(label(ic)==='GATE'&&signal(y)){
        const q=t.one(y,(_,p)=>label(p)==='G');
        if(q)return t.make('电源开关栅极串联电阻',[ic,q],
          '芯片通过这颗电阻改变开关管控制脚的电压。电阻会影响开关动作的快慢。',
          t.endpoint(ic)+' 经 '+part.ref+' 驱动 '+t.endpoint(q)+'，与栅极电容一起影响边沿。',
          '少装会断开控制信号，短接又会改变开关速度。','检查启动时的栅极和输出电压变化。');
        const cap=t.one(y,d=>/^C\d/.test(d.ref)),end=cap&&t.far(cap);
        if(cap&&end&&ground(end))return t.make('栅极驱动端阻容支路',[ic,cap,end],
          '控制脚电压变化时，电流能经过这颗电阻给电容充放电，让开关的动作速度发生变化。',
          t.endpoint(ic)+' 经 '+part.ref+' 和 '+t.owner(cap).ref+' 串联到地。该支路与栅极直通路径不同，不能单独用它推算开通时间。',
          '少装会改变上电过程，即使还能通电也要检查刚开机时的电流。','核对输出爬升时间及峰值电流。');
      }
    }
    const pin=t.one(x,charger);
    if(pin&&label(pin)==='PGOOD'&&high(y))return t.make('充电状态上拉',[pin],
      '这颗电阻让状态线在芯片放开它时升到高电压，方便主控判断储能电容是否充好。',
      t.endpoint(pin)+' 经 '+part.ref+' 上拉到 '+net(y)+'。信号上的指示灯和控制器输入也要计入负载。',
      '没有其他上拉时，拿掉可能导致状态读错。','核对 PGOOD 阈值、输出方式和同网负载。');
    if(pin&&/SHDN/.test(label(pin))&&ground(y))return t.make('储能充电器关断脚下拉',[pin],
      '主控刚开机还没发出指令时，电阻让充电器的控制脚保持低电压。',
      t.endpoint(pin)+' 下拉至地，为低有效关断输入提供默认状态。实际状态还取决于主控驱动。',
      '少焊后，充电器可能在开机时意外开启。','确认上电次序和主控输出状态。');
    const j=ground(y)&&t.one(x,bridge);
    if(j){
      const center=t.pinsOf(t.owner(j)).find(a=>a.endpoint.pin==='2');
      const prog=center&&t.one(center,(d,a)=>charger(d)&&label(a)==='PROG');
      if(prog&&center&&distinct(x,center,y))return t.make('可选充电电流设定电阻',[j,center,prog],
        '焊桥选中这一边时，芯片根据这颗电阻的大小设置给储能电容充电的电流。',
        t.endpoint(prog)+' 接 '+t.endpoint(center)+'。只有连到 '+t.endpoint(j)+' 时，这一支才对地设定电阻。',
        '少焊会失去这一档电流。先看焊桥选了哪一边。','复核焊桥状态、两侧阻值和输入电源能力。');
    }
  }
}

function switched(t:Trace){
  const {part,pins}=t;
  if(!resistance(part)||pins.length!==2||!distinct(...pins))return;
  for(const x of pins.filter(signal)){
    const y=pins.find(z=>z!==x)!;
    const q=t.one(x,(d,p)=>pChannel(d)&&label(p)==='G');
    if(q&&high(y)){
      const s=t.by(t.owner(q),/^S$/),d=t.by(t.owner(q),/^D$/);
      if(s&&d&&s.net===y.net&&distinct(q,d,s))return t.make('高端开关栅极上拉',[q,s,d],
        '这颗电阻让开关管的控制脚在没人控制时回到电源电压，负载默认关着。',
        t.endpoint(q)+' 上拉到源极 '+net(s)+'，使 P 沟道管的栅源电压趋近于零。漏极接 '+net(d)+'。',
        '少装后可能在开机时误接通这一路电源。','检查栅极控制和上电默认状态。');
    }
    const cpu=t.one(x,logic);
    if(!cpu)continue;
    const r=t.one(x,resistance),far=r&&t.far(r);
    if(ground(y)&&r&&far&&t.one(far,(d,a)=>/NPN/i.test(id(d))&&label(a)==='B')){
      return t.make('开关控制信号下拉',[cpu,r,far],
        '芯片刚通电时可能还没给出命令。这颗电阻先把通往开关管的控制线拉低。',
        t.endpoint(cpu)+' 经 '+t.owner(r).ref+' 送往开关管基极，'+part.ref+' 提供默认低电平。',
        '少装会让开机时的开关状态更难确定。','核对上电和休眠时的控制电平。');
    }
    const top=ground(y)?r&&t.owner(r):part,low=ground(y)?part:r&&t.owner(r);
    const end=ground(y)?far:y,ret=ground(y)?y:far;
    if(!top||!low||!end||!ret||!ground(ret)||!r||!far)continue;
    const drain=t.one(end,(d,p)=>pChannel(d)&&label(p)==='D');
    const source=drain&&t.by(t.owner(drain),/^S$/);
    const hi=passiveValue(top.value,'R'),lo=passiveValue(low.value,'R');
    if(!drain||!source||!high(source)||!hi||!lo||!distinct(source,x,ret,end))continue;
    return t.make('开关控制的采样分压器',[cpu,r,far,drain,source],
      '开关管接通后，两颗电阻把较高的电压按比例降下来，芯片可以测中间接点的电压。关掉开关还能减少耗电。',
      t.endpoint(drain)+' 经 '+top.ref+'、'+low.ref+' 串到地，中点接 '+t.endpoint(cpu)+'。开关闭合且忽略负载时，V中 ≈ V漏 × '+low.value+' / ('+top.value+' + '+low.value+') ≈ '+Number((lo/(hi+lo)).toPrecision(4))+' × V漏。采样模式还需核对固件。',
      part===top?'少焊会断开采样输入。':'少焊可能使采样脚电压过高。','核实开关控制、电压范围和采样建立时间。');
  }
}

export function powerPaths(t:Trace){
  if(t.part.excluded)return;
  return reserve(t)??controller(t)??switched(t);
}
