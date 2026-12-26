import { Board, Part, Track, Via, Pad, Width, dist, mm, widthText, inside, fits, envelope, wireLength, mid, dx, dy, rotate, offset,clockConflict,frequency } from './model';
import { identifyCircuits } from './topology';
import { linePath } from './pcb-path';
import { Block, portOf, occupied, portCheck } from './edge';

export type End={part:Part;pad:Pad};
export type Signal='地'|'供电'|'开关节点'|'自举'|'反馈'|'晶振'|'差分'|'射频'|'模拟'|'复位'|'时钟'|'数字'|'普通';
export type Net={name:string;ends:End[];tracks:Track[];vias:Via[];kind:Signal;length:number;pair?:string;inferredPair?:boolean;rule?:Width;
  boot?:{cap:End;ic:End;sw:string;series?:End};divider?:{hi:End;lo:End;ic:End;rail:string;upper?:End;tap?:End};inferredKind?:boolean;
  gate?:{driver:End;resistor:End;fet:End;side:string;floating?:End};bridgeSwitch?:boolean;sample?:boolean};
export type Finding={risk:0|1|2;title:string;detail:string;part?:string;net?:string;other?:string;source:'板图'|'经验'|'待确认'};
export const stages=['机械定位','外部接口','电源与主控','晶振与电源外围','采样与保护','控制与通信','指示与其他'];
export const roles={
  hole:'安装孔',radio:'无线模块',port:'接口',button:'按键',mcu:'主控',chip:'芯片',ldo:'线性稳压',buck:'开关电源',
  crystal:'晶振',load:'晶振负载',decouple:'电源旁路',reset:'复位滤波',feedback:'反馈网络',filter:'模拟前端',
  esd:'接口保护',sense:'分流采样',coil:'电感',light:'指示灯',limit:'指示灯支路',control:'控制外围',part:'普通器件',
  test:'测试点',bead:'磁珠',mic:'麦克风',switch:'电源开关',translator:'电平转换',rtc:'实时时钟',monitor:'电压监控',charger:'充电管理',
};
export type Role=keyof typeof roles;
const stage:Record<Role,number>={hole:0,radio:0,port:1,button:1,mcu:2,chip:2,ldo:2,buck:2,crystal:3,load:3,coil:3,decouple:3,
  feedback:3,reset:4,esd:4,sense:4,filter:4,light:6,limit:6,control:5,part:6,
  test:6,bead:3,mic:4,switch:2,translator:5,rtc:3,monitor:2,charger:2};
