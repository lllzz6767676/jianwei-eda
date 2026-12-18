import type {CircuitIndex,Component,Net} from './circuit';
import type {AnalogChain,Stage as LessonStage,Filter} from './stage-analysis';
import {componentCard} from './reader';
import {chipInsight} from './chip-facts';
import {connections,isRegulator,kind} from './explanations';
import {Trace,type Pin,label,logic,distinct,signal,net,high,ground,id} from './branch-context';
import {type Step,partStep,wireStep,outputPath,circuitLesson} from './circuit-lesson';

export interface Route {chain?:AnalogChain;plain?:string;title:string;summary:string;steps:Step[];focus:string}
export interface PowerRow {rail:Step;via?:Step;depth:number;loads:Step[];focus:string;shared:boolean}
export interface GuideSection {title:string;question:string;routes:Route[];tree?:PowerRow[]}
interface Stage {input:Net;output:Net;via:Step;route:Route}

const powerPin=/^(?:VDD(?:IO|A)?|VCC(?:A|B)?|AVDD|VIN|PVIN|VBAT|V\+)$/;
const control=/^(?:N?RST|N?RESET|CHIP_EN|EN\d*|WAKE|INT[AB\d]*|IRQ|DRDY|SHDN|ENABLE|WP|BOOT\d*)$/;
const pack=(steps:Step[])=>[...new Map(steps.map(s=>[s.key,s])).values()];
const active=(ix:CircuitIndex,n:Net)=>n.endpoints.filter(e=>{
  const c=ix.components.get(e.componentId);
  return c&&!c.excluded;
}).map(endpoint=>({net:n,endpoint}));
const name=(p:Pin)=>p.endpoint.pinName||p.endpoint.pin;
const assign=(t:Trace,p:Pin)=>partStep(t.owner(p),t.owner(p).ref+'.'+name(p));
const peripheral=(c:Component)=>logic(c)||/^(?:X|J|CN|JP|CONN|M|CB|P|RPI)\d/i.test(c.ref)||/CONNECTOR|HEADER|STEMMA|QWIIC/i.test(id(c));
const isSource=(c:Component)=>/^(?:J|X|CN|JP|USB|BAT|B)\d/i.test(c.ref)||/HEADER|CONNECTOR|BATTERY|POWER_JACK/i.test(id(c));
function moduleTitle(c:Component,info:ReturnType<typeof chipInsight>){
  const x=info?.info;
  if(x)return (x.basis==='引脚组合推测'?'可能是':'')+x.title;
  if(isRegulator(c))return '稳压供电';
  return c.value||c.model||'核对引脚';
}
const protocols=[
  {title:'I²C',lines:[/^SDA$/, /^SCL$/],explain:'SDA 传数据，SCL 给出节拍。接着查两根线的上拉电源和设备地址。'},
  {title:'SPI',lines:[/^(SPI_)?S(?:C)?LK$|^(SPI_)?SCK$/, /^(SPI_)?MOSI$/, /^(SPI_)?MISO$/],explain:'对照时钟、发送和接收脚，再找片选线，确认主从关系。'},
  {title:'串口',lines:[/^(?:UART_)?TXD?$/, /^(?:UART_)?RXD?$/],explain:'从发送脚沿线找对端的接收脚，再核对电平与波特率。'},
  {title:'USB',lines:[/^(?:USB_?)?D(?:P|\+)$/, /^(?:USB_?)?D(?:M|-)$/],explain:'两根数据线要一起看。沿途核对串联电阻、保护器件和接口。'}
];

