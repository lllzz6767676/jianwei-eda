import type {AnalysisContext} from './analysis';
import type {Reply} from './question-widget';
import type {PathModel,experiment} from './transfer-network';
import {netLabel,pinTag} from './rewire-graph';
import {safe} from './rewire-ai';
import {fmt} from './active-reading';

export type CrossPacket={context:AnalysisContext;question:string;preview:string;
  title?:string;verdict?:string;
  qualitative?:boolean;diagnostic?:boolean;check:(reply:Reply)=>{summary:string;issues:string[];variant?:boolean}};

// Let a reviewer choose a single falsifiable check. Neither the verdict nor
// the computed quantities go into the prompt. Only verified choices render.
export function diagnosticPacket(result:Extract<import('./change-proof').ProofResult,{status:'ready'}>):CrossPacket|undefined{
 const {checks,tag,signal,fixture}=result;
 const edit=result.plan.change;
 const target=safe(tag+' · '+signal+' · '+(edit.type==='move'?'换到 '+result.sides[1].name:
   edit.type==='omit'?'整件不装':(fixture?.ref||tag)+' 改为 '+edit.ohms));
 const components=checks.map((c,i)=>safe('C'+(i+1)+' '+c.label));
 const paths=[...new Set(result.sides.flatMap(s=>[...s.lost,...s.added,...s.kept]).map(p=>p.proof))];
 const nets=paths.map((s,i)=>({id:'N'+(1+i),line:safe(s)}));
 if(!nets.length||nets.length>16||!checks.length||[target,...components,...nets.map(n=>n.line)].some(x=>x.includes('〔隐藏〕')||x.length>240))return;
 const anchors=['一次只变一项。其余电阻在装，触点闭合。仅限所列局部支路。'];
 if(fixture)anchors.push(safe(fixture.drive+' 为 '+fixture.input+' V，'+fixture.low.join('、')+' 为 0 V，其他端口高阻。'));
 if(anchors.some(a=>a.includes('〔隐藏〕')))return;
 const question='根据拟议改动选择一项最能改变'+(fixture?'测点电压变化方向':'偏置迁移或并联判断')+
   '的现场检查，优先直接检验改动支路。只返回 JSON，answer 只填 C 编号，citations 只填包含该检查对象的全部 N 编号。';
 const context:AnalysisContext={scope:'net',target,audience:'engineer',components,nets,anchors,traces:[],
   truncated:true,componentCount:components.length,netCount:nets.length};
 const preview=[target,...components,...nets.map(n=>n.id+' '+n.line),...anchors,question].join('\n');
 const check=(reply:Reply)=>{
  const issues:string[]=[];
  const index=components.findIndex((_,i)=>reply.answer==='C'+(i+1)),c=checks[index];
  const needed=c?paths.flatMap((s,i)=>s.split(' → ').some(piece=>piece.startsWith(c.ref+'.'))?[nets[i].id]:[]):[];
  const ids=reply.citations;
  if(reply.error||reply.warnings?.length||reply.groundStatus==='unverified'||!c||c.state!=='flip')issues.push('所选条件不能证明改变判断');
  if(!needed.length||!Array.isArray(ids)||ids.length!==needed.length||!needed.every(id=>ids.includes(id)))issues.push('检查对象与路径引用不一致');
  const summary=!issues.length&&c?.state==='flip'?c.label+'。'+c.why+c.headline+'。'+c.verify+' 依据 '+needed.join('、'):
    result.headline+'。请先核查 '+(checks.find(x=>x.state==='flip')?.verify||'支路实装情况。');
  return {issues,summary};
 };
 return {context,preview,question,check,diagnostic:true};
}
export function transferPacket(m:PathModel,r:ReturnType<typeof experiment>,board:boolean):CrossPacket|undefined{
 const {links,nets,focus,drive,returns,sw}=m;
 const id=(k:string)=>'N'+(1+nets.findIndex(a=>a.id===k));
 const refs=[...new Set([focus.part.ref,...links.map(e=>e.ref),...m.others.map(t=>t.part.ref)])];
 if(refs.some(k=>!/^[-\w.]{1,48}$/.test(k))||!/^[-\w.]{1,18}$/.test(focus.pin.pin)||
    !r.changed.length||!Number.isFinite(r.a.v+r.b.v)||Math.abs(r.a.v-r.b.v)<1e-7)return;
 const target='逐脚追读 · '+pinTag(focus)+' · '+(board?'PCB 焊盘':'原理图')+'跨件复算';
 const components=refs.map(ref=>{
   const link=links.find(q=>q.ref===ref);
   if(!link)return ref+(ref===sw?.drain.part.ref?' 仅模拟 D-S 通道':' 外部端点');
   const val=link.kind==='R'?link.value+' Ω':link.kind==='C'?fmt(link.value*1e9)+' nF':
     link.kind==='jumper'?'焊桥，初始闭合为理想导线':'理想导线';
   return ref+' '+val;
 });
 const rows=nets.map(n=>{
   const ref=n.id===drive?'固定 '+r.options.input+' V':returns.includes(n.id)?'固定 0 V':'未知节点电位';
   const points=m.g.here(n.id).filter(t=>refs.includes(t.part.ref)).map(pinTag);
   return {id:id(n.id),line:safe(netLabel(m.g.ix,n)+' · '+ref+' · '+points.join('、'))};
 });
 if(rows.some(q=>q.line.length>800||q.line.includes('〔隐藏〕')))return;
 const anchors=['仅为局部测试。按给出的端口电压、标称阻值和开关假设做两次直流节点分析。固定端即理想电压源。未列出的负载、其余芯片及晶体管脚一律高阻。电容稳态开路。'];
 if(sw)anchors.push(pinTag(sw.drain)+' 与 '+pinTag(sw.source)+' 的通道初始开路。只按题设改变通道，不推断实际导通。');
 const question='测点 '+pinTag(focus)+' 位于 '+id(m.at.net)+'。仅做一项改动，'+r.caption+'。求两种状态的测点电压，并找出直流电流有变化的图内电阻位号（只列 R 型阻性元件，不含测试负载、开关和焊桥）。只返回 JSON，answer 必须严格写成【X|变化的电阻位号|改前电压|改后电压|升或降】。位号用英文逗号分隔，电压用 V 的十进制数，零写 0，非零保留至少四位有效数字。最后一项仅填 升 或 降。citations 列出本题给出的全部网络编号。禁止追加文字。';
 const context:AnalysisContext={target,scope:'net',audience:'engineer',truncated:true,components,nets:rows,
    componentCount:components.length,netCount:rows.length,anchors,traces:[]};
 const preview=[target,...components,...rows.map(a=>a.id+' '+a.line),...anchors,question].join('\n');
 const check=(reply:Reply)=>{
   const issues:string[]=[];
   const original=typeof reply.answer==='string'?reply.answer.trim():'';
   // Tolerate explicit units or the exact measured pin in the marker field.
   // Do not search within free text or normalize any numerical claim.
   const exact='【'+pinTag(focus)+'|';
   const normalized=(original.startsWith(exact)?'【X|'+original.slice(exact.length):original)
     .replace(/(\|[0-9.]+)\s*V(?=\|)/g,'$1');
   const match=normalized.match(/^【X\|([-\w.,]+)\|([0-9.]+)\|([0-9.]+)\|([升降])】$/);
   const same=(a:string[],b:string[])=>Array.isArray(b)&&a.length===b.length&&new Set(b).size===a.length&&a.every(x=>b.includes(x));
   if(reply.error||reply.warnings?.length||reply.groundStatus==='unverified')issues.push('答复或证据存在冲突');
   if(!match)issues.push('未收到唯一的结构化答案');
   else{
     if(!same(r.changed,match[1].split(',')))issues.push('电流变化的电阻集合不符');
     for(const [i,v] of [r.a.v,r.b.v].entries()){
       const raw=match[i+2];
       if(!/^(?:\d+\.?\d*|\.\d+)$/.test(raw)||Math.abs(v-Number(raw))>Math.max(1e-9,.001*Math.abs(v)))
         issues.push(i?'改后电压不符':'改前电压不符');
     }
     const diff=Math.sign(r.b.v-r.a.v);
     if(diff!==Math.sign(+match[3]- +match[2])||match[4]!== (diff>0?'升':'降'))issues.push('方向错误');
   }
   if(!same(rows.map(q=>q.id),reply.citations||[]))issues.push('网络引用缺失或多余');
   return {issues,variant:normalized!==original,summary:pinTag(focus)+' · '+fmt(r.a.v)+' → '+fmt(r.b.v)+' V。受影响电阻 '+r.changed.join('、')+'。仅在上述端口和高阻假设下成立。'};
 };
 return {context,question,preview,check};
}

