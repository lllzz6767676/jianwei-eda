import type {Component,Net} from './circuit';
import {activePoints,loopStudy} from './active-solver';
import {bindManual,roleText,type Binding} from './active-manual';
import {solveLinear,type DcPart} from './dc-solver';
import type {Channel} from './manual-channel';
import {type Wiring,type Terminal,type Edge,netLabel,rail,resistText,pinTag} from './rewire-graph';

export type Input={supply?:number;drive?:number;load?:number};
export type Study={
  device:Binding;extra?:Binding;name:string;terms:Terminal[];lines:string[];assumptions:string[];
  tolerance?:{ref:string;limit:number;corners:(pct:number)=>{oldR:number;newR:number;before:number;after:number;warning:boolean}};
  feedbackLimit?:{node:string;before:number;after:number};
  warning?:string;controls:Input;metric?:{name:string;values:number[];question:string;required:Net[];unit:string};
};
export const fmt=(n:number)=>Number(n.toPrecision(6))+'';
const bad=(msg:string):never=>{throw new Error(msg);};
const volts=(n:Net,other:number)=>{
  const v=n.name.trim().match(/^\+?(\d+(?:\.\d+)?)V(\d*)$/i);
  const x=v?Number(v[1]+(v[2]?'.'+v[2]:'')):NaN;
  return Number.isFinite(x)&&x>0&&x<=30?x:other;
};
function parallel(edges:Edge[]){
  if(!edges.length||edges.some(x=>!x.value||x.value<0||!Number.isFinite(x.value)))return bad('没有找到完整、可读的设定电阻。');
  return 1/edges.reduce((s,e)=>s+1/e.value!,0);
}
const list=(edges:Edge[])=>edges.map(e=>e.from.part.ref+' '+resistText(e.value!)).join(' ∥ ');
const vsrc=(id:string,a:string,value:number):DcPart=>({id,a,b:null,type:'V',value});
const resistor=(id:string,a:string,b:string|null,value:number):DcPart=>({id,a,b,type:'R',value});

