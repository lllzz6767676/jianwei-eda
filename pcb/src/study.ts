import { Board, Part, Track, Via, Pad, Width, dist, mm, widthText, inside, fits, envelope, wireLength, mid, dx, dy } from './model';
import { linePath } from './pcb-path';
import { Block, portOf, occupied, portCheck } from './edge';

export type End={part:Part;pad:Pad};
export type Signal='地'|'供电'|'开关节点'|'反馈'|'晶振'|'差分'|'模拟'|'复位'|'时钟'|'数字'|'普通';
export type Net={name:string;ends:End[];tracks:Track[];vias:Via[];kind:Signal;length:number;pair?:string;rule?:Width};
export type Finding={risk:0|1|2;title:string;detail:string;part?:string;net?:string;other?:string;source:'板图'|'经验'|'待确认'};
export const stages=['机械定位','外部接口','电源与主控','晶振与电源外围','采样与保护','控制与通信','指示与其他'];
export const roles={
  hole:'安装孔',radio:'无线模块',port:'接口',button:'按键',mcu:'主控',chip:'芯片',ldo:'线性稳压',buck:'开关电源',
  crystal:'晶振',load:'晶振负载',decouple:'电源旁路',reset:'复位滤波',feedback:'反馈网络',filter:'模拟前端',
  esd:'接口保护',sense:'分流采样',coil:'电感',light:'指示灯',limit:'指示灯支路',control:'控制外围',part:'普通器件',
};
export type Role=keyof typeof roles;
const stage:Record<Role,number>={hole:0,radio:0,port:1,button:1,mcu:2,chip:2,ldo:2,buck:2,crystal:3,load:3,coil:3,decouple:3,
  feedback:3,reset:4,esd:4,sense:4,filter:4,light:6,limit:6,control:5,part:6};
