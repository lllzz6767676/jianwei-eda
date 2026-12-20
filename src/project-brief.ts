import type {CircuitIndex,Component,Net,Endpoint} from './circuit';
import {connections,isRegulator} from './explanations';
import {bridge,ground,high,id,label,logic,net,type Pin} from './branch-context';
import {partStep,wireStep,type Step} from './circuit-lesson';

export interface BriefRow {label:string;items:Step[]}
export interface ProjectBrief {chips:Step[];rails:BriefRow[];signals:BriefRow[];controls:BriefRow[]}
const supply=/^(?:(?:AV|DV|IOV|PV|CPV|V)(?:DD|CC|IN|BAT|BUS|M|IO|S|DDA)|VMOT(?:OR)?|V\+|VBAT|VIN)(?:\d+|@.*)?$/;
const ctl=/^(?:N?(?:SLEEP|EN|STBY|SHDN|RESET|RST|FAULT)|!SLEEP|MUTE|XSMT|WAKE|ALERT|ALRT|INT|IRQ|BOOT|ADDR|DRDY|GPIO_EN|MODE|FMT|FORMAT)(?:\d+|[_/!#].*)?$/;
const data=/^(?:[AB]_?(?:IN|OUT)\d|AIN\d|DIN|DOUT|BCLK|LRCK|(?:DATA|BITCLK|WORDSEL)_IN|OUT[LRA-B]|SCL|SDA|TXD?|RXD?|S[CD]K|MOS[I]|MISO|SDO|SDI|CS|D[+-]|USB_D[PM]|CAN[HL])(?:\d*|[_/].*)?$/;
const regulator=(c:Component)=>isRegulator(c)||/VREG_|FIXED VOLTAGE REGULATOR|稳压器/i.test(id(c));
const connector=(c:Component)=>!bridge(c)&&!logic(c)&&(/^(?:J|JP|CON|CN|P|USB)\$?\d/i.test(c.ref)||
  /HEADER|CONNECTOR|JACK|TERMBLOCK|SOCKET|TRRS|连接器|排针/i.test(id(c)));
const terminal=(c:Component,p:Endpoint)=>partStep(c,c.ref+'.'+p.pin+(p.pinName&&p.pin!==p.pinName?' '+p.pinName:''));
const rank=(p:Pin)=>Number(data.test(label(p))||data.test(net(p).toUpperCase()))*8+Number(ctl.test(label(p)))*3+Number(!ground(p));
const text=(s:string)=>s.replace(/\s+/g,' ').slice(0,36);
const unique=(steps:Step[])=>Array.from(new Map(steps.map(s=>[s.key+'\t'+s.label,s])).values());

// Display observed pin groups. No signal direction, voltage or switch state is
// inferred from the spelling of a network. Never join two nets by display name.
export function projectBrief(ix:CircuitIndex):ProjectBrief{
  const parts=[...ix.components.values()].filter(c=>!c.excluded);
  const all=parts.filter(c=>logic(c)||regulator(c)||(!connector(c)&&!bridge(c)&&/^X\d+/i.test(c.ref)))
    .map(c=>{
      const pins=connections(ix,c);
      const score=pins.reduce((n,p)=>n+rank(p),0);
      return {c,pins,score};
    }).filter(x=>x.pins.length>=2&&(logic(x.c)||regulator(x.c)||x.pins.filter(p=>data.test(label(p))).length>=2))
    .sort((a,b)=>b.score-a.score||a.c.ref.localeCompare(b.c.ref));
  const result:ProjectBrief={chips:[],rails:[],signals:[],controls:[]};
  const cores=all.slice(0,5);
  const endpoints=(n:Net,c:Component)=>n.endpoints.flatMap(p=>{
    const peer=ix.components.get(p.componentId);
    return peer&&peer!==c&&!peer.excluded?[{p,peer}]:[];
  });
  const used=new Set<string>();
  for(const {c,pins} of cores){
    const groups=new Set(pins.map(p=>label(p)));
    const tags=[];
    if(groups.has('SCL')&&groups.has('SDA'))tags.push('I²C');
    if(groups.has('DIN')&&groups.has('BCLK')&&groups.has('LRCK'))tags.push('数字音频');
    if(groups.has('OUTL')&&groups.has('OUTR'))tags.push('左右声道');
    if([...groups].some(s=>/^AIN\d/.test(s))&&/ADC|模数|ADS1[01]15/i.test(id(c)))tags.push('模拟采集');
    if([...groups].some(s=>/^[AB]_?OUT\d/.test(s))&&/DRIVER|驱动|DRV8833/i.test(id(c)))tags.push('驱动输出');
    if(regulator(c))tags.push('稳压');
    const model=text(c.value||c.model||'');
    result.chips.push(partStep(c,[c.ref,model,...tags].filter(Boolean).join(' · ')));
    const supplyPins=pins.filter(p=>!ground(p)&&(supply.test(label(p))||regulator(c)&&/^(?:IN|OUT|VOUT)$/.test(label(p))));
    const flow:Step[]=[];
    for(const p of supplyPins.slice(0,5)){
      const others=endpoints(p.net,c);
      flow.push(terminal(c,p.endpoint),wireStep(p));
      const source=others.find(o=>regulator(o.peer)&&/^V?OUT$/i.test(o.p.pinName||''))??others.find(o=>connector(o.peer));
      if(source)flow.push(terminal(source.peer,source.p));
      for(const {peer,p:near} of others){
        if(!/MOSFET|PMOS|NMOS|场效应管/i.test(id(peer))||!/^[DS]$/i.test(near.pinName||''))continue;
        const far=connections(ix,peer).filter(q=>label(q)===(near.pinName?.toUpperCase()==='D'?'S':'D')&&q.net.id!==p.net.id&&!ground(q));
        if(far.length!==1)continue;
        const port=endpoints(far[0].net,peer).find(o=>connector(o.peer));
        if(port)flow.push(terminal(peer,near),partStep(peer,peer.ref+' 核实开关状态'),terminal(peer,far[0].endpoint),wireStep(far[0]),terminal(port.peer,port.p));
      }
      const bead=others.find(o=>/^FB\d/i.test(o.peer.ref)&&/ferrite|磁珠/i.test(id(o.peer)));
      if(bead){
        const pair=ix.netsFor(bead.peer.id);
        if(pair.length===2)flow.push(partStep(bead.peer),...pair.filter(w=>w!==p.net).map(w=>({key:'net:'+w.id,label:w.name||w.id})));
      }
    }
    if(flow.length)result.rails.push({label:c.ref+' 电源脚',items:unique(flow)});
    for(const p of [...pins].sort((a,b)=>rank(b)-rank(a)||label(a).localeCompare(label(b)))){
      if(ground(p)||high(p)||supplyPins.includes(p)||/^(?:NC|DNC|EP|GND|VSS)/.test(label(p)))continue;
      const others=endpoints(p.net,c);
      const control=ctl.test(label(p))||ctl.test(net(p).toUpperCase());
      const peers=others.filter(o=>connector(o.peer)||bridge(o.peer)||logic(o.peer));
      const line=control?result.controls:result.signals;
      if(!peers.length&&!control&&!data.test(label(p)))continue;
      if(line.length>=(control?5:10)||used.has(p.net.id))continue;
      used.add(p.net.id);
      const items=[terminal(c,p.endpoint),wireStep(p),...peers.slice(0,3).map(o=>terminal(o.peer,o.p))];
      for(const {peer} of peers.filter(o=>bridge(o.peer))){
        const pair=connections(ix,peer);
        const far=pair.length===2&&pair.find(q=>q.net.id!==p.net.id);
        if(!far)continue;
        const slider=endpoints(far.net,peer).find(o=>/^WIPER$/i.test(o.p.pinName||''));
        if(slider)items.push(partStep(peer,peer.ref+' 核实通断'),wireStep(far),terminal(slider.peer,slider.p));
      }
      // Only a single, uniquely identifiable two-terminal resistor may lead to
      // a second net. Show the crossing explicitly, never as a direct wire.
      if(!peers.length&&!control){
        const series=others.filter(o=>/^R\d/i.test(o.peer.ref)&&!o.peer.resistorSections&&ix.netsFor(o.peer.id).length===2);
        if(series.length===1){
          const r=series[0].peer;
          const far=ix.netsFor(r.id).find(n=>n!==p.net);
          if(far){
            const remote=endpoints(far,r).filter(o=>connector(o.peer));
            if(remote.length&&remote.every(o=>!high({net:far,endpoint:o.p})&&!ground({net:far,endpoint:o.p})))
              items.push(partStep(r),{key:'net:'+far.id,label:far.name||far.id},...remote.slice(0,2).map(o=>terminal(o.peer,o.p)));
          }
        }
      }
      line.push({label:control?'控制 / 状态':'信号',items});
    }
  }
  return result;
}
