import type {CircuitIndex} from './circuit';
import type {Mode,Jump} from './reader';
import type {SavedAssembly} from './assembly';
import {connections,kind} from './explanations';
import {fromPad,type Joint,type TargetPin} from '../pcb/src/pair';
import {toMM} from '../pcb/src/model';
import {drawing,rehearse,tracePad,variant,type Change} from './rehearsal';
import {reportHtml} from './rehearsal-report';
import {version} from '../extension.json';
import {movePacket,reviewMoveReply,type ReviewModels} from './rewire-ai';
import {netLabel} from './rewire-graph';
import {padView} from './pad-view';
import {dcPanel} from './dc-panel';
import {BoardPlan} from './board-plan';
import {boardGuide} from './board-guide';

type Options={title:string;page:string;key?:string;point?:import('./pin-reading').Point;mode:Mode;joint?:Joint;choices?:SavedAssembly[];reviewModels?:ReviewModels;
  error?:string;details?:boolean;locationOnly?:boolean;jump?:(v:Jump)=>void;reload?:()=>void;locate?:(key:string)=>void};
function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const n=document.createElement(tag);
  if(text)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function btn(text:string,act:()=>void,id=''){
  const b=el('button',text);b.type='button';b.onclick=act;
  if(id)b.id='trial-'+id;
  return b;
}
function row(...items:HTMLElement[]){
  const n=el('div','','jw-actions');n.append(...items);return n;
}
function section(title:string,items:string[]=[],open=false){
  const d=el('details');d.open=open;d.append(el('summary',title));
  for(const v of items)if(v)d.append(el('p',v));
  return d;
}
export function reviewActions(open:(details:boolean)=>void){
  return row(btn('看依据',()=>open(true)),btn('试改动',()=>open(false)));
}
function select(label:string,id:string,values:[string,string][],initial?:string){
  const n=el('select');n.id='trial-'+id;n.setAttribute('aria-label',label);
  for(const [id,name] of values)n.add(new Option(name,id));
  if(initial!==undefined)n.value=initial;
  return n;
}
export function openReview(ix:CircuitIndex,opts:Options){
  document.querySelector<HTMLDialogElement>('dialog.jw-trial')?.close();
  const dialog=el('dialog','','jw-trial');
  dialog.setAttribute('aria-label',opts.locationOnly?'图板复核':'图板复核与单变量预演');
  document.body.append(dialog);
  const original=opts.joint,live=original?.origin==='live';
  const title=original?.title||opts.title;
  const data=drawing(ix),guide=boardGuide(ix);
  const modeText=(v:ReturnType<typeof rehearse>['current'])=>engineer?v.engineer:v.beginner;
  const net=opts.key?.startsWith('net:')?ix.nets.get(opts.key.slice(4)):undefined;
  if(live)dialog.dataset.live='true';
  let target:TargetPin|undefined,change:Change|undefined,engineer=opts.mode==='engineer';
  let draft:Exclude<Change,{type:'omit'}>|undefined;
  let switched=false,whole=false,proof=!!opts.details,focus='';
  let pending:AbortController|undefined;
  const history:{target?:TargetPin;change?:Change;focus:string;scroll:number}[]=[];
  const sorted=[...ix.components.values()].sort((a,b)=>a.ref.localeCompare(b.ref,'zh',{numeric:true}));
  const targets=(id:string)=>{
    const c=ix.components.get(id);
    return c&&!c.excluded?connections(ix,c).map(p=>({id,pin:p.endpoint.pin,label:c.ref+'.'+p.endpoint.pin+' · '+netLabel(ix,p.net)})):[];
  };
  const initial=opts.point?.id??(opts.key?.startsWith('component:')?opts.key.slice(10):'');
  focus=initial;
  if(initial)target=opts.point?targets(initial).find(v=>v.pin===opts.point!.pin):targets(initial)[0];
  const notice=el('div','','jw-issue');
  notice.setAttribute('role','alert');
  function warn(msg:string){
    notice.textContent=msg;notice.hidden=!msg;
    if(msg)notice.scrollIntoView({block:'nearest'});
  }
  function follow(id:string,pin?:string){
    history.push({target,change,focus,scroll:dialog.scrollTop});
    focus=id;target=pin?{id,pin}:targets(id)[0];change=undefined;draft=undefined;whole=false;proof=true;
    render(true);
  }
  function reset(){change=undefined;draft=undefined;switched=false;proof=false;history.length=0;render(true);}
  // Timer delivery can lag wall time after a background tab or system sleep.
  // Check the deadline again at every send, completion, jump and export.
  const stale=()=>!!(live&&original&&(!Number.isFinite(original.time)||Date.now()-original.time>120000||original.time>Date.now()+3000));
  function withdrawIfStale(){
    if(!stale())return false;
    change=undefined;draft=undefined;history.length=0;
    render(true);warn('快照已失效，已撤回预演，请重读图板。');
    return true;
  }
  function render(top=false){
    pending?.abort();pending=undefined;
    const scroll=top?0:dialog.scrollTop;
    const j=switched&&original?{...original,target:{...original.target,project:'different-board'}}:original;
    const stamp=j?new Date(j.time).toLocaleString('zh-CN'):'原理图副本';
    const side=switched?'模拟异板冲突':live?'宿主读取 · 两分钟有效':j?'离线图板快照':'仅原理图';
    const header=el('div','','jw-trial-top');
    const back=btn('返回',()=>{
      const last=history.pop();if(!last)return;
      ({target,change,focus}=last);draft=undefined;render();dialog.scrollTop=last.scroll;
    },'back');back.disabled=!history.length;
    const mode=btn(engineer?'切到入门':'切到工程师',()=>{engineer=!engineer;render();},'mode');
    header.append(row(back,mode,btn('恢复原图',reset,'reset'),btn('关闭',()=>dialog.close(),'close')));
    if(opts.locationOnly){
      header.querySelector('[data-action="reset"]')?.remove();
      header.querySelectorAll('button').forEach(b=>{if(b.textContent==='恢复原图')b.remove();});
      header.prepend(el('strong','图板复核'));
    }
    const main=el('div','','jw-trial-body');
    const code=j?' · '+j.revision.slice(0,16):'';
    main.append(el('div',title+' / '+opts.page+code,'jw-context'),el('small',side+' · '+stamp+' · 只读复核'));
    if(opts.reload)main.append(btn('重读图板',()=>{dialog.close();opts.reload!();},'reload'));
    if(opts.error)main.append(el('p',opts.error,'jw-issue'));
    if(switched)main.append(el('p','演示中仅替换目标板的工程标识。已暂停自动定位和装配建议。','jw-issue'));
    const parts=select('选择器件','part',[['','选择器件'],...sorted.map(c=>[c.id,c.ref+' '+(c.value||c.model||'')+(c.excluded?' · 未装配':'')] as [string,string])],focus);
    parts.onchange=()=>follow(parts.value);
    const strip=row(parts);
    if(focus){
      const pins=select('选择脚号','pin',targets(focus).map(p=>[p.pin,p.label]),target?.pin);
      pins.onchange=()=>follow(focus,pins.value);strip.append(pins);
    }
    if(!target&&net){
      main.append(el('h2',netLabel(ix,net)+' · 先选一个端点'));
      const ends=row();
      for(const e of net.endpoints)ends.append(btn((ix.components.get(e.componentId)?.ref||'?')+'.'+e.pin,()=>follow(e.componentId,e.pin)));
      main.append(ends);
    }
    const routes=section('从整板看起',[],!target&&!net);
    for(const g of guide){
      const first=g.routes[0];if(!first)continue;
      const detail=section(g.title+' · '+first.title,[first.summary]);
      for(const route of g.routes){
        const group=row();
        for(const step of route.steps){
          const b=btn(step.label,()=>{
            if(step.key.startsWith('component:'))follow(step.key.slice(10));
            else if(opts.locate){dialog.close();opts.locate(step.key);}
            else warn(route.summary);
          });group.append(b);
        }
        detail.append(el('strong',route.title),group);
      }
      routes.append(detail);
    }
    if(history.length&&focus){
      const sheet=ix.components.get(focus)?.sheetId;
      if(sheet&&sheet!==opts.page)main.append(el('small','当前器件图页 '+sheet));
    }
    main.append(strip,notice);
    dialog.replaceChildren(header,main);warn('');
    if(opts.locationOnly)routes.hidden=true;
    if(!target){
      main.append(el('p',focus?'没有可唯一确认的在装端点。请查不装配标记或选其他元件。':'先看已确认的供电、模块和信号，再选一颗元件。'),routes);
      dialog.scrollTop=scroll;return;
    }
    const t=target,c=ix.components.get(t.id)!;
    let r:ReturnType<typeof rehearse>;
    try{r=rehearse(ix,t,change,j,opts.choices);}
    catch(e){warn((e as Error).message);main.append(routes);return;}
    const link=tracePad(ix,t,j),a=link.pad,p=link.part;
    const segment='tracks' in link?link:undefined;
    const route=segment?.route;
    const position=a&&p?p.ref+'.'+a.num+' · '+p.footprint+' · '+(p.layer===1?'顶层':p.layer===2?'底层':'层 '+p.layer)+
      ' · X '+toMM(a.x).toFixed(2)+' / Y '+toMM(a.y).toFixed(2)+' mm':'未确认板上位置';
    const status=link.reason||(route?'同网 '+segment!.tracks.length+' 段，追到 '+route.to+' 的连续线段 '+route.segments.size+' 段，约 '+toMM(route.length).toFixed(2)+' mm。':
      segment?.tracks.length?'同网有 '+segment.tracks.length+' 段走线，未证明从此脚到对端连续。':'没有可见走线，仅能确认逻辑连接。');
    const heading=el('div','',change?'jw-highlight changed':'jw-highlight');
    heading.append(el('small',change?'内存预演 · '+r.verdict:'原图 · '+r.current.role+' · '+r.verdict),el('h2',r.message),el('p',change?r.broken:r.stop&&j?'暂停推断，先核对两侧的对象和接线。':modeText(r.current)));
    if(r.warning&&(change||r.stop||r.current.warning||r.array||r.saved.length))heading.append(el('p',r.warning,'jw-issue'));
    main.append(heading);
    if(r.move){
      const box=el('section','','jw-impact');
      box.id='trial-impact';
      box.setAttribute('aria-label','改线影响');
      box.append(el('h3','改线影响 · 仅预演原理图'),el('small',r.board));
      for(const msg of r.move.alerts)box.append(el('p',msg,'jw-issue'));
      const grid=el('div','','jw-impact-grid');
      for(const s of r.move.sides){
        const tile=el('article','','jw-impact-net');
        const title=el('h3');
        title.append(el('span',s.role),document.createTextNode(s.label));
        tile.append(title,el('small','网表端点 '+s.before+' → '+s.after));
        for(const f of s.findings)tile.append(el('p',f.text,f.priority==='risk'?'jw-issue':f.priority==='condition'?'jw-assume':''));
        const trace=section('接线路径与对端',[
          s.endpoints.length?'其余网表端点 '+s.endpoints.slice(0,12).join('、')+(s.endpoints.length>12?' 等 '+s.endpoints.length+' 个':''):'',
          ...s.evidence,...s.limits],engineer);
        if(s.evidence.length||s.limits.length||s.endpoints.length)tile.append(trace);
        grid.append(tile);
      }
      box.append(grid);
      if(r.move.limited)box.append(el('p','部分路径无法确认，请展开接线依据，逐项核对。','jw-issue'));
      box.append(section('还要核对什么',r.move.checks,engineer));
      if(!j||!r.stop){
        const move=r.move;
        const packet=movePacket(ix,t,move,engineer);
        const ai=section('AI 复核改线 · 可选');
        ai.id='trial-ai';
        const models=opts.reviewModels?.()??[];
        const intro=models.length?'使用 '+models.map(m=>m.label).join('、')+'。'+
          (models.some(m=>!m.local)?'将向已选服务发送下方局部接线，可能计费。':'使用已选本机模型。'):
          '当前可离线查看证据。要调用模型，请先从点读面板的分析设置连接并开始，再进行预演。';
        ai.append(el('p',intro),section('查看将使用的接线和问题',packet.preview.split('\n')));
        if(models.length){
          const result=el('div'),status=el('small');
          status.setAttribute('role','status');
          const cancel=btn('停止等待',()=>pending?.abort(),'ai-stop');
          cancel.hidden=true;
          const send=btn('确认发送并复核',async()=>{
            if(pending||!ai.isConnected||!dialog.open)return;
            if(withdrawIfStale())return;
            const ctrl=pending=new AbortController();
            const active=()=>pending===ctrl&&ai.isConnected&&dialog.open&&!withdrawIfStale();
            send.disabled=true;cancel.hidden=false;result.replaceChildren();
            const stopped=new Promise<never>((_,reject)=>ctrl.signal.addEventListener('abort',()=>reject(Error('停止等待')),{once:true}));
            let count=0;
            for(const model of models){
              if(!active()||ctrl.signal.aborted)break;
              status.textContent='正在复核 '+model.label;
              const timer=setTimeout(()=>ctrl.abort(),120000);
              try{
                const reply=await Promise.race([model.ask(packet.context,packet.question,ctrl.signal),stopped]);
                if(!active()||ctrl.signal.aborted)break;
                const v=reviewMoveReply(packet,move,reply);
                const card=section(model.label+' · '+(v.issues.length?'需复查':'辅助意见'),[
                  ...v.issues,v.answer,'引用 '+reply.citations.filter(n=>packet.context.nets.some(m=>m.id===n)).join('、')
                ],!v.issues.length);
                result.append(card);count++;
              }catch{
                if(active())result.append(el('p',model.label+' 未能完成复核，保留本地结果。','jw-issue'));
              }finally{clearTimeout(timer);}
            }
            if(!active())return;
            status.textContent=ctrl.signal.aborted?'已停止等待，发出的请求仍可能计费。':
              '已收到 '+count+'/'+models.length+' 份答复。请对照本地证据，模型原文不写入报告。';
            pending=undefined;send.disabled=false;cancel.hidden=true;
            send.textContent='重新发送并复核';
          },'ai-run');
          ai.append(row(send,cancel),status,result);
        }
        box.append(ai);
      }
      main.append(box);
    }
    const dc=opts.locationOnly||draft||switched||j&&r.stop?undefined:dcPanel(ix,change?variant(ix,t,change):undefined,t.id,
      ix.netsFor(t.id).find(n=>n.endpoints.some(e=>e.componentId===t.id&&e.pin===t.pin))!.id,
      new Set(opts.choices?.length?new BoardPlan(ix,opts.choices).selected().flatMap(f=>f.members):[]),withdrawIfStale);
    if(dc)main.append(dc.box);
    const columns=el('div','','jw-columns'),left=el('div'),right=el('div');
    columns.append(left,right);main.append(columns);
    function simulate(v:Change){
      try{variant(ix,t,v);draft=undefined;change=v;render(true);}
      catch(e){warn((e as Error).message);}
    }
    // An edit invalidates the old preview before the user submits the new
    // value. Render once to cancel queued requests, preserving typed input.
    function edit(v:NonNullable<typeof draft>,control:HTMLInputElement|HTMLSelectElement){
      dc?.invalidate();
      if(dc)dc.box.remove();
      draft=v;
      if(!change){save.disabled=true;return;}
      const caret=control instanceof HTMLInputElement?control.selectionStart:null;
      change=undefined;render();
      const fresh=dialog.querySelector<HTMLInputElement|HTMLSelectElement>('#'+control.id);
      fresh?.focus();
      if(caret!==null&&fresh instanceof HTMLInputElement)fresh.setSelectionRange(caret,caret);
    }
    const form=el('section','','jw-paper');
    form.append(el('h3','试改动'),el('small','每次只变一项，从原图重新算。实际装配选择不变。'));
    if(draft)form.append(el('p','输入已更改，请重新预演后再复核或导出。','jw-issue'));
    const selected=draft??change;
    const destination=select('目标网络','net',[['','选择目标网络'],...[...ix.nets.values()]
      .filter(n=>n.endpoints.length&&!n.endpoints.some(e=>e.componentId===t.id&&e.pin===t.pin))
      .sort((a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true})).map(n=>{
        const name=netLabel(ix,n),e=n.endpoints[0];
        const example=name!==n.name&&e?' · '+(ix.components.get(e.componentId)?.ref||'?')+'.'+e.pin:'';
        return [n.id,name+example] as [string,string];
      })],
      selected?.type==='move'?selected.net:'');
    destination.onchange=()=>edit({type:'move',net:destination.value},destination);
    form.append(row(destination,btn('只改这只脚',()=>simulate({type:'move',net:destination.value}),'move')));
    if(kind(c)==='resistor'&&!c.resistorSections){
      const input=el('input');input.id='trial-ohms';input.placeholder='例如 22k 或 470Ω';input.setAttribute('aria-label','新阻值');
      input.value=selected?.type==='value'?selected.ohms:'';
      input.oninput=()=>edit({type:'value',ohms:input.value},input);
      form.append(row(input,btn('改阻值',()=>simulate({type:'value',ohms:input.value}),'value')));
    }
    form.append(btn('预演不装 '+c.ref,()=>simulate({type:'omit'}),'omit'));
    if(r.saved.length)form.append(el('p','已记录的选择 '+r.saved.join('、')+' 保持原样。'));
    if(change){
      const after=el('section','','jw-paper');
      after.append(el('h3',r.after?'改后 · '+r.after.role:'改后 · 整颗退出'),el('p',r.after?modeText(r.after):r.current.loss));
      if(r.after?.term)after.append(el('p',r.after.term));
      after.append(section('改前 · '+r.current.role,[modeText(r.current),r.current.term],true));
      left.append(after);
    }
    if(!opts.locationOnly)left.append(form);
    const facts=targets(t.id).map(v=>v.label);
    const path=section('看依据 · '+r.evidence.slice(0,2).join(' → '),[...facts,r.current.term],proof||!!change);
    path.id='trial-proof';path.ontoggle=()=>{if(path.isConnected)proof=path.open;};
    const peers=row();
    const peerButton=(id:string,pin:string,text:string)=>{
      const peer=ix.components.get(id),excluded=peer?.excluded;
      const item=btn(text+(excluded==='dnp'?' · 不装':excluded?' · 装配待确认':''),()=>follow(id,pin));
      item.disabled=!peer||!!excluded;return item;
    };
    for(const q of r.peers.slice(0,12))peers.append(peerButton(q.id,q.pin,q.ref+'.'+q.pin+' · '+q.net));
    path.append(el('strong','原网对端 · 点开看这颗的作用'),peers);
    if(r.peers.length>12){
      const rest=section('其他 '+(r.peers.length-12)+' 个端点'),group=row();
      for(const q of r.peers.slice(12))group.append(peerButton(q.id,q.pin,q.ref+'.'+q.pin+' · '+q.net));
      rest.append(group);path.append(rest);
    }
    if(r.changedPeers.length){
      const peerGroup=row();
      for(const q of ix.nets.get((change as {net:string}).net)!.endpoints.slice(0,12))
        peerGroup.append(peerButton(q.componentId,q.pin,(ix.components.get(q.componentId)?.ref||'?')+'.'+q.pin));
      path.append(el('strong','新网已有端点'),peerGroup);
    }
    if(opts.locate)path.append(btn('回图查看 '+c.ref,()=>{dialog.close();opts.locate!('component:'+t.id);},'locate'));
    left.append(path);
    const pcb=el('section','','jw-paper');
    pcb.append(el('h3','PCB 现状 · '+(a?p!.ref+'.'+a.num:'暂停定位')),el('p',position));
    if(a&&j){
      const lookup=(id:string)=>{
        const found=fromPad(data,j,id);
        if('target' in found)follow(found.target.id,found.target.pin);
        else warn([found.reason,...found.candidates].join(' '));
      };
      pcb.append(padView(j.board,a,route?.segments||new Set(),whole,lookup),el('small','白圈为当前脚，橙色为同网，青色为已追到的路径。点焊盘反查。圆弧用弦示意，未检查铺铜。'));
      const tools=row(btn(whole?'看局部':'看整板',()=>{whole=!whole;render();},'scale'),btn('反查 '+p!.ref+'.'+a.num,()=>lookup(a.id),'reverse'));
      if(live&&opts.jump)tools.append(btn('到 PCB 选中焊盘',()=>{
        if(withdrawIfStale())return;
        dialog.close();opts.jump!({target:t,source:j.source,time:j.time,revision:j.revision});
      },'jump'));
      pcb.append(tools);
    }else if(link.candidates.length)pcb.append(section('待核对的候选',link.candidates));
    pcb.append(el('p',status),el('p',r.board));
    right.append(pcb);
    if(r.calls.length||change||r.array){
      const risk=section('哪些判断需要重做',[...r.calls,...r.shared,...r.protectedChannels,
        ...r.paths.map(v=>v.before+' → '+(v.after||'未验证替代通路')),
        r.limited?'路径搜索达到上限，继续手动查替代路径。':''],true);
      risk.id='trial-risk';right.append(risk);
      right.append(section('直接接线或条件未改变',r.control.length?r.control:['未找到独立对照项。'],true));
    }
    right.append(section('使用条件与待实测',[r.after?.check||r.current.check,'接线来自网表。计算依赖列明的假设，实物电平、波形与装配仍需核对。模型无装配审批权。'],engineer));
    const exportBox=section('导出离线复核报告',['包含工程名、版本、页名、位号、脚号、网络、局部接线和焊盘位置。完整的直流求解还包含边界条件及数值。请确认可以分享这些信息。不会导出整个工程、密钥、个人路径或配置。']);
    exportBox.id='trial-export';
    const save=btn('确认并保存 HTML',()=>{
      if(draft||!save.isConnected||!dialog.open)return;
      if(withdrawIfStale())return;
      const html=reportHtml({title,page:c.sheetId||opts.page,release:'见微 '+version+code,time:stamp,side,anchor:c.ref+'.'+t.pin,position,evidence:facts,status,result:r,dc:dc?.report()});
      const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'})),a=el('a','下载报告');
      a.href=url;a.download='jianwei-review.html';exportBox.append(a);a.click();
      setTimeout(()=>{URL.revokeObjectURL(url);a.remove();},30000);
    },'save');
    save.disabled=!!draft||!!(j&&r.stop)||switched||stale();
    exportBox.append(save);right.append(exportBox);
    if(original&&!live)right.append(btn(switched?'恢复配对':'模拟同名工程换板',()=>{switched=!switched;render(true);},'conflict'));
    if(!opts.locationOnly)main.append(routes);
    dialog.scrollTop=scroll;
  }
  const timer=live?setTimeout(withdrawIfStale,
    Math.max(1,original!.time+120001-Date.now())):undefined;
  dialog.onclose=()=>{pending?.abort();clearTimeout(timer);dialog.remove();};
  dialog.showModal();render();
}
