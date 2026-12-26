import type {CircuitIndex} from './circuit';
import type {AnalysisContext} from './analysis';
import {removalFacts} from './omission-facts';
import {containsNet,lostRE,unsafeResistance,vocabulary,relationshipProblem} from './omission-check';
import {validAnalysisContext,reviewAnalysis} from './analysis';
import {safe,type ReviewModels} from './rewire-ai';
import type {Reply} from './question-widget';
import {unmatchedPath} from './lab-contacts';
import {atlas} from './functional-map';
import {installed} from './rewire-graph';
import {el,fold,button} from './proof-widget';

// A removal is an explicit what-if action. It does not save an assembly
// choice, create a host deletion command, or upload the entire design.
export function omissionPacket(ix:CircuitIndex,id:string){
 const c=ix.components.get(id);
 if(!c||!installed(c)||c.symbolConflict)return;
 const d=atlas(ix),pins=d.byPart.get(id)??[],ids=[...new Set(pins.map(t=>t.net))];
 if(!pins.length||ids.length>12||unmatchedPath(ix,ids).length||d.notes.has(id)||
    ids.some(n=>d.bad(n)||d.g.cautions(n).uncertain))return;
 const {slices,anchors,focus,prompt,pairs,group,dangling,connection,manual,capacitors}=removalFacts(d,id,ids);
 const parts=new Set([c,...slices.flatMap(s=>s.shown.map(p=>d.part(p)))]);
 if(parts.size>24||[...parts].some(p=>p.symbolConflict))return;
 const target='预演整件不装 '+c.ref;
 const components=[...parts].map(p=>[p.ref,p.partLabel||p.value||p.model].filter(Boolean).join(' '));
 const nets=slices.map(({shown,more},i)=>({id:'N'+(i+1),line:shown[0].signal+' · '+shown.map(t=>t.tag+(t.name&&t.name!==t.pin?'('+t.name+')':'')).join('、')+(more?' 等，部分端点未列出':'')}));
 if([target,...components,...nets.map(t=>t.line)].some(s=>s.length>400||s!==safe(s)||s.includes('〔隐藏〕')))return;
 const context:AnalysisContext={scope:'component',audience:'engineer',target,components,nets,anchors,traces:[],
  componentCount:ix.components.size,netCount:ix.nets.size,truncated:true};
 if(!validAnalysisContext(context)||anchors.some(t=>t!==safe(t)||t.includes('〔隐藏〕')))return;
 const format=JSON.stringify({citations:nets.map(n=>n.id),answer:'中文正文'});
 const example=focus.tag+' 所在网 '+(focus.signal.length<=48?focus.signal:'该行的真实网名');
 const lead=connection?'正文必须以“'+connection+'”开头，两端完整脚号不可省略。说明失去的跨网作用。':
  '正文先用一句话说明失去的具体功能和原因。下一句从“'+example+'”起笔，写仍然连接谁，避免重复同一脚号。';
 const question='仅返回 JSON '+format+'。citations 完整按序。整件不装 '+c.ref+'。'+lead+'概括各网失去的器件脚和保留连接，同类合并，重点解释非供电支路的替代路径或成立条件。'+prompt+'最后给一个具体核对项及原因。中文单段约 '+(nets.length>5?230:150)+' 字。仅用真实网名、表内完整脚号，原样保留 $，编号只用于引用。仅讨论该支路，局部接线不足以判断其他功能。禁止猜参数、断言开路或悬空、批准删件、建议跨接或测量。';
 if(question.length>480)return;
 const preview=[target,...components,...nets.map(t=>t.id+' '+t.line),...anchors,question].join('\n');
 const {tokens,tags}=vocabulary(slices.flatMap(s=>s.shown),new Set([...ix.components.values()].map(c=>c.ref)));
 if(tags.size!==slices.reduce((n,s)=>n+s.shown.length,0))return;
 function problem(reply:Reply){
  const text=reply.answer||'',citations=reply.citations;
  if(reply.error||typeof text!=='string'||!text||!Array.isArray(citations))return '未收到有效的带引用答复';
  for(const match of text.matchAll(lostRE)){
   const n=Number(match[1])-1,tag=match[2];
   if(!nets[n]||tags.get(tag)?.net!==ids[n]||!slices[n].shown.some(p=>p.id===id&&p.tag===tag))return '所述移除端点与网络或删减对象不符';
  }
  const missing=nets.filter(n=>!citations.includes(n.id));
  if(missing.length)return '缺少网络引用 '+missing.map(n=>n.id).join('、');
  if(citations.length!==nets.length)return '网络引用有重复或超出范围';
  if(reply.groundStatus!=='linked'||reply.warnings?.length||reviewAnalysis(context,text,citations,question).length)return '回答与本机接线核查结果不一致';
  if(text!==safe(text)||text.length>800)return '回答含受限内容、换行或长度超限';
  const groupNets:string[]=[];
  let exact=false,prior:{net:number;end:number}|undefined;
  for(const {port,start,after} of tokens(text)){
   if(!port)return '出现了本次接线之外的端点或错配的脚名';
   const actual=ids.indexOf(port.net);
   if(port.id===id&&containsNet(text,port.signal))exact=true;
   const tail=text.slice(after);
   const alias=/^\s*[（(]([\w$~!#./+-]+)[）)]/.exec(tail)?.[1];
   if(alias&&alias!==port.name&&alias!==port.signal&&alias!==port.pin&&
      (port.name&&port.name!==port.pin||/^[A-Za-z_~!#]/.test(alias)))
    return '出现了与实际脚号不符的脚名';
   if(prior?.net===actual){
    const between=text.slice(prior.end,start).replace(/[（(][^（）()]{1,50}[）)]/g,'').replace(/\s/g,'');
    const clause=tail.replace(/^[（(][^（）()]{1,50}[）)]/,'').split(/[。；！？]/)[0].replace(/\s/g,'');
    if(/^(?:焊盘|引脚)?(?:与|和|到|至|及|跟|、|[-~→—–↔]+)(?:焊盘|引脚)?$/.test(between)&&
       (/^[^，、]{0,20}(?:开路|断开|断路|不通|不再连通|失去连接|(?:路径|通路|连线|连接)(?:消失|中断|不再存在))/.test(clause)||
        /^.{0,14}(?:通断|电阻|连通性).{0,16}(?:断开|断路|不通|开路|不装|少装)/.test(clause)))
     return '不装器件不会切断同网焊盘之间的铜线';
   }
   // With “A.1、A.2 所在 X、Y” bind by position. Verify the entire list,
   // including its length, instead of pairing the last pin with the first net.
   if(!prior||!/^(?:[（(][^()（）]{1,50}[）)])?\s*、\s*$/.test(text.slice(prior.end,start)))groupNets.length=0;
   groupNets.push(port.signal);
   prior={net:actual,end:after};
   if(groupNets.length>1){
    const series=/^(?:[（(][^()（）]{1,50}[）)])?\s*(?:分别)?所在(?:的)?(?:网络?)?\s*([A-Za-z0-9_$~.+-]+(?:\s*、\s*[A-Za-z0-9_$~.+-]+)+)/.exec(tail);
    if(series){
     const declared=series[1].split(/\s*、\s*/);
     if(declared.length!==groupNets.length||groupNets.some((net,i)=>net!==declared[i]))return '端点列表与网络顺序不符';
     continue;
    }
   }
   const desc=/^(?:[（(][^()（）]{1,50}[）)])?\s*(?:直接连到|所在的?|连接到|接到?|连到|位于|属于)\s*(?:网络?\s*)?([A-Za-z0-9_$~.+-]+|[^，。、；：\s（）()]+)/.exec(tail);
   if(desc&&slices.some((s,i)=>i!==actual&&(desc[1]===s.shown[0].signal||desc[1]===nets[i].id)))
    return '端点与所述网络不符';
  }
  if(!exact)return '缺少当前器件的完整脚号和网名';
  if(new RegExp('(?:^|[^A-Za-z0-9_$])'+pins[0].ref.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')+'\\s*的?另一端(?:未列出|未知|不明|未提供)').test(text)&&ids.length===2&&pins.length===2)return '已列出的目标两端被误称为未知';
  if(['STAT','PROG','VBAT'].every(n=>pins.some(p=>p.name.toUpperCase()===n))){
   for(const clause of text.split(/[，。；,;！？]/)){
    const claim=clause.replace(/(?:充放电管理|放电管理|管理充放电|放电保护)\s*(?:不由此推断|无法确定|无法判断|尚无依据|需另行核实)\s*$/,'');
    if(/充放电管理|放电管理|管理充放电|放电保护/.test(claim))return '仅凭充电相关引脚无法确定放电功能';
   }
  }
  const plain=text.replace(/\s+/g,'');
  if(/可(?:以)?(?:直接|安全|放心)?(?:删|移除|不装|省略|去掉)|无影响|不会有影响|建议删除|保证|一定|不装.{0,6}短接|建议.{0,6}(?:跨接|短接)|批准(?:删除|移除)/.test(plain))return '回答含未经验证的装配结论';
  if(/(?:焊盘|两端|对地|之间|两脚|测得|测量)[^。，；]{0,18}(?:应当?|就是|呈|将|为|均|必须|必然|会)(?:是|变成|为)?(?:开路|断路|无穷大|不导通|断开)/.test(plain))return '留空不能证明焊盘间没有其他通路';
  const contradiction=relationshipProblem(text,pairs,slices);
  if(contradiction)return contradiction;
  if(manual&&(!/(?:若|如果|如实板|当|一旦)[^。；]{0,24}PROG[^。；]{0,14}(?:浮置|悬空|浮空|开路)[^。；]{0,36}(?:禁用充电|停止充电|禁止充电|不(?:会|能|再)充电|充电(?:被|功能被|功能将|将)?(?:禁用|禁止|关闭|停止)|芯片(?:被|将被)?禁用)/i.test(plain)||
     /(?:未提供|没有|缺少|无)(?:该|原厂)?手册|(?:不会|不|未)禁用充电|仍(?:可|能|会)充电|\d+(?:\.\d+)?(?:mA|毫安)/i.test(plain)))
   return '未正确区分手册规定的浮置条件与实板充电状态';
  if(dangling.length&&/(?:能否|是否|能不能|可否)(?:仍|继续|再次)?(?:点亮|亮起|发光|亮|导通)(?:仅|只)?(?:取决于|依赖)[^。；，]{0,20}(?:另一端|另一侧|侧来源|侧其他驱动|侧供电)/.test(plain))
   return '单端支路还缺回流路径，另一侧有电不能证明回路成立';
  if(capacitors.length){
   // Check each mention, including a later verification suggestion that
   // treats the same capacitor as a candidate after a correct explanation.
   const cap='(?:电容|'+capacitors.map(ref=>ref.replace(/[.*+?^$()|[\]{}\\]/g,'\\$&')).join('|')+')';
   const tagged=new RegExp(cap);
   const negated=/(?:不|无法|无|不能|不应|不可|不会|不能用作|不能作为|不能视为)(?:再|能|可|会|法|单独|直接|是|提供|形成|产生|构成|替代|承担|用于|作|维持|算|含|存在|具有|通过|带来|等于|作为|具备|算作|当作|参与|视为|支持|稳态|直流|偏置)/;
   const bias=/(?:偏置|上拉|下拉|导电|通路|电流)/;
   if(!plain.split(/[。；]/).some(t=>tagged.test(t)&&bias.test(t)&&/(?:直流|稳态)/.test(t)&&negated.test(t)))
    return '应区分电容的瞬态作用与稳态直流偏置';
   for(const clause of plain.split(/[。；，]/)){
    if(tagged.test(clause)&&/(?:偏置|上拉|下拉)/.test(clause)&&
       /(?:是否|能否|可否|提供|构成|替代|维持|承担|用作)/.test(clause)&&!negated.test(clause))
     return '理想电容不能列作稳态偏置候选';
   }
  }
  if(group){
   const names=group.refs;
   if(group.same&&text.split(/[，。；]/).some(t=>names.some(n=>t.includes(n))&&/(?:阻值|标称值?)(?:不一样|不同|不等)/.test(t)))return '并联电阻的单颗标称值与原图不符';
   for(const m of plain.matchAll(/(?:由|从|少装前|原为)(?:标称)?(\d+(?:\.\d+)?)(?:Ω|欧姆?)(?:变为|变成|变至|到|增至|升至|降至|→)(\d+(?:\.\d+)?)(?:Ω|欧姆?)/g)){
    if(Number(m[1])!==group.before||Number(m[2])!==group.after)return '并联电阻组的前后标称等效值不符';
   }
  }
  if(unsafeResistance(plain))return '通断或电阻测量缺少断电放电条件';
  return '';
 }
 // Only a new, explicit user click may send another paid request. Send a
 // local diagnostic, never model text or content from a different provider.
 const retry=(problem:string)=>{
  const advice=/引用/.test(problem)?'只用给定格式，逐个列全引用且不重复。':
   /端点|脚名|网名|接线/.test(problem)?'逐网抄准位号.脚号及网名，表外脚一律省略。':
   /其他功能|其他路径/.test(problem)?'只回答目标器件及其直接接线，省略所有整机和其余支路结论。':
   /测量/.test(problem)?'仅列图纸核对项，不指导仪表操作。':
   /长度/.test(problem)?'压缩到单段150字，只用一个关键支路。':
   '焊盘仍同网，结论仅限本件路径，不外推整板。';
  const hint='复核要求：'+advice;
  return {question:question+' '+hint,preview:preview+' '+hint};
 };
 const check=(reply:Reply)=>problem(reply)?undefined:reply.answer;
 return {context,question,preview,check,problem,retry,manual};
}
export function omissionUI(ix:CircuitIndex,id:string,models:ReviewModels,connect:()=>void,dialog:HTMLDialogElement){
 const panel=el('section','','jr-omit');
 const packet=omissionPacket(ix,id);
 if(!packet){
  panel.append(el('small','接线、身份或证据范围不足，仅展示本机判断。'));
  return panel;
 }
 const facts=fold('核对将要发送的局部接线');
 const preview=el('p',packet.preview,'jr-preview');
 facts.append(preview);
 let request={question:packet.question,preview:packet.preview};
 const actions=el('div','','jr-send'),answer=el('div','','jr-result');
 let pending:AbortController|undefined;
 const reset=()=>{
  pending?.abort();pending=undefined;request=packet;preview.textContent=request.preview;
  answer.replaceChildren();actions.replaceChildren();
  for(const m of models()){
   const send=button('发送给 '+m.label,async()=>{
    if(!send.isConnected||!dialog.open||pending||!packet)return;
    const again=omissionPacket(ix,id);
    if(!again||again.preview!==packet.preview){answer.textContent='接线已变化，请重新评估。';return;}
    const ctrl=pending=new AbortController();
    const timer=setTimeout(()=>ctrl.abort(),120000);
    const valid=()=>pending===ctrl&&dialog.open&&panel.isConnected;
    actions.querySelectorAll('button').forEach(b=>b.disabled=true);
    answer.dataset.state='pending';
    answer.replaceChildren(el('p','正在复核本次删减…'),button('停止等待',()=>ctrl.abort()));
    try{
     const reply=await Promise.race([m.ask(packet.context,request.question,ctrl.signal),new Promise<never>((_,reject)=>
       ctrl.signal.addEventListener('abort',()=>reject(Error()),{once:true}))]);
     if(!valid()||ctrl.signal.aborted)return;
     const reason=packet.problem(reply);
     answer.dataset.state=reason?'held':'shown';
     const next=reason?packet.retry(reason):packet;
     request=next.question.length<=480?next:packet;
     preview.textContent=request.preview;
     if(!reason){
      answer.replaceChildren(el('b','AI 删减意见'),el('p',reply.answer),el('small',m.label+' · 已对照 '+reply.citations.join('、')+'。文字推论需实测，装配决策保持不变。'));
      if(packet.manual)answer.append(el('small','器件条件依据 · '+packet.manual));
     }else answer.textContent='未通过接线或引用核对。'+reason+'。保留本机判断。'+(request===packet?'':'已补充核对要求，可查看后再次发送。');
    }catch{if(valid()){answer.dataset.state='held';answer.textContent=ctrl.signal.aborted?'等待已停止。':'未获得有效答复。请核对模型连接或重试，缺少引用的答复不会展示。';}}
    finally{
     clearTimeout(timer);
     if(valid()){pending=undefined;actions.querySelectorAll('button').forEach(b=>b.disabled=false);}
    }
   });
   actions.append(send);
  }
  actions.append(button(actions.children.length?'更换模型':'设置模型',connect,'jr-plain'));
 };
 reset();
 document.addEventListener('jw-model-change',reset);
 dialog.addEventListener('close',()=>{pending?.abort();document.removeEventListener('jw-model-change',reset);},{once:true});
 panel.append(el('h3','AI 复核删减'),el('small','仅点发送时调用，可能计费。'),facts,answer,actions);
 answer.setAttribute('role','status');return panel;
}
