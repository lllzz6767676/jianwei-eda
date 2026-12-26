import type {CircuitIndex, Component, Endpoint, Net} from './circuit';
import {kind, isZeroOhm, groundName, supplyName} from './explanations';
import {bridge} from './branch-context';
import {passiveValue,stripPackage} from './calculations';

// Vertices are net IDs, never the human-readable signal names. Each transition
// must be witnessed by a physical pair of pins. No crossing a chip by model name.
export type Terminal = {net:Net; pin:Endpoint; part:Component};
type Device = 'R'|'C'|'strap'|'jumper'|'fuse'|'bead';
export type Edge = {from:Terminal; to:Terminal; type:Device; key:string; value?:number};
export type Route = {
  key:string; kind:'up'|'down'|'cap'|'tie'|'link';
  endId:string; end:string; proof:string; parts:string[]; refs:string[]; passives:string[];
  switches:string[]; via:string[]; value?:number; capacitive:boolean; intermediate:string[];
};
export type Snapshot = {nodes:number; active:number; paths:Route[]; limits:string[]};
export const pinTag=(t:Terminal)=>t.part.ref+'.'+t.pin.pin;
// Assign labels from the canonical, stable net order. Do not expose the host's
// sheet UUID in a report or in the evidence prepared for a model.
const labelCache=new WeakMap<CircuitIndex,Map<string,string>>();
export function netLabel(ix:CircuitIndex,n:Net){
  let labels=labelCache.get(ix);
  if(!labels){
    labels=new Map();
    const groups=new Map<string,Net[]>();
    for(const net of ix.nets.values()){
      const name=net.name||'未命名网络';
      const group=groups.get(name)??[];
      group.push(net);groups.set(name,group);
    }
    for(const [name,group] of groups)group.forEach((net,i)=>
      labels!.set(net.id,name+(group.length>1?' / 同名网 '+(i+1):'')));
    labelCache.set(ix,labels);
  }
  return labels.get(n.id)??n.name;
}
const unplaced=/(?:^|\W)(?:DNP|DNI|DNF|NF|NO[ _-]?FIT|NOT[ _-]?FITTED|NC[ _-]?PART|不装配?|不贴装|未装)(?:$|\W)/i;
// In "100 nF" NF is a unit. Normalize inside each field only, preserving
// standalone NF and any additional DNP tag on the same part.
// Neither a bare NC/NM value on a passive nor "0" on a capacitor
// establishes a physical branch. Keep the copper, withhold its contribution.
export function uncertainValue(p:Component){
  const v=p.value?.trim();
  return !!v&&(/^(?:NC|NM)$/i.test(v)&&['capacitor','resistor'].includes(kind(p))||
    v==='0'&&kind(p)==='capacitor');
}
export const installed=(p:Component)=>!p.excluded&&!uncertainValue(p)&&![p.model,p.value].some(s=>s&&unplaced.test(s.replace(/(\d)\s+nf\b/ig,'$1nF')));
export function rail(n:Net) {
  const s=n.name.trim();
  if(groundName.test(s)||/^(?:GNDA|GNDD|DGND|PGND|AVSS|DVSS|VSSIO|GND\d+)$/i.test(s))return 'gnd';
  // Control and measurement signals can share the supply's prefix.
  if(/(?:^|[_-])(?:EN|ENABLE|SENSE|DET|DETECT|MON|ADC|FB|PG|PGOOD|OK|FAULT|CTRL)\d*(?:[_-]|$)/i.test(s))return;
  if(supplyName.test(s)||/^(?:VCC|VDD)(?:\d+|ANA|DIG|CORE|INT|IO|EXT|PLL|A|B)$/i.test(s)||
      /^(?:[A-Z0-9]+[_-])+(?:VCC|VDD)$/i.test(s)||
      /^(?:VBUS\d+[AB]?|[+]?\d+(?:\.\d+)?V\d*OUT|\+V[HLM]|VMOT|VIO|AVCC|DVCC|[ADP]VDD|VREG|VIN|VBATT?|VUSB|V_USB|V_BAT|V\+|[+]?\d+V\d+)(?:[_-][A-Z\d]+)*$/i.test(s))return 'vcc';
}
// Only strip a complete positive voltage rating or a bounded tolerance
// from a library value. Never use this more permissive syntax for user edits.
function capacitance(raw:string|undefined){
  const s=stripPackage(raw||'');
  if(s.length>96)return;
  const tail=/^(.+?\S)(?:\s*[/_]\s*|\s+|-)(\d+(?:[.,]\d+)?)\s*V$/i.exec(s);
  const head=/^(\d+(?:[.,]\d+)?)\s*V(?:\s*[/_]\s*|\s+|-)(.+)$/i.exec(s);
  if(!tail&&!head)return passiveValue(raw,'C');
  const value=(tail?tail[1]:head![2]).replace(',','.');
  const volts=Number((tail?tail[2]:head![1]).replace(',','.'));
  if(volts>0&&Number.isFinite(volts)&&/^\d+(?:\.\d+)?\s*[pnumµμ]\d*\s*f?$/i.test(value))
    return passiveValue(value,'C');
}
export function nominalOhms(raw:string|undefined){
  const s=stripPackage(raw||'');
  if(s.length>96)return;
  const m=/^(.+?)(?:\s*(?:[/_±]|\+\/-)\s*|\s+)(\d+(?:[.,]\d+)?)\s*%$/.exec(s);
  if(m){
    const pct=Number(m[2].replace(',','.'));
    if(!(pct>0&&pct<=100))return;
  }
  const value=(m?m[1]:s).replace(/\s+\d+(?:\.\d+)?W$/i,'');
  if(/^\d+(?:\.\d+)?\s*mR$/.test(value))return passiveValue(value.slice(0,-1),'R');
  return passiveValue(value,'R');
}
const empty=(a:string[])=>[...new Set(a)].sort();
export function resistText(v:number){
  const [scale,unit]=v>=1e6?[1e6,'MΩ'] as const:v>=1e3?[1e3,'kΩ'] as const:[1,'Ω'] as const;
  return Number((v/scale).toPrecision(5))+' '+unit;
}
export function capText(v:number){
  const [scale,unit]=v>=1e-6?[1e-6,'µF'] as const:v>=1e-9?[1e-9,'nF'] as const:[1e-12,'pF'] as const;
  return Number((v/scale).toPrecision(5))+' '+unit;
}

