import {CircuitIndex,type Component,type Endpoint,type Net} from './circuit';
import {groundName,supplyName,kind} from './explanations';
import {BoardPlan,eligible,type Feature} from './board-plan';
import {pathImpact} from './path-impact';

const norm=(s:string)=>s.trim().normalize('NFKC').toUpperCase();
const byRef=(a:string,b:string)=>a.localeCompare(b,'en',{numeric:true});
function terms(value:string) {
  if(typeof value!=='string'||value.length>240)throw Error('每栏最多 240 个字。');
  const items=[...new Set(value.split(/[，,、；;\n]+/).map(s=>s.trim()).filter(Boolean))];
  if(items.length>32)throw Error('每次最多填写 32 项。');
  return items;
}
const rail=(n:Net)=>groundName.test(n.name)||supplyName.test(n.name);
type Topic={keys:string[];match:(f:Feature,parts:Component[],nets:Net[])=>boolean};
const has=(parts:Component[],re:RegExp)=>parts.some(p=>re.test([p.model,p.value].join(' ')));
const topics:Topic[]=[
  {keys:['电源灯','电源指示','电源指示灯'],match:f=>f.plan.role==='indicator'&&/电源指示/.test(f.plan.feature)},
  {keys:['状态灯','状态指示灯'],match:f=>f.plan.role==='indicator'&&!/电源指示/.test(f.plan.feature)},
  {keys:['指示灯','全部指示灯'],match:f=>f.plan.role==='indicator'},
  {keys:['第二个接口','第二个扩展口','副接口','并联扩展口'],match:f=>f.plan.role==='parallel-port'},
  {keys:['上拉电阻','I2C上拉','总线上拉'],match:f=>f.plan.role==='bus-pullup'},
  {keys:['复位按钮','复位按键'],match:f=>f.plan.role==='reset-button'},
  {keys:['串口','UART','串口通信'],match:(f,p,n)=>/串口/.test(f.plan.feature+f.plan.loss)||n.some(x=>/^(?:M8[TR]XD|UART\d*_(?:TX|RX)\d*|(?:TX|RX)D?\d*)$/i.test(x.name))},
  {keys:['USB','USB接口'],match:(f,p)=>p.some(x=>kind(x)==='usb')||/USB/.test(f.plan.feature)},
  {keys:['存储卡','SD卡','MICROSD'],match:(f,p)=>has(p,/MICRO[-_ ]?SD|TF[-_ ]?CARD/i)},
  {keys:['显示屏','屏幕','OLED','LCD'],match:(f,p)=>has(p,/OLED|LCD|显示屏/i)||/显示屏接口/.test(f.plan.feature)},
  {keys:['蜂鸣器','提示音'],match:(f,p)=>has(p,/BUZZER|蜂鸣/i)},
  {keys:['主控','MCU'],match:(f,p)=>p.some(x=>kind(x)==='mcu')||/主控/.test(f.plan.feature)},
  {keys:['运动传感器','IMU','陀螺仪'],match:(f,p)=>/运动传感器/.test(f.plan.feature)||has(p,/\bIMU\b|ICM[-_ ]?20|LSM6|MPU[-_ ]?60/i)},
  {keys:['电流检测','电流测量','电流采样'],match:f=>/电流采样电阻|电流与功率检测|外接分流器的电流检测/.test(f.plan.feature)},
  {keys:['继电器','继电器控制'],match:(f,p)=>/继电器线圈/.test(f.plan.feature)||has(p,/RELAY|继电器/i)},
  {keys:['摇杆','双轴摇杆'],match:f=>f.plan.feature==='双轴摇杆'},
  {keys:['称重','电子秤'],match:f=>f.plan.feature==='称重电桥差分采样'},
  {keys:['接近检测','接近传感器','环境光'],match:f=>f.plan.feature==='接近与环境光传感器'},
  {keys:['温度传感器','测温'],match:(f,p)=>has(p,/TMP1\d{2}|MCP9808|SHT[34]|温度传感器/i)},
  {keys:['4G','蜂窝通信','4G模块'],match:(f,p)=>has(p,/ML307|EC20|SIM7[0-9]{3}|\bLTE\b/i)||/蜂窝|4G 模/.test(f.plan.feature)},
];

function resolve(plan:BoardPlan,index:CircuitIndex,value:string){
  const found=new Set<Feature>(),missing:string[]=[],ambiguous:string[]=[];
  for(const raw of terms(value)){
    const key=norm(raw),exact=plan.features.filter(f=>f.plan.parts.some(p=>norm(p.ref)===key));
    if(exact.length>1){ambiguous.push(raw);continue;}
    const topic=topics.find(t=>t.keys.includes(key));
    const matches=exact.length?exact:topic?plan.features.filter(f=>{
      const parts=f.members.map(id=>index.components.get(id)!);
      return topic.match(f,parts,parts.flatMap(p=>index.netsFor(p.id)));
    }):[];
    if(!matches.length)missing.push(raw);
    for(const f of matches)found.add(f);
  }
  return {found,missing,ambiguous};
}

