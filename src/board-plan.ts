import { CircuitIndex, type Component, type Net } from './circuit';
import { assemblyPlan, assemblyVerdict, canOmit, readIntent, savedAssembly, validAssembly,
  type AssemblyIntent, type AssemblyPlan, type SavedAssembly } from './assembly';
import { boardContact } from './mounting';
import { comparePurchases, csvCell, type CostComparison } from './board-cost';
import type { Quote } from './pricing';
import type { CatalogItem } from './catalog';

export interface BoardInput {
  token:string;
  label:string;
  components:Component[];
  nets:Net[];
  entries:SavedAssembly[];
  catalog:CatalogItem[];
  quotes:Quote[];
  editable?:string[];
  batch?:number;
}
export interface ChoiceInput { id:string; intent:AssemblyIntent }
export interface Feature {
  plan:AssemblyPlan; id:string; refs:string; members:string[];
  intent:AssemblyIntent; blocked?:string;
}
export function boardWitness(index:CircuitIndex) {
  return JSON.stringify([
    [...index.components.values()].map(p=>JSON.stringify(p)).sort(),
    [...index.nets.values()].map(n=>JSON.stringify([n.id,n.name,n.scope,n.endpoints.map(p=>JSON.stringify([p.componentId,p.pin,p.pinName])).sort()])).sort()
  ]);
}

export function decision(feature:Feature) {
  if (feature.blocked) return {status:'待确认' as const,reason:feature.blocked};
  return assemblyVerdict(feature.plan,feature.intent);
}
export function eligible(f:Feature){return !f.blocked && canOmit(f.plan);}
export function isCandidate(f:Feature){return eligible(f)&&decision(f).status==='省装候选';}
export function isReview(f:Feature){return !eligible(f) || !!f.plan.designIssue || f.intent.goal==='omit'&&!isCandidate(f);}

/** A physical part can appear under several symbols in the drawing. Only the
 * original assembly rule may give permission to omit it, never a model string. */
export class BoardPlan {
  readonly features:Feature[]=[];
  readonly parts:Component[]=[];
  readonly excluded:{ref:string;reason:string}[]=[];
  readonly byKey=new Map<string,Feature>();
  constructor(index:CircuitIndex,entries:SavedAssembly[]=[]) {
    const saved=new Map(entries.map(e=>[e.key,e]));
    const occupied=new Map<string,Feature>(), names=new Map<string,number>();
    const norm=(s:string)=>s.trim().normalize('NFKC').toUpperCase();
    for(const p of index.components.values()) names.set(norm(p.ref),(names.get(norm(p.ref))??0)+1);
    for(const part of index.components.values()){
      const contact=boardContact(index,part);
      if (part.excluded || contact) {
        this.excluded.push({ref:part.ref,reason:part.excluded==='dnp'?'标记不装':part.excluded?'不进 BOM':contact==='test-point'?'测试位置':'焊桥'});
        continue;
      }
      this.parts.push(part);
      const plan=assemblyPlan(index,part);
      if(this.byKey.has(plan.key))continue;
      const known=validAssembly(plan,saved.get(plan.key));
      const f:Feature={plan,id:known?.partId??part.id,refs:plan.parts.map(x=>x.ref).join('、'),
        members:plan.parts.map(x=>x.id),intent:readIntent(known)};
      this.byKey.set(plan.key,f); this.features.push(f);
      for(const p of plan.parts){
        const actual=index.components.get(p.id);
        if(!actual || actual.excluded || boardContact(index,actual)) f.blocked=plan.excluded||'组内包含非装配位，请先核对。';
        if(!norm(p.ref)||names.get(norm(p.ref))!==1)f.blocked='位号不唯一，请先检查图页和多单元器件。';
        const other=occupied.get(p.id);
        if(other) other.blocked=f.blocked=p.ref+' 由多个功能共用，不能独立省装。';
        occupied.set(p.id,f);
      }
    }
    const rank=(f:Feature)=>eligible(f)?0:f.plan.omissionReview?1:f.plan.designIssue?2:f.plan.role==='unknown'?3:4;
    for(const f of this.features)if(f.blocked&&f.intent.goal==='omit')f.intent=readIntent();
    this.features.sort((a,b)=>rank(a)-rank(b)||a.refs.localeCompare(b.refs,'zh-CN',{numeric:true}));
  }
  // Resolve IDs against this freshly scanned circuit rather than trusting client
  // supplied designators, saved decisions or lists of items to delete.
  update(entries:ChoiceInput[]) {
    const byId=new Map(this.features.map(f=>[f.id,f]));
    if(!Array.isArray(entries)||entries.length>this.features.length)throw Error('装配选择不完整，请重新扫描。');
    const used=new Set<string>();
    for (const e of entries) {
      const f=byId.get(e?.id);
      if(!f || used.has(e.id))throw Error('装配选择与当前原理图不匹配。');
      used.add(e.id);
      const intent=readIntent(e.intent);
      if(intent.goal==='omit'&&!eligible(f)||intent.goal!=='undecided' && !savedAssembly(f.plan,f.id,intent))throw Error('当前功能无法采用所选条件。');
      f.intent=intent;
    }
  }
  selected(){return this.features.filter(isCandidate);}
  saved(){
    return this.features.flatMap(f=>{
      if(f.blocked&&f.intent.goal==='omit')return [];
      const row=savedAssembly(f.plan,f.id,f.intent);
      return row?[row]:[];
    });
  }
  compare(boards:number,catalog:CatalogItem[],quotes:Quote[]):CostComparison{
    return comparePurchases(this.parts,new Set(this.selected().flatMap(f=>f.members)),boards,catalog,quotes);
  }
  decisionsCsv(){
    return '\ufeff'+[
      ['功能','位号','需求','装配判断','判断依据','少装影响','实物核查','参考接线'],
      ...this.features.map(f=>[f.plan.feature,f.refs,({keep:'需要',omit:'接受失去',undecided:'未选择',review:'复核'})[f.intent.goal],
        decision(f).status,decision(f).reason,f.plan.loss,[f.plan.designIssue,f.plan.verify].filter(Boolean).join(' '),f.plan.evidence.join(' / ')]),
      ...this.excluded.map(x=>['',x.ref,'','单列',x.reason,'','',''])
    ].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n';
  }
}
