import type {CircuitIndex, Component, Net} from './circuit';
import type {ConnectedPin,ComponentFunction} from './component-functions';
import {connections,groundName,supplyName,kind,isZeroOhm} from './explanations';
import {busLabel} from './i2c-signals';

const name=(p:ConnectedPin)=>(p.endpoint.pinName??'').toUpperCase().replace(/\s+/g,'').replace(/−/g,'-');
const distinct=(...pins:ConnectedPin[])=>new Set(pins.map(p=>p.net.id)).size===pins.length;
const power=(p:ConnectedPin)=>supplyName.test(p.net.name);
const ground=(p:ConnectedPin)=>groundName.test(p.net.name);
const signal=(p:ConnectedPin)=>!power(p)&&!ground(p);
const model=(p:Component)=>[p.model,p.partNumber,p.value].filter(Boolean).join(' ');
const line=(p:ConnectedPin)=>p.net.name||p.net.id;

// Treat a recognisable package as a clue. Check the actual endpoint and
// look for the matching return path before reporting its circuit function.
export function instrument(index:CircuitIndex,part:Component,pins:ConnectedPin[]):ComponentFunction|undefined{
  if(part.excluded||pins.length<2)return;
  const partModel=model(part);
  const neighbours=(n:Net,except=part)=>[...new Set(n.endpoints.map(e=>index.components.get(e.componentId)))]
    .filter((p):p is Component=>!!p&&!p.excluded&&p!==except);
  const wired=(p:ConnectedPin)=>neighbours(p.net).length>0;
  const find=(s:string)=>pins.find(p=>name(p)===s);
  const where=(p:ConnectedPin)=>(index.components.get(p.endpoint.componentId)?.ref||'?')+'.'+p.endpoint.pin+
    (name(p)&&name(p)!==p.endpoint.pin?' ('+name(p)+')':'')+' → '+line(p);
  function text(feature:string,ps:ConnectedPin[],basic:string,technical:string,loss:string,verify:string):ComponentFunction{
    const evidence=[...new Set(ps.map(where))];
    return {feature,evidence,beginner:basic+loss,engineer:technical+loss,loss,verify};
  }
  const sketch=(ps:ConnectedPin[])=>ps.map(where).join('，')+'。';
  const bus=()=>{
    const d=find('SDA'),c=find('SCL');
    if(!d||!c||!distinct(d,c)||![d,c].every(p=>signal(p)&&wired(p)))return;
    const dl=busLabel(line(d)),cl=busLabel(line(c));
    if(dl&&dl.line!=='SDA'||cl&&cl.line!=='SCL'||dl&&cl&&dl.bus!==cl.bus)return;
    return [d,c];
  };

  // INA260 contains a shunt. Every exposed terminal of one polarity
  // must agree. A load path through this IC is different from an ADC tap.
  if(/\bINA260(?!\d)/i.test(partModel)){
    const group=(side:string)=>{
      const all=pins.filter(p=>name(p)==='IN'+side||name(p)==='VIN'+side);
      return all.length&&all.every(p=>p.net.id===all[0].net.id)&&wired(all[0])?all:undefined;
    };
    const pos=group('+'),neg=group('-'),ctrl=bus(),v=find('VS'),g=find('GND');
    if(pos&&neg&&ctrl&&v&&g&&power(v)&&ground(g)&&distinct(pos[0],neg[0],...ctrl)&&
      !ground(pos[0])&&!ground(neg[0])){
      return text('自带采样电阻的电流与功率检测',[...pos,...neg,...ctrl,v,g],
        '这颗芯片里已经有一小段已知阻值的电阻。电流经过它时，芯片能测出电流有多大，再把结果交给主控。',
        part.ref+'（INA260）通过内置分流器测量电流。'+sketch([pos[0],neg[0],...ctrl])+'同极性电流端各接在同一网。',
        '少装会断开经过芯片的这条通路。若负载只从这里取电，它也会断电。','核对所有并联电流端、外接方向、额定条件与温升。');
    }
  }

  // External shunts, including independent input pairs in one package.
  if(kind(part)==='resistor'&&!part.resistorSections&&pins.length===2&&distinct(...pins)&&!isZeroOhm(part)){
    const small=pins[0].net.endpoints.length<pins[1].net.endpoints.length?pins[0]:pins[1];
    const across=neighbours(small.net).filter(c=>index.netsFor(c.id).includes(pins.find(p=>p!==small)!.net));
    if(across.some(c=>kind(c)==='resistor'))return;
    const matches=across.filter(c=>/\bINA(?:228|3221)(?!\d)/i.test(model(c)));
    if(matches.length!==1)return;
    const chip=matches[0],all=connections(index,chip);
    const multi=/\bINA3221/i.test(model(chip));
    for(const channel of multi?['1','2','3']:['']){
      const wire=(sign:string)=>all.filter(p=>['IN','VIN'].some(s=>name(p)===s+sign+channel||name(p)===s+channel+sign));
      const a=wire('+'),b=wire('-');
      if(a.length!==1||b.length!==1||!distinct(a[0],b[0])||![a[0],b[0]].every(p=>pins.some(r=>r.net.id===p.net.id)))continue;
      const meter=chip.ref+(channel?' 的第 '+channel+' 路':'');
      return text('电流采样电阻',[...pins,a[0],b[0]],
        '这颗电阻的两端接到 '+meter+(channel?'的两个测量脚。':' 的两个测量脚。')+'电流越大，电压差就越大。芯片靠这个差值测电流。',
        part.ref+' 是 '+meter+(channel?'的分流电阻。':' 的分流电阻。')+sketch([a[0],b[0]])+'按实际阻值换算 I = ΔV / R，核对电流采样范围和 P = I²R。'+
          (multi?'三个通道共用检测芯片，不可随一路同时去掉它。':''),
        '留空会切断经过电阻的通路。用导线代替会失去原有的测量压差。','核对量程设置、实际阻值、额定功率和外部是否有旁路。');
    }
  }

  if(kind(part)!=='resistor'&&/\bINA(?:228|3221)(?!\d)/i.test(partModel)){
    const ctrl=bus();
    const pos=pins.filter(p=>/^(?:V?IN\+[123]?|V?IN[123]\+)$/.test(name(p)));
    const measured=[...new Set(pos.flatMap(p=>neighbours(p.net)))].filter(r=>kind(r)==='resistor')
      .flatMap(r=>{
        const ps=connections(index,r);
        const result=instrument(index,r,ps);
        if(result?.feature!=='电流采样电阻'||!result.evidence.some(s=>s.startsWith(part.ref+'.')))return [];
        return [{r,ps,proof:result.evidence}];
      });
    if(ctrl&&measured.length){
      const names=measured.map(b=>b.r.ref).join('、');
      const reading=text('外接分流器的电流检测',[...ctrl,...measured.flatMap(m=>m.ps)],
        '这颗芯片读取 '+names+' 两端的电压差，算出流过电阻的电流。',
        part.ref+' 通过外接分流电阻测量电流。'+measured.map(m=>m.r.ref+' 对应 '+m.proof.slice(2).join('、')+'。').join('')+sketch(ctrl),
        '少装会失去这颗芯片负责的测量，电流仍可能流过外部电阻。','核对各路量程、阻值、校准设置和地址。');
      reading.evidence=[...new Set([...reading.evidence,...measured.flatMap(m=>m.proof)])];
      return reading;
    }
  }

  const v=find('VDD'),g=find('GND');
  if(/\bVCNL4040(?!\d)/i.test(partModel)&&v&&g&&power(v)&&ground(g)){
    const ctrl=bus(),anode=find('ANODE'),led=find('CATHODE_LED'),sink=find('CATHODE_SEN');
    if(ctrl&&anode&&led&&sink&&power(anode)&&led.net.id===sink.net.id&&signal(led)&&distinct(...ctrl,v,g,led)){
      return text('接近与环境光传感器',[v,g,anode,led,sink,...ctrl],
        '它发出看不见的红外光，再看有多少光被物体反射回来，判断有没有东西靠近。它还能感受周围的明暗。',
        part.ref+'（VCNL4040）用于接近和环境光检测。'+sketch([anode,led,sink,...ctrl])+'发光端和驱动端同网，读取方式和中断配置由固件决定。',
        '拿掉它会失去这里的感应功能。共用通信线的其他零件可能仍需要上拉电阻。','确认红外驱动电流、遮挡、阈值和实际启用的功能。');
    }
  }
  if(/JOYSTICK|摇杆/i.test(partModel)){
    const h=find('H'),vAxis=find('V'),hp=find('H+'),vp=find('V+'),hn=find('H-'),vn=find('V-');
    if(h&&vAxis&&hp&&vp&&hn&&vn&&power(hp)&&power(vp)&&ground(hn)&&ground(vn)&&distinct(h,vAxis)
       &&[h,vAxis].every(p=>signal(p)&&wired(p))){
      const button=find('SEL+'),ret=find('SEL-');
      const extra=button&&ret&&ground(ret)&&distinct(h,vAxis,button)&&wired(button)&&signal(button)?[button,ret]:[];
      return text('双轴摇杆',[h,vAxis,hp,vp,hn,vn,...extra],
        '推动摇杆时，两组电阻的分压会改变。芯片读这两个电压，就能分辨左右和上下。',
        part.ref+' 的摇杆横向和纵向滑动端分别引到 '+line(h)+'、'+line(vAxis)+'。'+sketch([h,vAxis,...extra])+'采样方式和中心值需查程序。',
        '不装就失去两个方向的控制。'+(extra.length?'按下摇杆的开关也会一起失去。':''),'核对模拟输入、按压开关、复用功能和校准范围。');
    }
  }
  if(/\bNAU7802(?!\d)/i.test(partModel)){
    const p=find('VIN1P'),n=find('VIN1N'),rp=find('REFP'),rn=find('REFN');
    if(!p||!n||!rp||!rn||!distinct(p,n,rp,rn)||!ground(rn)||!power(rp)||![p,n].every(signal))return;
    function leg(input:ConnectedPin){
      const matches=neighbours(input.net).filter(c=>kind(c)==='resistor'&&connections(index,c).length===2);
      if(matches.length!==1)return;
      const r=matches[0],outer=connections(index,r).find(p=>p.net!==input.net);
      if(!outer||!signal(outer))return;
      return {r,outer};
    }
    const plus=leg(p),minus=leg(n);
    if(plus&&minus&&distinct(p,n,plus.outer,minus.outer)){
      const sockets=neighbours(plus.outer.net).filter(c=>/^(?:J|CN|X|P)\d/i.test(c.ref)&&
        [minus.outer,rp,rn].every(pin=>index.netsFor(c.id).includes(pin.net)));
      if(sockets.length===1){
        const port=sockets[0];
        const contacts=connections(index,port).filter(c=>[plus.outer,minus.outer,rp,rn].some(x=>x.net===c.net));
        return text('称重电桥差分采样',[p,n,plus.outer,minus.outer,rp,rn,...contacts],
          '接上称重传感器后，重量变化会让两根信号线之间的电压差跟着变。这颗芯片把很小的差值放大并变成数字。',
          part.ref+'（NAU7802）第一路接 '+port.ref+' 的两根信号线，分别经过 '+plus.r.ref+' 和 '+minus.r.ref+'。'+
            sketch([p,n,rp,rn])+'接法适合称重电桥，实际接入的传感器类型、增益和标定需确认。',
          '少装会失去这路测量，另一组输入也共用这颗芯片。','核对电桥激励、参考端、量程、偏置和标定数据。');
      }
    }
  }

  if(/^D\d/i.test(part.ref)&&/DIODE|1N[0-9]|二极管/i.test(partModel)&&kind(part)!=='led'&&pins.length===2){
    const anode=find('A'),k=find('K')??find('C');
    if(anode&&k&&signal(anode)&&power(k)){
      const peers=neighbours(anode.net);
      const driver=peers.find(c=>/^Q\d/i.test(c.ref));
      const relay=peers.find(c=>/RELAY|继电器/i.test(model(c)));
      if(driver&&relay){
        const branch=instrument(index,driver,connections(index,driver));
        if(branch?.feature==='继电器线圈驱动'&&pins.every(p=>branch.evidence.includes(where(p)))){
          const role=text('继电器线圈的续流二极管',pins,
            '线圈断电时，里面的电流不会立刻停下。这颗二极管让电流绕回线圈，减小关断瞬间的电压冲击。',
            part.ref+' 反向并接在 '+relay.ref+' 的线圈两端，为 '+driver.ref+' 关断后的线圈电流提供续流路径。'+sketch(pins),
            '不装会失去这条保护通路。即使继电器还能动作，也要先保留这颗二极管。','核对极性、反向耐压、脉冲电流和释放时间。');
          role.evidence=branch.evidence;
          return role;
        }
      }
    }
  }

  // A low-side NPN driver, a coil with the opposite end on a supply, and
  // an optional reverse-oriented diode. Do not infer any contact state.
  if(/^Q\d/i.test(part.ref)&&/NPN|MMBT2222|2N2222|S8050|BC[58]47/i.test(partModel)&&!/PNP/i.test(partModel)){
    const base=find('B'),emitter=find('E'),collector=find('C');
    if(!base||!emitter||!collector||!distinct(base,emitter,collector)||!ground(emitter)||!signal(collector)||!signal(base)||!wired(base))return;
    const others=neighbours(collector.net);
    const relays=others.filter(c=>/RELAY|继电器/i.test(model(c)));
    if(relays.length!==1)return;
    const relay=relays[0];
    const coil=connections(index,relay).filter(p=>/^(?:1|2|A1|A2|COIL[+-])$/.test(name(p)));
    const feed=coil.find(power),switched=coil.find(p=>p.net.id===collector.net.id);
    if(coil.length!==2||!feed||!switched)return;
    const diode=others.find(d=>{
      if(!/DIODE|1N[0-9]|二极管/i.test(model(d))||kind(d)==='led')return false;
      const ends=connections(index,d);
      return ends.length===2&&ends.some(e=>name(e)==='A'&&e.net===collector.net)&&
        ends.some(e=>/^(K|C)$/.test(name(e))&&e.net===feed.net);
    });
    return text('继电器线圈驱动',[base,emitter,collector,feed,switched,...(diode?connections(index,diode):[])],
      '这颗三极管控制继电器的线圈有没有电。它导通时，电流可以从电源穿过线圈，再经过它回到地。'+
        (diode?'关断时，'+diode.ref+' 让线圈里还没消失的电流有路可走。':''),
      part.ref+' 是 '+relay.ref+' 继电器的低端驱动。'+sketch([base,emitter,collector,feed,switched])+
        (diode?diode.ref+' 反向并在线圈两端，提供续流通路。':'未确认线圈的续流通路。'),
      '去掉它，主控就不能通过这条路让继电器吸合。断电后哪两个触点接通，还要看继电器型号。','核对线圈额定电压、驱动能力、续流器件和触点接法。');
  }
}