export function study(g:Wiring,p:Component,pin:string,options:Input={},channel?:Channel):Study|undefined{
  const b=channel?.binding||bindManual(g,p,pin);
  if(channel&&(b?.part!==p||b.term.get(b.role)?.pin.pin!==pin||g.ix.components.get(p.id)!==p))return;
  if(!b)return;
  const {card,term,role}=b;
  const s:Study={device:b,terms:[],name:b.mark+' · '+p.ref+'.'+pin+' '+roleText(role||''),controls:{},lines:[],assumptions:[]};
  if(b.conflict){s.warning=b.conflict;return s;}
  const use=(t:Terminal)=>{if(!s.terms.includes(t))s.terms.push(t);return t.net;};
  const get=(k:string)=>use(term.get(k)??bad('未找到 '+roleText(k)+' 的唯一接线。'));
  const label=(n:Net)=>netLabel(g.ix,n);
  const edges=(n:Net)=>{
    if(g.cautions(n.id).uncertain)bad(label(n)+' 的装配或身份待确认。');
    return g.edges.get(n.id)||[];
  };
  const log=(e:Edge)=>{use(e.from);use(e.to);};
  const direct=(n:Net,ends:Net[])=>{
    const es=edges(n).filter(e=>e.type!=='C');
    const except=new Set(es.map(e=>e.from.pin));
    if(es.some(e=>e.type!=='R'||!ends.includes(e.to.net))||
      g.here(n.id).some(t=>t.part!==p&&!except.has(t.pin)&&!t.part.bareTestPad&&
        !edges(n).some(e=>e.type==='C'&&e.from.pin===t.pin)))
      bad(label(n)+' 有额外直流路径或外部端口，不能按单一设定网络计算。');
    es.forEach(log);
    return ends.map(dest=>es.filter(e=>e.to.net===dest));
  };
  const check=(n:number,a:number,b:number)=>{
    if(!Number.isFinite(n)||n<a||n>b)bad('当前假设超出 '+a+'～'+b+' 的分析范围。');
    return n;
  };
  const supply=(n:Net,lo:number,hi:number,fallback=5)=>{
    const v=s.controls.supply=options.supply??volts(n,fallback);
    s.assumptions.push('假设 '+label(n)+' 为 '+v+' V。');
    return check(v,lo,hi);
  };
  const distinct=(...nets:Net[])=>{
    if(new Set(nets).size!==nets.length)bad('关键端短接，所选工作模型不适用。');
  };
  const ground=(n:Net)=>{
    if(rail(n)!=='gnd')bad('参考脚未接到可识别的地，需先确认电压基准。');
  };
  const metric=(name:string,unit:string,values:number[],question:string,...nets:Net[])=>{
    if(values.some(v=>!Number.isFinite(v)))bad('计算超出数值范围。');
    s.metric={name,unit,values,question,required:[...new Set([get(role),...nets])]};
  };
  try{
    const selected=get(role);
    if(card.kind==='sense'&&!['VFB','AVDD','BASE','VSUP','AGND','VBG'].includes(role)||
      card.kind==='charge'&&!['PROG','VDD','VBAT','VSS'].includes(role)){
      s.lines.push(pinTag(term.get(role)!)+' 接 '+label(selected)+'。仅核对脚表，请按所选脚的功能确认工作模式。');
      return s;
    }
    if(card.kind==='sense'||card.kind==='adjust'){
      const sense=card.kind==='sense';
      const fb=get(sense?'VFB':'ADJ'),out=get(sense?'AVDD':'OUT'),vin=get(sense?'VSUP':'IN');
      const ref=sense?get('AGND'):edges(fb).find(e=>rail(e.to.net)==='gnd')?.to.net??bad('调节端未见到地的电阻。固定型与可调型需分开。');
      distinct(fb,out,vin,ref);ground(ref);
      if(sense){
        const control=get('BASE');
        distinct(control,fb,out,vin,ref);
        const stages=g.here(control.id).filter(t=>t.part!==p).map(t=>bindManual(g,t.part,t.pin.pin))
          .filter(t=>t?.card.kind==='pnp'&&!t.conflict&&t.role==='B'&&t.term.get('C')?.net===out&&t.term.get('E')?.net===vin);
        if(stages.length!==1||g.here(control.id).length!==2||g.cautions(control.id).uncertain)
          bad('未核实 BASE 与外接 PNP 的基极、供电端和输出端，暂不算稳压目标。');
        s.extra=stages[0]!;
        for(const t of s.extra.term.values())use(t);
        s.lines.push('BASE 控制 '+s.extra.part.ref+'，发射极接 '+label(vin)+'，集电极接 '+label(out)+'。反馈从这个节点取样。');
      }
      const [top,bottom]=direct(fb,[out,ref]),rt=parallel(top),rb=parallel(bottom);
      const v=supply(vin,sense?2.6:1.25,sense?5.5:15);
      const load=s.controls.load=options.load??0;
      check(load,0,800);
      s.assumptions.push('仅求调节目标。假设额外负载 '+load+' mA，忽略动态、温升和输出端其他负载。');
      // OUT drives the feedback divider. An ideal error amplifier supplies
      // the load; its input draws no current. Iadj flows OUT of the IC.
      const solve=(upper:number,lower:number)=>{
        // For ADJ the output constraint must not return load current to ADJ.
        const parts:DcPart[]=[vsrc('ref','v',1.25),resistor('top','o','f',upper),resistor('bottom','f',null,lower),
          {type:'I',id:'load',a:'o',b:null,value:load/1000}];
        if(sense)parts.push({type:'E',id:'amp',a:'o',b:null,plus:'v',minus:'f',value:1e7});
        else parts.push({type:'E',id:'amp',a:'o',b:'v',plus:'f',minus:null,value:1},
          {type:'I',id:'adj',a:null,b:'f',value:60e-6});
        const r=solveLinear(parts);
        if(!r.ok)return bad(r.message);
        return {out:r.nodes.get('o')!,current:-1000*r.branches.get('amp')!.amps};
      };
      const a=solve(rt,rb),after=solve(rt*1.1,rb);
      s.lines.push('输出至取样端 '+list(top)+'，取样端至地 '+list(bottom)+'。',
        (sense?'1.25 × (1 + R上/R下)':'1.25 × (1 + R下/R上) + 60 μA × R下')+
        ' ≈ '+fmt(a.out)+' V。若上臂总阻值增加 10%，目标变为 '+fmt(after.out)+' V。',
        '基准所需输出电流约 '+fmt(a.current)+' mA，输入余量 '+fmt(v-a.out)+' V。');
      if(sense&&(a.out<2.6||a.out>5.5||v-a.out<.1-1e-6)||!sense&&(v<=a.out||a.current>800))
        bad('基准目标已超出供电或电流条件，不能当作可达输出。');
      if(sense&&v-after.out<.1||!sense&&v-after.out<1.4)s.assumptions.push('扰动后需重新核对压差余量。');
      if(!sense){
        if(v-a.out<1.4)s.assumptions.push('输入余量低于 1.4 V，按实际负载核对压差。');
        if(a.current<5)s.assumptions.push('总负载不足 5 mA，核对最小负载要求。');
      }
      metric('稳压目标','V',[a.out,after.out],'计算输出相对地的设计目标。先用标称电阻，再仅将输出至取样端的上臂总阻值增加 10%。无需计算动态压降。',out,fb,ref,vin,...(sense?[get('BASE')]:[]));
      // Independent old and replacement parts. Keep the same physical lower
      // leg, reference and load in both trials. No tolerance inferred from BOM.
      if(top.length===1&&!top[0].from.part.resistorSections){
       const next=rt*1.1;
       s.tolerance={ref:top[0].from.part.ref,limit:100*(next-rt)/(next+rt),corners:(pct:number)=>{
        check(pct,0,20);
        const oldR=rt*(1+pct/100),newR=next*(1-pct/100);
        const x=solve(oldR,rb),y=solve(newR,rb);
        const warning=[x,y].some(z=>sense?v-z.out<.1||z.out<2.6||z.out>5.5:v-z.out<1.4||z.current<5||z.current>800);
        return {oldR,newR,before:x.out,after:y.out,warning};
       }};
      }
      if(sense&&v>=2.6&&v<=5.5){
       // Required midpoint voltage at the supply-headroom boundary.
       s.feedbackLimit={node:pinTag(term.get('VFB')!),before:(v-.1)*rb/(rt+rb),after:(v-.1)*rb/(rt*1.1+rb)};
      }
    }else if(card.kind==='charge'){
      const prog=get('PROG'),ref=get('VSS'),vin=get('VDD'),bat=get('VBAT');
      distinct(prog,ref,vin,bat);ground(ref);
      if(rail(vin)==='gnd'||rail(bat)==='gnd'||rail(prog)||[prog,ref,vin,bat].some(n=>g.cautions(n.id).uncertain))
        bad('先核对供电、设定脚和电池脚是否接错或身份不明。');
      const [leg]=direct(prog,[ref]),ohms=parallel(leg);
      const a=1e6/ohms;
      s.lines.push('PROG 经 '+list(leg)+' 接 '+label(ref)+'，等效 '+resistText(ohms)+'。');
      if(ohms<2000||ohms>67000)bad('设定阻值超出 2～67 kΩ，暂停外推。');
      const next=a>30?a/2:a*1.1;
      s.lines.push('快充恒流目标约 '+fmt(a)+' mA。若等效电阻'+(a>30?'加倍':'变为原值的 1/1.1')+'，目标为 '+fmt(next)+' mA。');
      s.assumptions.push('假设已进入恒流阶段。需另核对 VDD、VBAT、电池规格与温升。');
      metric('恒流设定','mA',[a,next],'计算快充恒流设定值，先用原阻值，再将 PROG 至地等效阻值'+(a>30?'加倍。':'除以 1.1。'),prog,ref);
    }else if(card.kind==='open'||card.kind==='fet'){
      const fet=card.kind==='fet',out=get(fet?'D':'Y'),ctrl=get(fet?'G':'VCC'),input=get(fet?'S':'A');
      distinct(out,ctrl,input);
      if(!fet){const ref=get('GND');ground(ref);distinct(out,ctrl,input,ref);}
      const pull=edges(out).filter(e=>e.type!=='C');
      if(!pull.length||pull.some(e=>e.type!=='R'||e.to.net!==pull[0].to.net)||pull[0].to.net===out||
        pull[0].to.net===input||rail(pull[0].to.net)==='gnd')bad('未能分离唯一的外接上拉支路。');
      const r=parallel(pull),high=pull[0].to.net;
      pull.forEach(log);
      const v=supply(ctrl,fet?0:1.65,5.5,3.3),up=s.controls.drive=high===ctrl?v:options.drive??volts(high,3.3);
      check(up,0,5.5);
      s.assumptions.push('假设 '+label(high)+' 为 '+up+' V，未列端口高阻，电容开路。');
      s.lines.push(label(out)+' 经 '+list(pull)+' 接 '+label(high)+'。');
      if(!fet){
        s.lines.push('若 '+label(input)+' 为低，按理想下拉，上拉支路约 '+fmt(up/r*1e6)+' μA。输入高时输出释放，空载趋近 '+up+' V。');
        metric('上拉支路电流','μA',[up/r*1e6,0],'计算上拉电阻电流，单位微安。先假设 A 低，再假设 A 高。下拉理想、其他端口高阻、忽略漏电。',input,out,high);
      }else{
        const common=rail(input)==='gnd';
        if(common&&rail(ctrl)||!common&&(rail(input)||v>up)||rail(ctrl)==='gnd'||high===ctrl)
          bad('栅源端与参考端固定或存在反向偏置，不能独立改变驱动。');
        const [min,typ,max]=card.thresholds!;
        s.assumptions.push('仅作沟道情景计算。Level 1 假设 VTO='+typ+' V、β=0.2 A/V²、λ=0，忽略体二极管、亚阈值及寄生。参数未经实管拟合。');
        const run=(vs:number,threshold:number,vg=v)=>{
          const result=activePoints([vsrc('vg','g',vg),vsrc('vs','s',vs),vsrc('vu','u',up),resistor('r','u','d',r)],[],
            [{id:'m',type:'NMOS',g:'g',s:'s',d:'d',threshold,beta:.2,lambda:0}]);
          if(!result.ok)return bad(result.message);
          const point=result.points[0],m=point.fets[0];
          return {vd:point.dc.nodes.get('d')!,i:m.amps,region:m.region};
        };
        const low=run(0,typ),highS=common?run(0,typ,0):run(v,typ);
        s.lines.push('源极被拉至 0 V 时 VGS = '+v+' V，模型处于'+low.region+'，漏极约 '+fmt(low.vd)+' V，ID ≈ '+fmt(low.i*1e3)+' mA。',
          (common?'改为栅极 0 V':'源极被驱至 '+v+' V')+' 时 VGS = 0 V，模型'+highS.region+'，漏极约 '+fmt(highS.vd)+' V。',
          '仅把模型阈值换成 '+min+' / '+max+' V，源极为零时漏极分别约 '+[min,max].map(x=>fmt(run(0,x).vd)).join(' / ')+' V。');
        metric('漏极电压','V',[low.vd,highS.vd],'按给定 Level 1 模型计算漏极相对地电压。'+
          (common?'源极接地，先按假设栅压，再把栅极驱至 0 V。':'先假设源极被驱至 0 V，再驱至与栅极同电位。'),input,out,ctrl,high);
      }
    }else if(card.kind==='amp'&&/^[MPO]\d$/.test(role)){
      const i=role[1],plus=get('P'+i),minus=get('M'+i),out=get('O'+i),hi=get('V+'),lo=get('V-');
      distinct(plus,minus,hi);distinct(out,hi,lo);ground(lo);
      if(minus===hi||out===plus&&out===minus)bad('输入已钳在供电端或输入短接。');
      const v=channel?.v??supply(hi,2.7,5.5);
      const map=new Map<Net,string>(),id=(n:Net)=>{if(!map.has(n))map.set(n,'x'+map.size);return map.get(n)!;};
      const fixed:DcPart[]=[vsrc('vcc',id(hi),v),vsrc('gnd',id(lo),0)];
      const done=new Set<string>(),todo=new Set([plus,minus]),drives=new Set<Net>();
      for(const n of todo){
        if(n===out||n===hi||n===lo)continue;
        const es=edges(n);
        const external=g.here(n.id).filter(t=>!es.some(e=>e.from.pin===t.pin)&&
          t!==term.get('P'+i)&&t!==term.get('M'+i)&&!t.part.bareTestPad);
        if(external.length){
          if(external.length!==1||external.some(t=>/^(?:R|C|D|Q|L|SJ)\d/i.test(t.part.ref)))bad('输入节点有额外负载或未建模器件。');
          use(external[0]);drives.add(n);continue;
        }
        for(const e of es){
          if(done.has(e.key)||e.type==='C')continue;
          if(!['R','strap'].includes(e.type)||e.value===undefined)bad(e.from.part.ref+' 的直流参数待确认。');
          log(e);done.add(e.key);todo.add(e.to.net);
          fixed.push(resistor('r'+done.size,id(n),id(e.to.net),e.value!));
          if(done.size>32)bad('输入反馈支路超过 32 条。');
        }
      }
      if(drives.size>1)bad('需要指定多个独立输入，暂不推算。');
      const drive=[...drives][0];
      const amp={id:'op',out:id(out),plus:id(plus),minus:id(minus),gain:channel?.gain??1e5,low:channel?.low??0,high:channel?.high??v};
      const loop=loopStudy(fixed,amp,drive&&id(drive));
      if(!loop)return bad('输入存在浮置或约束冲突，无法分离反馈。');
      const feedback=loop.feedback;
      const tag=feedback>1e-10?'正反馈':feedback< -1e-10?'负反馈':'未见有效直流反馈';
      s.lines.push('同相端接 '+label(plus)+'，反相端接 '+label(minus)+'，输出接 '+label(out)+'。',
        tag+'。输出提高 1 V，差模输入 V+ − V− 改变 '+fmt(feedback)+' V。');
      if(drive)s.lines.push('按电阻网络，差模输入 = '+fmt(loop.zero)+' V + ('+fmt(loop.input)+') × V('+label(drive)+') + ('+fmt(feedback)+') × V('+label(out)+')。');
      s.assumptions.push('假设直流开环增益 '+amp.gain+'，零失调，输出理想限幅在 '+amp.low+' 至 '+amp.high+' V，输入高阻，电容开路。忽略输出负载、频率补偿和传播延迟。');
      if(drive&&loop.atLow!==undefined&&loop.atHigh!==undefined){
        if(loop.regenerative){
          const up=Math.max(loop.atLow,loop.atHigh),down=Math.min(loop.atLow,loop.atHigh);
          s.lines.push('在限幅边缘，差模输入等于输出除以开环增益。输入上行阈值约 '+fmt(up)+' V，下行约 '+fmt(down)+' V，滞回宽度约 '+fmt((up-down)*1000)+' mV。区间内可能保持此前状态，线性中间解不代表稳定状态。');
          if(up>v||down<0)bad('切换条件超出当前驱动范围，不能断言能来回翻转。');
          metric('输入切换边界','V',[up,down],'计算驱动 '+label(drive)+' 缓慢上升、再下降时切换的输入电压，依次给出上行和下行阈值。按所给有限增益和输出限幅。',plus,minus,out,hi,lo,drive);
        }else if(loop.gain!==undefined){
          s.lines.push('未限幅时，输出相对 '+label(drive)+' 的增益约 '+fmt(loop.gain)+' V/V。');
        }
      }
      const u=drive?(s.controls.drive=options.drive??v/2):0;
      if(drive){check(u,0,v);s.assumptions.push('把 '+label(drive)+' 当作理想外部输入，当前假设 '+u+' V。');}
      const solve=(value:number)=>{
        const r=activePoints(drive?[...fixed,vsrc('drive',id(drive),value)]:fixed,[amp]);
        if(!r.ok)return bad(r.message);
        if(r.unresolved)bad('部分状态方程奇异，无法排除其他工作点。');
        return r.points;
      };
      const results=solve(u);
      for(const pt of results){
        const voltage=(n:Net)=>pt.dc.nodes.get(id(n))!;
        s.lines.push(({low:'低限幅',high:'高限幅',linear:'线性候选'})[pt.amps[0]]+' · 输出 '+fmt(voltage(out))+' V，两输入分别 '+fmt(voltage(plus))+' / '+fmt(voltage(minus))+' V。');
        if((channel||v===5)&&[plus,minus].some(n=>voltage(n)>(channel?.cmMax??4)||voltage(n)<(channel?.cmMin??0)))
          s.assumptions.push('输入超出当前条件的共模筛查窗口，结果仅供检查模型，实际状态待核对。');
      }
      if(!channel&&v!==5)s.assumptions.push('当前供电不等于 5 V，需另核对共模与摆幅。');
      if(!s.metric&&drive&&results.length===1){
        const second=solve(u/2);
        if(second.length===1)metric('限幅模型输出','V',[results[0].dc.nodes.get(id(out))!,second[0].dc.nodes.get(id(out))!],
          '计算输出对地电压，先按给定驱动电压，再将驱动电压减半。',plus,minus,out,hi,lo,drive);
      }
    }
    if(!s.lines.length)s.lines.push(pinTag(term.get(role)!)+' 接 '+label(selected)+'。此脚仅核对封装定义。');
  }catch(e){
    s.warning=e instanceof Error?e.message:'无法确认工作条件。';
    s.metric=undefined;
  }
  return s;
}
