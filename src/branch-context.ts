import type {CircuitIndex,Component,Net} from './circuit';
import type {ConnectedPin as Pin, ComponentFunction} from './component-functions';
import {connections,groundName,supplyName,kind,isZeroOhm} from './explanations';

export type {Pin};
export const label=(p:Pin)=>String(p.endpoint.pinName||p.endpoint.pin).trim().toUpperCase();
export const net=(p:Pin)=>p.net.name||p.net.id;
export const ground=(p:Pin)=>groundName.test(net(p));
export const high=(p:Pin)=>supplyName.test(net(p))||/^(?:VIN|VREG|VCC\d|VOUT|VDDIO|VBUS|V_?USB|V_BATT?|VHI|V\+|3V3SW|EXT_PWR|QWIIC_PWR)$/i.test(net(p));
export const signal=(p:Pin)=>!high(p)&&!ground(p);
export const distinct=(...pins:Pin[])=>new Set(pins.map(p=>p.net.id)).size===pins.length;
export const id=(c:Component)=>[c.model,c.value,c.description,c.partNumber].filter(Boolean).join(' ');
export const bridge=(c:Component)=>/JUMPER|SOLDER[-_ ]?BRIDGE|焊桥|跳线/i.test(id(c));
export const resistance=(c:Component)=>!c.resistorSections&&kind(c)==='resistor'&&!isZeroOhm(c);
export const logic=(c:Component)=>/^(?:U|IC)\$?\d/i.test(c.ref)||kind(c)==='mcu'||/^(?:MDBT50|nRF52\d{3})/i.test(c.model);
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

// A label can survive after the only actual load or driver was moved.
// Only call out named, functional pins. An unpopulated header, a mounting
// tab or a final pixel's data output alone is not a connectivity fault.
export function isolatedTerminal(t:Trace){
  const {part,pins}=t;
  if(part.excluded||pins.length<2)return;
  const model=part.model+' '+(part.value||'');
  for(const x of pins){
    if(x.net.endpoints.length!==1||!signal(x))continue;
    const name=label(x);
    let role='',impact='';
    if(/^(?:SDA|SCL)$/.test(name)&&logic(part)&&byName(pins,name==='SDA'?/^SCL$/:/^SDA$/)){
      role=name==='SDA'?'通信数据':'通信时钟';impact='当前图中没有完整的两线通信路径。';
    }else if(/QWIIC[_ -]CONNECTOR|STEMMA[_ -]I2C/i.test(model)&&/^(3|4|SDA|SCL)$/.test(name)){
      role='接口信号';impact='这个插座可能仍有电，却无法和主板正常传数据。';
    }else if(name==='CELL'&&/MAX17048/i.test(model)){
      role='电池电压采样';impact='即使能和主控通信，也不能据此确认可以测到电池电量。';
    }else if(/^(VOUT|OUT)$/.test(name)&&/VREG|LDO|V_REG|REGULATOR/i.test(model)){
      role='稳压输出';impact='还看不到这一路给哪个器件供电。';
    }else if(/^(VO_P|VO_N)$/.test(name)&&/PAM8301/i.test(model)){
      role='扬声器输出';impact='两个输出之间的声音回路可能不完整。';
    }else if(/^(?:C|E)$/.test(name)&&/PHOTOTRANSISTOR|ALS[-_ ]?PT/i.test(model)){
      role='感光电流';impact='可能无法把光照变化转换成可读的电压。';
    }else if(/QH/.test(name)&&/74(?:\*|[A-Z]+)165/.test(model)){
      role='按键读出';impact='寄存器可能仍在采集，但看不到从此脚送回主控的通路。';
    }else if(name==='+'&&/BATTERY|ML414/i.test(model)){
      role='电池正端';impact='没有找到这颗电池给其他器件供电的路径。';
    }
    if(role)return t.make(role+'只有一个端点',[],
      '这只脚虽然有线名，图里却找不到接在另一头的零件。'+impact,
      t.endpoint(x)+' 在 '+net(x)+' 上只有这一个端点。'+impact,
      '先核对漏接、跨页连接和导出范围，不能据此判断可以不装。','在原图高亮这条线，核对所有页和导出的网表。');
  }
}