export class Wiring {
  readonly terminals=new Map<string,Terminal[]>();
  readonly parts=new Map<string,Terminal[]>();
  readonly edges=new Map<string,Edge[]>();
  private readonly issues=new Map<string,Set<string>>();
  private readonly uncertain=new Set<string>();
  private readonly repeated=new Set<string>();
  private readonly ambiguous=new Set<string>();
  constructor(readonly ix:CircuitIndex,readonly omitted:ReadonlySet<string>=new Set(),private readonly dc=false){
    const refs=new Set<string>();
    for(const p of ix.components.values()){
      if(refs.has(p.ref))this.repeated.add(p.ref);
      refs.add(p.ref);
    }
    for(const n of ix.nets.values()){
      const ts:Terminal[]=[];
      this.terminals.set(n.id,ts);
      for(const pin of n.endpoints){
        const part=ix.components.get(pin.componentId);
        if(!part){this.note(n,'存在无归属端点');continue;}
        const t={net:n,pin,part};
        if(!installed(part)||omitted.has(part.id)){
          if(part.excluded==='no-bom'&&!omitted.has(part.id))
            this.note(n,part.ref+' 不进 BOM，装配状态待确认');
          else if(!part.excluded&&!omitted.has(part.id)&&uncertainValue(part))
            this.note(n,part.ref+' 标值为 '+part.value+'，装配和参数待确认');
          else this.note(n,part.ref+' 按不装配处理',false);
          continue;
        }
        ts.push(t);
        const list=this.parts.get(part.id)??[];
        list.push(t);this.parts.set(part.id,list);
      }
    }
    for(const [id,ts] of this.parts)this.addDevice(ix.components.get(id)!,ts);
  }
  private note(n:Net,issue:string,uncertain=true){
    if(uncertain)this.uncertain.add(n.id);
    const notes=this.issues.get(n.id)??new Set<string>();
    notes.add(issue);this.issues.set(n.id,notes);
  }
  private addDevice(part:Component,ts:Terminal[]){
    const blocked=(s:string)=>{for(const t of ts)this.note(t.net,part.ref+' '+s);};
    const pins=new Map(ts.map(t=>[t.pin.pin,t]));
    if(pins.size!==ts.length||pins.has('')||this.repeated.has(part.ref)){
      for(const t of ts)this.ambiguous.add(t.net.id);
      blocked('脚号或位号有歧义，停止跨件追踪');return;
    }
    const connect=(a:Terminal,b:Terminal,type:Device,value?:number)=>{
      if(a.net===b.net)return;
      const key=JSON.stringify([part.id,...[a.pin.pin,b.pin.pin].sort()]);
      const insert=(from:Terminal,to:Terminal)=>{
        const x=this.edges.get(from.net.id)??[];
        x.push({from,to,type,key,value});this.edges.set(from.net.id,x);
      };
      insert(a,b);insert(b,a);
    };
    if(part.resistorSections){
      const assigned=new Set<string>();
      for(const {pins:[a,b]} of part.resistorSections){
        if(assigned.has(a)||assigned.has(b)||a===b){blocked('排阻通道不独立');return;}
        assigned.add(a);assigned.add(b);
      }
      const r=nominalOhms(part.value);
      for(const {pins:[a,b]} of part.resistorSections){
        const x=pins.get(a),y=pins.get(b);
        if(x&&y)connect(x,y,r===0||isZeroOhm(part)?'strap':'R',r);
      }
      return;
    }
    // In DC mode a mechanical switch is a user-selected constraint.
    // Admit only two-pole terminals or a uniquely identified common contact.
    const symbol=[part.model,part.description].join(' ').replace(/[_-]/g,' ');
    const tactile=/\b(?:tac(?:t(?:ile)?)?\s*(?:switch|sw)|push\s*button|momentary\s*switch)\b/i.test(symbol);
    if(this.dc&&(tactile||/^(?:S|SW)\d/i.test(part.ref)&&/\b(?:SPST|SPDT|switch)\b/i.test(symbol))){
      const electrical=ts.filter(t=>!/^M(?:NT|OUNT)(?:[@_-]?\d+)?$/i.test(t.pin.pinName||t.pin.pin));
      const joy=/joystick/i.test(symbol);
      const common=electrical.filter(t=>/^(?:COM|COMMON|C)$/i.test(t.pin.pinName||'')||
        joy&&t.pin.pinName?.toUpperCase()==='GND');
      const poles=[...new Map(electrical.map(t=>[t.net.id,t])).values()];
      if(electrical.length<2)return;
      if(common.length===1&&(electrical.length<=3||joy)){
        for(const e of electrical)if(e!==common[0])connect(e,common[0],'jumper');
      }else if(!/SPDT/i.test(symbol)&&!joy&&(electrical.length===2||
        poles.length===2&&(tactile||/tact|momentary/i.test(symbol)))){
        if(poles.length===2)connect(poles[0],poles[1],'jumper');
      }else blocked('开关通道待确认');
      return;
    }
    if(bridge(part)||/^(?:SJ|JMP)\d+$/i.test(part.ref)){
      const symbol=[part.model,part.value,part.description].join(' ');
      const middle=pins.get('2');
      if(ts.length===3&&/(?:SPDT|1P2T|one[ _-]+of[ _-]+two|select[ _-]+one|互斥|二选一)/i.test(symbol)){
        blocked('互斥触点不能同时闭合，请核对选择位置');
      }else if(ts.length===3&&middle){
        for(const arm of ts)if(arm!==middle)connect(arm,middle,'jumper');
      }else if(ts.length===2&&!/(?:JUMPER|JMP|SJ).*?(?:[_ -]3(?:\D|$)|3P)/i.test(symbol)){
        connect(ts[0],ts[1],'jumper');
      }else blocked('焊桥公共端待确认');
      return;
    }
    if(ts.length!==2)return;
    const [x,y]=ts, k=kind(part);
    const raw=part.value||part.model;
    if(/^FB\d/i.test(part.ref)||/ferrite.?bead|磁珠/i.test([part.model,part.description].join(' ')))connect(x,y,'bead');
    else if(k==='resistor'&&!/^(?:RN|RA|RP)\d/i.test(part.ref)){
      const r=nominalOhms(raw);
      if(isZeroOhm(part)||r===0)connect(x,y,'strap',0);
      else connect(x,y,'R',r);
    }else if(k==='capacitor')connect(x,y,'C',capacitance(raw));
    else if(k==='fuse')connect(x,y,'fuse');
  }
  cautions(id:string){
    return {messages:[...(this.issues.get(id)??[])],uncertain:this.uncertain.has(id),ambiguous:this.ambiguous.has(id)};
  }
  here(id:string){return this.terminals.get(id)??[];}
  trace(start:Net,focus?:{id:string;pin:string}):Snapshot{
    const paths=new Map<string,Route>(),notes=new Set<string>();
    const label=(n:Net)=>netLabel(this.ix,n);
    const low=(e:Edge)=>e.type!=='R'&&e.type!=='C';
    let steps=0;
    const visit=(n:Net,trail:Edge[],seen:Set<string>,tiesOnly=false)=>{
      for(const s of this.issues.get(n.id)??[])notes.add(s);
      let es=this.edges.get(n.id)??[];
      if(!trail.length&&focus){
        const moved=(e:Edge)=>e.from.part.id===focus.id&&e.from.pin.pin===focus.pin;
        es=[...es.filter(moved),...es.filter(e=>!moved(e))];
      }
      for(const e of es){
        if(++steps>384||paths.size>=80){notes.add('追踪达到分支上限');return;}
        if(tiesOnly&&!low(e))continue;
        if(trail.some(h=>h.key===e.key||h.type==='jumper'&&h.from.part.id===e.from.part.id))continue;
        const dest=e.to.net;
        if(seen.has(dest.id)){notes.add('存在环路，未把回路当成并联支路');continue;}
        if(trail.length>=5){notes.add('追踪达到五段上限');continue;}
        // A tapped intermediate node cannot be reduced to a series equivalent.
        // A capacitor never provides a DC path. Do not bridge capacitor chains.
        if((e.type==='C'&&trail.some(h=>h.type==='R'||h.type==='C'))||
           (e.type==='R'&&trail.some(h=>h.type==='C')))continue;
        const path=[...trail,e], power=rail(dest);
        const rs=path.filter(h=>h.type==='R'), cap=path.find(h=>h.type==='C');
        const nodeCount=this.here(dest.id).length;
        const endType:Route['kind']=power?
          (cap?'cap':rs.length?(power==='gnd'?'down':'up'):'tie'):'link';
        const proof=label(start)+path.map(h=>' → '+pinTag(h.from)+'–'+pinTag(h.to)+' → '+label(h.to.net)).join('');
        const key=JSON.stringify(path.map(h=>[h.key,h.from.net.id,h.to.net.id]));
        const value=cap?cap.value:rs.length&&rs.every(h=>h.value&&h.value>0)?
          rs.reduce((sum,h)=>sum+h.value!,0):undefined;
        const branch:Route={key,kind:endType,endId:dest.id,end:label(dest),proof,
          parts:path.map(h=>h.key),refs:path.map(h=>h.from.part.ref),
          passives:path.filter(h=>h.type==='R'||h.type==='C').map(h=>h.from.part.ref),
          switches:path.filter(h=>h.type==='jumper').map(h=>pinTag(h.from)+'↔'+pinTag(h.to)),
          via:path.filter(h=>h.type==='fuse'||h.type==='bead'||h.type==='strap').map(h=>h.from.part.ref),
          value:value&&Number.isFinite(value)?value:undefined,capacitive:!!cap,
          intermediate:trail.map(h=>h.to.net.id)};
        const terminal=!power&&nodeCount===2&&!(this.edges.get(dest.id)??[]).some(h=>h.key!==e.key);
        if(power||!tiesOnly&&(!trail.length||nodeCount!==2||terminal))paths.set(key,branch);
        if(power||steps>384)continue;
        for(const s of this.issues.get(dest.id)??[])notes.add(s);
        // A third contact stops series reduction. A low-impedance path may
        // still reach another rail across the tapped node. Stay in that mode
        // for the entire remaining path, without crossing a resistor or cap.
        const tapped=tiesOnly||nodeCount!==2||this.uncertain.has(dest.id);
        if(!terminal&&(!tapped||path.every(low)))
          visit(dest,path,new Set([...seen,dest.id]),tapped);
      }
    };
    visit(start,[],new Set([start.id]));
    return {nodes:start.endpoints.length,active:this.here(start.id).length,
      paths:[...paths.values()],limits:empty([...notes])};
  }
}
