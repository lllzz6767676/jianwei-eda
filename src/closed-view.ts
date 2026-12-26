import {nominal,simulateControl,type Control,type Topology} from './closed-loop';
import type {powerStage} from './lab-net';
import {discover,experiment,defaultTrial,gateStep,portLabels,sensePath} from './transfer-network';
import {unmatchedPath} from './lab-contacts';
import {transferPacket,directionPacket,type CrossPacket} from './transfer-ai';
import type {Point} from './pin-reading';
import {pinTag,type Wiring} from './rewire-graph';
import type {Sample} from './buck';
import {fmt} from './active-reading';

function make<K extends keyof HTMLElementTagNameMap>(k:K,text='',cls=''){
 const x=document.createElement(k);x.textContent=text;if(cls)x.className=cls;return x;
}
function action(label:string,f:()=>void){
 const x=make('button',label);x.type='button';x.onclick=f;return x;
}
function fold(title:string,cls=''){
 const d=make('details','',cls);d.append(make('summary',title));return d;
}
function field(d:HTMLElement,key:string,label:string,value:number){
 const l=make('label',label),x=make('input');x.type='number';x.step='any';x.value=Number(value.toPrecision(10)).toString();
 x.dataset.key=key;l.append(x);d.append(l);return x;
}
function select(items:string[][]){
 const s=make('select');
 for(const [id,name] of items)s.add(new Option(name,id));
 return s;
}
const err=(e:unknown)=>make('p',e instanceof Error?e.message:'当前条件无法求解。','jp-risk');
type Plot=(title:string,points:Sample[],unit:string,scale:number)=>HTMLElement;
type Bind=(key:'hz'|'beta'|'filter'|'C',value:number,reason:string)=>void;
type Sense=NonNullable<ReturnType<typeof sensePath>>;

