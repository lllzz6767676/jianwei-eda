import type {HealthSnapshot} from './health-host';
import {identical,type TargetPin} from '../pcb/src/pair';
import {Study,type End,type Net} from '../pcb/src/study';
import {divider} from '../pcb/src/circuit';
import {dist,mm,widthText,type Part} from '../pcb/src/model';
import {passiveValue} from './calculations';

export const levels={diff:'图板差异',check:'建议复核',gap:'待确认',info:'关键电路'};
export type Level=keyof typeof levels;
export type Anchor=TargetPin&{name:string;net:string};
export interface Item {
  id:string;level:Level;group:string;title:string;detail:string;advice:string;
  pins:Anchor[];
  divider?:{hi:number;lo:number;high:string;low:string};
}
export interface Report {
  key:string;title:string;revision:string;time:number;
  components:number;matched:number;pins:number;checked:number;nets:number;paired:number;
  items:Item[];
}
const groupBy=<T>(rows:T[],key:(x:T)=>string)=>{
  const map=new Map<string,T[]>();
  for(const row of rows){
    const k=key(row),list=map.get(k);
    if(list)list.push(row);else map.set(k,[row]);
  }
  return map;
};
const label=(e:End)=>e.part.ref+'.'+e.pad.num;
const contact=(id:string,pin:string)=>JSON.stringify([id,pin]);
const component=(p:Part)=>p.uid||'';
const countOrder:Level[]=['diff','info','check','gap'];
const resistance=(v?:string)=>passiveValue(v,'R');

