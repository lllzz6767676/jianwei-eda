import type {CircuitIndex} from './circuit';
import type {Mode,Jump} from './reader';
import type {SavedAssembly} from './assembly';
import {connections,kind} from './explanations';
import {fromPad,type Joint,type TargetPin} from '../pcb/src/pair';
import {toMM} from '../pcb/src/model';
import {drawing,rehearse,tracePad,variant,type Change} from './rehearsal';
import {reportHtml} from './rehearsal-report';
import {padView} from './pad-view';
import {boardGuide} from './board-guide';

type Options={title:string;page:string;key?:string;mode:Mode;joint?:Joint;choices?:SavedAssembly[];
  error?:string;details?:boolean;jump?:(v:Jump)=>void;reload?:()=>void;locate?:(key:string)=>void};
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
  dialog.setAttribute('aria-label','图板复核与单变量预演');
  document.body.append(dialog);
  const original=opts.joint,live=original?.origin==='live';
  const title=original?.title||opts.title;
  const data=drawing(ix),guide=boardGuide(ix);
  const modeText=(v:ReturnType<typeof rehearse>['current'])=>engineer?v.engineer:v.beginner;
  const net=opts.key?.startsWith('net:')?ix.nets.get(opts.key.slice(4)):undefined;
  if(live)dialog.dataset.live='true';
  let target:TargetPin|undefined,change:Change|undefined,engineer=opts.mode==='engineer';
  let switched=false,whole=false,proof=!!opts.details,focus='';
  const history:{target?:TargetPin;change?:Change;focus:string;scroll:number}[]=[];
  const sorted=[...ix.components.values()].sort((a,b)=>a.ref.localeCompare(b.ref,'zh',{numeric:true}));
  const targets=(id:string)=>{
    const c=ix.components.get(id);
    return c&&!c.excluded?connections(ix,c).map(p=>({id,pin:p.endpoint.pin,label:c.ref+'.'+p.endpoint.pin+' · '+p.net.name})):[];
  };
  const initial=opts.key?.startsWith('component:')?opts.key.slice(10):'';
  focus=initial;
  if(initial)target=targets(initial)[0];
  const notice=el('div','','jw-issue');
  notice.setAttribute('role','alert');
  function warn(msg:string){
    notice.textContent=msg;notice.hidden=!msg;
    if(msg)notice.scrollIntoView({block:'nearest'});
  }
  function follow(id:string,pin?:string){
    history.push({target,change,focus,scroll:dialog.scrollTop});
    focus=id;target=pin?{id,pin}:targets(id)[0];change=undefined;whole=false;proof=true;
    render(true);
  }
  function reset(){change=undefined;switched=false;proof=false;history.length=0;render(true);}
  function render(top=false){
    const scroll=top?0:dialog.scrollTop;
    const j=switched&&original?{...original,target:{...original.target,project:'different-board'}}:original;
    const stamp=j?new Date(j.time).toLocaleString('zh-CN'):'原理图副本';
    const side=switched?'模拟异板冲突':live?'宿主读取 · 两分钟有效':j?'离线图板快照':'仅原理图';
    const header=el('div','','jw-trial-top');
    const back=btn('返回',()=>{
      const last=history.pop();if(!last)return;
      ({target,change,focus}=last);render();dialog.scrollTop=last.scroll;
    },'back');back.disabled=!history.length;
    const mode=btn(engineer?'切到入门':'切到工程师',()=>{engineer=!engineer;render();},'mode');
    header.append(row(back,mode,btn('恢复原图',reset,'reset'),btn('关闭',()=>dialog.close(),'close')));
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
      main.append(el('h2',net.name+' · 先选一个端点'));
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
    const columns=el('div','','jw-columns'),left=el('div'),right=el('div');
    columns.append(left,right);main.append(columns);
    function simulate(v:Change){
      try{variant(ix,t,v);change=v;render(true);}
      catch(e){warn((e as Error).message);}
    }
    const form=el('section','','jw-paper');
    form.append(el('h3','试改动'),el('small','每次只变一项，从原图重新算。实际装配选择不变。'));
    const destination=select('目标网络','net',[['','选择目标网络'],...[...ix.nets.values()]
      .filter(n=>n.endpoints.length&&!n.endpoints.some(e=>e.componentId===t.id&&e.pin===t.pin))
      .sort((a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true})).map(n=>[n.id,n.name+(n.scope?' / '+n.scope:'')] as [string,string])],
      change?.type==='move'?change.net:'');
    form.append(row(destination,btn('只改这只脚',()=>simulate({type:'move',net:destination.value}),'move')));
    if(kind(c)==='resistor'&&!c.resistorSections){
      const input=el('input');input.id='trial-ohms';input.placeholder='例如 22k 或 470Ω';input.setAttribute('aria-label','新阻值');
      input.value=change?.type==='value'?change.ohms:'';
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
    left.append(form);
    const facts=targets(t.id).map(v=>v.label);
    const path=section('看依据 · '+r.evidence.slice(0,2).join(' → '),[...facts,r.current.term],proof||!!change);
    path.id='trial-proof';path.ontoggle=()=>{if(path.isConnected)proof=path.open;};
    const peers=row();
    for(const q of r.peers.slice(0,12))peers.append(btn(q.ref+'.'+q.pin+' · '+q.net,()=>follow(q.id,q.pin)));
    path.append(el('strong','原网对端 · 点开看这颗的作用'),peers);
    if(r.peers.length>12){
      const rest=section('其他 '+(r.peers.length-12)+' 个端点'),group=row();
      for(const q of r.peers.slice(12))group.append(btn(q.ref+'.'+q.pin+' · '+q.net,()=>follow(q.id,q.pin)));
      rest.append(group);path.append(rest);
    }
    if(r.changedPeers.length){
      const peerGroup=row();
      for(const q of ix.nets.get((change as {net:string}).net)!.endpoints.slice(0,12))
        peerGroup.append(btn(ix.components.get(q.componentId)!.ref+'.'+q.pin,()=>follow(q.componentId,q.pin)));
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
    const exportBox=section('导出离线复核报告',['包含工程名、版本、页名、位号、脚号、网络、局部接线和焊盘位置。请确认可以分享这些信息。不会导出整个工程、密钥、个人路径或配置。']);
    exportBox.id='trial-export';
    const save=btn('确认并保存 HTML',()=>{
      if(live&&j&&Date.now()-j.time>120000){render();return;}
      const html=reportHtml({title,page:c.sheetId||opts.page,release:'见微 2.11.0'+code,time:stamp,side,anchor:c.ref+'.'+t.pin,position,evidence:facts,status,result:r});
      const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'})),a=el('a','下载报告');
      a.href=url;a.download='jianwei-review.html';exportBox.append(a);a.click();
      setTimeout(()=>{URL.revokeObjectURL(url);a.remove();},30000);
    },'save');
    save.disabled=!!(j&&r.stop)||switched||!!(live&&j&&Date.now()-j.time>120000);
    exportBox.append(save);right.append(exportBox);
    if(original&&!live)right.append(btn(switched?'恢复配对':'模拟同名工程换板',()=>{switched=!switched;render(true);},'conflict'));
    main.append(routes);
    dialog.scrollTop=scroll;
  }
  const timer=live?setTimeout(()=>{change=undefined;history.length=0;render(true);warn('快照已失效，已撤回预演，请重读图板。');},
    Math.max(1,original!.time+120001-Date.now())):undefined;
  dialog.onclose=()=>{clearTimeout(timer);dialog.remove();};
  dialog.showModal();render();
}
