import {experiment} from './network-lessons';
import {chainAt,metric,signedGain,type Stage,type AnalogChain} from './stage-analysis';
import type {Card,Mode} from './reader';
import type {Step} from './circuit-lesson';

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const n=document.createElement(tag);
  if(text)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
export function roleLine(card:Card){
  const stage=card.lesson?.stage;
  const role=stage?.role||card.lesson?.title;
  if(card.needsCheck)return el('p',card.needsCheck,'jw-limit');
  if(role)return el('div',role,'jw-role');
  if(card.kind==='net'&&card.mainEndpoints?.length)
    return el('div',card.mainEndpoints.slice(0,3).join('　·　'),'jw-role');
  return document.createDocumentFragment();
}
function lab(stage:Stage){
  const box=el('div','','jw-bench');
  const {gain,gate,filter}=stage;
  const choices=el('div','','jw-choices'),out=el('output');
  out.setAttribute('aria-live','polite');
  const states:{title:string;run:()=>string}[]=[];
  if(stage.network){
    const demo=experiment(stage.network);
    box.append(el('strong',demo.prompt),choices,out,el('small',demo.note));
    states.push(...demo.states);
  }else if(gain||filter){
    const name=gain?.rf||filter!.ref;
    box.append(el('strong','只改变 '+name+'，会发生什么？'));
    for(const factor of [1,2,0.5])states.push({title:factor===1?'原值':factor===2?'加倍':'减半',run:()=>{
      const ohms=(gain?.feedback||filter!.ohms)*factor;
      const v=gain?{...gain,feedback:ohms}:undefined;
      const next={...stage,gain:v,filter:filter&&{...filter,ohms}};
      return name+' = '+Number(ohms.toPrecision(5))+' Ω。'+metric(next)+'。'+
        (v?'输入上升 10 mV，输出'+(signedGain(v)>0?'上升':'下降')+'约 '+Number((Math.abs(signedGain(v))*10).toPrecision(4))+' mV。':
          '阻值越大，短脉冲越容易被滤掉，采样也要等得更久。');
    }});
    box.append(choices,out,el('small',gain?'仅作小信号试算。固定参考电压，假设运放在线性区、信号源阻抗可忽略。':'仅作一阶近似，忽略信号源阻抗和采样输入负载。'));
  }else if(stage.compare){
    const c=stage.compare;
    box.append(el('strong',c.source+' 在 '+Number(c.threshold.toPrecision(4))+' V 附近变化，会怎样？'));
    for(const side of [-1,0,1])states.push({title:side<0?'低于等压点':side?'高于等压点':'接近等压点',run:()=>{
      if(!side)return c.sample+' 接近 '+c.ref+'。偏差、噪声和供电时序都可能改变结果，此时不能断言开关状态。';
      return c.sample+(side<0?' 低于 ':' 高于 ')+c.ref+'，'+c.control+(side<0?' 趋向低电平。栅极被充分拉低时，':' 趋向高电平。栅极接近源极电位时，')+
        c.switch+(side<0?' 才可能导通。':' 趋向关断。');
    }});
    box.append(choices,out,el('small','按标称分压和参考值估算。先确认 '+c.chip+' 供电正常、输入在允许范围内，实板切换点需测量。'));
  }else if(gate){
    box.append(el('strong',gate.drive+' 改变状态时'));
    const {pChannel,load}=gate;
    for(const high of [false,true])states.push({title:high?'栅极拉高':'栅极拉低',run:()=>{
      const on=high!==pChannel;
      return on?'相对源极'+(high?'升高':'降低')+'到足够的驱动电压，开关才可能充分导通，电流经过 '+load+'。':
        '当栅极回到源极电位，栅源电压约为零，增强型管趋向关断。';
    }});
    states.push({title:'驱动释放',run:()=>gate.gate+' 经偏置电阻回到 '+gate.source+'，栅源电压趋向零。检查上电瞬间和漏电流。'});
    box.append(choices,out,el('small','假设增强型管。高低电平相对源极判断，实际驱动余量需查手册。'));
  }
  function set(k:number){
    for(const [idx,item] of [...choices.children].entries())item.setAttribute('aria-pressed',String(idx===k));
    out.value=states[k].run();
  }
  states.forEach((x,i)=>{
    const b=el('button',x.title);b.type='button';b.onclick=()=>set(i);choices.append(b);
  });
  if(states.length)set(gate?2:stage.compare?1:0);
  return box;
}
export function stageWidget(stage:Stage,check:string,mode:Mode,trail:(items:Step[])=>HTMLElement){
  const box=el('div','','jw-lesson jw-stage');
  box.append(el('strong',stage.name));
  if(!stage.follower&&mode==='beginner')box.append(lab(stage));
  box.append(el('small','点位号或网名继续追线'));
  for(const row of stage.routes){
    box.append(el('b',row.name,'jw-route-name'),trail(row.steps));
  }
  const loss=el('p','','jw-outcome');
  loss.append(el('b','不装会怎样　'),stage.loss);
  box.append(loss);
  if(!stage.follower&&mode!=='beginner')box.append(lab(stage));
  const more=el('details','','jw-stage-check');
  more.append(el('summary','怎么验证'),el('p',check));
  more.open=mode==='engineer';
  box.append(more);
  return box;
}

export function chainWidget(chain:AnalogChain,mode:Mode){
  const box=el('div','','jw-chain');
  const options=el('div','','jw-choices');
  const result=el('output');
  result.setAttribute('aria-live','polite');
  const magnitude=(x:number)=>Number((x*10).toPrecision(4))+' mV';
  const choices=[0,100,1000,10000];
  function update(hz:number){
    for(const [i,b] of [...options.children].entries())b.setAttribute('aria-pressed',String(choices[i]===hz));
    const a=chainAt(chain,hz);
    if(!a){result.textContent='数值超出范围，请复核阻容值。';return;}
    const arrow=hz===0&&chain.gain?.inverting?'−':'';
    result.textContent='输入 10 mV  →  '+chain.output+' '+arrow+magnitude(a.amp)+'  →  '+chain.target+' '+arrow+magnitude(a.combined)+
      (hz?'。末级保留约 '+Number((100*a.ratio).toPrecision(3))+'% 的幅度。':'。这是电压变化量，正负号表示变化方向。');
  }
  for(const hz of choices){
    const b=el('button',hz>=1000?hz/1000+' kHz':hz?hz+' Hz':'直流变化');
    b.type='button';b.onclick=()=>update(hz);options.append(b);
  }
  box.append(el('strong','同样是 10 mV，采样脚还能看到多少？'),options,result,
    el('small','交流只比较正弦幅度。假设参考固定、运放在线性区且带宽充足，忽略源阻抗与采样负载。'));
  if(mode!=='beginner'){
    const g=chain.gain;
    const z=g?.cap?'Zf = Rf/(1+jωRfCf)':'Zf = Rf';
    const formula=g?z+'，H₁ = '+(g.inverting?'−Zf/Rin':'1 + Zf/Rg'):'H₁ = 1';
    box.append(el('small',formula+'，H₂ = 1/(1+jωRC)，总幅度比为 |H₁H₂|。还需核对建立时间和运放驱动容性负载的能力。'));
  }
  update(0);
  return box;
}