// Keep one expandable occurrence per rail. A second feed or cycle is
// explicitly marked instead of silently preferring one source.
function supplyTree(ix:CircuitIndex,stages:Stage[]){
  const tree:PowerRow[]=[],expanded=new Set<Net>(),incoming=new Map<Net,number>(),edges=new Map<Net,Stage[]>();
  for(const s of stages){
    incoming.set(s.output,(incoming.get(s.output)??0)+1);
    const a=edges.get(s.input)??[];a.push(s);edges.set(s.input,a);
  }
  const starts=[...edges.keys()];
  const roots=[...starts.filter(n=>!incoming.has(n)),...starts.filter(n=>incoming.has(n))];
  for(const root of roots){
    if(expanded.has(root))continue;
    const stack:[Net,Stage|undefined,number][]=[[root,undefined,0]];
    while(stack.length){
      const [wire,from,depth]=stack.pop()!;
      const children=edges.get(wire)??[];
      const focus=from?.via.key??children[0].via.key;
      const duplicates=expanded.has(wire);
      const loads=duplicates?[]:pack(active(ix,wire).flatMap(p=>{
        const c=ix.components.get(p.endpoint.componentId)!;
        const step=partStep(c,c.ref+'.'+name(p));
        return powerPin.test(label(p))&&logic(c)&&!children.some(s=>s.via.key===step.key)&&step.key!==from?.via.key?[step]:[];
      }));
      tree.push({rail:{key:'net:'+wire.id,label:wire.name||wire.id},depth,via:from?.via,focus,loads,
        shared:duplicates||(incoming.get(wire)??0)>1||(!from&&incoming.has(wire))});
      if(duplicates)continue;
      expanded.add(wire);
      for(let i=children.length-1;i>=0;i--)stack.push([children[i].output,children[i],depth+1]);
    }
  }
  return tree;
}