// Build both sides independently. A matching name is insufficient: every
// electrical contact on a net needs a matching UID, reference and pin number.
export function inspect({drawing:d,joint:j}:HealthSnapshot):Report{
  if(!identical(j.source,j.target)||j.board.key!==j.source.pcb)throw Error('工程或板组不一致，已停止体检。');
  if(!d.components.length||!j.board.parts.length||!d.nets.length)throw Error('图板数据不足，未能开展联合体检。');
  const s=new Study(j.board),parts=j.board.parts.filter(p=>!p.standalone);
  const sch=groupBy(d.components,c=>c.id),refs=groupBy(d.components,c=>c.ref);
  const pcb=groupBy(parts,component),boardRefs=groupBy(parts,p=>p.ref);
  const names=groupBy(d.nets,n=>n.name);
  const pairedParts=new Map<string,Part>(),blocked=new Set<string>();
  const items:Item[]=[],ids=new Set<string>();
  const report:Report={key:JSON.stringify([j.source.project,j.source.sch,j.source.pcb]),title:j.title,
    revision:j.revision,time:j.time,components:d.components.length,matched:0,pins:0,checked:0,nets:d.nets.length,paired:0,items};
  const anchors=new Map<string,Anchor>();
  const add=(id:string,level:Level,group:string,title:string,detail:string,advice:string,ends:End[]=[],calc?:Item['divider'])=>{
    if(ids.has(id))return;
    ids.add(id);
    const pins=[...new Set(ends.map(e=>anchors.get(e.pad.id)).filter((a):a is Anchor=>!!a))];
    items.push({id,level,group,title,detail,advice,pins,divider:calc});
  };
  const sync='先核对板组、位号与封装映射。确认变更方向后，在 EDA 同步并重新体检。';
  for(const c of d.components){
    const candidates=pcb.get(c.id)||[],sameRef=boardRefs.get(c.ref)||[],p=candidates[0];
    const key='part:'+c.id+':'+c.ref;
    if(!c.id||!c.ref||sch.get(c.id)!.length!==1||refs.get(c.ref)!.length!==1||candidates.length>1||sameRef.length>1){
      add(key,'gap','器件映射',c.ref+' 无法唯一匹配','共用封装、重复位号或标识冲突，已跳过自动定位。',sync);
    }else if(!p||p.ref!==c.ref){
      add(key,c.excluded||!p&&!sameRef.length?'gap':'diff','器件映射',c.ref+' · '+(p?'位号不一致':sameRef.length?'标识不同':'未匹配到封装'),
        p?'相同标识在 PCB 上标为 '+p.ref+'。':sameRef.length?'同位号的封装与原理图唯一标识不同。':'核对虚拟元件、不装件及是否已导入 PCB。',sync);
    }else{
      pairedParts.set(c.id,p);
      if(c.excluded||p.assembly){
        blocked.add(c.id);
        if(!!c.excluded!==!!p.assembly)add(key,'gap','装配',c.ref+' 装配标记不同','一侧标记为不贴装或不进物料表，未推断实装状态。','对照装配版本与 BOM。');
      }
      const type=/^R\d/i.test(c.ref)?'R':/^C\d/i.test(c.ref)?'C':undefined;
      const a=type&&passiveValue(c.value,type),b=type&&passiveValue(p.value,type);
      if(a!==undefined&&b!==undefined&&Math.abs(a-b)>Math.max(a,b)*1e-6){
        blocked.add(c.id);
        add('value:'+c.id,'diff','元件参数',c.ref+' 标称值不同','原理图 '+c.value+'，PCB '+p.value+'。','核对料号、参数与装配版本。该器件暂不参与参数计算。');
      }
    }
  }
  report.matched=pairedParts.size;
  for(const p of parts)if(!p.uid||!sch.has(p.uid)&&!refs.has(p.ref))
    add('extra:'+p.id,'gap','器件映射',p.ref+' 仅在板侧找到','缺少原理图对应标识，可能是机械件或板端新增元件。',sync);
  const pins=new Map<string,string[]>(),pads=new Map<string,End[]>();
  for(const n of d.nets)for(const input of n.endpoints){
    const k=contact(input.componentId,input.pin);
    const list=pins.get(k)||[];list.push(n.name);pins.set(k,list);
  }
  for(const p of pairedParts.values())for(const pad of p.pads){
    const k=contact(component(p),pad.num),list=pads.get(k)||[];
    list.push({part:p,pad});pads.set(k,list);
  }
  const invalid=new Set<string>(),confirmed=new Set<string>();
  for(const n of d.nets){
    const unique=!!n.name&&names.get(n.name)!.length===1;
    if(!unique){
      invalid.add(n.name);
      add('scope:'+n.name,'gap','网络范围',n.name+' · 同名网络无法区分','原理图存在不同电气范围或缺失网名。','核对图页端口与网络作用域。');
    }
    for(const pin of n.endpoints){
      report.pins++;
      const k=contact(pin.componentId,pin.pin),p=pairedParts.get(pin.componentId);
      if(!p||!unique){invalid.add(n.name);continue;}
      const list=pads.get(k)||[],name=p.ref+'.'+pin.pin;
      if(pin.pin&&pins.get(k)!.length===1&&list.length>1&&list.every(e=>e.pad.net===n.name)){
        report.checked++;
        add('amb:'+k,'gap','共用脚号',name+' · '+list.length+' 个同网焊盘',
          '共用脚号的焊盘都接 '+n.name+'，按一个电气端点计入。','请对照封装图确认每个焊盘的位置，已跳过该脚的自动定位。');
      }else if(!pin.pin||pins.get(k)!.length!==1||list.length>1){
        invalid.add(n.name);
        add('amb:'+k,'gap','脚号映射',name+' 对应关系不唯一','原理图 '+n.name+'，同编号焊盘 '+list.length+' 个。未自动选择共用焊盘。',sync);
      }else if(!list.length||list[0].pad.net!==n.name){
        invalid.add(n.name);
        add('pin:'+k,'diff','网络同步',name+' · '+(!list.length?'缺少对应焊盘':'网络名称不一致'),
          '原理图接 '+n.name+'，PCB '+(!list.length?'未找到该编号。':list[0].pad.net?'接 '+list[0].pad.net+'。':'无网络。'),
          '先排除网名别名或封装脚号映射变化，再核对是否漏同步。');
      }else report.checked++;
    }
  }
  for(const n of s.nets.values()){
    const ends=n.ends.filter(e=>!e.part.standalone);
    for(const e of ends){
      const k=contact(component(e.part),e.pad.num),expected=pins.get(k);
      if(!pairedParts.has(component(e.part))||!expected?.includes(n.name)){
        invalid.add(n.name);
        if(!expected&&pairedParts.has(component(e.part)))add('board:'+k,'gap','网络同步',label(e)+' 仅在 PCB 有网络',
          '板侧接 '+n.name+'，网表缺少此端点。可能是封装附加焊盘。',sync);
      }
    }
    if(!invalid.has(n.name)&&ends.length&&d.nets.length&&names.has(n.name)){
      confirmed.add(n.name);
      for(const e of ends)if(!blocked.has(component(e.part))&&pads.get(contact(component(e.part),e.pad.num))?.length===1)anchors.set(e.pad.id,
        {id:component(e.part),pin:e.pad.num,name:label(e),net:n.name});
    }
  }
  report.paired=confirmed.size;
  if(!report.paired)add('empty','gap','检查范围','没有可完整核对的网络','已停用电路推断和自动定位。',sync);
  for(const warning of j.board.warnings)add('warn:'+warning,'gap','读取范围','板图读取限制',warning,'请在原生编辑器中核对缺失信息。');
  const known=(e:End)=>anchors.has(e.pad.id)&&s.on(e.part);
  const span=(a:End,b:End)=>{
    const trace=s.trace(a,b);
    return label(a)+' → '+label(b)+' 直距 '+mm(dist(a.pad,b.pad))+(trace?'，可见路径 '+mm(trace.length):'，路径待核');
  };
  const focus=(n:Net)=>n.ends.filter(known).slice(0,4);
  for(const n of s.routes){
    if(!confirmed.has(n.name))continue;
    const div=divider(s,n);
    if(div){
      const {low,high,input}=div,source=high.part.pads.find(p=>p.net!==n.name),base=low.part.pads.find(p=>p.net!==n.name);
      const hi=resistance(sch.get(component(high.part))?.[0].value),lo=resistance(sch.get(component(low.part))?.[0].value);
      const verified=source&&base&&confirmed.has(source.net)&&confirmed.has(base.net)&&[input,high,low].every(known);
      const calc=verified&&hi&&lo&&hi>0&&lo>0&&n.ends.every(e=>[low,high,input,div.cap].includes(e))?
        {hi,lo,high:high.part.ref,low:low.part.ref}:undefined;
      const detail=verified?source.net+' 经 '+high.part.ref+'、'+low.part.ref+' 分压到 '+label(input)+'。'+
        span(high,input)+'。'+span(low,input)+'。'+(calc?'理想分压比 '+(lo!/(hi!+lo!)*100).toFixed(2)+'%。':'支路或阻值需确认，暂停参数计算。'):
        '相关供电、接地、装配或位置尚未核对，暂不计算分压。';
      add('adc:'+n.name,verified?'info':'gap','模拟采样',n.name+' · 分压采样'+(verified?' → '+label(input):'待确认'),detail,
        '中点按采样支路复核，避开开关节点。核对输入量程、取样时间和参考地。',[input,high,low],calc);
    }
    const g=n.gate;
    if(g&&g.driver.pad.net===n.name){
      const {driver,resistor,fet}=g;
      const far=s.for(resistor.part).find(v=>v.name===fet.pad.net)?.ends.find(e=>e.part===resistor.part);
      if(!far||![driver,resistor,far,fet].every(known))continue;
      const a=dist(driver.pad,resistor.pad),b=dist(far.pad,fet.pad);
      add('gate:'+resistor.part.uid,b>a?'check':'info','栅极驱动',resistor.part.ref+' · '+g.side+' → '+label(fet),
        span(driver,resistor)+'。'+span(far,fet)+'。'+(b>a?'电阻更靠近驱动端。':'电阻更靠近栅极端或两端等距。'),
        '优先缩短串阻到栅极的实际走线，结合驱动器手册检查'+(g.floating?g.floating.pad.net+' 浮动返回支路。':'源极返回支路。'),
        [far,fet,driver,resistor]);
    }
    if(n.kind==='差分'&&n.pair&&n.name<n.pair){
      const mate=s.nets.get(n.pair);
      if(!mate||!confirmed.has(mate.name))continue;
      const line=(a:Net)=>a.name+' 合计 '+mm(a.length)+' / '+a.vias.length+' 孔';
      const branches=n.ends.length!==2||mate.ends.length!==2;
      const both=[n,mate].every(t=>t.tracks.length);
      add('pair:'+n.name,!both?'gap':n.vias.length!==mate.vias.length||branches?'check':'info','差分网络',n.name+' / '+mate.name,
        line(n)+'，'+line(mate)+'。'+(branches?'有分支，不能按整网总长判断等长。':'合计仅包括已读线段，不包含孔深。'),
        '核对起止焊盘、换层处的参考层及回流；在 EDA 复查等长和间距约束。',[...focus(n).slice(0,2),...focus(mate).slice(0,2)]);
    }
    if(n.kind==='供电'&&n.tracks.length&&focus(n).length&&n.tracks.every(t=>t.width>0)){
      const narrow=n.tracks.reduce((x,y)=>x.width<y.width?x:y);
      const wide=n.tracks.reduce((x,y)=>x.width>y.width?x:y);
      if(narrow.width<wide.width*.8)continue; // Shown once by the PCB review below.
      add('supply:'+n.name,'info','电源',n.name+' · '+n.ends.length+' 个端点','已读线段最窄 '+widthText(narrow.width)+'，共 '+n.vias.length+' 个过孔。',
        '确认主干与负载支路、并联铜区、铜厚和工作电流后，再核算压降。',focus(n));
    }
  }
  for(const [i,f] of s.findings.entries()){
    const net=f.net?s.nets.get(f.net):undefined,part=f.part?s.parts.get(f.part):undefined;
    const own=part?.pads.map(a=>s.pads.get(a.id)!).filter(e=>known(e)&&(!f.net||e.pad.net===f.net))||[];
    const ends=own.length?own:net&&!part?focus(net):[];
    const peer=part&&f.net&&f.source==='经验'?s.anchors(part).find(e=>e.pad.net===f.net&&f.title.includes(label(e))):undefined;
    const group=part&&peer&&s.role(part)==='decouple'?'去耦布局':net?.kind==='供电'?'电源':net?.kind==='差分'?'差分网络':'布局布线';
    const id=['pcb',f.part||'',f.net||'',f.other||'',f.title.replace(/\d+(?:\.\d+)? (mm|mil|个过孔)/g,'$1')].join('|');
    add(id+(f.net||f.part?'':i),!ends.length||f.source==='待确认'?'gap':'check',group,
      f.title,f.detail,(!ends.length?'仅有板侧依据，请手动核对。':peer&&own.length?span(own[0],peer)+'。':'从下方引脚回查原理图，核对 '+(f.net||'器件')+' 的用途。'),
      peer?[...ends,peer]:ends.slice(0,4));
  }
  report.items.sort((a,b)=>countOrder.indexOf(a.level)-countOrder.indexOf(b.level));
  return report;
}