function feedback(stage:ReturnType<typeof powerStage>,plot:Plot){
 const box=fold('闭环仿真 · 软启动与扰动恢复','jp-loop');
 const mode=select([['buck','降压 Buck'],['boost','升压 Boost'],['inverse','反相升降压']]);
 mode.setAttribute('aria-label','功率级拓扑');
 const text=make('small','零初态。每段运行相同周期，中点切换输入和负载。除下方标明的来源外，预填值均为试算条件。请先确认拓扑。');
 const origin=make('small'),advanced=fold('补偿、整流、损耗与限幅'),grid=make('div','','jp-grid'),second=make('div','','jp-grid');
 const form=make('div'),result=make('div','','jp-loop-result'),evidence=new Map<string,string>();
 const params:Control={...nominal,L:stage?.L??nominal.L,C:stage?.C??nominal.C};
 const fields=new Map<Exclude<keyof Control,'topology'|'diode'>,{x:HTMLInputElement;k:number}>();
 const report=()=>{origin.textContent=[...evidence.values()].join('。');};
 const input=(key:Exclude<keyof Control,'topology'|'diode'>,label:string,k=1,where=grid)=>{
   const x=field(where,key,label,params[key]*k);
   fields.set(key,{x,k});
   x.oninput=()=>{evidence.delete(key);report();};
 };
 input('vin','初始输入 V');input('line','后段输入 V');input('load','初始负载 Ω');input('after','后段负载 Ω');
 input('ref','基准 V');input('beta','反馈比例 β');input('hz','频率 kHz',1e-3);input('cycles','周期数 / 段');
 input('L','电感 μH',1e6);input('C','电容 μF',1e6);input('start','软启动 μs',1e6);input('limit','关断阈值 A');
 input('kp','Kp / V',1,second);input('ki','Ki / (V·s)',1,second);input('filter','取样极点 kHz',1e-3,second);
 input('tracking','抗饱和系数 /s',1,second);input('min','最小占空比',1,second);input('max','最大占空比',1,second);
 input('dcr','25°C DCR mΩ',1000,second);input('esr','电容 ESR mΩ',1000,second);
 input('high','主开关 mΩ',1000,second);input('low','续流电阻 mΩ',1000,second);input('drop','二极管压降 V',1,second);
 input('temp','绕组温度 °C',1,second);input('alpha','温度系数 /°C',1,second);
 const diode=make('input');diode.type='checkbox';
 const check=make('label','二极管续流（默认同步整流）');check.prepend(diode);
 advanced.append(second,check,make('small','电压模式 PI 控制，滤波反馈与周期斜坡比较。达到电流阈值时锁断本周期主开关。负输出按幅值采样。'));
 if(stage){
   evidence.set('L',stage.part.ref+' 标称电感');evidence.set('C',stage.refs.join('、')+' 对地并联');
   report();
 }
 form.append(mode,text,grid,origin,advanced);
 const clear=()=>result.replaceChildren();
 form.addEventListener('input',clear);form.addEventListener('change',clear);
 function snapshot(){
   for(const [k,{x,k:factor}] of fields)params[k]=x.valueAsNumber/factor;
   params.topology=mode.value as Topology;params.diode=diode.checked;
   return {...params};
 }
 function compute(){
   clear();
   try{
     const sim=simulateControl(snapshot());
     const {before:a,after:b}=sim;
     const v=(x:number)=>fmt(x)+' V';
     result.append(make('p','目标 '+v(sim.target)+' · 前段末 '+v(a.end.v)+' → 后段末 '+v(b.end.v)+'，末段误差 '+fmt((b.end.v-sim.target)*1000)+' mV。','jp-proof'),
       make('p','占空比 '+fmt(a.end.d*100)+'% → '+fmt(b.end.d*100)+'%。峰值电流 '+fmt(Math.max(a.peak,b.peak))+' A，末周期纹波 '+fmt((b.end.max-b.end.min)*1000)+' mV。'),
       make('p','启动最大幅值 '+v(a.max)+'，阶跃后幅值 '+v(b.min)+' 至 '+v(b.max)+'。'+
       (b.recovery===undefined?'未确认恢复。':'恢复至 ±2% 用时 '+fmt(b.recovery*1e6)+' μs，按周期均值，保持至观察结束且至少 20 周期。')),
       make('small','限幅 '+(a.clipped+b.clipped)+' 周期 · 限流 '+(a.cuts+b.cuts)+' 周期 · 断续 '+(a.off+b.off)+' 周期。'));
     if(sim.rho!==undefined)result.append(make('p','末段周期映射的主乘子模估计 '+fmt(sim.rho)+'。'+
       (sim.rho<.999?'微小扰动在此工作点有衰减趋势。':'接近或超过 1，需检查周期稳定性。')+'不代表全工况稳定。','jp-proof'));
     else result.append(make('small','未取得光滑、连续导通的周期工作点，不给出局部稳定性估计。'));
     for(const w of sim.warnings)result.append(make('p',w,'jp-risk'));
     result.append(plot('周期均值 · 中点为输入及负载切换',sim.rows,'ms',1e3),
       plot('最后一个开关周期 · 输出和电感电流',sim.ripple,'μs',1e6),
       make('small','未计真实芯片保护逻辑、磁饱和、布局寄生和热反馈。电感 DCR 按温度线性修正。'));
   }catch(e){result.append(err(e));}
 }
 const bind:Bind=(key,value,reason)=>{
   const {x,k}=fields.get(key)!;x.value=String(Number((value*k).toPrecision(10)));
   evidence.set(key,reason);report();clear();box.open=true;box.scrollIntoView({block:'nearest'});
 };
 function compare(s:Sense,reason:string){
   clear();box.open=true;
   try{
     const base=snapshot();
     result.append(make('p',reason+'。采用当前闭环参数，两次分别覆盖 β'+(s.rc?' 和取样极点':'')+'，其余条件相同。','jp-check'));
     for(const [name,x] of [['改前',s.before],['改后',s.after]] as const){
       const z=simulateControl({...base,beta:x.beta,filter:x.filter??base.filter});
       const b=z.after;
       result.append(make('p',name+' β '+fmt(x.beta)+(x.filter?'，极点 '+fmt(x.filter)+' Hz':'')+
         '。目标 '+fmt(z.target)+' V，扰动后末值 '+fmt(b.end.v)+' V，峰值电流 '+fmt(b.peak)+' A，末周期占空比 '+fmt(b.end.d*100)+'%。'+
         (b.recovery===undefined?'未确认恢复。':'进入 ±2% 并保持至段末至少 20 周期，用时 '+fmt(b.recovery*1e6)+' μs。'),'jp-proof'),
         plot(name+' · 周期平均电压与电流',z.rows,'ms',1e3));
       for(const w of z.warnings)result.append(make('p',w,'jp-risk'));
     }
     result.append(make('small','以高阻负反馈为试验条件，取样网络对功率级的负载忽略。两图纵轴各自缩放。'));
   }catch(e){clear();result.append(err(e));}
   result.scrollIntoView({block:'nearest'});
 }
 box.append(form,action('运行闭环仿真',compute),result);
 return {box,bind,compare,clear};
}
function cross(g:Wiring,at:Point,board:boolean,loop:ReturnType<typeof feedback>,review?:(p:CrossPacket)=>HTMLElement){
 const {bind}=loop;
 const m=discover(g,at);if(!m)return;
 const missing=unmatchedPath(g.ix,m.nets.map(n=>n.id));
 if(missing.length)return make('p','跨件路径经过未核对的网络 '+missing.join('、')+'，暂停推演。','jp-risk');
 const d=fold('跨器件推演 · '+pinTag(m.focus),'jp-cross'),body=make('div'),config=make('div'),grid=make('div','','jp-grid');
 const ports=portLabels(m),list=fold('逐项核对试验接线');
 for(const e of m.links)list.append(make('small',e.ref+'　'+ports.name(e.a)+' ↔ '+ports.name(e.b)+'　'+
   (e.kind==='C'?fmt(e.value*1e9)+' nF':e.kind==='R'?e.value+' Ω':e.kind==='tie'?'理想短接':'焊桥，初始闭合')));
 const change=select([
   ...(m.sw?[['switch',m.sw.drain.part.ref+' 漏源通道接通']]:[]),
   ...(m.links.some(e=>e.kind==='jumper')?[['open','断开焊桥']]:[]),
   ...m.links.filter(e=>e.kind==='R').map(e=>['R:'+e.ref,'改变 '+e.ref+' 阻值']),
   ['load','测点增加对地负载']
 ]);
 change.setAttribute('aria-label','选择跨件改动');
 const input=field(grid,'input','激励 V',defaultTrial.input),scale=field(grid,'scale','电阻倍率',defaultTrial.scale),shunt=field(grid,'shunt','测试负载 kΩ',defaultTrial.shunt/1000);
 const ron=m.sw?field(grid,'ron','导通电阻 Ω',defaultTrial.ron):undefined;
 const gate=m.sw?field(grid,'gate','门控阶跃 V',5):undefined,threshold=m.sw?field(grid,'threshold','门控阈值 V',1.5):undefined;
 const run=(initial=false)=>{
   body.replaceChildren();
   try{
     const r=experiment(m,{input:input.valueAsNumber,scale:scale.valueAsNumber,shunt:shunt.valueAsNumber*1000,
       ron:ron?.valueAsNumber??defaultTrial.ron,edit:initial?undefined:change.value});
     if(initial)change.value=r.edit;
     const {a,b}=r;
     body.append(make('p',r.caption+'。测点 '+fmt(a.v)+' → '+fmt(b.v)+' V，输出电阻 '+fmt(a.rth)+' → '+fmt(b.rth)+' Ω。','jp-proof'));
     body.append(make('p','激励端提供 '+fmt(a.draw*1e6)+' → '+fmt(b.draw*1e6)+' μA。'+(r.changed.length?'电流有变化的电阻为 '+r.changed.join('、')+'。':'未发现超过数值容差的电阻电流变化。'),'jp-proof'));
     const e=r.effect;
     const path=fold('为什么测点变化 '+fmt(e.delta*1000)+' mV');
     path.append(make('p','保持其他激励不变。在原节点电压下，把改动等效为从 '+
       (e.right===null?'参考地':ports.name(e.right))+' 向 '+ports.name(e.left)+' 注入 '+fmt(e.compensation*1e6)+
       ' μA。改后网络到测点的转移电阻为 '+fmt(e.transfer)+' Ω。两者相乘得到测点电压变化，负号表示反向。'),
       make('small','以下各点按原理图或焊盘的同网关系列出。高阻假设下的电压变化不能证明芯片内部状态。'));
     for(const n of m.nets){
       if(m.returns.includes(n.id)||m.drive===n.id)continue;
       const tags=g.here(n.id).filter(t=>m.others.includes(t)||t===m.focus).map(pinTag);
       path.append(make('small',ports.name(n.id)+(tags.length?' · '+tags.join('、'):'')+'　'+
         fmt(a.nodes.get(n.id)!)+' → '+fmt(b.nodes.get(n.id)!)+' V'));
     }
     path.append(make('small','与两次节点求解的差值为 '+fmt(e.residual)+' V。'));
     body.append(path);
     const seconds=(ts:number[])=>ts.length?ts.map(t=>fmt(t*1e6)).join('、')+' μs':'无可辨识储能模式';
     if(a.modes.length||b.modes.length)body.append(make('small','网络自然时间常数 '+seconds(a.modes)+' → '+seconds(b.modes)+'。不等同于测点恢复时间。'));
     const detail=fold('查看每条支路的变化和灵敏度');
     for(const [i,e] of a.contributions.entries())detail.append(make('small',e.ref+'　'+fmt(e.current*1e6)+' → '+fmt(b.contributions[i].current*1e6)+
       ' μA。原工作点阻值增加 1%，测点一阶变化约 '+fmt(e.sensitivity*10)+' mV。'));
     detail.append(make('small','电流正方向按试验接线从左到右。最大节点电流残差 '+fmt(Math.max(a.kcl,b.kcl))+' A。'));
     body.append(detail);
     if(m.sw&&r.edit==='switch'&&gate&&threshold){
       const t=gateStep(m,gate.valueAsNumber,threshold.valueAsNumber);
       if(t&&!unmatchedPath(g.ix,t.gate.nets.map(n=>n.id)).length)body.append(make('p','独立门控试验 · '+portLabels(t.gate).drive+' 从 0 跳至 '+fmt(t.input)+' V，经 '+
         t.gate.links.map(q=>q.ref).join('、')+' 到 '+pinTag(m.sw.gate)+'，终值 '+fmt(t.a.v)+' V。'+
         (t.time===undefined?'不能达到设定阈值，后态仅为强制导通假设。':'按阈值 '+fmt(t.threshold)+' V，约 '+fmt(t.time*1000)+' ms 后触发上述通道变化。')+
         '未计器件自身延迟、电容和连续跨导。','jp-check'));
       else body.append(make('small','门极缺少可独立求解的单极点路径或条件无效，只列强制导通假设。'));
     }
     const s=sensePath(m,r);
     if(s){
       const origin=pinTag(m.focus)+' · '+r.caption;
       body.append(make('small',(s.linked?'同一器件的输出脚 '+s.linked+' 经分压接回取样脚。':'未确认本脚是反馈脚。')+
         '若用于高阻负反馈，目标幅值为基准除以 β。'+(s.rc?'采用对地 RC 计算的一阶取样极点。':
         s.hasCaps?'存在非单极点或前馈电容，仅代入直流比例，保留表单极点。':'沿用闭环表单的取样极点。')));
       const caps=s.outputCaps;
       if(caps)body.append(action('采用输出电容 '+fmt(caps.value*1e6)+' μF',()=>bind('C',caps.value,caps.refs.join('、')+' 标称并联值')));
       for(const [tag,x] of [['改前',s.before],['改后',s.after]] as const)body.append(action('按'+tag+' β '+fmt(x.beta)+' 试算闭环',()=>{
         bind('beta',x.beta,tag+' '+origin);
         if(x.filter)bind('filter',x.filter,tag+'取样极点来自本脚 RC');
       }));
       body.append(action('用下方闭环条件对比改前和改后',()=>loop.compare(s,origin)));
     }
     if(review)for(const p of [directionPacket(m,r,board),transferPacket(m,r,board)])if(p)body.append(review(p));
   }catch(e){body.append(err(e));}
 };
 config.append(change,grid);
 config.oninput=config.onchange=()=>{loop.clear();body.replaceChildren(make('small','条件已变化，请重新推演。'));};
 d.append(make('p','试验激励端 '+ports.drive+'，'+(ports.low.length?'固定 0 V 的端口 '+ports.low.join('、'):'其余端口高阻')+'。端口条件由本次试验指定。'),
   make('small','外部端点 '+ports.external.join('、')+'。除明确指定的开关外均按高阻处理，忽略芯片输入电流、结钳位及其他驱动。'),
   list,config,action('重新推演',()=>run()),body);
 run(true);return d;
}
export function closedView(g:Wiring,at:Point,stage:ReturnType<typeof powerStage>,board:boolean,plot:Plot,review?:(p:CrossPacket)=>HTMLElement){
 const feedbackView=feedback(stage,plot);
 const transfer=cross(g,at,board,feedbackView,review);
 return {...feedbackView,transfer};
}
