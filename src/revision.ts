import { CircuitIndex, record, type Component, type Net } from './circuit';
import { parseNativeJlcNetlist } from './native-netlist';
import { BoardPlan, eligible, type Feature } from './board-plan';
import { groundName, supplyName } from './explanations';

export interface Revision {
  label:string;
  index:CircuitIndex;
  // Informational only. Nothing in a revision may drive a host edit or set an intent.
  recorded:string[][];
}

export type ReviewStatus='blocked'|'changed'|'added'|'stable';
export interface Opportunity {
  refs:string[];
  status:ReviewStatus;
  recorded:boolean;
  before?:string[];
  after?:string[];
  feature:string;
  reason:string;
  loss:string;
}
export interface Change {
  ref:string;
  kind:'pin'|'label'|'neighbor'|'part'|'added'|'removed';
  field:string;
  before:string;
  after:string;
  peers?:string[];
}
export interface RevisionReview {
  before:string; after:string;
  matched:number; beforeCount:number; afterCount:number;
  wasEligible:number; nowEligible:number;
  changes:Change[];
  opportunities:Opportunity[];
  caution?:string;
}

export const revisionLimit = 12_000_000;
const format='jianwei.revision/1';
const key=(parts:string[])=>JSON.stringify([...parts].sort());
const display=(n:Net)=>[n.name||n.id,n.scope].filter(Boolean).join(' · ');
const maxParts=12000,maxPins=100000;
const fail=(message:string):never=>{throw Error(message);};
const safeText=(v:unknown)=>typeof v==='string'&&v.length<=2048&&!v.includes('\0');
const required=(v:unknown):v is string=>typeof v==='string'&&safeText(v)&&!!v.trim();
const opt=(v:unknown)=>v===undefined||safeText(v);
const sort=(a:string,b:string)=>a.localeCompare(b,'zh-CN',{numeric:true});

function validate(components:Component[],nets:Net[]){
  if(!Array.isArray(components)||!components.length||components.length>maxParts||
     !Array.isArray(nets)||nets.length>maxPins)fail('器件或网络数量不符合要求，请核对基准文件。');
  const ids=new Set<string>(),refs=new Set<string>(),known=new Set<string>(),pins=new Set<string>();
  for(const p of components){
    if(!p||!required(p.id)||!required(p.ref)||![p.model,p.description,p.catalogName,p.partNumber,p.sheetId,p.value].every(opt)||
       (p.bareTestPad!==undefined&&p.bareTestPad!==true)||
       (p.excluded!==undefined&&!['no-bom','dnp'].includes(p.excluded)))fail('器件信息不完整，请重新导出基准。');
    const ref=p.ref.normalize('NFKC').trim().toUpperCase();
    if(ids.has(p.id)||refs.has(ref))fail('位号或器件标识重复，无法可靠对齐 '+p.ref+'。请先核对多单元器件及图页。');
    ids.add(p.id);refs.add(ref);
    const sections=p.resistorSections;
    if(sections!==undefined&&(!Array.isArray(sections)||sections.length>8||sections.some(s=>!s||!required(s.name)||
      !Array.isArray(s.pins)||s.pins.length!==2||!s.pins.every(required))))fail('排阻通道格式错误。');
  }
  for(const n of nets){
    if(!n||!required(n.id)||!safeText(n.name)||!opt(n.scope)||!Array.isArray(n.endpoints)||known.has(n.id))
      fail('网络标识重复或网络数据无效。');
    known.add(n.id);
    for(const e of n.endpoints){
      if(!e||!ids.has(e.componentId)||!required(e.pin)||!opt(e.pinName))fail('端点缺少对应位号或脚号。');
      const id=JSON.stringify([e.componentId,e.pin]);
      if(pins.has(id))fail('同一个引脚出现多次，请先核对网络和多单元映射。');
      pins.add(id);
      if(pins.size>maxPins)fail('端点数量过多，请分原理图复核。');
    }
  }
}