// Never merge by a displayed label. Two sheets may both call a private
// wire SDA, and a multiplexed pin name alone cannot prove a live bus.
export function boardGuide(ix:CircuitIndex,roles?:Map<string,string>):GuideSection[]{
  const power:Route[]=[],modules:Route[]=[],signals:Route[]=[],lessons:Route[]=[];
  const seen=new Set<string>(),rails=new Set<Net>();
  const stages:Stage[]=[];
  const sources:{route:Route;path:Step[];stage:LessonStage}[]=[], destinations=new Map<string,{route:Route;filter:Filter}[]>();
  const parts=[...ix.components.values()].filter(c=>!c.excluded);
  const role=new Map<string,string>();
  for(const c of parts){
    const pins=connections(ix,c),t=new Trace(ix,c,pins);
    if(!pins.length)continue;
    const ic=logic(c)||isRegulator(c)||peripheral(c);
    const connected=ic?pins.filter(p=>p.net.endpoints.some(e=>e.componentId!==c.id&&ix.components.has(e.componentId)&&!ix.components.get(e.componentId)?.excluded)):[];
    const local=logic(c)?circuitLesson(ix,c)?.lesson:undefined;
    if(ic){
      const info=chipInsight(ix,c);
      const title=local?.stage?.role??(info?.info?moduleTitle(c,info):local?.title??moduleTitle(c,info));
      role.set(c.id,title);
      const feed=connected.filter(p=>powerPin.test(label(p))&&!ground(p));
      const io=connected.filter(p=>signal(p)&&!powerPin.test(label(p))&&!/^(?:NC|GND|VSS|EP)$/.test(label(p)));
      const stage=(isRegulator(c)||/VREG|BUCK|BOOST|LDO|稳压|REGULATOR/i.test(id(c))||pins.some(p=>/^V?FB$/.test(label(p)))||/\bLT1302\b/.test(id(c)))?outputPath(t,c):undefined;
      if(stage){
        const {input,output}=stage;
        const source=t.near(input,(p,e)=>isSource(p)||(/^(V?OUT|VO)$/.test(label(e))&&logic(p)))[0];
        const loads=t.near(output,(p,e)=>p!==c&&peripheral(p)&&powerPin.test(label(e)));
        const mid=stage.path.slice(1,-1).filter(p=>t.owner(p)!==c);
        const route={
          title:net(input)+' → '+c.ref+' → '+net(output),
          summary:(source?'从 '+assign(t,source).label+' 看起，':'先找 '+net(input)+' 的来源，')+
            '沿 '+assign(t,input).label+' 追到 '+assign(t,output).label+'。'+
            (loads.length?'再看 '+loads.slice(0,4).map(p=>assign(t,p).label).join('、')+' 如何取电。':'点开输出网，找负载和反馈支路。'),
          steps:pack([...(source?[assign(t,source)]:[]),wireStep(input),partStep(c),...mid.map(p=>partStep(t.owner(p))),wireStep(output),...loads.slice(0,6).map(p=>assign(t,p))]),
          focus:'component:'+c.id
        };
        stages.push({input:input.net,output:output.net,via:partStep(c),route});rails.add(output.net);
      }
      if(connected.length&&(logic(c)||info?.info||stage||io.length>=2)){
        const landmarks=pack([...feed.slice(0,2),...io.slice(0,6)].map(wireStep));
        const focus=partStep(c);
        const start=feed[0]?'供电先看 '+name(feed[0])+' 接的 '+net(feed[0])+'。':'';
        const trace=io.slice(0,2).map(p=>name(p)+' 接 '+net(p)).join('，');
        modules.push({title:c.ref+' · '+title,summary:start+(trace?trace+'。':'')+(info?.info?.job?info.info.job+'。':'沿引脚核对外部连接。'),steps:[focus,...landmarks],focus:focus.key});
      }
      for(const group of protocols){
        const lines=group.lines.map((re,pos)=>io.filter(p=>{
          if(re.test(label(p)))return true;
          if(group.title!=='I²C')return false;
          return pos===0?/^(?:DATA|SDA\/.*)$/.test(label(p))&&/^SDA(?:_|$)/i.test(net(p)):
            /^(?:SCK|SCL\/.*)$/.test(label(p))&&/^SCL(?:_|$)/i.test(net(p));
        }));
        if(lines.some(matches=>matches.length!==1))continue;
        const wires=lines.map(ps=>ps[0]);
        if(!distinct(...wires))continue;
        const key=JSON.stringify([group.title,...wires.map(p=>p.net.id).sort()]);
        if(seen.has(key))continue;
        seen.add(key);
        const peers=wires.map(p=>t.near(p,peripheral));
        const common=peers[0].filter(p=>peers.slice(1).every(set=>set.some(q=>t.owner(q)===t.owner(p))));
        const devices=pack(common.map(p=>partStep(t.owner(p))));
        const multiplexed=wires.some(p=>label(p).includes('/'));
        const detail=devices.length?'同组还连到 '+devices.map(p=>p.label).slice(0,5).join('、')+'。':'还没找到同时连接这些线的另一端，逐根查中间器件。';
        signals.push({title:group.title+(multiplexed?' 复用候选':'')+' · '+c.ref,summary:wires.map(p=>name(p)+' 接 '+net(p)).join('，')+'。'+detail+(multiplexed?'先确认复用模式。':'')+group.explain,
          steps:[partStep(c),...wires.map(wireStep),...devices.slice(0,5)],focus:wireStep(wires[0]).key});
      }
      // An IN/OUT pair with the same channel number is a useful trace even
      // when the symbol has no familiar bus labels.
      for(const input of io){
        const channel=/^([TR]\d+)IN$/.exec(label(input));
        if(!channel)continue;
        const out=io.find(p=>label(p)===channel[1]+'OUT');
        if(!out||!distinct(input,out))continue;
        const a=t.near(input,peripheral)[0],b=t.near(out,peripheral)[0];
        if(!a||!b)continue;
        signals.push({title:'信号通道 · '+c.ref+' '+channel[1],summary:'从 '+assign(t,a).label+' 经过 '+assign(t,input).label+'，再从 '+assign(t,out).label+' 查到 '+assign(t,b).label+'。核对两侧电平标准。',
          steps:[assign(t,a),wireStep(input),partStep(c),wireStep(out),assign(t,b)],focus:partStep(c).key});
      }
      for(const pin of io.filter(p=>control.test(label(p).replace(/[!#/]/g,'')))){
        const key='net:'+pin.net.id;
        if(seen.has(key))continue;
        const neighbors=t.near(pin);
        seen.add(key);
        signals.push({title:'控制与状态 · '+net(pin),summary:assign(t,pin).label+' 同线接到 '+neighbors.slice(0,4).map(p=>assign(t,p).label).join('、')+'。先查上电默认电平，再查谁会改变它。',steps:pack([assign(t,pin),wireStep(pin),...neighbors.slice(0,6).map(p=>partStep(t.owner(p)))]),focus:key});
      }
    }
    if(!ic||local?.stage||kind(c)==='resistor'||kind(c)==='capacitor'){
      const lesson=logic(c)?local:circuitLesson(ix,c)?.lesson;
      if(lesson&&componentCard(ix,c).lesson){
        roles?.set(c.id,lesson.stage?.role??lesson.title);
        if(lesson.stage?.compare&&lesson.stage.focus!==partStep(c).key)continue;
        const k=lesson.stage?.key??(lesson.divider?'分压'+JSON.stringify(lesson.path.filter(p=>p.key.startsWith('net:')).map(p=>p.key)):
          lesson.title+JSON.stringify(lesson.path.map(p=>p.key)));
        if(!seen.has(k)){
          seen.add(k);
          const d=lesson.divider;
          const title=d?d.top+' + '+d.bottom+' · '+(lesson.title.includes('取样')?'电压取样':lesson.title.includes('偏置')?'接口偏置':'反馈分压'):c.ref+' · '+lesson.title;
          const summary=d?'点开两颗电阻，试着只增大其中一颗，取样电压会往哪边变？':'点开相邻元件，看看它们如何配合。';
          const stage=lesson.stage;
          const plain=stage?.network?.type==='shift'?'先看两侧各自的上拉，再试着从两端分别拉低 '+stage.network.line+'。':
            stage?.network?.type==='pull'?'看看松开信号线后，它靠哪颗电阻回到高电平。':
            stage?.network?.type==='reset'?'沿电阻到电容追踪充电回路，估算电压升高需要多久。':
            stage?.network?.type==='supply'?'先找到同一电源和地上的芯片，再看电流突增时电容能补多少电荷。':
            stage?.network?.type==='xtal'?'找到晶体两侧各自对地的电容，试算外接负载。':
            stage?.gain?'先看信号送进哪个输入端，再找 '+stage.gain.rf+' 怎样把输出送回负输入。':
            stage?.compare?'查看分压和参考分别送到哪一脚，再沿控制线点开 '+stage.compare.switch+'。':
            stage?.gate?'先看谁控制栅极，再沿电源到地的方向找负载 '+stage.gate.load+'。':
            stage?.filter?'沿串联电阻找到采样脚。对地电容能减弱尖峰，也会让电压变化慢下来。':
            stage?.follower?'输出直接回到负输入，信号经过缓冲再送给后级。':'';
          const route={title:stage?.name||title,summary:stage?.facts||summary,steps:lesson.path,focus:stage?.focus??partStep(c).key,
            ...(plain?{plain}:{})};
          lessons.push(route);
          if(stage?.network?.type==='shift')signals.push({...route,steps:stage.routes[0].steps});
          if(stage?.compare){
            const a=stage.compare,rows=stage.routes;
            signals.push({title:'供电选择 · '+a.source+' → '+a.switch,
              summary:stage.facts,plain:a.chip+' 先比较分压和 '+a.ref+'，再通过 '+a.control+' 改变开关状态。',
              steps:[...rows[0].steps,...rows[2].steps.slice(2)],focus:rows[0].steps[0].key});
            const led=rows.find(r=>r.name.startsWith('B 路 · 缓冲'));
            if(led)signals.push({title:'信号缓冲 · '+led.steps[0].label+' → '+led.steps.at(-1)!.label,
              summary:a.chip+' 的 B 路跟随输入信号，用自己的输出驱动指示灯。同一个封装里的 A 路还负责电源选择。',
              steps:led.steps,focus:led.steps[0].key});
          }
          if(stage?.filter){
            const input=stage.routes[0].steps[0].key;
            destinations.set(input,[...(destinations.get(input)??[]),{route,filter:stage.filter}]);
          }
          if(stage?.gain||stage?.follower)sources.push({route,path:stage.routes[0].steps,stage});
        }
      }
    }
  }
  // Join at the exact net object, never by printed name. Only the output
  // port of a confirmed amplifier and the input of an ADC filter may join.
  for(const {route:r,path,stage} of sources){
    const output=path.at(-1)!;
    for(const {route:load,filter} of destinations.get(output.key)||[]){
      const target=load.steps[3];
      const steps=[...path,...load.steps.slice(1,4)];
      signals.push({title:'模拟信号 · '+path[0].label+' → '+target.label,
        summary:'先看 '+r.title+'，再沿 '+output.label+' 找到 '+load.steps[1].label+' 和对地电容。到 '+target.label+' 前，检查输出摆幅和采样建立时间。',
        steps,focus:path[0].key,chain:{gain:stage.gain,filter,output:output.label,target:target.label}});
    }
  }
  const tree=supplyTree(ix,stages);
  const converter=new Map(stages.map(s=>[s.via.key,s.route]));
  for(const row of tree)if(row.via)power.push(converter.get(row.via.key)!);
  for(const n of ix.nets.values()){
    if(rails.has(n))continue;
    const ps=active(ix,n);
    if(!ps.length||ground(ps[0]))continue;
    const t=new Trace(ix,ix.components.get(ps[0].endpoint.componentId)!,[]);
    const inputs=ps.filter(p=>powerPin.test(label(p))&&peripheral(t.owner(p)));
    if(!high(ps[0])||!inputs.length||!ps.some(p=>p.endpoint.componentId!==inputs[0].endpoint.componentId))continue;
    const src=ps.find(p=>isSource(t.owner(p))&&!inputs.includes(p));
    power.push({title:net(ps[0])+' · 供电连接',summary:'接到 '+inputs.slice(0,5).map(p=>assign(t,p).label).join('、')+'。'+(src?'从 '+assign(t,src).label+' 核对供电方向。':'尚未确认电源来源，先查接口与跨页连接。'),
      steps:pack([...(src?[assign(t,src)]:[]),wireStep(ps[0]),...inputs.slice(0,6).map(p=>assign(t,p))]),focus:wireStep(ps[0]).key});
  }
  if(!modules.length){
    for(const c of parts.slice(0,32)){
      const ps=connections(ix,c);
      if(!ps.length)continue;
      modules.push({title:c.ref+' · '+(role.get(c.id)||c.value||c.model||'接线'),summary:'从 '+net(ps[0])+' 开始查与它相连的零件。',steps:pack([partStep(c),...ps.slice(0,5).map(wireStep)]),focus:partStep(c).key});
    }
  }
  signals.sort((a,b)=>Number(a.title.startsWith('控制'))-Number(b.title.startsWith('控制')));
  // Keep repeated bypass capacitors behind the main signal and feedback paths.
  const rank=(title:string)=>title.includes('分压')?0:title.includes('供电去耦')?2:1;
  lessons.sort((a,b)=>rank(a.title)-rank(b.title));
  return [
    {title:'供电路径',question:'电从哪里来，经过谁，送给谁？',routes:power,tree},
    {title:'功能模块',question:'每个芯片和接口负责哪一段？',routes:modules},
    {title:'信号路径',question:'信号从哪来，经过什么处理，最后到哪一脚？',routes:signals},
    {title:'关键支路',question:'为什么这里要放这颗元件？',routes:lessons}
  ];
}

// A small reading order based on observed routes. Never promote a part's
// possible identity into a claim about the end product.
export function firstRoutes(ix:CircuitIndex){
  const [power,modules,signals,lessons]=boardGuide(ix);
  const core=modules.routes.find(r=>/主控|微控制器|转换器|传感器|驱动|存储器/.test(r.title))??
    modules.routes.find(r=>/^(U|IC)\d/i.test(r.title))??modules.routes[0];
  return [[core,'从这里看'],[power.routes[0],'供电'],[signals.routes[0],'信号'],[lessons.routes[0],'复核']]
    .flatMap(([v,name])=>v&&typeof v!=='string'?[{label:name+'　'+v.title,key:v.focus}]:[]);
}