export const chipLike=(role:Role)=>['chip','mcu','ldo','buck','radio','filter'].includes(role);
export const ground=(n:string)=>/^(?:[ADP]?GND\d*|VSS[A-Z_\d]*|GND[A-Z_]*|0V|地)$/i.test(n);
export const power=(n:string)=>/^(?:[+-]?\d+(?:[.]\d+)?V(?:\d+)?|(?:[AD]?V(?:CC|DD|IN|OUT|BAT|BUS|SYS|PP|IO|CORE)|VBUS|USB_5V)(?:[_+-].*|\d+)?|[+-]?\d+V\d+_.+)$/i.test(n);
export const crystal=(n:string)=>/(?:^|[_/])(?:OSC(?:32)?(?:_?IN|_?OUT|\d+)|XTAL(?:IN|OUT|\d+)?|XIN|XOUT|HSE_(?:IN|OUT)|LSE_(?:IN|OUT))($|[_/])/i.test(n);
export const st103=(p:Part)=>/STM32F103C[8B]/i.test(p.model)&&p.pads.length===48;
export function kindOf(n:string,pair?:string):Signal {
  if(ground(n))return '地';
  if(crystal(n))return '晶振';
  if(/^(?:SW|LX|PHASE|SW_NODE|SWITCH)\d*$/i.test(n))return '开关节点';
  if(/^(?:FB|VSENSE|FEEDBACK)\d*$/i.test(n))return '反馈';
  if(/(?:^|[_/])(?:N?RST|RESET|RST_N|RESET_N)\d*($|[_/])/i.test(n))return '复位';
  if(pair||/(?:USB[_-]?)?(?:D[+-]|USB_D[PM])(?:$|_)/i.test(n))return '差分';
  if(/(?:^|[_/])(?:ADC|DAC|VREF|AIN|VIN_SENSE|ISENSE|SENSE|MIC|AGND_REF)/i.test(n))return '模拟';
  if(power(n))return '供电';
  if(/(?:CLK|SCK|PWM|MCLK|BCLK|SWCLK|SCLK)/i.test(n))return '时钟';
  if(/(?:SDA|SCL|UART|USART|GPIO|SWDIO|BOOT|SPI|MISO|MOSI|^P[A-K]\d)/i.test(n))return '数字';
  return '普通';
}
const partText=(p:Part)=>[p.model,p.footprint,p.value].join(' ');
function baseRole(p:Part,k:Signal[]):Role{
  const t=partText(p),r=p.ref.toUpperCase();
  if(/(?:安装孔|MOUNTING.?HOLE|SCREW.?HOLE)/i.test(t)||/^MH\d/.test(r))return 'hole';
  if(/(?:ESP32.*(?:WROOM|WROVER|MINI)|ESP-0[127]|无线模组|ANTENNA)/i.test(t)||/^ANT\d/.test(r))return 'radio';
  if(/^(?:USB|J|P|CN|CON|H|RJ)\d/.test(r)||/TYPE.?C\b|HEADER|连接器|排针|插座|接线端子|HDR-TH/i.test(t))return 'port';
  if(/^SW\d|^KEY\d/.test(r)||/按键|轻触开关/.test(t))return 'button';
  if(/^LED\d/.test(r)||/发光二极管|LED0[46]0/i.test(t))return 'light';
  if(/^C\d/.test(r)){
    if(k.includes('晶振'))return 'load';
    if(k.includes('复位'))return 'reset';
    if(k.includes('反馈'))return 'feedback';
    if(k.includes('模拟'))return 'filter';
    if(k.includes('供电')&&k.includes('地'))return 'decouple';
    return 'part';
  }
  if(/^R\d/.test(r)){
    if(k.includes('反馈'))return 'feedback';
    if(/分流|SHUNT|采样电阻|毫欧/i.test(t))return 'sense';
    if(k.includes('模拟'))return 'filter';
    return 'control';
  }
  if(/TVS|ESD|静电保护/i.test(t+r))return 'esd';
  if(/^L\d/.test(r))return 'coil';
  if(/CRYSTAL|晶振|谐振器/i.test(t)||/^(X|Y|OSC)\d/.test(r)&&k.includes('晶振'))return 'crystal';
  if(/^LDO/.test(r)||/线性稳压|\bLDO\b|ME6211|AMS1117|XC6206/i.test(t))return 'ldo';
  if((k.includes('开关节点')&&k.includes('反馈'))||/降压转换器|开关稳压|\bBUCK\b|MP1584|LM2596/i.test(t))return 'buck';
  if(/STM32|CH32|ESP32|ATMEGA|GD32|单片机|微控制器|\bMCU\b|RP2040/i.test(t))return 'mcu';
  if(/运算放大|模数转换|OP-?AMP|采样芯片|传感器|温度检测/i.test(t))return 'filter';
  return /^(?:U|IC)\d/.test(r)||p.pads.length>=8?'chip':'part';
}
export function wireBounds(n:Net){
  let min=Infinity,max=0;
  for(const t of n.tracks){min=Math.min(min,t.width);max=Math.max(max,t.width);}
  return {min,max};
}
export function lengthText(n:Net){
  const {min,max}=wireBounds(n);
  return n.tracks.length?('线宽 '+(min===max?widthText(min):+min.toFixed(2)+'～'+ +max.toFixed(2)+' mil')+' · 整网 '+mm(n.length)+' · '+n.vias.length+' 个过孔'):'未见走线 · '+n.vias.length+' 个过孔';
}
const order:Signal[]=['开关节点','反馈','晶振','差分','模拟','供电','时钟','复位','数字','普通','地'];
const sensitive=['模拟','反馈','晶振','复位'],noisy=['时钟','开关节点'];
export const endName=(e:End)=>e.part.ref+'.'+e.pad.num;
export const pinName=(e:End)=>endName(e)+'（'+e.pad.net+'）';
export function parallel(a:Track,b:Track){
  if(a.arc||b.arc||a.layer!==b.layer||a.net===b.net)return;
  const len=dist(a.a,a.b),other=dist(b.a,b.b);
  if(Math.min(len,other)<100)return;
  const x=(a.b.x-a.a.x)/len,y=(a.b.y-a.a.y)/len;
  if(Math.abs((b.b.x-b.a.x)*y-(b.b.y-b.a.y)*x)>other*.015)return;
  const l=(b.a.x-a.a.x)*x+(b.a.y-a.a.y)*y,r=(b.b.x-a.a.x)*x+(b.b.y-a.a.y)*y;
  const overlap=Math.min(len,Math.max(l,r))-Math.max(0,Math.min(l,r));
  const gap=Math.abs((b.a.x-a.a.x)*y-(b.a.y-a.a.y)*x)-(a.width+b.width)/2;
  if(overlap>=100&&gap<3*Math.max(a.width,b.width))return {overlap,gap};
}
export class Study {
  readonly nets=new Map<string,Net>();
  readonly parts=new Map<string,Part>();
  readonly roles=new Map<string,Role>();
  readonly links=new Map<string,Net[]>();
  readonly findings:Finding[]=[];
  readonly steps:Part[]=[];
  readonly routes:Net[]=[];
  readonly pending=new Set<string>();
  readonly stacked=new Set<string>();
  readonly leaders=new Map<string,End[]>();
  readonly placed=new Set<string>();
  private paths=new Map<Pad,ReturnType<typeof linePath>>();
  path(p:Part,e:End){
    const from=p.pads.find(a=>a.net===e.pad.net),n=this.nets.get(e.pad.net);
    if(!from||!n||!this.on(p)||!this.on(e.part)||this.board.layers.length!==2)return;
    if(!this.paths.has(from))this.paths.set(from,linePath(n,from,p.layer,e.pad,e.part.layer));
    return this.paths.get(from);
  }
  constructor(readonly board:Board){
    const pairs=new Map<string,string>(),widths=new Map(board.widths);
    for(const [a,b] of board.pairs){pairs.set(a,b);pairs.set(b,a);}
    const ensure=(name:string)=>{
      let n=this.nets.get(name);
      if(!n){
        const pair=pairs.get(name);
        n={name,pair,kind:kindOf(name,pair),ends:[],vias:[],tracks:[],length:0,rule:widths.get(name)||widths.get('')};
        this.nets.set(name,n);
      }
      return n;
    };
    const refCounts=new Map<string,number>();
    for(const p of board.parts){
      if(this.parts.has(p.id))throw Error('存在重复元件标识，无法安全定位。');
      this.parts.set(p.id,p);
      refCounts.set(p.ref,(refCounts.get(p.ref)||0)+1);
      const links=new Set<Net>();
      for(const a of p.pads)if(a.net){
        const n=ensure(a.net);n.ends.push({part:p,pad:a});links.add(n);
        if(st103(p)){
          const role:Record<string,Signal>={'3':'晶振','4':'晶振','5':'晶振','6':'晶振','7':'复位','32':'差分','33':'差分'};
          if(role[a.num]&&n.kind==='普通'&&Number(a.num)<8)n.kind=role[a.num];
        }
      }
      this.links.set(p.id,[...links]);
      if(board.outline&&inside(board.outline,p))this.placed.add(p.id);
      else this.pending.add(p.id);
    }
    // A freshly imported stack can sit inside the outline. Treat coincident
    // origins on one face as a remaining placement task, not as finished work.
    const groups=new Map<string,Part[]>();
    for(const p of board.parts)if(this.on(p)){
      const key=[p.layer,p.x.toFixed(2),p.y.toFixed(2)].join('/');
      const same=groups.get(key)||[];
      same.push(p);groups.set(key,same);
    }
    for(const list of groups.values())if(list.length>1){
      const fixed=list.find(p=>p.locked)||list.at(-1);
      for(const p of list)if(p!==fixed&&!p.locked){
        this.stacked.add(p.id);this.pending.add(p.id);this.placed.delete(p.id);
      }
      this.findings.push({risk:0,title:list.length+' 个元件的原点重合',detail:'同面原点相同，请先分开或确认封装设计。',part:list[0].id,source:'板图'});
    }
    for(const t of board.tracks)if(t.net){const n=ensure(t.net);n.tracks.push(t);n.length+=wireLength(t);}
    for(const t of board.vias)if(t.net)ensure(t.net).vias.push(t);
    for(const p of board.parts)this.roles.set(p.id,baseRole(p,this.for(p).map(n=>n.kind)));
    for(const p of board.parts)if(/^R\d/i.test(p.ref)&&this.for(p).some(n=>n.ends.length<=4&&n.ends.some(e=>this.role(e.part)==='light')))this.roles.set(p.id,'limit');
    const priority=(p:Part)=>stage[this.role(p)]*10000+(this.role(p)==='mcu'||this.role(p)==='crystal'||this.role(p)==='buck'?-1000:0)-Math.min(p.pads.length,500);
    this.steps=board.parts.slice().sort((a,b)=>priority(a)-priority(b)||a.ref.localeCompare(b.ref,'zh-CN',{numeric:true}));
    this.routes=[...this.nets.values()].filter(n=>n.ends.length>1||n.tracks.length>0).sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||a.name.localeCompare(b.name));
    for(const [ref,count] of refCounts)if(count>1)this.findings.push({risk:0,title:ref+' 位号重复',detail:'共 '+count+' 个封装，按图元 ID 区分。',source:'板图'});
    this.assignAnchors();
    this.inspect();
  }
  for(p:Part){return this.links.get(p.id)||[];}
  role(p:Part){return this.roles.get(p.id)||'part';}
  stage(p:Part){return stages[stage[this.role(p)]];}
  on(p:Part){return this.placed.has(p.id);}
  anchors(p:Part){return this.leaders.get(p.id)||[];}
  related(p:Part){
    return this.for(p).filter(n=>n.kind!=='地').sort((a,b)=>Number(a.kind==='供电')-Number(b.kind==='供电')||a.ends.length-b.ends.length);
  }
  private assignAnchors(){
    const assigned=new Set<Pad>();
    // Account for already placed bypass capacitors before assigning the loose ones.
    for(const p of this.steps.slice().sort((a,b)=>Number(this.on(b))-Number(this.on(a)))){
      const r=this.role(p),dec=r==='decouple',ends:End[]=[];
      if(!['crystal','load','reset','feedback','decouple','coil','esd','limit','control','filter','part','sense'].includes(r))continue;
      for(const n of this.related(p)){
        if(dec?n.kind!=='供电':n.kind==='供电')continue;
        const origin=p.pads.find(a=>a.net===n.name)!;
        const rank=(e:End)=>{
          const other=this.role(e.part);
          if(r==='limit'&&other==='light'||r==='esd'&&other==='port')return 0;
          if(chipLike(other))return 1;
          if(other==='crystal')return 2;
          return 3;
        };
        const options=n.ends.filter(e=>e.part!==p&&(!dec||chipLike(this.role(e.part))||this.role(e.part)==='port'&&this.on(p)));
        const score=(e:End)=>(dec?this.role(e.part)==='port'?125:0:rank(e)*1e6)+(!this.on(e.part)?1e5:0)
          +(dec&&assigned.has(e.pad)?this.on(p)?65:5e4:0)+(this.on(p)?dist(origin,e.pad):0);
        let best:End|undefined;
        for(const e of options)if(!best||score(e)<score(best))best=e;
        if(best){
          ends.push(best);
          if(dec){
            assigned.add(best.pad);
            const pad=best.pad;
            const groundPin=best.part.pads.filter(a=>ground(a.net)).sort((a,b)=>dist(a,pad)-dist(b,pad))[0];
            if(groundPin)ends.push({part:best.part,pad:groundPin});
          }
        }
        if(r!=='crystal'&&ends.length)break;
      }
      this.leaders.set(p.id,ends);
    }
  }
  readonly portIssues=new Map<string,string>();
  private inspect(){
    const add=(f:Finding)=>this.findings.push(f);
    const o=this.board.outline;
    for(const p of this.steps){
      if(!this.on(p)){
        if(o&&p.locked)add({risk:0,title:p.ref+' 锁定在板框外',detail:'先确认机械约束与锁定状态。',part:p.id,source:'板图'});
        continue;
      }
      const role=this.role(p);
      const port=portOf(p);
      if(port&&o?.exact&&!o.polygon.length){
        const blocks:Block[]=this.steps.filter(q=>q!==p&&this.on(q)&&(q.layer===p.layer||q.pads.some(a=>a.drill)||p.pads.some(a=>a.drill)))
          .map(q=>({ref:q.ref,box:occupied(q),part:q}));
        for(const box of this.board.keepouts)blocks.push({ref:'禁布区或独立焊盘',box});
        const {issue}=portCheck(p,port,o,blocks);
        if(issue){
          this.portIssues.set(p.id,issue);
          add({risk:0,title:p.ref+' · '+issue,detail:'把插口朝向可接近的板边，核对外壳开口和插头空间。',part:p.id,source:'经验'});
        }
      }
      if(o?.exact&&!fits(o,envelope(p))&&role!=='port'&&role!=='radio')
        add({risk:1,title:p.ref+' 焊盘范围靠近或越过板边',detail:'核对板边、焊盘、装配间距与结构开口。',part:p.id,source:'经验'});
      const target=this.anchors(p)[0];
      if(target&&this.on(target.part)&&['decouple','reset','load','feedback'].includes(role)){
        const a=p.pads.find(pin=>pin.net===target.pad.net)!;
        const d=dist(a,target.pad);
        if(d>120&&this.role(target.part)!=='port')add({risk:1,title:p.ref+' 到 '+endName(target)+' 约 '+mm(d),detail:'焊盘中心平面直距超过 3.05 mm 经验筛选值。'+
          (role==='reset'?'优先让滤波贴近复位输入，按键仍可留在板边。':'确认对应引脚和地回路，比较更近的位置。'),part:p.id,net:a.net,source:'经验'});
      }
    }
    const aliases=new Map<string,string[]>();
    for(const n of this.routes){
      const extra=n.ends.find(e=>this.role(e.part)==='port'),c=n.ends.find(e=>this.role(e.part)==='crystal');
      if(extra&&c&&n.kind==='晶振')add({risk:1,part:c.part.id,net:n.name,title:n.name+' 还接到 '+endName(extra),
        detail:'外接线和引出段可能增加寄生电容。确认是否需要复用，核对起振裕量。',source:'板图'});
      if(extra&&n.kind==='差分'&&new Set(n.ends.filter(e=>this.role(e.part)==='port').map(e=>e.part.id)).size>1)
        add({risk:1,net:n.name,title:n.name+' 接到多个接口',detail:'核对端到端路径和额外支路，整网总长相近不能说明差分匹配。',source:'板图'});
      if(n.kind==='供电'){
        const m=n.name.match(/^\+?(\d+)[.V](\d+)V?$/i);
        if(m){const key=m[1]+'.'+m[2];aliases.set(key,[...(aliases.get(key)||[]),n.name]);}
        const {min,max}=wireBounds(n);
        if(max&&min<max*.8)add({risk:2,net:n.name,title:n.name+' 有较窄线段',detail:widthText(min)+' 至 '+widthText(max)+'。先区分主干和支路，并核对并联铜面、孔壁和实际负载。',source:'板图'});
      }
      if(n.rule&&n.tracks.some(t=>t.layer===1&&t.width+.001<n.rule!.min))add({risk:1,net:n.name,title:n.name+' 小于读取到的规则线宽',detail:'顶层有线段窄于 '+widthText(n.rule.min)+'，请在原生 DRC 确认实际生效的规则。',source:'待确认'});
      if(n.vias.length&&['差分','时钟','晶振'].includes(n.kind))add({risk:2,net:n.name,title:n.name+' 有 '+n.vias.length+' 个过孔',detail:'检查换层处参考铜是否连续，必要时在附近提供地回流过孔。过孔数量本身不代表违规。',source:'待确认'});
    }
    for(const group of aliases.values())if(group.length>1)add({risk:0,title:group.join(' 和 ')+' 是不同网络',net:group[0],other:group[1],
      detail:'网名对应相近的标称电压。若预期共用供电，请核对稳压输出、负载和外接电源，勿直接合并。',source:'待确认'});
    const sources=this.routes.filter(n=>noisy.includes(n.kind)).flatMap(n=>n.tracks.filter(t=>!t.arc&&wireLength(t)>=100));
    let budget=600000;
    outer:for(const n of this.routes.filter(n=>sensitive.includes(n.kind))){
      const seen=new Set<string>();
      for(const a of n.tracks)for(const b of sources){
        if(--budget<0){add({risk:2,title:'平行段检查未覆盖全板',detail:'长线段组合过多，请分区核对。',source:'待确认'});break outer;}
        if(seen.has(b.net))continue;
        const hit=parallel(a,b);
        if(hit){
          seen.add(b.net);add({risk:1,net:n.name,other:b.net,title:n.name+' 与 '+b.net+' 近距离并行',
            detail:'同层直线投影重叠 '+mm(hit.overlap)+'，估算边距 '+mm(hit.gap)+'。尝试拉开或缩短平行段，结合边沿和参考层复核。',source:'经验'});
        }
      }
    }
    this.findings.sort((a,b)=>a.risk-b.risk);
  }
}
export const contextNets=(s:Study,p:Part)=>{
  const ns=s.related(p);
  if(s.role(p)==='decouple')return s.for(p).map(n=>n.name);
  const main=ns.find(n=>n.kind==='晶振'||n.kind==='差分'||n.kind==='反馈')||ns[0];
  if(!main)return s.for(p).slice(0,1).map(n=>n.name);
  if(main.pair)return [main.name,main.pair];
  if(main.kind==='晶振')return ns.filter(n=>n.kind===main.kind).slice(0,2).map(n=>n.name);
  return [main.name,...ns.filter(n=>n!==main).slice(0,1).map(n=>n.name)];
};
export function location(s:Study,p:Part){
  const o=s.board.outline;if(!o)return '板框待确认';
  if(!s.on(p))return '板框外';
  const cx=mid(o),x=(p.x-cx.x)/dx(o),y=(p.y-cx.y)/dy(o);
  return (x<-.16?'左':x>.16?'右':'中')+(y<-.16?'下':y>.16?'上':'部');
}