export const chipLike=(role:Role)=>['chip','mcu','ldo','buck','radio','filter','mic','switch','translator','rtc','monitor','charger'].includes(role);
export const ground=(n:string)=>/^(?:[ADPS]?GND\d*|VSS[A-Z_\d]*|GND[A-Z_]*|0V|地)$/i.test(n);
export const power=(n:string)=>/^(?:[+-]?\d+(?:[.]\d+)?V(?:\d+)?|(?:[AD]?V(?:CC|DD|IN|OUT|BAT|BUS|SYS|PP|IO|CORE)|VBUS|USB_5V)(?:[_+-].*|\d+)?|[+-]?\d+V\d+_.+)$/i.test(n);
export const crystal=(n:string)=>/(?:^|[_/])(?:OSC(?:32)?(?:_?IN|_?OUT|[IO]|\d+)|XTAL(?:IN|OUT|\d+)?|X(?:IN|OUT)(?:32K?)?|HSE_(?:IN|OUT)|LSE_(?:IN|OUT))($|[_/])/i.test(n);
const usbPin=/(?:^|_)USB(?:[_-][A-Z0-9]+)*[_-]?D[PMN+-]$/i;
const drive=/_(?:EN|ENABLE|CTL|CTRL|DET|FAULT|INT|OK|PG|STAT|KEY|REQ|SLEW|DTR|PWM|DATA|STATE|TX|RX|CS|DC|IO\d+)(?:_|$)/i;
export const st103=(p:Part)=>/STM32F103C[8B]/i.test(p.model)&&p.pads.length===48;
export function kindOf(n:string,pair?:string):Signal {
  if(ground(n))return '地';
  if(pair||usbPin.test(n))return '差分';
  if(/^V_BAT(?:TERY)?$/i.test(n))return '供电';
  if(/^(?:PWR_[+-]?\d+(?:\.\d+)?V\d*|\+?\d+(?:\.\d+)?V\d*-\d+|BAT\+|V(?:CC|DD)\d+V\d+)$/i.test(n))return '供电';
  if(/^(?:USB_)?CC[12]$|^CAN\d*[-_](?:TX|RX|TXD|RXD)$|^SD_(?:D[0-3]|CMD)$|^TIM\d+[-_]CH\d+$/i.test(n))return '数字';
  if(crystal(n))return '晶振';
  if(/^(?:\w+_)?(?:RF_(?:CHIP|ANT|IN|OUT)|ANT_MAIN|ANT_RF|RFIO|RF)$/i.test(n))return '射频';
  if(/(?:^|_)(?:SENSE|VIN_SENSE|ISENSE|ISET|ILIM|DIV_SERIES|CT)$/i.test(n))return '模拟';
  if(/^(?:CHIP_PU|CHIP_EN)$/i.test(n))return '复位';
  if(/(?:^|_)(?:ADC|DAC|SENSE)_EN$/i.test(n))return '数字';
  if(/(?:^|_)(?:BTN|PRESS|CONTROL|PWR_N|BOOT_MODE|SIM_IO)$/i.test(n))return '数字';
  if(/(?:^|_)(?:VDD\d+V\d+|VRTC|VBAT|VBUS|VCC|PMID|3V3|1V8|5V0|VDD|VDDA|AVDD|DVDD)$/i.test(n)&&!drive.test(n)||
     /^(?:\w+_)?(?:IO|VCI|VDD_EXT|VDD|VCC)_\d+V\d+$/i.test(n))return '供电';
  if(/^(?:SW|LX|PHASE|SW_NODE|SWITCH)\d*$/i.test(n))return '开关节点';
  if(/^(?:FB|VSENSE|FEEDBACK)\d*$/i.test(n))return '反馈';
  if(/^SD(?:MMC|IO)\d*_(CK|CLK)$/i.test(n))return '时钟';
  if(/^SD(?:MMC|IO)\d*_(CMD|D[0-7])$/i.test(n))return '数字';
  if(/_(?:VOLTAGE|CURRENT)_SENS$/i.test(n))return '模拟';
  if(/(?:^|[_/])(?:N?RST|RESET|RST_N|RESET_N)\d*($|[_/])/i.test(n))return '复位';
  if(/(?:^|[_/])(?:USB[_-]?)?D[+-](?:$|[_/])|(?:^|[_/])USB[_-]?D[PM](?:$|[_/])/i.test(n))return '差分';
  if(drive.test(n)&&!/PWM/i.test(n))return '数字';
  if(/(?:^|[_/])(?:ADC|DAC|VREF|AIN|VIN_SENSE|ISENSE|SENSE|MIC|AGND_REF)/i.test(n))return '模拟';
  if(power(n))return '供电';
  if(/(?:CLK|SCK|PWM|MCLK|BCLK|SWCLK|SCLK)/i.test(n))return '时钟';
  if(/(?:SDA|SCL|UART|USART|GPIO|SWDIO|BOOT|SPI|MISO|MOSI|^P[A-K]\d)/i.test(n))return '数字';
  return '普通';
}
const partText=(p:Part)=>[p.model,p.footprint,p.value].join(' ');
function baseRole(p:Part,k:Signal[]):Role{
  if(p.standalone)return p.standalone==='test'?'test':'part';
  const t=partText(p),r=p.ref.toUpperCase();
  if(/^(?:SCREW|MH)\d/.test(r)||/安装孔|MOUNTING.?HOLE|SCREW.?HOLE|螺丝孔/i.test(t))return 'hole';
  if((/^TP[_\d]/.test(r)||/TEST[-_ ]?POINT|测试点/i.test(t))&&p.pads.length===1)return 'test';
  if(/^(?:MIC|MK)\d/.test(r)&&/MIC|麦克风|PDM/i.test(t+' '+p.pads.map(a=>a.net).join(' ')))return 'mic';
  if(/^(?:FB|BEAD)\d/.test(r)||/磁珠|FERRITE.?BEAD/i.test(t))return 'bead';
  if(/^U\d|^IC\d/.test(r)){
    if(/^(?:MP99(?:42|43)|MP9447|TPS548A20|TLV62569|MT3608|XC925[78](?:[AB]|\b))/i.test(p.model))return 'buck';
    if(/^(?:AT32[AF]\d|NRF52\d{3})/i.test(p.model))return 'mcu';
    if(/^FD6288/i.test(p.model))return 'chip';
    if(/^(?:IP6559|MP8756|SY8303|TPS54540|TPS61170)/i.test(p.model)||/(?:升降压|降压|升压)(?:型|调节器|转换器|SOC)/i.test(t))return 'buck';
    if(/^TP405[467]/i.test(p.model))return 'charger';
    if(/^(?:SPX3819|ME6217|HR1117|BD433M5)/i.test(p.model))return 'ldo';
    if(/ML307|LTE Cat|蜂窝模组|4G模组/i.test(t))return 'radio';
    if(/PCF85063|实时时钟|DS3231|RTC芯片/i.test(t))return 'rtc';
    if(/TPS229\d|TPS255\d|负载开关|电源分配开关/i.test(t))return 'switch';
    if(/TXU0\d|TCA9406|电平转换/i.test(t))return 'translator';
    if(/TPS3890|电源监控|电压监控/i.test(t))return 'monitor';
    if(/ETA6098|充电管理|锂电池充电/i.test(t))return 'charger';
    if(/TLV755/i.test(t))return 'ldo';
    if(/TPS6282|PAM2804|降压型/i.test(t))return 'buck';
  }
  if(/(?:ESP32.*(?:WROOM|WROVER|MINI)|ESP-0[127]|无线模组|ANTENNA|WIRELM-SMD)/i.test(t)||/^ANT\d/.test(r))return 'radio';
  if(/^(?:USBLC\d|USBESD|TPD\dE\d)/i.test(p.model))return 'esd';
  if(/^(?:SH1\.0-\d+P|(?:SAMESKY_)?UJ3[12]-|HYCW\d+-TF)/i.test(p.footprint)||/^HYCW\d+-TF/i.test(p.model))return 'port';
  if(/^(?:USB|J|P|CN|CON|H|RJ|FPC|FFC|CARD)\d/.test(r)||/^(?:CONN-|HDR-|FPC-|FFC-|USB-[A-C]-|TF-SMD|MICRO-USB)/i.test(p.footprint)||(/^COMM-SMD/i.test(p.footprint)&&/带扣|接插件/.test(t))||
    /^(?:XT(?:30|60|90)|PZ254|(?:HC-)?TYPE[-_ ]?C)/i.test(p.model)||(!/(?:QFN|DFN|SOP|QFP|SOT-|BGA)/i.test(p.footprint)&&/TYPE.?C\b|HEADER|连接器|排针|插座|接线端子|HDR-TH|卡座/i.test(t)))return 'port';
  if(/^SW\d|^KEY\d/.test(r)||/按键|轻触开关/.test(t))return 'button';
  if(/^LED\d/.test(r)||/发光二极管|LED0[46]0/i.test(t))return 'light';
  if(/^C\d/.test(r)){
    if(k.includes('晶振')&&k.includes('地'))return 'load';
    if(k.includes('复位')&&k.includes('地'))return 'reset';
    if(k.includes('反馈'))return 'feedback';
    if(k.includes('模拟'))return 'filter';
    if(k.includes('供电')&&k.includes('地'))return 'decouple';
    return 'part';
  }
  if(/^R\d/.test(r)||p.pads.length===2&&/^(?:R\d{4}|RES[_-])/i.test(p.footprint||p.model)){
    if(k.includes('反馈'))return 'feedback';
    if(/分流|SHUNT|采样电阻|毫欧/i.test(t))return 'sense';
    if(k.includes('模拟'))return 'filter';
    return 'control';
  }
  if(/TVS|ESD|静电保护|TPD\dE\d/i.test(t+r))return 'esd';
  if(/^L\d/.test(r)||p.pads.length===2&&/^(?:IND-|L\d{4})/i.test(p.footprint)&&/\d\s*(?:[unpμ]H|亨)/i.test(t))return 'coil';
  if(/CRYSTAL|晶振|谐振器/i.test(t)||/^(X|Y|OSC)\d/.test(r)&&(k.includes('晶振')||frequency(p.value)))return 'crystal';
  if(/^LDO/.test(r)||/线性稳压|\bLDO\b|ME6211|AMS1117|XC6206/i.test(t))return 'ldo';
  if((k.includes('开关节点')&&k.includes('反馈'))||/降压转换器|开关稳压|\bBUCK\b|MP1584|LM2596/i.test(t))return 'buck';
  if(/STM32|CH32|ESP32|ATMEGA|GD32|单片机|微控制器|\bMCU\b|RP2040/i.test(t))return 'mcu';
  if(/运算放大|模数转换|OP-?AMP|采样芯片|传感器|温度检测|\bLMV?35[48]|\bMCP60[02]/i.test(t))return 'filter';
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
const order:Signal[]=['开关节点','自举','反馈','射频','晶振','差分','模拟','供电','时钟','复位','数字','普通','地'];
const sensitive=['模拟','反馈','晶振','复位'],noisy=['时钟','开关节点','自举'];
export const endName=(e:End)=>e.part.standalone?e.part.ref:e.part.ref+'.'+e.pad.num;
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
  readonly pads=new Map<string,End>();
  readonly roles=new Map<string,Role>();
  readonly links=new Map<string,Net[]>();
  readonly findings:Finding[]=[];
  readonly steps:Part[]=[];
  readonly routes:Net[]=[];
  readonly pending=new Set<string>();
  readonly stacked=new Set<string>();
  readonly padVias=new Map<string,number>();
  readonly leaders=new Map<string,End[]>();
  readonly placed=new Set<string>();
  readonly edgeOrigins=new Set<string>();
  private paths=new Map<Pad,Map<Pad,ReturnType<typeof linePath>>>();
  trace(a:End,b:End){
    const n=this.nets.get(a.pad.net);
    if(!n||n.name!==b.pad.net||!this.on(a.part)||!this.on(b.part)||
      !this.board.layers.includes(1)||!this.board.layers.includes(2))return;
    let paths=this.paths.get(a.pad);
    if(!paths){paths=new Map();this.paths.set(a.pad,paths);}
    if(!paths.has(b.pad))paths.set(b.pad,linePath(n,a.pad,a.part.layer,b.pad,b.part.layer,this.board.layers.length!==2));
    return paths.get(b.pad);
  }
  path(p:Part,e:End){
    const from=p.pads.find(a=>a.net===e.pad.net);
    return from?this.trace({part:p,pad:from},e):undefined;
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
      for(const a of p.pads){
        if(!a.id||this.pads.has(a.id))throw Error('焊盘标识缺失或重复，无法区分焊盘。请重新分析板图。');
        const end={part:p,pad:a};
        this.pads.set(a.id,end);
        if(!a.net)continue;
        const n=ensure(a.net);n.ends.push(end);links.add(n);
        if(st103(p)){
          const role:Record<string,Signal>={'3':'晶振','4':'晶振','5':'晶振','6':'晶振','7':'复位','32':'差分','33':'差分'};
          if(role[a.num]&&n.kind==='普通'&&Number(a.num)<8)n.kind=role[a.num];
        }
      }
      this.links.set(p.id,[...links]);
      const outline=board.outline;
      if(outline&&inside(outline,p))this.placed.add(p.id);
      else if(outline&&!outline.openPath&&p.pads.length>=2&&baseRole(p,[])==='port'&&
        p.pads.every(a=>inside(outline,a))&&p.pads.some(a=>a.net&&dist(a,p)<250)){
        this.placed.add(p.id);this.edgeOrigins.add(p.id);
      }else this.pending.add(p.id);
    }
    // A freshly imported stack can sit inside the outline. Treat coincident
    // origins on one face as a remaining placement task, not as finished work.
    const groups=new Map<string,Part[]>();
    for(const p of board.parts)if(this.on(p)&&!p.standalone){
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
    for(const n of this.nets.values()){
      if(n.kind!=='普通')continue;
      const has=(r:Role)=>n.ends.some(e=>this.role(e.part)===r);
      if(/_(SW|LX|PHASE)\d*$/i.test(n.name)&&has('coil')&&n.ends.some(e=>chipLike(this.role(e.part))))n.kind='开关节点';
      else if(/(?:^|_)LED_K$/i.test(n.name)&&n.ends.some(e=>/^PAM2804/i.test(e.part.model)&&e.pad.num==='5')&&
        n.ends.some(e=>/^R\d/i.test(e.part.ref)&&this.for(e.part).some(t=>t.kind==='地')))n.kind='反馈';
      else if(/(?:^|_)LED_A$/i.test(n.name)&&has('coil')&&has('port'))n.kind='供电';
      else if(/_SW$/i.test(n.name)&&has('switch')&&(has('bead')||n.ends.some(e=>/^C\d/.test(e.part.ref))))n.kind='供电';
      else if(/_PWR_MOD$/i.test(n.name)&&has('radio')&&n.ends.some(e=>/^R\d/.test(e.part.ref)))n.kind='供电';
    }
    identifyCircuits(this);
    for(const p of board.parts)if(/^[RC]/i.test(p.ref))this.roles.set(p.id,baseRole(p,this.for(p).map(n=>n.kind)));
    for(const p of board.parts)if(/^R\d/i.test(p.ref)&&p.pads.length===2&&this.for(p).length===2&&
      this.related(p).some(n=>n.kind!=='供电'&&n.ends.length===2&&n.ends.some(e=>this.role(e.part)==='light')))this.roles.set(p.id,'limit');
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
  // A supply net can also include a feedback pin. Prefer the nearby output
  // capacitor connection at the inductor, without merging the switch node.
  outputEnd(e:End){
    return this.role(e.part)==='coil'&&this.for(e.part).some(n=>n.kind==='开关节点'&&
      !n.ends.some(q=>/^(?:TPS61170|MT3608)/i.test(q.part.model)||/升压型/.test(q.part.value)))&&
      this.nets.get(e.pad.net)?.kind==='供电';
  }
  linkEnd(e:End){
    const p=e.part;
    return this.role(p)==='control'&&p.pads.length===2&&/^0(?:[.,]0+)?\s*(?:Ω|[rR]|ohms?)?$/i.test(p.value.trim())&&
      this.for(p).length===2&&this.for(p).every(n=>n.kind==='供电');
  }
  // Only tag the sense terminal when the package, pin and inductor path agree.
  senseOutput(e:End){
    const {part:p,pad:a}=e;
    const pin=/^TPS62825(?:33)?DMQ/i.test(p.model)&&p.pads.length===6&&a.num==='3'?'FB':
      /^ETA6098D3K/i.test(p.model)&&a.num==='6'?'BATS':undefined;
    if(!pin)return;
    const sw=this.for(p).find(n=>n.kind==='开关节点');
    const output=sw&&this.nets.get(a.net)?.ends.find(q=>!q.part.assembly&&this.outputEnd(q)&&this.for(q.part).includes(sw));
    if(output)return {pin,output};
  }
  related(p:Part){
    return this.for(p).filter(n=>n.kind!=='地').sort((a,b)=>Number(a.kind==='供电')-Number(b.kind==='供电')||a.ends.length-b.ends.length);
  }
  private assignAnchors(){
    const assigned=new Set<Pad>();
    // Account for already placed bypass capacitors before assigning the loose ones.
    for(const p of this.steps.slice().sort((a,b)=>Number(this.on(b))-Number(this.on(a)))){
      const r=this.role(p),dec=r==='decouple',ends:End[]=[];
      if(p.assembly||!['crystal','load','reset','feedback','decouple','coil','esd','limit','control','filter','part','sense'].includes(r))continue;
      for(const n of this.related(p)){
        if(dec?n.kind!=='供电':n.kind==='供电')continue;
        const origin=p.pads.find(a=>a.net===n.name)!;
        const rank=(e:End)=>{
          const other=this.role(e.part);
          if(r==='limit'&&other==='light'||r==='esd'&&other==='port')return 0;
          if(r==='control'&&other==='esd')return 5;
          if(r==='control'&&other==='port')return 2;
          if(chipLike(other)&&!(/^[RC]\d/i.test(e.part.ref)&&other==='filter'))return 1;
          if(other==='crystal')return 2;
          return 3;
        };
        const options=n.ends.filter(e=>e.part!==p&&!e.part.assembly&&this.role(e.part)!=='test'&&
          (!dec||!this.senseOutput(e))&&
          (!dec||this.role(e.part)!=='filter'||!(/^[RC]\d/i.test(e.part.ref)))&&
          (r!=='crystal'||chipLike(this.role(e.part))||this.role(e.part)==='coil')&&
          (!dec||chipLike(this.role(e.part))||this.on(p)&&(this.role(e.part)==='port'||this.outputEnd(e)||this.linkEnd(e))));
        const score=(e:End)=>(dec?0:rank(e)*1e6)+(!this.on(e.part)?1e5:0)
          +(dec&&assigned.has(e.pad)&&!this.on(p)?5e4:0)+(this.on(p)?dist(origin,e.pad):0);
        let best:End|undefined;
        for(const e of options)if(!best||score(e)<score(best))best=e;
        if(best){
          ends.push(best);
          if(dec){
            assigned.add(best.pad);
            const pad=best.pad;
            const groundPin=best.part.pads.filter(a=>ground(a.net)&&p.pads.some(q=>q.net===a.net)).sort((a,b)=>dist(a,pad)-dist(b,pad))[0];
            if(groundPin)ends.push({part:best.part,pad:groundPin});
          }
        }
        if(r!=='crystal'&&ends.length)break;
      }
      if(r==='crystal')ends.sort((a,b)=>Number(chipLike(this.role(b.part)))-Number(chipLike(this.role(a.part))));
      this.leaders.set(p.id,ends);
    }
  }
  readonly portIssues=new Map<string,string>();
  private inspect(){
    const add=(f:Finding)=>this.findings.push(f);
    const o=this.board.outline;
    for(const p of this.steps){
      const conflict=this.role(p)==='crystal'&&clockConflict(p);
      if(conflict)add({risk:0,title:p.ref+' 晶振频率标注与器件资料不一致',detail:conflict,part:p.id,source:'待确认'});
      if(!this.on(p)){
        if(o?.exact&&p.locked&&!this.stacked.has(p.id))add({risk:0,title:p.ref+' 锁定在板框外',detail:'先确认机械约束与锁定状态。',part:p.id,source:'板图'});
        continue;
      }
      const role=this.role(p);
      if(p.standalone)continue;
      if(this.edgeOrigins.has(p.id))add({risk:1,title:p.ref+' 封装原点在轮廓外',part:p.id,source:'待确认',
          detail:'焊盘中心均在可见轮廓内。核对插拔方向、板边铜间距及外壳悬伸，勿仅按原点移动接口。'});
      for(const a of p.pads){
        if(!a.rect||a.drill||!a.net||!ground(a.net)||Math.min(a.w,a.h)<40)continue;
        const count=this.nets.get(a.net)!.vias.filter(v=>{
          const q=rotate(offset(v,a),-a.angle);
          return Math.abs(q.x)<a.w/2&&Math.abs(q.y)<a.h/2;
        }).length;
        if(!count)continue;
        this.padVias.set(a.id,count);
        add({risk:1,title:p.ref+'.'+a.num+' 范围内有 '+count+' 个同网过孔',
          detail:(a.pasteDisabled?'默认锡膏开口已关闭，请在制造文件中确认另设的钢网开窗及孔边距。':'按过孔中心和矩形焊盘范围筛选。')+'核对塞孔、表面平整度和钢网开口，确认贴装时的吸锡风险。',
          part:p.id,net:a.net,source:'待确认'});
      }
      const port=portOf(p);
      if(port&&o?.exact&&!o.polygon.length){
        const blocks:Block[]=this.steps.filter(q=>q!==p&&this.on(q)&&(q.layer===p.layer||q.pads.some(a=>a.drill)||p.pads.some(a=>a.drill)))
          .map(q=>({ref:q.ref,box:occupied(q),part:q}));
        for(const box of this.board.keepouts){
          // A parsed free pad is already represented by its own box and side.
          if(box.padId&&this.parts.get(box.padId)?.standalone)continue;
          blocks.push({ref:box.padId?'独立焊盘':'禁布区',box});
        }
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
        if(d>120&&this.role(target.part)!=='port'){
          const xtal=role==='load'&&this.nets.get(a.net)?.ends.find(e=>this.role(e.part)==='crystal'&&this.on(e.part));
          const note=xtal?'到 '+endName(xtal)+' 的直距为 '+mm(dist(a,xtal.pad))+'。同时复核振荡回路和地端，避免只按芯片距离挪动电容。':
            role==='reset'?'优先让滤波贴近复位输入，按键仍可留在板边。':
            role==='decouple'?'同网邻近脚仅供对照，先确认电容服务的支路和实际回流路径。':'核对取样脚和反馈路径。';
          add({risk:1,title:p.ref+' 到 '+endName(target)+' 约 '+mm(d),detail:'中心直距超过 3.05 mm 经验筛选值。'+note,part:p.id,net:a.net,source:'经验'});
        }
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
  if(s.stacked.has(p.id))return '同面重叠';
  if(s.edgeOrigins.has(p.id))return '焊盘中心在板内，核对板边悬伸';
  if(o.openPath)return s.on(p)?'预览范围内，板框未闭合':'板框待确认';
  if(!s.on(p))return o.exact?'板框外':'位置待复核';
  const cx=mid(o),x=(p.x-cx.x)/dx(o),y=(p.y-cx.y)/dy(o);
  return (x<-.16?'左':x>.16?'右':'中')+(y<-.16?'下':y>.16?'上':'部');
}