// Only allow the electrical information needed for a fresh calculation.
// Do not serialize the UI, app preferences, API settings, URLs or prices.
function copyPart(p:Component):Component{
  const {id,ref,value,partNumber,description,catalogName,bareTestPad,excluded,sheetId}=p;
  return {id,ref,model:p.model||'',value,partNumber,description,catalogName,bareTestPad,excluded,sheetId,
    resistorSections:p.resistorSections?.map(s=>({name:s.name,pins:[...s.pins]}))};
}
function copyNet(n:Net):Net{
  return {id:n.id,name:n.name,scope:n.scope,
    endpoints:n.endpoints.map(({componentId,pin,pinName})=>({componentId,pin,pinName}))};
}
export function makeRevision(index:CircuitIndex,label:string,plan?:BoardPlan):Revision{
  return {index,label,recorded:plan?.selected().map(f=>f.plan.parts.map(p=>p.ref))??[]};
}
export function exportRevision(source:Revision){
  const components=[...source.index.components.values()],nets=[...source.index.nets.values()];
  validate(components,nets);
  const data=JSON.stringify({format,label:source.label.slice(0,256),components:components.map(copyPart),
    nets:nets.map(copyNet),recorded:source.recorded});
  if(new TextEncoder().encode(data).length>revisionLimit)fail('基准超过 12 MB，请分原理图复核。');
  return data;
}
// Extract only the JSON data block. Never load HTML in a browser document,
// evaluate a script, visit a URL, or accept embedded assembly permissions.
export function revisionSources(text:string,label='上版网表'):Revision[]{
  if(new TextEncoder().encode(text).length>revisionLimit)fail('请选择 12 MB 以内的基准、点读 HTML 或网表。');
  if(!text.trimStart().startsWith('<'))return [readRevision(text,label)];
  const marker=/<script\s+type="application\/json"\s+id="project-data"\s*>/gi;
  const open=marker.exec(text);
  if(!open||marker.exec(text))throw Error('缺少唯一的见微工程数据，请选择点读 HTML。');
  const start=open.index+open[0].length,end=text.indexOf('</script>',start);
  if(end<start)fail('点读 HTML 不完整。');
  let list:unknown;
  try { list=record(JSON.parse(text.slice(start,end))).schematics; }
  catch{throw Error('点读文件的工程数据无法解析。');}
  if(!Array.isArray(list)||!list.length||list.length>200)throw Error('点读文件没有可复核的原理图。');
  return list.map((item,i)=>{
    const s=record(item),parts=s.components as Component[],nets=s.nets as Net[];
    validate(parts,nets);
    return makeRevision(new CircuitIndex(parts.map(copyPart),nets.map(copyNet)),required(s.name)?s.name:label+' '+(i+1));
  });
}

export function readRevision(text:string,label='上版网表'):Revision{
  if(new TextEncoder().encode(text).length>revisionLimit)fail('请选择 12 MB 以内的基准或网表。');
  let raw:ReturnType<typeof record>;
  try{raw=record(JSON.parse(text.replace(/^\uFEFF/,'')));}
  catch{throw Error('文件无法解析，请选择见微基准或 JLCEDA JSON 网表。');}
  if(raw.format===format){
    const parts=raw.components as Component[],nets=raw.nets as Net[];
    validate(parts,nets);
    const saved=raw.recorded;
    if(!required(raw.label)||!Array.isArray(saved)||saved.length>parts.length||
      saved.some(row=>!Array.isArray(row)||!row.length||row.length>32||!row.every(required)))fail('基准缺少版本名称或候选信息。');
    return {label:raw.label as string,index:new CircuitIndex(parts.map(copyPart),nets.map(copyNet)),recorded:saved as string[][]};
  }
  if(raw.format!==undefined||!raw.components||typeof raw.components!=='object'||raw.nets!==undefined&&Array.isArray(raw.components))
    fail('格式不受支持，请选择见微基准或 JLCEDA JSON 网表。');
  const rows=Object.values(record(raw.components));
  if(rows.length>maxParts*2||!rows.some(p=>record(p).pinInfoMap||record(p).pins))
    fail('文件中没有 JLCEDA 引脚表，请确认导出的是完整网表。');
  const index=parseNativeJlcNetlist(text);
  const count=rows.filter(row=>{
    const cell=record(row),props={...cell,...record(cell.props)};
    return (props.Designator||props.designator||props.ref)&&!props['Global Net Name']&&!props['Off-Page Connector Name'];
  }).length;
  if(count!==index.components.size)fail('网表中存在重复的器件标识，无法可靠对齐。');
  validate([...index.components.values()],[...index.nets.values()]);
  return makeRevision(index,label);
}