export function compare(last:Report|undefined,current:Report){
  if(!last||last.key!==current.key)return;
  const before=new Map(last.items.map(i=>[i.id,i]));
  let added=0,changed=0;
  for(const entry of current.items){
    const old=before.get(entry.id);
    if(!old)added++;
    else if(JSON.stringify(old)!==JSON.stringify(entry))changed++;
    before.delete(entry.id);
  }
  return {added,changed,absent:before.size};
}

export const scope='网络核对以端点为准。直距按焊盘中心计算，可见路径仅覆盖已读走线。请结合铺铜、器件手册及 ERC / DRC 复核。';
export function formatReport(r:Report){
  return ['见微 · 图板联合体检',r.title+' · '+new Date(r.time).toLocaleString(),
    '匹配元件 '+r.matched+'/'+r.components+'　联网引脚 '+r.checked+'/'+r.pins+'　完整网络 '+r.paired+'/'+r.nets,scope,
    ...r.items.map((i,n)=>['',n+1+'. 〔'+levels[i.level]+'〕'+i.group+' · '+i.title,i.detail,i.advice,
      i.pins.map(p=>p.name+' ('+p.net+')').join('、')].join('\n').trimEnd())].join('\n');
}

export function sampling(c:NonNullable<Item['divider']>,vin:number,limit:number,tolerance:number){
  if(![c.hi,c.lo,vin,limit,tolerance].every(Number.isFinite)||Math.min(c.hi,c.lo,vin,limit)<=0||tolerance<0||tolerance>=100)return;
  const t=tolerance/100;
  const nominal=vin*c.lo/(c.hi+c.lo);
  const worst=vin*(c.lo*(1+t))/(c.hi*(1-t)+c.lo*(1+t));
  if(!Number.isFinite(nominal)||!Number.isFinite(worst))return;
  return {nominal,worst,margin:limit-worst};
}
