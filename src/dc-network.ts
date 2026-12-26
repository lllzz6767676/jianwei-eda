import type {CircuitIndex} from './circuit';
import {railVoltage} from './calculations';
import {Wiring,rail,netLabel,pinTag,type Edge} from './rewire-graph';
import {kind,ledPolarity} from './explanations';
import {operatingPoint,portResistance,type DiodeModel,type Element} from './dc-junction';
export type DiodeChoice={anode:string;model?:DiodeModel};
export type DiodePins={ref:string;pins:string[];anode?:string};

export interface DcConditions {
  // undefined selects a hint, null explicitly removes a voltage boundary.
  volts?:ReadonlyMap<string,number|null>;
  switches?:ReadonlyMap<string,string>; // component ID -> branch key or "off"
  resistors?:ReadonlyMap<string,number>;
  diodes?:ReadonlyMap<string,DiodeChoice>;
  omitted?:ReadonlySet<string>;
  external?:{volts:number;ohms:number};
  inject?:number; // amps into the selected node
  tolerance?:number; // independent fractional deviation of each on-board resistor
}
export type DcModel={
  probe:string; labels:Map<string,string>; branches:Element[]; names:Map<string,string>;
  boundaries:Map<string,number|null|undefined>;
  jumpers:Map<string,Map<string,string>>;
  unknown:Set<string>; loads:Set<string>; notes:Set<string>; errors:Set<string>;
  fitted:string[]; diodes:Map<string,DiodePins>;
};
export function defaultBoundary(name:string){
  if(/^(?:GND|0V|地)$/i.test(name.trim()))return 0;
  return railVoltage(name.trim());
}
export function extractDc(ix:CircuitIndex,probe:string,options:DcConditions={}):DcModel{
  const g=new Wiring(ix,options.omitted,true);
  const model:DcModel={probe,labels:new Map(),branches:[],names:new Map(),boundaries:new Map(),
    jumpers:new Map(),unknown:new Set(),loads:new Set(),notes:new Set(),errors:new Set(),fitted:[],diodes:new Map()};
  const {labels,branches,names,boundaries,jumpers,notes,errors}=model;
  const add=(part:Element,name:string)=>{branches.push(part);names.set(part.id,name);};
  const todo=new Set([probe]),seen=new Set<string>();
  // Edges are deduplicated by physical ID, not by net name or by path.
  // Expand until the next fixed voltage, even across a tapped junction.
  for(const id of todo){
    const net=ix.nets.get(id);
    if(!net||!net.endpoints.length){errors.add('所选网络已移空或不存在。');break;}
    const name=netLabel(ix,net);
    labels.set(id,name);
    const edges=g.edges.get(id)??[];
    const preset=defaultBoundary(net.name);
    const link=edges.some(e=>e.type==='jumper'||e.type==='strap'||e.type==='fuse'||e.type==='bead');
    let value=options.volts?.has(id)?options.volts.get(id):preset;
    if(value===undefined&&(!rail(net)||link&&!/^(?:VCC|VDD|VBUS|VIN|VSS|[ADP]?GND)\d*$/i.test(net.name)))value=null;
    boundaries.set(id,value);
    if(value===undefined){errors.add(name+' 需要指定电压或改为按接线求解。');continue;}
    if(value!==null){
      if(!Number.isFinite(value)){errors.add(name+' 电压无效。');continue;}
      add({type:'V',a:id,b:null,value,id:'v:'+id},name+' 电压边界');
      if(id!==probe)continue;
    }
    const info=g.cautions(id);
    for(const msg of info.messages)notes.add(msg);
    if(info.uncertain)errors.add(name+' 存在待确认连接，请先核对装配和引脚。');
    for(const t of g.here(id))if(!edges.some(e=>e.from.pin===t.pin)){
      const p=t.part,terms=g.parts.get(p.id)??[];
      const text=[p.model,p.description,p.value].join(' ');
      if(terms.length===2&&kind(p)!=='tvs'&&!/zener|稳压二极管|\b(?:TVS|ESD)\b/i.test(text)&&
          (kind(p)==='led'||/^(?:D|LED)\d/i.test(p.ref)||/\b(?:LED|diode|schottky)\b|二极管/i.test(text))){
        const pins=terms.map(k=>k.pin.pin),pol=terms.map(k=>ledPolarity(k.pin));
        const anode=pol.includes('K')?pins[pol.indexOf('A')]:undefined;
        model.diodes.set(p.id,{ref:p.ref,pins,anode});
        const choice=options.diodes?.get(p.id);
        if(choice){
          const key='d:'+p.id;
          if(seen.has(key))continue;
          seen.add(key);
          const i=pins.indexOf(choice.anode);
          if(i<0||anode&&choice.anode!==anode){
            errors.add(p.ref+' 需要确认阳极和阴极，请核对符号。');continue;
          }
          const x=terms[i],y=terms[1-i];
          todo.add(x.net.id);todo.add(y.net.id);
          if(!choice.model){errors.add(p.ref+' 的模型参数不完整或两点拟合无效。');continue;}
          add({...choice.model,id:key,type:'D',a:x.net.id,b:y.net.id},pinTag(x)+' 阳极 → '+pinTag(y)+' 阴极');
          continue;
        }
        notes.add(p.ref+' 未启用二极管模型，按高阻处理。');
      }
      model.loads.add(pinTag(t));
    }
    for(const e of edges){
      if(e.type==='C'){notes.add('电容按直流开路处理。');continue;}
      if(seen.has(e.key))continue;
      seen.add(e.key);
      const part=e.from.part;
      if(e.type==='jumper'){
        const list=jumpers.get(part.id)??new Map<string,string>();
        // A three-way selector exposes all arms even when entered from a throw.
        for(const t of g.parts.get(part.id)??[])for(const arm of g.edges.get(t.net.id)??[]){
          if(arm.from.part===part&&!list.has(arm.key))
            list.set(arm.key,[pinTag(arm.from),pinTag(arm.to)].sort().join(' ↔ '));
        }
        jumpers.set(part.id,list);
        if(list.size>2)notes.add(part.ref+' 仅枚举全部断开或单个触点接通。');
        const state=options.switches?.get(part.id);
        if(!state||state!=='off'&&!list.has(state))errors.add(part.ref+' 接通状态未指定。');
        if(e.key!==state)continue;
      }
      if(e.type==='bead'||e.type==='fuse')notes.add(part.ref+' 假设导通，忽略其直流阻抗。');
      if(e.type==='R'&&e.value===undefined)model.unknown.add(part.id);
      const ohms=e.type==='R'?(e.value??options.resistors?.get(part.id)):0;
      if(ohms===undefined||!Number.isFinite(ohms)||ohms<0){
        errors.add(part.ref+' 缺少有效阻值。');continue;
      }
      const [x,y]=orient(e);
      const key='r:'+e.key;
      add({type:'R',a:x.net.id,b:y.net.id,value:ohms,id:key},pinTag(x)+' → '+pinTag(y));
      if(ohms>0)model.fitted.push(key);
      todo.add(e.to.net.id);
    }
    if(todo.size>128||branches.length>256){errors.add('网络较大，请指定邻近的电源边界后重算。');break;}
  }
  for(const id of options.omitted??[]){
    const p=ix.components.get(id);
    if(p&&ix.netsFor(id).some(n=>labels.has(n.id)))notes.add(p.ref+' 按选择不装配。');
  }
  if(options.external){
    const {volts,ohms}=options.external;
    if(!Number.isFinite(volts)||!Number.isFinite(ohms)||ohms<=0)errors.add('请检查外接电压和正阻值。');
    else{
      let key='external';
      while(ix.nets.has(key))key+='_';
      labels.set(key,'外接电源');
      add({type:'V',a:key,b:null,value:volts,id:'external:V'},'外接电源');
      add({type:'R',a:key,b:probe,value:ohms,id:'external:R'},'外接电阻 → 测点');
    }
  }
  if(options.inject!==undefined&&options.inject!==0)
    add({type:'I',a:null,b:probe,value:options.inject,id:'bias'},'从参考端注入测点');
  return model;
}
function orient(e:Edge){
  return e.from.pin.pin<e.to.pin.pin?[e.from,e.to]:[e.to,e.from];
}
export function evaluateDc(m:DcModel,tolerance=0){
  const error=(msg:string)=>({ok:false as const,message:msg});
  if(m.errors.size)return error([...m.errors].join(' '));
  if(!(tolerance>=0&&tolerance<1))return error('容差应在 0 至 100% 之间且小于 100%。');
  const result=operatingPoint(m.branches,[m.probe]);
  if(!result.ok)return result;
  const volts=result.nodes.get(m.probe)!;
  const resistance=portResistance(m.branches,m.probe,result.slopes);
  let lo=volts,hi=volts,corners=0;
  let limit='';
  if(tolerance&&m.fitted.length){
    if(m.fitted.length>(result.iterations?5:8)||m.branches.length>48)limit='超过容差枚举范围，仅显示标称结果。';
    else{
      const positions=m.fitted.map(id=>m.branches.findIndex(p=>p.id===id));
      const parts=m.branches.slice();
      for(let mask=0;mask<2**positions.length;mask++){
        positions.forEach((k,i)=>{
          const p=m.branches[k];if(p.type==='R')parts[k]={...p,value:p.value*(1+(mask&(1<<i)?tolerance:-tolerance))};
        });
        const corner=operatingPoint(parts,[m.probe]);
        if(!corner.ok){limit='容差组合求解未完成，仅显示标称结果。';corners=0;lo=hi=volts;break;}
        const v=corner.nodes.get(m.probe)!;
        lo=Math.min(lo,v);hi=Math.max(hi,v);corners++;
      }
    }
  }
  return {...result,volts,resistance,lo,hi,corners,limit};
}
export const dcAt=(ix:CircuitIndex,probe:string,options:DcConditions={})=>
  evaluateDc(extractDc(ix,probe,options),options.tolerance);