const fields:[keyof Component,string][]=[
  ['model','型号'],['value','参数'],['partNumber','立创编号'],['excluded','装配标记'],
  ['bareTestPad','测试焊盘'],['resistorSections','排阻通道']
];
function field(p:Component,k:keyof Component) {
  if(k==='excluded')return p.excluded==='no-bom'?'不进 BOM':p.excluded?'不贴装':'未标记';
  if(k==='bareTestPad')return p.bareTestPad?'是':'否';
  if(k==='resistorSections')return p.resistorSections?.map(s=>s.name+' '+s.pins.join('–')).sort().join('、')||'未列出';
  return String(p[k]||'未标注');
}

type Terminal={ref:string;pin:string;alias:string;net:Net};
function analyzeSide(source:Revision) {
  const {index}=source;
  const parts=[...index.components.values()];
  validate(parts,[...index.nets.values()]);
  const byRef=new Map(parts.map(p=>[p.ref,p]));
  const terminals=new Map<string,Terminal>(),members=new Map<Net,string>(),names=new Map<string,number>();
  for(const n of index.nets.values()){
    const pins:string[]=[];
    for(const e of n.endpoints){
      const ref=index.components.get(e.componentId)!.ref;
      const id=JSON.stringify([ref,e.pin]);
      terminals.set(id,{ref,pin:e.pin,alias:e.pinName||'',net:n});
      pins.push(id);
    }
    members.set(n,JSON.stringify(pins.sort()));
    names.set(display(n),(names.get(display(n))||0)+1);
  }
  const plan=new BoardPlan(index);
  const rows=new Map(plan.features.map(f=>[key(f.plan.parts.map(p=>p.ref)),f]));
  const recorded=new Set(source.recorded.map(key));
  const peers=(t:Terminal)=>{
    const labels:string[]=[];
    for(const e of t.net.endpoints){
      const c=index.components.get(e.componentId)!;
      if(c.ref===t.ref)continue;
      labels.push(c.ref+'.'+e.pin+(e.pinName&&e.pinName!==e.pin?' / '+e.pinName:''));
      if(labels.length>=6)break;
    }
    return labels;
  };
  return {byRef,terminals,members,names,rows,recorded,peers};
}
type Side=ReturnType<typeof analyzeSide>;
const labels=(f:Feature)=>f.plan.branch?.labels??[f.plan.feature];
const refs=(f:Feature)=>f.plan.parts.map(p=>p.ref);
const eligibleCount=(side:Side)=>[...side.rows.values()].filter(eligible).length;

/** Align by visible designator and physical pin, never host-generated UUIDs.
 * A rail can have thousands of peers. Count the moved pin, not every load
 * that happens to share that rail. Treat duplicated display names separately. */
