import type {CircuitIndex} from './circuit';
import {reference,type Influence} from './pin-physics';
import {graph,formula,timeText,type Reading,type Step,type Trace} from './pin-reading';
import {resistText} from './rewire-graph';
import {safe} from './rewire-ai';

type Trial={id:string;name:string;effect:string;result:string;refs:string[];paths:string[]};
const unique=(names:string[])=>[...new Set(names)];
const describe=(b:Influence)=>formula(b)+'，等效电阻 '+resistText(b.ohms)+(b.seconds?'，τ '+timeText(b.seconds):'');
const bounded=(s:string)=>safe(s).slice(0,660);

// IDs in this packet refer to the outgoing excerpt only. Keep graph IDs,
// omitted neighbors, project paths and board geometry out of the packet.
export function buildProof(ix:CircuitIndex,r:Reading,seen:Step[],paths:Trace[],ids:string[]){
  const g=graph(ix),num=(id:string)=>'N'+(ids.indexOf(id)+1);
  const nets=ids.map(id=>{
    const net=ix.nets.get(id)!;
    return {id:num(id),name:bounded(r.at.net===id?r.net:net.name),rail:reference(net,g),
      pins:unique(seen.filter(s=>s.net===id).map(s=>bounded(s.label.split(' / ')[0])))};
  });
  const routes=paths.map((p,i)=>({id:'P'+(i+1),text:bounded(p.caption+' · '+p.proof),refs:p.nets.map(num)}));
  if(!routes.length)routes.push({id:'P1',text:bounded(r.at.label+' 接 '+r.net+'。摘录未提供可追踪的远端。'),refs:['N1']});
  // Check only a two-terminal branch actually traversed in the excerpt.
  const legs=paths.flatMap((p,index)=>p.via.flatMap((step,i)=>{
    if(i%2)return [];
    const dest=p.via[i+1];
    const edge=g.edges.get(step.net)?.find(e=>e.from.part.id===step.id&&e.from.pin.pin===step.pin&&
      e.to.net.id===dest.net&&e.to.pin.pin===dest.pin);
    if(!edge)return [];
    return [{ref:bounded(edge.from.part.ref),from:num(step.net),to:num(dest.net),kind:edge.type,value:edge.value,path:routes[index].id}];
  }));
  const trials:Trial[]=[];
  const bias=r.physics?.base.result;
  const complete=(v:Influence)=>v.weights.every(w=>ids.includes(w.id));
  const qualified=bias&&complete(bias)?bias:undefined;
  const assumptions=qualified?bounded(describe(qualified)):'';
  const weights=qualified?.weights.map(w=>({ref:num(w.id),fraction:w.fraction}))||[];
  if(qualified&&r.physics&&r.paths.length===paths.length&&!r.notes.some(n=>n.includes('仅展示部分路径'))){
    const alternatives=[...r.physics.closed.map(t=>({...t,name:'仅闭合 '+t.contact})),
      ...r.physics.drop.map(t=>({...t,name:'仅移除 '+t.ref}))];
    for(const choice of alternatives){
      const links=legs.filter(l=>l.ref===choice.ref);
      const after=choice.after.result;
      if(!links.length||(!after&&!choice.after.floating)||(after&&!complete(after))||trials.length>=6)continue;
      const diff=after?after.ohms-qualified.ohms:0;
      const effect=!after?'浮置':Math.abs(diff)<=1e-8*Math.max(1,qualified.ohms)?'不变':diff>0?'增大':'减小';
      const refs=unique(['N1',...links.flatMap(l=>[l.from,l.to]),...weights.map(w=>w.ref),...(after?.weights.map(w=>num(w.id))||[])]);
      trials.push({id:'T'+(trials.length+1),name:bounded(choice.name),effect,refs,paths:unique(links.map(l=>l.path)),
        result:after?bounded(describe(after)):'无源模型失去直流参考，实物仍可能由内部或外部驱动'});
    }
  }
  return {nets,routes,legs,trials,weights,assumptions,ohms:qualified?.ohms,seconds:qualified?.seconds,
    caution:bounded(r.risk.join(' ')),check:bounded(r.check)};
}
export type Proof=ReturnType<typeof buildProof>;

// A model selects a path and predicts the direction of a perturbation. The
// renderer obtains all displayed endpoints and numbers from the local solver.
export function proofSelection(proof:Proof,answer:string,citations:string[],issues:Set<string>){
  const match=/^【([^】\r\n]{1,48})】\s*/.exec(answer);
  if(!match)return {text:answer};
  const text=answer.slice(match[0].length);
  const [routes,id,effect,...extra]=match[1].replace(/\s/g,'').split('|');
  const picks=routes.split(/[,，、]/);
  const selected=proof.routes.filter(r=>picks.includes(r.id));
  const trial=proof.trials.find(t=>t.id===id);
  if(!text||extra.length||selected.length!==picks.length||picks.length>2||
      (proof.trials.length?!trial||!effect:id!==undefined)){
    issues.add('路径编号或对照条件不属于本次摘录');return {text};
  }
  const required=unique([...selected.flatMap(x=>x.refs),...(trial?.refs||[])]);
  if(trial&&!trial.paths.some(p=>picks.includes(p)))issues.add('选中的路径不经过对照器件');
  if(required.some(n=>!citations.includes(n)))issues.add('引用未覆盖所选路径及对照条件');
  if(trial)for(const m of text.matchAll(/等效电阻(?:将会|将|会|变得|有所|变为|保持|应当|应|基本|近似|明显|大幅|略有|仍|会变|变)*(增大|减小|增加|降低|升高|下降|不变|变大|变小)/g)){
    if(/是否|不会|不应|可能|未必/.test(text.slice(Math.max(0,m.index!-8),m.index)))continue;
    const stated=/增|升|大/.test(m[1])?'增大':m[1]==='不变'?'不变':'减小';
    if(stated!==trial.effect)issues.add('正文中的电阻变化与本地对照不符');
  }
  if(trial&&effect!==trial.effect)issues.add(trial.name+' 后，按本地无源模型，'+
    (trial.effect==='浮置'?'节点失去直流参考':'等效电阻应'+trial.effect));
  return {text,selection:{paths:selected,trial,required}};
}