export interface TrimEdge {
  id:string;name:string;removed:string[];remaining:string[];count:number;rail:boolean;remote:boolean;
}
export interface TrimItem {
  refs:string;anchor:string;feature:string;loss:string;check:string;
  status:'review'|'keep'|'possible';overlap:string[];edges:TrimEdge[];
  shared:{ref:string;net:string;other:string[];kept:boolean}[];
}

export function previewTrim(index:CircuitIndex,plan:BoardPlan,omit:string,keep=''){
  const wanted=resolve(plan,index,omit),required=resolve(plan,index,keep);
  if(!terms(omit).length)throw Error('先填写想去掉的功能或位号。');
  const missing=[...wanted.missing,...required.missing];
  const ambiguous=[...wanted.ambiguous,...required.ambiguous];
  const unresolved=!!(missing.length||ambiguous.length);
  const targets=new Set([...wanted.found].flatMap(f=>f.members));
  const protectedIds=new Set([...required.found].flatMap(f=>f.members));
  const ref=(id:string)=>index.components.get(id)?.ref||id;
  const label=(e:Endpoint)=>ref(e.componentId)+'.'+e.pin+(e.pinName&&e.pinName!==e.pin?' ('+e.pinName+')':'');
  // Remove endpoints only in memory. No net merging, rewiring or implied solder bridges.
  // Keep pads and mechanical symbols in the data, but don't count DNP parts as loads.
  const active=(e:Endpoint)=>!index.components.get(e.componentId)?.excluded;
  const touched=new Map<string,TrimEdge>();
  const edge=(net:Net)=>{
    let e=touched.get(net.id);
    if(!e){
      const removed=net.endpoints.filter(p=>targets.has(p.componentId));
      const remaining=net.endpoints.filter(p=>!targets.has(p.componentId)&&active(p));
      e={id:net.id,name:net.name||net.id,removed:removed.map(label),remaining:remaining.slice(0,16).map(label),
        count:remaining.length,rail:rail(net),remote:net.scope==='cross-page'||net.scope==='global'};
      touched.set(net.id,e);
    }
    return e;
  };
  const all=plan.features.filter(f=>wanted.found.has(f));
  const items:TrimItem[]=all.map(f=>{
    const p=f.plan;
    const nets=[...new Set(f.members.flatMap(id=>index.netsFor(id)))];
    const edges=nets.map(edge);
    const overlap=f.members.filter(id=>protectedIds.has(id)).map(ref);
    const shared:TrimItem['shared']=[];
    const seen=new Set<string>();
    // Never flood a whole board through a supply rail. A shared package does
    // not imply conduction between all its pins (e.g. separate resistor arrays).
    for(const net of nets){
      if(rail(net))continue;
      for(const e of net.endpoints){
        if(!active(e)||targets.has(e.componentId)||seen.has(e.componentId))continue;
        const chip=index.components.get(e.componentId);
        if(!chip)continue;
        const other=index.netsFor(chip.id).filter(n=>!nets.includes(n)&&!rail(n));
        const kept=protectedIds.has(chip.id);
        if(!kept&&!chip.resistorSections&&other.length<2&&index.netsFor(chip.id).length<=2)continue;
        seen.add(chip.id);
        shared.push({ref:chip.ref,net:net.name||net.id,other:other.slice(0,6).map(n=>n.name||n.id),kept});
      }
    }
    shared.sort((a,b)=>Number(b.kept)-Number(a.kept)||byRef(a.ref,b.ref));
    const preserved=overlap.length>0||f.intent.goal==='keep';
    const status=preserved?'keep':!unresolved&&eligible(f)?'possible':'review';
    const check=overlap.length?'同一功能组中明确保留了 '+overlap.join('、')+'，不能整组去掉。':
      preserved?'现有方案已选择保留。':unresolved?'有需求未匹配，先补充位号。':f.blocked||p.omissionReview||p.verify||p.advice||p.loss;
    return {refs:f.refs,anchor:p.parts[0].ref,feature:p.feature,loss:p.loss,check,status,overlap,edges,shared};
  });
  const impact=pathImpact(index,targets,protectedIds);
  for (const item of items) {
    const feature=plan.features.find(f=>f.refs===item.refs);
    if (item.status==='possible' && feature && impact.changes.some(c=>c.protected && c.state!=='removed' &&
        c.before.parts.some(id=>feature.members.includes(id)))) {
      item.status='review';
      item.check='涉及明确保留的器件，请先检查通路和工作条件。';
    }
  }
  return {omit,keep,missing,ambiguous,impact,required:[...required.found].map(f=>f.refs),items,
    totalParts:targets.size,changedNets:touched.size,remainingSingle:[...touched.values()].filter(e=>!e.remote&&!e.rail&&e.count===1),
    warning:'仅在当前网表中假设这些元件都留空。剩余端点数不能证明功能正常，跨页接线、外接设备和固件仍需核对。预演不会改动装配方案。'};
}