// Judge the causal claim independently from the numerical calculation. The
// request contains a circuit description, never computed directions or values.
export function directionPacket(m:PathModel,r:ReturnType<typeof experiment>,board:boolean):CrossPacket|undefined{
 const p=transferPacket(m,r,board);
 if(!p)return;
 const id=(k:string)=>'N'+(1+m.nets.findIndex(n=>n.id===k));
 const dir=(x:number,y:number)=>Math.abs(x-y)<Math.max(1e-13,Math.max(Math.abs(x),Math.abs(y))*1e-7)?'平':x<y?'升':'降';
 const v=dir(r.a.v,r.b.v),i=dir(r.a.draw,r.b.draw);
 const target=p.context.target.replace(/跨件复算$/,'跨件判读');
 const anchors=[...p.context.anchors,'等效支路（节点序号与上表相同）',
   ...m.links.map(e=>e.ref+' '+id(e.a)+' ↔ '+id(e.b)+' '+(e.kind==='R'?e.value+' Ω':
     e.kind==='C'?'开路':e.kind==='jumper'?'焊桥':'短接'))];
 const context={...p.context,target,anchors};
 const question='测点 '+pinTag(m.focus)+' 在 '+id(m.at.net)+'，激励端为 '+id(m.drive)+'。只做一项变化，'+r.caption+
   '。判断三个量，依次为测点电压的升降、激励端向图内提供的总直流电流的升降、电流发生变化的原图电阻位号集合（不含开关、测试负载、焊桥）。'+
   '每个方向填升、降或平。只返回 JSON。answer 依次填两个方向和位号，用竖线隔开，位号用英文逗号隔开。不得补充数值或文字。citations 列出所有网络编号。';
 const preview=[target,...context.components,...context.nets.map(n=>n.id+' '+n.line),...anchors,question].join('\n');
 const check=(reply:Reply)=>{
   const issues:string[]=[];
   const same=(x:string[],y:string[])=>Array.isArray(y)&&x.length===y.length&&new Set(y).size===x.length&&x.every(a=>y.includes(a));
   const t=typeof reply.answer==='string'&&reply.answer.trim().match(/^([升降平])\s*[|｜]\s*([升降平])\s*[|｜]\s*([-\w.]+(?:\s*[,，]\s*[-\w.]+)*)$/);
   if(reply.error||reply.warnings?.length||reply.groundStatus==='unverified')issues.push('答复或证据存在冲突');
   if(!t)issues.push('未按要求给出两项方向及位号');
   else{
     if(t[1]!==v)issues.push('测点电压方向不符');
     if(t[2]!==i)issues.push('激励电流方向不符');
     if(!same(r.changed,t[3].split(/\s*[,，]\s*/)))issues.push('变化的电阻集合不符');
   }
   if(!same(context.nets.map(n=>n.id),reply.citations||[]))issues.push('网络引用缺失或多余');
   return {issues,summary:pinTag(m.focus)+' 电压'+v+'，激励端电流'+i+'，受影响电阻 '+r.changed.join('、')+'。仅适用于当前试验条件。'};
 };
 return {context,question,preview,check,qualitative:true};
}
