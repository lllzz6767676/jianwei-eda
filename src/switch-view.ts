import {el,button,fold} from './proof-widget';
import type {Port} from './functional-map';
import {statesFor,external,routeLabel,reached,type SwitchMap} from './switch-path';
import type {CrossPacket} from './transfer-ai';
import {switchPacket} from './switch-ai';

export function switchView(m:SwitchMap,jump:(p:Port)=>HTMLButtonElement,review?: (p:CrossPacket)=>HTMLElement){
 const panel=el('section','','fm-switch'),bar=el('div','','sw-controls');
 panel.append(el('strong','试一组控制电平'),el('small','顺序固定为 1IN、2IN。0 为低，1 为高。'),bar);
 for(const [i,p] of m.controls.entries()){
  const row=el('div','','sw-wire');
  row.append(el('b',(i+1)+'IN'),jump(p),el('span',p.signal),...external(m,p).slice(0,4).map(t=>jump(t)));
  bar.append(row);
 }
 const choices=el('div','','sw-keys'),show=el('div','','sw-result');
 show.setAttribute('aria-live','polite');
 panel.append(choices,show);
 const choose=(bits?:string)=>{
  for(const t of choices.children)t.setAttribute('aria-pressed',String(t.textContent===(bits||'未知')));
  show.replaceChildren();
  const row=m.rows.find(r=>r.bits===bits);
  if(!row){
   show.append(el('small','当前电平未知。选择组合只做推演，不会控制实板。'));
   for(const r of m.rows){
    const line=el('div','','sw-line');
    line.append(el('b',r.bits),el('span',r.excluded||r.links.map(([,b])=>routeLabel(m,b)).join(' ＋ ')||'两路片内高阻'));
    show.append(line);
   }
   return;
  }
  if(row.excluded){show.append(el('p','组合受限 · '+row.excluded,'fm-stop'));return;}
  show.append(el('b','假设 '+bits+'　'+(row.links.length?'同时接通两路':'两路片内高阻')));
  for(const p of m.commons){
   const dest=row.links.find(([a])=>a===p)?.[1];
   if(dest){
    const wire=el('div','','sw-wire');
    wire.append(...external(m,p).slice(0,3).map(jump),jump(p),el('b','↔'),jump(dest),...external(m,dest).slice(0,3).map(jump));
    show.append(wire,el('small',p.signal+' ↔ '+dest.signal));
   }
   const extra=reached(m,row,p).filter(t=>m.data.includes(t)&&t!==p&&t!==dest);
   if(extra.length)show.append(el('p',p.tag+' 另可到 '+extra.map(t=>t.tag).join('、')+'，请复核并线。','fm-stop'));
  }
  if(!row.links.length)show.append(el('small','外部并线或其他支路仍可能连通。'));
 };
 for(const r of m.rows){
  const b=button(r.bits,()=>choose(r.bits));
  if(r.excluded){b.title=r.excluded;b.disabled=true;}
  choices.append(b);
 }
 choices.append(button('未知',()=>choose()));choose();
 for(const warn of m.warnings)panel.append(el('p',warn,'fm-stop'));
 const reverse=fold('反查两条线能否同时接通');
 const result=el('div','','sw-back');result.setAttribute('aria-live','polite');
 const picks=m.commons.map((p,i)=>{
  const dests=m.rows.flatMap(t=>t.links[i]?[t.links[i][1]]:[]);
  const select=el('select'),label=el('label',routeLabel(m,p)+' ↔ ');
  select.add(new Option('不限目标',''));
  for(const dest of dests)select.add(new Option(routeLabel(m,dest)+' · '+dest.tag,dest.pin));
  label.append(select);reverse.append(label);
  return {p,dests,select};
 });
 const update=()=>{
  const goals=picks.flatMap(({select,dests,p}):[Port,Port][]=>{
   const t=dests.find(t=>t.pin===select.value);return t?[[p,t]]:[];
  });
  const resultBits=statesFor(m,goals);
  result.replaceChildren();
  if(!goals.length){result.append(el('small','选一条查所需电平，选两条检查是否冲突。'));return;}
  if(!resultBits.length){
   result.append(el('p','没有共同组合。','fm-stop'));
   for(const pair of goals)result.append(el('small',pair[1].tag+' 单独可选　'+(statesFor(m,[pair]).join('、')||'无')));
  }else result.append(el('span','可达组合　'),...resultBits.map(bits=>button(bits,()=>choose(bits))));
 };
 for(const {select} of picks)select.onchange=update;
 reverse.append(result);update();panel.append(reverse);
 if(review){
  const intent=fold('按用途找端口 · AI 可选'),entry=el('input'),out=el('div');
  entry.placeholder='描述用途或要找的接口';entry.maxLength=96;entry.setAttribute('aria-label','希望找到的端口用途');
  entry.oninput=()=>out.replaceChildren();
  intent.append(el('small','只填公开的用途。将在发送前展示用途、局部接线和手册条件。'),entry,
    button('生成预览',()=>{
     const q=switchPacket(m,entry.value);
     if(q){
      const ui=review(q);out.replaceChildren(ui);ui.setAttribute('open','');
     }else out.replaceChildren(el('small','请填写简短用途。存在并线、接线限制、缺少外端或敏感文本时只支持本地反查。'));
    }),out);
  panel.append(intent);
 }
 panel.append(el('small','只沿同网和片内触点推演。未模拟外部器件、时序、方向或信号质量。'));
 return panel;
}
