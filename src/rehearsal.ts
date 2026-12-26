import {stageChange} from './stage-analysis';
import {analyzeMove} from './rewire';
import {netLabel,nominalOhms} from './rewire-graph';
import {CircuitIndex,type Component,type Net} from './circuit';
import {componentCard} from './reader';
import {connections,kind} from './explanations';
import {BoardPlan,eligible} from './board-plan';
import {compareRevisions,makeRevision} from './revision';
import {pathImpact} from './path-impact';
import {passiveValue} from './calculations';
import {fraction,circuitLesson} from './circuit-lesson';
import {matchPin,peerNetIssue,type Joint,type TargetPin,type Drawing} from '../pcb/src/pair';
import {linePath} from '../pcb/src/pcb-path';
import type {Net as Physical} from '../pcb/src/study';
import type {SavedAssembly} from './assembly';

export type Change={type:'omit'}|{type:'move';net:string}|{type:'value';ohms:string};
export function drawing(ix:CircuitIndex):Drawing{
  return {components:[...ix.components.values()],nets:[...ix.nets.values()]};
}
export function endpoint(ix:CircuitIndex,t:TargetPin){
  const part=ix.components.get(t.id);
  if(!part||part.excluded)throw Error('元件不在有效装配范围内。');
  const pins=connections(ix,part),ps=pins.filter(x=>x.endpoint.pin===t.pin);
  if(!t.pin||ps.length!==1)throw Error('脚号缺失或不唯一，需要核对原理图。');
  return {part,wire:ps[0].net,pins};
}
// The only edit primitive in this module is a new immutable index. No
// host API, no save function and no model output participate in a decision.
export function variant(ix:CircuitIndex,t:TargetPin,change:Change){
  const {part,wire}=endpoint(ix,t);
  const items=[...ix.components.values()],nets=[...ix.nets.values()];
  if(change.type==='omit')return new CircuitIndex(items.filter(c=>c.id!==t.id),
    nets.map(n=>({...n,endpoints:n.endpoints.filter(e=>e.componentId!==t.id)})));
  if(change.type==='move'){
    const destination=ix.nets.get(change.net);
    if(!destination||destination===wire||!destination.endpoints.length)throw Error('请选择另一条已存在的网络。');
    const e=wire.endpoints.find(p=>p.componentId===t.id&&p.pin===t.pin)!;
    return new CircuitIndex(items,nets.map(n=>n===wire?{...n,endpoints:n.endpoints.filter(x=>x!==e)}:
      n===destination?{...n,endpoints:[...n.endpoints,e]}:n));
  }
  const r=passiveValue(change.ohms,'R');
  if(kind(part)!=='resistor'||part.resistorSections||!r||r>1e12||r<1e-6||r===nominalOhms(part.value))
    throw Error('仅支持单颗电阻。请输入不同的正阻值，例如 22k 或 470Ω。');
  return new CircuitIndex(items.map(c=>c===part?{...c,value:change.ohms.trim(),partNumber:undefined,
    description:undefined,catalogName:undefined,productUrl:undefined}:c),nets);
}
export function tracePad(ix:CircuitIndex,t:TargetPin,j?:Joint){
  if(!j)return {reason:'仅有原理图，不能确认焊盘或走线。',candidates:[] as string[]};
  const link=matchPin(drawing(ix),j,t);
  if(!link.pad||!link.part)return link;
  const board=j.board,pad=link.pad;
  const tracks=board.tracks.filter(s=>s.net===pad.net);
  const vias=board.vias.filter(v=>v.net===pad.net);
  const related=board.parts.flatMap(p=>p.pads.filter(a=>a.id!==pad.id&&a.net===pad.net).map(a=>({p,a})));
  const n={name:pad.net,tracks,vias} as Physical;
  const paths=related.slice(0,24).flatMap(({p,a})=>{
    const route=linePath(n,pad,link.part!.layer,a,p.layer);
    return route?[{to:p.ref+'.'+a.num,...route}]:[];
  }).filter(r=>r.segments.size).sort((a,b)=>a.length-b.length);
  return {...link,tracks,route:paths[0]};
}
export function validateBranch(ix:CircuitIndex,t:TargetPin,j?:Joint){
  const {part,pins}=endpoint(ix,t);
  if(!j)return '缺少同源 PCB，只能复核原理图。';
  const d=drawing(ix);
  for(const pin of pins){
    const res=matchPin(d,j,{id:part.id,pin:pin.endpoint.pin});
    if(res.reason)return res.reason;
  }
}
function details(ix:CircuitIndex,part:Component){
  const card=componentCard(ix,part),a=card.assembly!;
  const d=card.lesson?.divider;
  const term=d?'忽略输入电流，取样比 '+fraction(d.rTop,d.rBottom):'';
  return {role:card.lesson?.title||a.feature,term,beginner:card.beginner,engineer:card.engineer,
    check:card.lesson?.check||a.verify,warning:a.designIssue,loss:card.lesson?.stage?.loss||a.loss};
}
const tags=(ix:CircuitIndex,n:Net)=>n.endpoints.map(e=>(ix.components.get(e.componentId)?.ref||'?')+'.'+e.pin);
export function rehearse(ix:CircuitIndex,t:TargetPin,change?:Change,j?:Joint,choices:SavedAssembly[]=[]){
  const {part,wire,pins}=endpoint(ix,t),id=t.id;
  const base=new BoardPlan(ix,choices),feature=base.features.find(f=>f.members.includes(id));
  const current=details(ix,part);
  const next=change?variant(ix,t,change):ix;
  const altered=next.components.get(id),after=altered?details(next,altered):undefined;
  const review=change?compareRevisions(makeRevision(ix,'当前',base),makeRevision(next,'预演')):undefined;
  const context=[...new Set([...pins.map(p=>p.net),...(change?.type==='move'?[ix.nets.get(change.net)!]:[])])];
  const array=!!part.resistorSections||feature?.plan.role==='resistor-array';
  const changed=change?.type==='move'?ix.nets.get(change.net)!:wire;
  const move=change?.type==='move'?analyzeMove(ix,next,t,wire,changed,
    new Set(base.selected().flatMap(f=>f.members))):undefined;
  const otherPins=feature?.members.filter(k=>k!==id).flatMap(k=>{
    const a=ix.components.get(k);
    return a?connections(ix,a).map(p=>({id:k,pin:p.endpoint.pin})):[];
  })||[];
  const layout=drawing(ix);
  const stop=validateBranch(ix,t,j)||
    (j?otherPins.map(pin=>matchPin(layout,j,pin).reason).find(Boolean):undefined)||
    (j&&change?.type==='move'?peerNetIssue(layout,j,changed):undefined);
  const keep=new Set(base.features.filter(f=>f.intent.goal==='keep').flatMap(f=>f.members));
  const impact=change?.type==='omit'?pathImpact(ix,new Set([id]),keep):undefined;
  const target=part.ref+'.'+t.pin;
  const mates=wire.endpoints.filter(e=>e.componentId!==id&&!ix.components.get(e.componentId)?.excluded);
  const oldName=netLabel(ix,wire);
  const message=change?.type==='value'?part.ref+' · '+(part.value||'阻值未知')+' → '+change.ohms:
    change?.type==='move'?target+' 从 '+oldName+' 改接 '+netLabel(ix,changed):
    change?.type==='omit'?'整颗 '+part.ref+' 不装，'+pins.length+' 个接线端退出电路':target+' 接 '+oldName;
  const neighbors=[...new Set(context.flatMap(n=>n.endpoints.map(p=>p.componentId)))].filter(k=>k!==id);
  const shared=context.filter(n=>n.endpoints.length>2).map(n=>netLabel(ix,n)+' 共 '+n.endpoints.length+' 个端点');
  const affected=new Set([id,...(feature?.members??[]),...mates.map(m=>m.componentId)]);
  const reviewChanges=review?.opportunities.filter(f=>f.status!=='stable')??[];
  const stable=review?.opportunities.filter(f=>f.status==='stable'&&!f.refs.includes(part.ref)&&
    (!move||!neighbors.some(k=>f.refs.includes(ix.components.get(k)?.ref||'?'))))??[];
  const control=stable.map(f=>f.refs.join('、')+' 的既有条件未变').slice(0,3);
  if(!control.length&&review){
    for(const f of base.features){
      if(!f.members.some(k=>affected.has(k)||move&&neighbors.includes(k))&&f.plan.role!=='unknown'&&f.plan.role!==feature?.plan.role&&
        f.members.every(k=>!!next.components.get(k))&&!review.changes.some(c=>f.plan.parts.some(x=>x.ref===c.ref))){
        control.push(f.refs+' 的直接接线未变，仍需核对共享电源。');break;
      }
    }
  }
  if(change&&control.length<3){
    // Use a separate signal as a local control. Shared supplies can still
    // change behavior, so this compares only the actual terminal sets.
    const unrelated=[...ix.nets.values()].find(n=>!context.includes(n)&&n.endpoints.length>=2&&
      /^(?:N?RST|RESET|SCL|SDA|TXD?|RXD?|OSC_IN|XTAL_IN|BOOT0)$/i.test(n.name)&&
      !n.endpoints.some(e=>e.componentId===id)&&JSON.stringify(n.endpoints)===JSON.stringify(next.nets.get(n.id)?.endpoints));
    if(unrelated)control.push(unrelated.name+' 的 '+tags(ix,unrelated).join('、')+' 直接接线未变。');
  }
  if(!control.length){
    const other=[...ix.components.values()].find(c=>!c.excluded&&!affected.has(c.id)&&!neighbors.includes(c.id)&&ix.netsFor(c.id).length);
    if(other)control.push(other.ref+' 的引脚与参数未改动，不能由此推断工作状态。');
  }
  const unchanged=pins.filter(p=>change?.type==='value'||change?.type==='move'&&p.endpoint.pin!==t.pin)
    .map(p=>part.ref+'.'+p.endpoint.pin+' 仍接 '+netLabel(ix,p.net));
  const stage=change&&componentCard(ix,part).lesson?.stage;
  const calls=reviewChanges.map(f=>f.refs.join('、')+' · '+f.reason);
  // A different part can add a load to a feedback junction. Re-evaluate
  // the receivers of the change as well as the part the user selected.
  if(change){
    const losses=new Set<string>();
    for(const k of neighbors){
      const before=ix.components.get(k),updated=next.components.get(k);
      if(!before||!updated||before.excluded)continue;
      const prior=circuitLesson(ix,before)?.lesson;
      if(prior?.stage&&prior.stage.key!==stage?.key){
        const nextStage=circuitLesson(next,updated)?.lesson.stage;
        if(!nextStage||prior.stage.key!==nextStage.key)
          losses.add(stageChange(prior.stage));
      }
      const v=prior?.divider;
      if(!v)continue;
      const w=circuitLesson(next,updated)?.lesson.divider;
      if(!w||v.top!==w.top||v.bottom!==w.bottom)
        losses.add(v.top+'、'+v.bottom+' 的取样条件已改变，停止原分压计算，复核反馈脚和新增负载。');
    }
    calls.push(...losses);
  }
  const why=stop||current.warning||after?.warning||feature?.blocked||
    (keep.has(id)?'装配选择要求保留这条支路。预演不改变已经确认的选择。':'');
  const available=!change&&!!feature&&eligible(feature)&&!why&&!array;
  let verdict=!j?'仅核对原理图':why?'暂停判断':array?'保护整个封装':available?'满足使用条件后才可讨论省装':'保留并核对条件';
  if(change)verdict=stop?'图板待核对，停止沿用旧建议':array?'整颗封装需复核，不能只去掉一个通道':
    change.type==='omit'?'仅预演不装，原支路需重新确认':'撤回原判断，按改动后接线复核';
  const warning=why||(change?'仅对副本重新判读。原装配结论不适用于本次预演，请复核相关支路。':'')||(array?'同一封装有多个通道。单路不使用也要保留其他通道。':
    available?'确认该功能对产品、调试和验收均无用途，再单独复核装配决定。':'没有充分证据证明可以省装。');
  const changedPeers=change?.type==='move'?tags(ix,changed):[];
  const destination=change?.type==='move'?netLabel(ix,changed):undefined;
  const signals=change?.type==='omit'?pins.map(p=>p.net):[wire];
  const peers=signals.flatMap(n=>n.endpoints.filter(e=>e.componentId!==id).map(e=>({
    id:e.componentId,pin:e.pin,net:netLabel(ix,n),ref:ix.components.get(e.componentId)?.ref||'?'})));
  const oldR=nominalOhms(part.value),newR=change?.type==='value'&&passiveValue(change.ohms,'R');
  const ratio=oldR&&newR?'假设电阻两端电压不变，电流约为原来的 '+(oldR/newR*100).toPrecision(4).replace(/(\.\d*?[1-9])0+$|\.0+$/,'$1')+'%。实际压降需重测。':'';
  const impactNote=stage?stageChange(stage,altered?componentCard(next,altered).lesson?.stage:undefined):'';
  const broken=change?.type==='omit'?current.loss+impactNote+(current.term?'取样回路条件已破坏，停止原分压计算。':''):
    change?.type==='move'?target+' 断开与 '+(peers.length<=3&&peers.length?peers.map(p=>p.ref+'.'+p.pin).join('、'):oldName)+' 的原连接。'+impactNote+
      (current.term&&!after?.term?'取样回路条件已破坏，停止原分压计算。':'')+
      (current.role!==after?.role?'旧用途需要重判。':'器件名称不变也要核对信号方向和电平。'):
      change?.type==='value'?'接线保持原样。阻值已变，复核原料号、容差和功耗。'+(impactNote||ratio):'';
  return {message,verdict,warning,stop,move,available:available&&!change,current,after,shared,control:[...control,...unchanged.slice(0,4)],
    broken,calls,affected:neighbors.map(i=>ix.components.get(i)?.ref).filter(Boolean).slice(0,24),
    board:j&&!stop?'PCB 当前仍接 '+oldName+'。'+(destination?'若实施，需复核旧网和 '+destination+' 的布线及间距。':
      change?.type==='omit'?'焊盘与铜线仍在板上，检查悬空支路。':'核对封装、走线和实装料号。'):'图板对应未确认，只显示逻辑接线。',
    evidence:[target,oldName,...mates.slice(0,3).map(p=>ix.components.get(p.componentId)?.ref+'.'+p.pin)],
    changedPeers:changedPeers.slice(0,8),peers,paths:impact?.changes.slice(0,8).map(p=>({state:p.state,
      before:p.before.text,after:p.after?.text}))||[],limited:!!impact?.limited,
    saved:base.selected().filter(f=>f.members.includes(id)).map(f=>f.refs),
    array,protectedChannels:array?pins.map(p=>part.ref+'.'+p.endpoint.pin+' / '+netLabel(ix,p.net)):[]};
}
