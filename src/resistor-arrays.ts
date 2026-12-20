import type { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { connections, groundName, kind, ledPolarity, outputPin, supplyName } from './explanations';
import { passiveValue } from './calculations';
import { parallelGroups } from './reading-check';

type Pad = { net: Net; endpoint: Endpoint };
type Section = { name: string; pins: [string,string]; ends: [Pad | undefined, Pad | undefined] };
type ArrayLamp = { part: Component; junction: Pad; outer: Pad; rail: Net; sections: Section[]; mode: 'supply' | 'sink' | 'source' | 'shared' };
export interface ArrayCircuit { pack: Component; sections: Section[]; lamp?: ArrayLamp }

const netName = (net: Net) => net.name || net.id;
const uart = /(?:^|[^A-Z0-9])(?:RXD|TXD)\d*(?=$|[^A-Z0-9])/i;
function serialPin(pin: Endpoint, index: CircuitIndex) {
  return kind(index.components.get(pin.componentId)) === 'mcu' && uart.test(pin.pinName ?? '');
}
function testPad(pin: Endpoint, index: CircuitIndex) {
  const p = index.components.get(pin.componentId);
  return p && /^TP(?:\d|[_-])|^TESTPOINT/i.test(p.ref) && /test.?p(?:ad|oint)|测试点|^TP(?:[_-]|$)/i.test([p.model,p.description].join(' ')) && connections(index,p).length === 1;
}
function packageSections(index: CircuitIndex, pack: Component): Section[] | undefined {
  if (!pack.resistorSections) return;
  const pads = new Map<string,Pad>();
  for (const pad of connections(index, pack)) {
    if (pads.has(pad.endpoint.pin)) return;
    pads.set(pad.endpoint.pin, pad);
  }
  return pack.resistorSections.map(({name, pins}) => ({name, pins, ends: [pads.get(pins[0]), pads.get(pins[1])]}));
}

export function arrayCircuit(index: CircuitIndex, part: Component): ArrayCircuit | undefined {
  const own = packageSections(index, part);
  if (own) return {pack: part, sections: own};
  if (kind(part) !== 'led') return;
  const pins = connections(index, part);
  if (pins.length !== 2 || pins[0].net.id === pins[1].net.id) return;
  for (const junction of pins) {
    const outer = pins.find(p => p !== junction)!;
    const polarity = ledPolarity(junction.endpoint), otherPolarity = ledPolarity(outer.endpoint);
    if (!polarity || !otherPolarity || polarity === otherPolarity || supplyName.test(junction.net.name) || groundName.test(junction.net.name)) continue;
    const peers = junction.net.endpoints.filter(p => p.componentId !== part.id && !testPad(p,index));
    const packs = new Set(peers.map(p => p.componentId));
    if (packs.size !== 1) continue;
    const pack = index.components.get(peers[0].componentId);
    const sections = pack && packageSections(index, pack);
    if (!pack || !sections) continue;
    const feeds = sections.filter(s => s.ends.some(p => p?.net.id === junction.net.id));
    const far = feeds.map(s => s.ends.find(p => p && p.net.id !== junction.net.id));
    if (!feeds.length || feeds.length !== peers.length || far.some(p => !p) || new Set(far.map(p => p?.net.id)).size !== 1) continue;
    const rail = far[0]!.net, positive = polarity === 'A';
    if (!(positive ? supplyName : groundName).test(rail.name) || rail.id === outer.net.id) continue;
    const isReturn = (positive ? groundName : supplyName).test(outer.net.name);
    const driver = outputPin(index, outer.net);
    if (!isReturn && !driver) continue;
    const shared = !isReturn && outer.net.endpoints.some(pin => pin !== driver && pin.componentId !== part.id && !testPad(pin,index));
    const mode = isReturn ? 'supply' : shared ? 'shared' : positive ? 'sink' : 'source';
    return {pack, sections, lamp: {part, junction, outer, rail, sections: feeds, mode}};
  }
}

export function arrayObservations(index: CircuitIndex, circuit: ArrayCircuit) {
  const {pack, sections, lamp} = circuit;
  const evidence = sections.map(s => pack.ref + ' ' + s.name + '　' + s.pins.map((pin,i) => {
    const wire = s.ends[i]?.net;
    if (!wire) return pack.ref + '.' + pin + '（没有接线记录）';
    const devices = wire.endpoints.filter(p => serialPin(p,index)).map(p => index.components.get(p.componentId)!.ref + '.' + p.pin + ' (' + p.pinName + ')');
    return pack.ref + '.' + pin + ' → ' + netName(wire) + (devices.length ? ' / ' + devices.join('、') : '');
  }).join(' ↔ '));
  const used = sections.filter(s => s.ends[0] && s.ends[1] && s.ends[0].net.id !== s.ends[1].net.id);
  const serial = used.filter(s => s.ends.every(e => e?.net.endpoints.some(p => serialPin(p, index))));
  const shared = serial.length ? serial.map(s => s.name).join('、') + ' 通道连接串口信号。需要这些串口通路时应保留整个 ' + pack.ref + '。' :
    '拆下 ' + pack.ref + ' 会同时断开其各节电阻。省料要按整颗封装计算。';
  if (!lamp && !pack.excluded && used.length===sections.length) {
    const pull:string[]=[],address:string[]=[],extra:string[]=[],rails=new Set<string>();
    for (const {name,ends} of used) {
      const [a,b]=ends;
      if (!a || !b) continue;
      const rail=[a,b].find(p=>groundName.test(p.net.name)||supplyName.test(p.net.name));
      if(!rail)continue;
      const target=rail===a?b:a;
      if(groundName.test(target.net.name)||supplyName.test(target.net.name))continue;
      for(const e of target.net.endpoints){
        const peer=index.components.get(e.componentId);
        if(!peer||peer===pack||peer.excluded)continue;
        const pin=(e.pinName||e.pin).toUpperCase();
        if(supplyName.test(rail.net.name)&&/^(SCL|SDA)$/.test(pin)&&new RegExp('^'+pin+'(?:$|_)','i').test(target.net.name)){
          pull.push(name+' 将 '+netName(target.net)+' 上拉到 '+netName(rail.net));rails.add(rail.net.id);
        }else if(groundName.test(rail.net.name)&&/^A[01]$/.test(pin)&&/INA(?:219|226)/i.test([peer.model,peer.value].join(' '))){
          address.push(name+' 下拉 '+peer.ref+' 的地址脚 '+pin);
        }else continue;
        extra.push(name+'　'+netName(target.net)+' ↔ '+peer.ref+'.'+e.pin+' ('+pin+')');
        break;
      }
    }
    if(pull.length){
      const part=address.length?'和地址下拉':'';
      const loss='拆掉整颗会一并失去这些电阻，可能导致通信失败'+(part?'或地址变化':'')+'。';
      return {evidence:[...evidence,...extra],feature:'排阻的总线上拉'+part,
        beginner:'几个电阻装在同一颗 '+pack.ref+' 里。其中有的让通信线在被放开后回到高电压。'+
          (part?'还有的给芯片选择通信地址。':'')+(rails.size>1?'两边接的电源不同，要分开看。':'')+loss,
        engineer:pack.ref+' 有 '+sections.length+' 节。'+pull.concat(address).join('，')+'。'+
          (rails.size>1?'上拉分属不同电源网，不能直接按并联计算。':'')+loss,
        loss,verify:'逐节核实上拉电源、地址位、其他并联电阻及剩余通道用途。'};
    }
  }
  const groups=pack.excluded?[]:parallelGroups(used.map(s=>({name:s.name,nets:s.ends.map(p=>p!.net.id)})));
  const r=passiveValue(pack.value,'R');
  const parallels=groups.map(group=>{
    const names=group.map(s=>s.name).join('、');
    return names+(group.length===2?' 这两节':' 这几节')+'的两端分别接在相同的两根线上，所以它们并联。'+
      (r&&r>0? '每节 '+r+' Ω，合起来相当于一只 '+Number((r/group.length).toPrecision(5))+' Ω 的电阻。':'');
  }).join('');
  const serialUse=serial.length?serial.map(s=>s.name).join('、')+' 接在串口线上，负责传递数据。':'';
  if (!lamp) return {evidence, beginner: '图上分开画的 ' + sections.length + ' 个电阻装在同一颗 ' + pack.ref + ' 里。' + serialUse + parallels,
    engineer: pack.ref + ' 含 ' + sections.length + ' 节独立电阻，图中有 ' + used.length + ' 节的两端分别接到不同网络。' + parallels + shared,
    feature: pack.ref + ' 的整颗排阻', loss: shared, verify: '按引脚逐节核对两端的网络、串口和其他仍需保留的用途。'};
  const {part, mode, outer, junction, rail} = lamp;
  const labels = lamp.sections.map(s => s.name).join('、'), railName = netName(rail), outerName = netName(outer.net);
  const parallel = lamp.sections.length > 1 ? '并联' : '串在灯支路中';
  const ohms = r && lamp.sections.length > 1 ? '。按每节 ' + r + ' Ω 算，等效 ' + Number((r / lamp.sections.length).toPrecision(5)) + ' Ω' : '';
  const description = mode === 'supply' ? '电源电压足够时，这盏灯会一直亮。' :
    outerName + (ledPolarity(outer.endpoint) === 'K' ? ' 电压足够低时' : ' 电压足够高时') + '，这盏灯才会亮。';
  const loss = '只留空 ' + part.ref + '，这盏灯就不会亮，' + pack.ref + ' 的其他通道仍然接通。';
  evidence.push(part.ref + '.' + junction.endpoint.pin + ' → ' + netName(junction.net) + '；' + part.ref + '.' + outer.endpoint.pin + ' → ' + outerName);
  return {evidence, beginner: description + pack.ref+' 里的 '+labels+' 限制流过灯的电流。'+(lamp.sections.length>1?parallels:'') + loss + (mode === 'shared' ? '这根信号线还连着其他器件，要检查灯会不会影响信号。' : ''),
    engineer: pack.ref + ' 的 ' + labels + ' 通道' + parallel + ohms + '。' + railName + ' 经这些电阻连到 ' + part.ref + '.' + junction.endpoint.pin + '，另一脚接 ' + outerName + '。' + description + shared,
    feature: part.ref + (mode === 'supply' ? ' 电源指示' : ' 在 ' + outerName + ' 上的指示'), loss,
    verify: mode === 'shared' ? '灯接在多个器件共用的 ' + outerName + ' 上。核对外部驱动电平、容许电流和接收端波形，再决定改装。' : '确认产品操作、调试和出厂验收是否要看这盏灯。保留共用排阻的其他通路。'};
}

/** Include other channels of the same package and the bridge MCU's actual UART links in the model excerpt. */
export function arrayContextNets(index: CircuitIndex, circuit: ArrayCircuit): Set<Net> {
  const wires = new Set(index.netsFor(circuit.pack.id));
  if (!circuit.lamp) return wires;
  for (const endpoint of circuit.lamp.outer.net.endpoints) {
    const chip = index.components.get(endpoint.componentId);
    if (!chip || kind(chip) !== 'mcu') continue;
    for (const port of connections(index,chip).filter(p => serialPin(p.endpoint,index)).slice(0,8)) {
      wires.add(port.net);
      for (const pin of port.net.endpoints) {
        const peer = index.components.get(pin.componentId);
        if (!peer?.resistorSections) continue;
        const match = packageSections(index,peer)?.find(s => s.pins.includes(pin.pin));
        for (const pad of match?.ends ?? []) if (pad) wires.add(pad.net);
      }
    }
  }
  return wires;
}
