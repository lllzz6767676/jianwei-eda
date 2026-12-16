import {capabilities} from './chip-facts';
import type {CardSummary} from './card-summary';
import type {Card} from './reader';

export const capabilityPrompt='先区分芯片本体、模块接口和只有焊盘的转接位。I²C 或 SPI 只能说明接口。分别核对目标型号、脚名和对端，再判断器件的具体用途。把最具体的一种填在 cardSummary.capability，入门和工程师说明都要原样包含该类别名称。拿不准请省略类别。可选类别为 '+capabilities.join('、')+'。';
export type GroundedVote = {model:string; summary?:CardSummary};
export type Decision = {status:'agree'|'insufficient'|'disagree'|'conflict'; title?:string; members:string[]; message:string};

export function validChipSummary(s?:CardSummary):s is CardSummary & {capability:string} {
  const title=s?.capability;
  return !!s && !!title && capabilities.includes(title) && new Set(s.pins.map(p=>p.net)).size>=2 &&
    new Set(s.pins.map(p=>p.pin)).size>=2 && [s.beginner,s.engineer].every(t=>t.includes(title)&&
      !/(?:不是|并非|不属于|无法判断|不能确定|无法确定|尚不确定|不一定是|未必是|可能不是)/.test(t));
}

// Inputs must already have passed pin-by-pin checks for the same target.
// An alias of the same model or two citations of one net cannot cast a second vote.
export function decideChip(votes:GroundedVote[],local?:string): Decision {
  const valid=new Map<string,string[]>();
  for (const {model,summary} of votes) {
    if(!model?.trim() || !validChipSummary(summary) ||
       votes.filter(v=>v.model?.trim().toLowerCase()===model.trim().toLowerCase()).length!==1)continue;
    const title=summary.capability;
    valid.set(title,[...(valid.get(title)??[]),model]);
  }
  const choices=[...valid].sort((a,b)=>b[1].length-a[1].length);
  const n=choices.reduce((count,[,models])=>count+models.length,0);
  if(n<2)return {status:'insufficient',members:[],message:'缺少两份能核对用途和两条引脚接线的独立回答。保留本机讲解。'};
  const [title,members]=choices[0];
  if (members.length<=votes.length/2)return {status:'disagree',members:[],message:'模型对用途的判断不同（'+choices.map(([t])=>t).sort().join('、')+'）。保留本机讲解。'};
  if(local&&local!==title)return {status:'conflict',title,members,message:'本机识别为'+local+'，模型倾向于'+title+'。请对照实装型号和手册，保留本机讲解。'};
  return {status:'agree',title,members,message:members.length+' 款模型均判断为'+title+'，各自至少两条引脚接线核对通过。'+
    (local?'与本机类别一致。':'本机仅核实接线。')+'实际工作状态仍需确认。'};
}

// One policy for both interactive readings and independent public-board tests.
// A bus-only observation is still useful. Keep it visible when adding a role.
export function reviewChip(card:Card,votes:GroundedVote[],pending=!!card.needsModelSummary) {
  const decision=decideChip(votes,card.chip?.title);
  const primary=votes.find(v=>decision.members.includes(v.model));
  if(decision.status!=='agree'||!primary?.summary||card.kind!=='component'||card.assembly?.designIssue)
    return {decision};
  const summary=primary.summary;
  if(pending)return {decision,summary,model:primary.model};
  if(!card.chip&&card.assembly?.role==='bus-device'){
    return {decision,model:primary.model,summary:{...summary,
      beginner:summary.beginner+' 本机另有接线记录。'+card.beginner,
      engineer:summary.engineer+' 本机另有接线记录。'+card.engineer}};
  }
  return {decision};
}
