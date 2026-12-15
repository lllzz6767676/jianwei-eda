import type {CircuitIndex,Component,Net} from './circuit';
import type {ConnectedPin as Pin, ComponentFunction} from './component-functions';
import {connections,groundName,supplyName,kind,isZeroOhm} from './explanations';

export type {Pin};
export const label=(p:Pin)=>String(p.endpoint.pinName||p.endpoint.pin).trim().toUpperCase();
export const net=(p:Pin)=>p.net.name||p.net.id;
export const ground=(p:Pin)=>groundName.test(net(p));
export const high=(p:Pin)=>supplyName.test(net(p))||/^(?:VIN|VREG|VCC\d|VOUT|VDDIO|VBUS|VUSB)$/i.test(net(p));
export const signal=(p:Pin)=>!high(p)&&!ground(p);
export const distinct=(...pins:Pin[])=>new Set(pins.map(p=>p.net.id)).size===pins.length;
export const id=(c:Component)=>[c.model,c.value,c.description,c.partNumber].filter(Boolean).join(' ');
export const bridge=(c:Component)=>/JUMPER|SOLDER[-_ ]?BRIDGE|焊桥|跳线/i.test(id(c));
export const resistance=(c:Component)=>!c.resistorSections&&kind(c)==='resistor'&&!isZeroOhm(c);
export const logic=(c:Component)=>/^(?:U|IC)\d/i.test(c.ref)||kind(c)==='mcu';
export const byName=(ps:Pin[],re:RegExp)=>ps.find(p=>re.test(label(p)));
export const resetLabel=(s:string)=>/(?:^|[(_~!/])(?:N?RESET|N?RST)(?:[)/!_]|$)/i.test(s);
export const irqLabel=(s:string)=>/(?:^|[_/!])(?:INT(?:ERRUPT)?\d*|IRQ\d*|ALERT)(?:[!/_]|$)/i.test(s);

// This is an evidence builder, not a connectivity solver. Only follow a
// passive or a jumper when the caller explicitly identifies both terminals.
export class Trace {
  constructor(readonly index:CircuitIndex,readonly part:Component,readonly pins:Pin[]){}
  pinsOf(c:Component){return c===this.part?this.pins:connections(this.index,c);}
  owner(p:Pin){return this.index.components.get(p.endpoint.componentId)!;}
  by(c:Component,re:RegExp){return byName(this.pinsOf(c),re);}
  near(p:Pin,match:(c:Component,pin:Pin)=>boolean=()=>true){
    const out:Pin[]=[];
    for(const e of p.net.endpoints){
      if(e.componentId===p.endpoint.componentId)continue;
      const c=this.index.components.get(e.componentId);
      const peer={net:p.net,endpoint:e};
      if(c&&!c.excluded&&match(c,peer))out.push(peer);
    }
    return out;
  }
  one(p:Pin,match:(c:Component,pin:Pin)=>boolean){
    const hits=this.near(p,match);
    if(hits.length===1)return hits[0];
  }
  far(p:Pin){
    const a=this.pinsOf(this.owner(p));
    if(a.length===2&&distinct(...a))return a.find(e=>e.net!==p.net);
  }
  endpoint(p:Pin){
    const e=p.endpoint;
    return this.owner(p).ref+'.'+e.pin+(e.pinName&&e.pinName!==e.pin?' ('+e.pinName+')':'');
  }
  desc(...ps:Pin[]){
    const groups=new Map<Net,Set<string>>();
    for(const p of ps){
      const ids=groups.get(p.net)??new Set<string>();
      ids.add(this.endpoint(p));groups.set(p.net,ids);
    }
    return [...groups].map(([n,ids])=>[n.name||n.id,...ids].join(' ↔ '));
  }
  make(feature:string,ps:(Pin|undefined)[],plain:string,technical:string,loss:string,verify:string):ComponentFunction{
    const selected=ps.filter((p):p is Pin=>!!p);
    const evidence=this.desc(...this.pins,...selected);
    const direct=this.desc(...this.pins).slice(0,4).join('，');
    return {feature,beginner:plain+loss,engineer:technical+loss+' 接线为 '+direct+'。',loss,verify,evidence};
  }
}
