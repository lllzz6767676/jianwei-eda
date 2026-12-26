import type {CircuitIndex} from './circuit';
import {formula,modelAssumption,rank,readPin,starts,timeText,graph,type Point,type Reading,type Step,type Trace} from './pin-reading';
import {study,fmt,type Study,type Input} from './active-reading';
import {roleText} from './active-manual';
import {activePacket,checkActive} from './active-ai';
import {branchProof,verifyBranch,type Proof} from './lab-proof';
import {manualTemplate,userChannel,type Channel} from './manual-channel';
import {netLabel,resistText} from './rewire-graph';
import {checkPinReply,pinPacket} from './pin-ai';
import type {ReviewModels} from './rewire-ai';

// Keep routing, measurements, navigation and safety notices independent
// of the explanation. A local fallback restores exactly these nodes.
export function pinExplanations(box:HTMLElement){
  return [...box.querySelectorAll<HTMLElement>('.fm-tip:not(.fm-stop)>:is(p,small,strong),.jp-main>.jp-why,.jp-main>.jp-check')];
}
export type PinState={point?:Point;stack:Point[];open?:boolean;math?:boolean;stop?:()=>void;proof?:import('./proof-widget').ProofState};
export type PinOptions={
  physical?:import('../pcb/src/model').Board;
  expert:boolean;state:PinState;pin?:string;board?:boolean;focused?:boolean;review?:(target:Point)=>void;
  answer?:(point?:Point,host?:HTMLElement,local?:HTMLElement[])=>void;
  navigate?:(target:Point,history:Point[])=>boolean;
  diagram?:(r:Reading,visit:(x:Point)=>void)=>void;
  mark?:(point:Point,path?:Trace)=>void;models?:ReviewModels;show?:(target:Point)=>void;
};
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(text)e.textContent=text;
  return e;
}
function button(text:string,click:()=>void,cls=''){
  const b=el('button',text,cls);b.type='button';b.onclick=click;return b;
}
function details(title:string,open=false){
  const d=el('details');d.open=open;d.append(el('summary',title));return d;
}
function summary(r:Reading){
  const b=r.physics?.base.result;
  if(!b)return '条件对照';
  return '高阻估算 · '+resistText(b.ohms)+(b.seconds?' · τ '+timeText(b.seconds):'');
}
function conditions(r:Reading,state:PinState,expert:boolean){
  const ph=r.physics!;
  const visible=ph.base.result||ph.closed.length;
  if(!visible)return;
  const d=details(summary(r),state.math??expert);
  d.className='jp-math';
  d.ontoggle=()=>{if(d.isConnected)state.math=d.open;};
  d.append(el('small',modelAssumption));
  function describe(v:typeof ph.base){
    if(!v.result)return v.error;
    const b=v.result;
    return formula(b)+' · '+resistText(b.ohms)+(b.seconds?' · τ '+timeText(b.seconds):'');
  }
  const lines=el('div','','jp-output');
  lines.append(el('span',ph.closed.length?'假设触点均断开':'高阻基准'),el('strong',describe(ph.base)));
  const choices=[...ph.closed.map(c=>({label:'仅闭合 '+c.contact,after:c.after})),
    ...ph.drop.map(c=>({label:'仅去掉 '+c.ref,after:c.after}))];
  if(choices.length){
    const select=el('select');select.setAttribute('aria-label','逐脚对比条件');
    choices.forEach((c,i)=>select.add(new Option(c.label,String(i))));
    const answer=el('strong');
    const choose=()=>{answer.textContent=describe(choices[select.selectedIndex].after);};
    select.onchange=choose;choose();lines.append(select,answer);
  }
  d.append(lines);
  if(!expert)d.append(el('small','高阻指其他引脚几乎不取电。V(网名) 代表那条线的电压。等效电阻越小，相同负载电流引起的电压变化越小。'));
  if(ph.base.result?.seconds)d.append(el('p','仅计测点至固定参考的电容。一个时间常数 τ 后，电压走完阶跃变化的约 63%。'));
  return d;
}
import type {CrossPacket} from './transfer-ai';
type LabView=(ix:CircuitIndex,r:Reading,active?:Study,review?:(p:CrossPacket)=>HTMLElement,board?:boolean)=>HTMLElement;
let lab:LabView|undefined;
let contactGate:typeof import('./lab-contacts').boardGate|undefined;
let proofUI:typeof import('./proof-widget').proofWidget|undefined;
let guideUI:typeof import('./function-view').guideUI|undefined;
export function installLab(view:LabView,gate:typeof contactGate,proof?:typeof proofUI,guide?:typeof guideUI){lab=view;contactGate=gate;proofUI=proof;guideUI=guide;}
function ask(ix:CircuitIndex,r:Reading,o:PinOptions,active?:Study,proof?:Proof,cross?:CrossPacket){
  const d=details(cross?.title??(cross?.diagnostic?'AI 选一项现场核查':cross?.qualitative?'AI 判读电压、电流和支路':cross?'AI 独立复算电压':proof?'AI 核对支路与改动':active?'AI 独立计算与核对':'AI 讲这只脚'));
  d.className='jp-ai';
  if(cross?.qualitative)d.classList.add('jp-direction');
  // Fetch current choices on opening. Connecting or switching models does not
  // refresh a static card, and a stale choice must never authorize a send.
  d.ontoggle=()=>{
    if(!d.isConnected)return;
    o.state.stop?.();
    while(d.children.length>1)d.lastElementChild!.remove();
    if(!d.open)return;
    const models=o.models!();
    if(!models.length){d.append(el('p',o.board?'在 PCB 的 AI 设置中填入密钥并选择模型，再展开这里。':'在分析设置里连接模型并开始，再展开这里。离线追读无需连接。'));return;}
    const packet=cross??proof??(active?activePacket(ix,active,!!o.board):pinPacket(ix,r,o.expert));
    if(!packet){d.append(el('p','当前条件不能形成可复算的问题，请先检查本地提示。'));return;}
    const preview=details('查看局部证据和问题');
    preview.append(el('p',packet.preview,'jp-preview'));
    const result=el('div'),actions=el('div','','jp-actions');
    result.setAttribute('role','status');
    d.append(el('small','每次仅向所点模型发送预览中的局部资料，含位号、网名和标值。云端调用可能计费。'),preview,actions,result);
    for(const model of models){
      const send=button('发送给 '+model.label,async()=>{
        if(!d.isConnected||!d.open||send.disabled)return;
        const ctrl=new AbortController();
        const stop=()=>ctrl.abort();
        o.state.stop=stop;
        const timer=setTimeout(stop,120000);
        const pending=el('span','等待回答…');
        result.replaceChildren(pending,button('停止等待',stop));
        const busy=(v:boolean)=>actions.querySelectorAll('button').forEach(b=>b.disabled=v);
        busy(true);
        try{
          const canceled=new Promise<never>((_,reject)=>ctrl.signal.addEventListener('abort',()=>reject(Error()),{once:true}));
          const raw=await Promise.race([model.ask(packet.context,packet.question,ctrl.signal),canceled]);
          if(!d.isConnected||!d.open||ctrl.signal.aborted)return;
          if('check' in packet){
            const checked=packet.check(raw);
            const view=details(model.label+' · '+(checked.issues.length?'需复查':packet.verdict??(packet.diagnostic?'单项条件已复算':packet.qualitative?'两项方向、电阻与引用相符':checked.variant?'格式有偏差，工程量与引用相符':'电阻集合、电压、方向与引用相符')),true);
            if(checked.issues.length)view.append(el('p','已拦截。'+checked.issues.join('。'),'jp-risk'));
            view.append(el('p','本地复算　'+checked.summary,'jp-check'));
            result.replaceChildren(view);return;
          }
          if('refs' in packet){
            const checked=verifyBranch(packet,raw);
            const view=details(model.label+' · '+(checked.issues.length?'需复查':'支路、装配、数值、方向及引用相符'),true);
            if(checked.issues.length)view.append(el('p','已拦截。'+checked.issues.join('。'),'jp-risk'));
            view.append(el('p','本地复算　'+checked.summary,'jp-check'));
            result.replaceChildren(view);return;
          }
          if('metric' in packet){
            const checked=checkActive(packet,raw);
            const ok=!checked.issues.length;
            const view=details(model.label+' · '+(ok?'数值及引用相符':'需复查'),true);
            if(!ok)view.append(el('p','已拦截。'+checked.issues.join('。'),'jp-risk'));
            view.append(el('p','本地计算　'+checked.summary,'jp-check'));
            if(checked.clue)view.append(el('p','AI 提醒的复核项 · 本地另算　'+checked.clue,'jp-proof'),
              el('small','模型只提供复核方向，未采用它的数值。'));
            if(ok){
              const original=details('模型原话（未逐句核实）');
              original.append(el('p',checked.answer));
              view.append(el('small','仅核对两项数值和网络引用，未验证文字推论。'),original);
            }
            result.replaceChildren(view);return;
          }
          const reply=checkPinReply(packet,raw);
          const plan=reply.selection;
          const view=details(model.label+' · '+(reply.issues.length?'需复查':plan?'AI 选路 · 本地复核':'仅供参考'),true);
          if(reply.issues.length){
            view.append(el('p','已拦截这条解释。'+reply.issues.join('。'),'jp-risk'),el('p',r.check));
          }else{
            if(plan){
              for(const path of plan.paths)view.append(el('p',path.id+'　'+path.text,'jp-proof'));
              if(plan.trial){
                const t=plan.trial;
                view.append(el('small',modelAssumption),el('p','基准　'+packet.proof.assumptions),
                  el('p',t.name+'　'+t.result),
                  el('p','预测与本地计算一致。'+(t.effect==='浮置'?'此假设下节点浮置。':'等效电阻'+t.effect+'。')));
              }
              if(packet.proof.caution)view.append(el('p',packet.proof.caution,'jp-risk'));
              view.append(el('p',packet.proof.check,'jp-check'),el('small','已核对路径引用 '+plan.required.join('、')+'。仅核对所列接线与条件，实际工作状态仍需确认。'));
            }else view.append(el('p','模型没有给出可复算的选路编号。请以上方本地接线为准。'));
            const rawView=details('查看模型原话（未逐句验证）');
            rawView.append(el('p',reply.answer),el('small','模型引用 '+reply.citations.join('、')));
            view.append(rawView);
          }
          result.replaceChildren(view);
        }catch{
          result.textContent=ctrl.signal.aborted?'已停止等待。已发出的请求仍可能计费。':'本次未取得有效答复，保留本地讲解。';
        }finally{
          clearTimeout(timer);busy(false);
          if(o.state.stop===stop)o.state.stop=undefined;
        }
      });
      actions.append(send);
    }
  };
  return d;
}
function activeBox(ix:CircuitIndex,r:Reading,o:PinOptions,first:Study,channel?:Channel){
  const d=details('手册与工作点 · '+first.name,!o.focused||!!first.warning||!!first.device.conflict);
  d.className='jp-active';
  const body=el('div');
  const fields:Partial<Record<keyof Input,HTMLInputElement>>={};
  const form=el('div','','jp-actions');
  for(const k of Object.keys(first.controls) as (keyof Input)[]){
    const tag=el('label',({supply:'供电或栅压 V',drive:'驱动或上拉 V',load:'额外负载 mA'})[k]);
    const field=fields[k]=el('input');
    field.type='number';field.step='any';field.value=String(first.controls[k]);
    tag.append(field);form.append(tag);
  }
  const update=(a:Study)=>{
    body.replaceChildren();
    for(const line of a.lines)body.append(el('p',line,'jp-why'));
    if(a.warning)body.append(el('p',a.warning,'jp-risk'));
    for(const line of a.assumptions)body.append(el('small',line));
    const facts=details('查看脚号、实接网络与手册依据');
    for(const b of [a.device,a.extra])if(b){
      const link=el('a',b.card.source);
      if(b.card.url){link.href=b.card.url;link.rel='noopener noreferrer';link.target='_blank';}
      facts.append(el('p',b.part.ref+' · '+b.mark+' · '+(b.part.footprint||'封装不明')),link,el('p',b.card.rule));
      if(!b.conflict)for(const [role,t] of b.term){
        if(!a.terms.includes(t))continue;
        facts.append(el('small',b.part.ref+'.'+t.pin.pin+' '+roleText(role)+' → '+netLabel(ix,t.net)));
      }
    }
    body.append(facts);
    if(a.tolerance&&a.metric&&!a.warning){
      const t=a.tolerance,trial=details('上臂改大，实际阻值也一定更大吗');
      const input=el('input'),label=el('label','两只电阻各自的公差 ± % '),result=el('p');
      input.type='number';input.min='0';input.max='20';input.step='any';input.value='1';
      const compute=()=>{
        const n=input.valueAsNumber;
        if(!Number.isFinite(n)||n<0||n>20){result.textContent='请输入 0 至 20 之间的公差百分数。';return;}
        const x=t.corners(n);
        const sign=Math.sign((x.after-x.before)*(a.metric!.values[1]-a.metric!.values[0]));
        result.textContent='旧件 '+fmt(x.oldR)+' Ω → 新件 '+fmt(x.newR)+' Ω，调节目标 '+fmt(x.before)+' V → '+fmt(x.after)+' V。'+
         (Math.abs(n-t.limit)<1e-8?'两者可相等。':sign>0?'在此公差内，变化方向保持。':'此时变化方向反转。')+
         (x.warning?'压差或负载需另行核对。':'');
      };
      input.oninput=compute;compute();label.append(input);
      trial.append(el('small',t.ref+' 更换为标称高 10% 的新件。下臂不变，取旧件上限和新件下限。交界公差约 ±'+fmt(t.limit)+'%，实际公差请查 BOM。'),
        label,button('试 ±5%',()=>{input.value='5';compute();}),result);
      body.append(trial);
    }
    if(!channel&&o.models&&a.metric&&!a.warning)body.append(ask(ix,r,o,a));
  };
  d.append(el('small',channel?channel.binding.card.source+'。'+channel.binding.card.rule:'按图纸标注匹配参考手册。仅对下列假设求解，未核实实物料号和装配。'));
  if(form.childElementCount){
    const apply=button('重新计算',()=>{
      const opt:Input={};
      for(const k of Object.keys(fields) as (keyof Input)[]){
        const f=fields[k]!;
        if(!Number.isFinite(f.valueAsNumber)){f.reportValidity();return;}
        opt[k]=f.valueAsNumber;
      }
      o.state.stop?.();
      update(study(graph(ix),first.device.part,r.at.pin,opt,channel)!);
    });
    form.oninput=()=>{o.state.stop?.();body.replaceChildren(el('small','数值已修改，请重新计算。'));};
    for(const x of Object.values(fields))x.required=true;
    form.append(apply);d.append(form);
  }
  d.append(body);update(first);return d;
}
function addManual(ix:CircuitIndex,r:Reading,o:PinOptions){
  const p=ix.components.get(r.at.id)!;
  const d=details('按手册录入运放通道');
  const field=el('textarea'),result=el('div');
  field.value=manualTemplate(p);field.maxLength=2000;field.rows=12;
  field.setAttribute('aria-label','运放通道手册条目');
  field.oninput=()=>result.replaceChildren();
  d.append(el('small','仅本次本地有效。按原厂手册填写文号和页码，依次填同相、反相、输出、正电源和地的物理脚号。电压用 V，增益用 V/V。请使用同一测试条件下的共模和摆幅。'),field,button('核对并求解',()=>{
    try{
      const channel=userChannel(graph(ix),p,r.at.pin,field.value);
      const active=study(graph(ix),p,r.at.pin,{},channel);
      if(!active)throw Error('当前选区与条目不符。');
      result.replaceChildren(activeBox(ix,r,o,active,channel));
    }catch(e){result.replaceChildren(el('p',e instanceof Error?e.message:'请核对条目','jp-risk'));}
  }),result);
  return d;
}
export function pinWidget(ix:CircuitIndex,key:string,o:PinOptions){
  const root=el('div','','jw-pins'),state=o.state;
  const original=starts(ix,key);
  if(!original.length||o.focused&&!o.pin&&!state.point)return root;
  const equal=(a:Point,b:Point)=>a.net===b.net&&a.id===b.id&&a.pin===b.pin;
  function visit(x:Point){
    if(state.point&&equal(x,state.point))return;
    if(o.navigate){
      const history=state.point?[...state.stack,state.point].slice(-50):state.stack;
      if(!o.navigate(x,history)){
        const field=root.querySelector('select');
        if(field)field.selectedIndex=Number(field.dataset.current);
      }
      return;
    }
    if(state.point)state.stack.push(state.point);
    if(state.stack.length>50)state.stack.shift();
    state.point=x;state.open=true;render();
  }
  function render(){
    state.stop?.();state.stop=undefined;
    o.answer?.();
    const current=state.point;
    const source=current&&!original.some(p=>equal(p,current))?starts(ix,'component:'+current.id):original;
    const explicit=o.pin?original.filter(s=>s.pin===o.pin):[];
    const sameNet=key.startsWith('net:');
    const choice=current?source.find(p=>equal(p,current)):o.pin?(explicit.length===1?explicit[0]:undefined):
      source.reduce((a,b)=>rank(ix,a,sameNet)<=rank(ix,b,sameNet)?a:b);
    const r=choice&&readPin(ix,choice);
    const name=o.focused?'当前引脚':'逐脚追读';
    const box=details(name+(r?' · '+r.role:''),state.open??true);
    box.className='jp-main';
    box.ontoggle=()=>{if(box.isConnected){state.open=box.open;if(!box.open)state.stop?.();}};
    root.replaceChildren(box);
    const toolbar=el('div','','jp-actions');
    const select=el('select');
    select.setAttribute('aria-label',key.startsWith('net:')&&!state.stack.length?'选择追读端点':'选择追读引脚');
    for(const [i,s] of source.entries()){
      select.add(new Option(s.label+' · '+netLabel(ix,ix.nets.get(s.net)!),String(i)));
    }
    select.selectedIndex=choice?source.indexOf(choice):-1;
    if(o.navigate)select.dataset.current=String(select.selectedIndex);
    select.onchange=()=>visit(source[select.selectedIndex]);
    toolbar.append(select);
    if(state.stack.length)toolbar.append(button('上一步',()=>{
      if(o.navigate){o.navigate(state.stack[state.stack.length-1],state.stack.slice(0,-1));return;}
      state.point=state.stack.pop();render();
    }));
    box.append(toolbar);
    if(!r){box.append(el('p','脚号缺失或有多个归属。请在列表中核对接线。','jp-risk'));return;}
    state.point=r.at;
    const compare=!o.board&&contactGate?.(ix,r.at,render);
    if(compare){
      box.append(compare.node);
      if(compare.blocked){box.firstElementChild!.textContent=name+' · 请核对原板';return;}
    }
    o.diagram?.(r,visit);
    o.mark?.(r.at);
    if(o.board)box.append(el('small','由 PCB 焊盘网络推断。未核对原理图脚名、实际装配或铜箔连通性。'));
    const slot=el('div','','jr-answer');slot.hidden=true;
    if(o.answer)box.append(slot);
    if(guideUI)box.append(guideUI(ix,r.at,{expert:o.expert,visit,physical:o.physical,handoff:!o.focused,focused:o.focused,
      review:!r.blocked&&o.models?p=>ask(ix,r,o,undefined,undefined,p):undefined}));
    if(proofUI&&!o.focused&&!r.blocked)box.append(proofUI(ix,r.at,{expert:o.expert,board:o.board,
      state:state.proof??={},inspect:o.show??visit,review:o.models?p=>ask(ix,r,o,undefined,undefined,p):undefined}));
    const active=!r.blocked&&study(graph(ix),ix.components.get(r.at.id)!,r.at.pin);
    const missing=compare&&compare.missing([...r.paths.flatMap(path=>path.nets),...active?active.terms.map(t=>t.net.id):[]]);
    if(missing&&missing.length){
      box.firstElementChild!.textContent=name+' · 远端需复核';
      const region=el('div','','jp-lab');
      region.append(el('p','路径上的 '+missing.join('、')+' 尚未核对，暂停推演。请重选同版原板。','jp-risk'));
      const links=el('div','','jp-actions');
      for(const path of r.paths)if(!compare||!compare.missing(path.nets).length){
        if(!equal(r.at,path.end))links.append(button(path.end.label,()=>visit(path.end)));
      }
      box.append(region,links);return;
    }
    if(r.risk.length)box.append(el('p',r.risk.join(' '),'jp-risk'));
    if(active){
      box.firstElementChild!.textContent=name+' · '+(active.device.conflict?'脚表待核对':roleText(active.device.role));
      box.append(activeBox(ix,r,o,active));
    }else if(!r.intent)box.append(el('p',r.why,'jp-why'));
    else if(o.expert)box.append(el('p',r.engineering||r.intent,'jp-why'),el('p',r.why,'jp-why'));
    else{
      if(!o.focused||box.querySelector('.fm-tip>p')?.textContent!==r.intent)box.append(el('p',r.intent,'jp-why'));
      const basis=details('为什么这么判断');
      basis.append(el('p',r.why));box.append(basis);
    }
    const controls=el('div','','jp-actions');
    if(o.review&&!r.blocked)controls.append(button(o.focused?'在 PCB 核对这个引脚':'核对焊盘与试改',()=>o.review!(r.at),'jp-open'));
    if(o.show)controls.append(button(o.board?'看这个焊盘':'回图看元件',()=>o.show!(r.at)));
    if(controls.children.length)box.append(controls);
    if(lab&&!o.focused&&!r.blocked)box.append(lab(ix,r,active||undefined,o.models?p=>ask(ix,r,o,undefined,undefined,p):undefined,!!o.board));
    if(!r.blocked&&!o.focused){
      const proof=branchProof(graph(ix),r.at,!!o.board);
      if(proof){
        const item=details('局部支路试改 · 电流复算');
        item.className='jp-branch';
        item.append(el('p',proof.summary,'jp-check'));
        if(o.models)item.append(ask(ix,r,o,undefined,proof));
        box.append(item);
      }
    }
    if(r.paths.length){
      const paths=details('沿线追到对端 · '+r.paths.length+' 条',o.expert||!!state.stack.length);
      paths.className='jp-paths';
      for(const p of r.paths){
        const item=el('div','','jp-lane');
        item.append(el('small',p.caption),el('div',p.proof,'jp-proof'));
        const bar=el('div','','jp-actions');
        const targets=new Map<string,Step>();
        for(const s of [...p.via,p.end])if(!equal(s,r.at))targets.set(JSON.stringify([s.id,s.pin,s.net]),s);
        for(const s of targets.values())bar.append(button(s.label,()=>visit(s)));
        if(o.mark)bar.append(button('图上标出',()=>o.mark!(r.at,p),'jp-mark'));
        item.append(bar);paths.append(item);
      }
      box.append(paths);
    }
    if(r.physics){
      const math=conditions(r,state,o.expert&&!active);
      if(math)box.append(math);
    }
    box.append(el('p',active?'先核实订货型号、供电和外部驱动。下方或折叠区的高阻估算只考虑无源支路。':r.check,'jp-check'));
    if(r.notes.length)box.append(el('small',r.notes.join(' ')));
    const part=ix.components.get(r.at.id)!;
    if(!active&&!r.blocked&&!part.symbolConflict&&part.footprint&&(part.model||part.value)&&
      (graph(ix).parts.get(part.id)?.length||0)>=5){
      const tools=details('手动指定器件模型');
      tools.append(addManual(ix,r,o));box.append(tools);
    }
    if(o.answer&&!r.blocked&&(!active||!active.device.conflict)&&!box.querySelector('.fm-stop'))o.answer(r.at,slot,pinExplanations(box));
    if(o.models&&!r.blocked&&!o.board&&(!active||!active.metric&&!active.warning))box.append(ask(ix,r,o));
  }
  render();
  return root;
}