export function compareRevisions(old:Revision,current:Revision):RevisionReview{
  const a=analyzeSide(old),b=analyzeSide(current);
  const changes:Change[]=[],opportunities:Opportunity[]=[];
  const touched=new Set<string>(),neighbors=new Set<string>();
  let matched=0;
  for(const [ref,p] of a.byRef){
    const q=b.byRef.get(ref);
    if(!q){changes.push({kind:'removed',ref,field:'位号',before:p.model,after:'本版未找到'});continue;}
    matched++;
    for(const [k,name] of fields){
      const x=field(p,k),y=field(q,k);
      if(x!==y)changes.push({kind:'part',ref,field:name,before:x,after:y});
    }
  }
  if(!matched)fail('两版没有共同位号，请选择同一工程的基准。');
  for(const [ref,p] of b.byRef)if(!a.byRef.has(ref))changes.push({kind:'added',ref,field:'位号',before:'上版未找到',after:p.model});
  const pins=new Set([...a.terminals.keys(),...b.terminals.keys()]);
  for(const id of pins){
    const x=a.terminals.get(id),y=b.terminals.get(id),p=(x||y)!;
    const {ref,pin}=p;
    if(!a.byRef.has(ref)||!b.byRef.has(ref))continue;
    const field=ref+'.'+pin+((y?.alias||x?.alias)&&(y?.alias||x?.alias)!==pin?' ('+(y?.alias||x?.alias)+')':'');
    const before=x?display(x.net):'未列出连接',after=y?display(y.net):'未列出连接';
    const same=!!x&&!!y&&a.members.get(x.net)===b.members.get(y.net);
    const duplicated=(a.names.get(before)||0)>1||(b.names.get(after)||0)>1;
    if(!x||!y||before!==after||(!same&&duplicated)){
      const ambiguity=before===after&&x&&y;
      changes.push({kind:ambiguity?'neighbor':same?'label':'pin',ref,field,
        before:ambiguity?before+' · 同网 '+(a.peers(x).join('、')||'无其他端点'):before,
        after:ambiguity?after+' · 同网 '+(b.peers(y).join('、')||'无其他端点'):after,
        peers:y?b.peers(y):[]});
    }
    if(x&&y&&x.alias!==y.alias)changes.push({kind:'part',ref,field:ref+'.'+pin+' 脚名',before:x.alias||'未标注',after:y.alias||'未标注'});
    if(!same&&[x,y].some(t=>t&&!groundName.test(t.net.name)&&!supplyName.test(t.net.name)))neighbors.add(ref);
  }
  for(const c of changes)touched.add(c.ref);
  // Recheck a signal even when the candidate's own pins did not move, e.g.
  // a new receiver, series component value or DNP flag on the same line.
  for(const n of current.index.nets.values()){
    if(groundName.test(n.name)||supplyName.test(n.name))continue;
    const group=n.endpoints.map(e=>current.index.components.get(e.componentId)!.ref);
    if(group.some(ref=>touched.has(ref)))for(const ref of group)neighbors.add(ref);
  }
  for(const k of new Set([...a.rows.keys(),...b.rows.keys()])){
    const f=a.rows.get(k),g=b.rows.get(k);
    const was=!!f&&eligible(f),now=!!g&&eligible(g);
    if(!was&&!now)continue;
    const parts=refs((g||f)!);
    const recorded=was&&a.recorded.has(k);
    const common={refs:parts,recorded,before:f&&labels(f),after:g&&labels(g),
      feature:g?.plan.feature||f!.plan.feature,loss:g?.plan.loss||('上版影响　'+f!.plan.loss)};
    if(!now){
      const missing=parts.filter(r=>!b.byRef.has(r));
      const excluded=parts.filter(r=>b.byRef.get(r)?.excluded);
      const moved=changes.find(c=>c.kind==='pin'&&parts.includes(c.ref)&&groundName.test(c.before)&&!groundName.test(c.after));
      const shared=g?.plan.role==='indicator'&&moved&&moved.peers?.length&&g.plan.omissionReview?
        '这盏灯原来接地，现在接到了 '+moved.after+'。灯亮时，电流会经过这条信号线。先确认少装后接收端还能正确读出信号。':'';
      const reason=missing.length?missing.join('、')+' 在本版未找到，可能已删除或改位号。':
        excluded.length?excluded.join('、')+' 已标记不装配或不进 BOM，核对生产版本。':
        g?.blocked||shared||g?.plan.omissionReview||g?.plan.verify||'原来的器件组合或支路已改变，需重新核对功能。';
      opportunities.push({...common,status:'blocked',reason});
      continue;
    }
    const direct=parts.some(r=>touched.has(r)),adjacent=parts.some(r=>neighbors.has(r));
    const shared=JSON.stringify(f?.plan.packageLinks)!==JSON.stringify(g.plan.packageLinks);
    const changed=direct||adjacent||shared||f?.plan.role!==g.plan.role||f.plan.verify!==g.plan.verify||
      f.plan.designIssue!==g.plan.designIssue||JSON.stringify(f.plan.branch?.labels)!==JSON.stringify(g.plan.branch?.labels);
    opportunities.push({...common,status:!was?'added':changed?'changed':'stable',
      reason:!was?'本版新增可评估的功能。'+g.plan.verify:
        changed?(shared?'共封装通道接线变化，暂停沿用旧决定。':direct?'器件信息或引脚接线有变化。':'相关信号或复核条件有变化。')+g.plan.verify:
        '已核对的支路和条件未变。仍须确认本批用途及装配要求。'});
  }
  const rank={blocked:0,changed:1,added:2,stable:3};
  opportunities.sort((x,y)=>rank[x.status]-rank[y.status]||sort(x.refs.join(),y.refs.join()));
  changes.sort((x,y)=>Number(y.kind==='pin')-Number(x.kind==='pin')||sort(x.ref,y.ref)||sort(x.field,y.field));
  return {before:old.label,after:current.label,changes,opportunities,matched,beforeCount:a.byRef.size,afterCount:b.byRef.size,
    wasEligible:eligibleCount(a),nowEligible:eligibleCount(b),
    ...(matched<.6*Math.max(a.byRef.size,b.byRef.size)?{caution:'两版共同位号少于六成，请先确认工程、版本与重编号情况。'}:{})};
}
