import type {CircuitIndex,Component} from './circuit';
import {Trace,type Pin,bridge,distinct,ground,high,id,label,net,signal} from './branch-context';
import {connections} from './explanations';
import {passiveValue} from './calculations';

const port=(c:Component)=>!bridge(c)&&(/HEADER|CONNECTOR|TERMBLOCK|CONN_|排针|接线端子/i.test(id(c))||/^(?:J|JP|CN|P)\d+$/i.test(c.ref));
const only=<T>(xs:T[])=>xs.length===1?xs[0]:undefined;
// This list belongs to the view, outside AnalysisContext and request bodies.
export function boardPaths(ix:CircuitIndex){
  const readings=[];
  for(const c of ix.components.values()){
    const path=devicePath(ix,c);
    if(!path)continue;
    readings.push({ref:c.ref,beginner:path.beginner,engineer:path.engineer});
    if(readings.length===3)break;
  }
  return readings.length?readings:undefined;
}

const clockPins=['LRCK','DIN','BCLK'] as const;

// Only explain a complete path. Rebuild from pin ownership on every read,
// including changed channel order, connector numbers and optional links.
export function devicePath(ix:CircuitIndex,c:Component){
  if(c.excluded||!/DRV8833|PCM51(?:0[012X]|22)|ADS1[01]15/i.test(id(c)))return;
  const pins=connections(ix,c),t=new Trace(ix,c,pins);
  const at=(s:string)=>only(pins.filter(p=>label(p)===s));
  const ref=(p:Pin)=>t.owner(p).ref;
  const pad=(p:Pin)=>ref(p)+'.'+p.endpoint.pin;
  const ports=(p:Pin)=>t.near(p,port);
  const samePort=(ps:Pin[])=>{
    const candidates=ports(ps[0]).map(a=>ps.map(p=>only(ports(p).filter(o=>t.owner(o)===t.owner(a)))))
      .filter(row=>row.every(p=>!!p)) as Pin[][];
    return only(candidates);
  };
  const pinGroup=(names:readonly string[])=>{
    const a=names.map(at);
    if(a.every(p=>!!p)&&distinct(...a)&&a.every(signal))return a;
  };
  if(/DRV8833/i.test(id(c))){
    const ab=pinGroup(['A_IN1','A_IN2','A_OUT1','A_OUT2','NSLEEP']);
    const vm=at('VM');
    if(!ab||!vm||ground(vm)||!distinct(vm,...ab))return;
    const [a,b,x,y,s]=ab;
    const ctl=samePort([a,b,s]),out=samePort([x,y]);
    const fet=only(t.near(vm,(o,p)=>label(p)==='S'&&/MOSFET-P|PMOS|P-CHANNEL/i.test(id(o))));
    if(!ctl||!out||!fet)return;
    const drain=t.by(t.owner(fet),/^D$/),gate=t.by(t.owner(fet),/^G$/);
    if(!drain||!gate||!ground(gate)||ground(drain)||!distinct(drain,gate,vm,...ab))return;
    const jack=only(ports(drain));
    if(!jack)return;
    const extra=ports(vm).some(p=>t.owner(p)===t.owner(ctl[0]))?ref(ctl[0])+' 还接有电源脚，别把它和控制脚混在一起。':'';
    return {
      beginner:ref(ctl[0])+' 上的控制线给 '+c.ref+' 发指令，电机接在 '+ref(out[0])+'。电机需要的电流从 '+ref(jack)+' 经开关管 '+ref(fet)+' 送到芯片。芯片按指令切换内部开关，改变电机两端的电压。控制线只需要传指令。'+extra,
      engineer:c.ref+' 驱动电机。供电从 '+pad(jack)+' 经 '+ref(fet)+' 到 '+net(vm)+' 和 '+pad(vm)+'。A 路输入 '+pad(ctl[0])+'→'+pad(a)+'、'+pad(ctl[1])+'→'+pad(b)+'。输出 '+pad(x)+'→'+pad(out[0])+'、'+pad(y)+'→'+pad(out[1])+'。先查 '+pad(ctl[2])+' 与 '+pad(s)+' 的 '+net(s)+'，低电平会让芯片休眠。',
      evidence:t.desc(drain,gate,vm,a,b,x,y,s,...ctl,...out,jack)
    };
  }
  if(/PCM51(?:0[012X]|22)/i.test(id(c))){
    const inputs=pinGroup(clockPins),outputs=pinGroup(['OUTL','OUTR']);
    const supply=at('AVDD');
    if(!inputs||!outputs||!supply||ground(supply)||!distinct(...inputs,...outputs,supply))return;
    const input=samePort(inputs);
    if(!input)return;
    // Some EDA imports keep the library type but drop the part value.
    // Still expose the topology, without guessing the missing R or C.
    const passive=(o:Component,k:'R'|'C')=>o.value?.trim()
      ?(passiveValue(o.value,k)||0)>0
      :(k==='R'?/(?:^|[_\s-])RESISTOR(?:[_\s-]|$)/i:/(?:^|[_\s-])CAP(?:ACITOR)?(?:[_\s-]|$)/i).test(o.model);
    const rc=(p:Pin)=>{
      const r=only(t.near(p,o=>/^R\d/.test(o.ref)&&!o.resistorSections&&passive(o,'R')));
      const far=r&&t.far(r);
      if(!r||!far||!signal(far))return;
      const output=only(ports(far).filter(o=>t.owner(o)===t.owner(input[0])));
      const cap=only(t.near(far,(o,q)=>/^C\d/.test(o.ref)&&passive(o,'C')&&!!t.far(q)&&ground(t.far(q)!)));
      if(cap&&output)return {r,far,cap,output};
    };
    const l=rc(outputs[0]),r=rc(outputs[1]);
    const bead=only(t.near(supply,o=>/FERRITE|磁珠/i.test(id(o))));
    const pre=bead&&t.far(bead);
    if(!l||!r||!bead||!pre||!high(pre)||!distinct(l.far,r.far,pre,supply,...inputs,...outputs))return;
    const known=[l,r].every(path=>t.owner(path.r).value?.trim()&&t.owner(path.cap).value?.trim());
    const effect=known?'，和电阻一起减弱变化很快的干扰。':'。图中缺少元件数值，滤掉多少干扰还要查电阻和电容的标注。';
    return {
      beginner:'数字音乐从 '+ref(input[0])+' 送进 '+c.ref+'。它把一个个数字变成随声音起伏的电压。沿左声道看，这个电压经过电阻 '+ref(l.r)+' 送到 '+pad(l.output)+'。电容 '+ref(l.cap)+' 从输出线接到地'+effect,
      engineer:c.ref+' 把数字音频转成左右声道电压。'+inputs.map((p,i)=>pad(input[i])+'→'+pad(p)+' '+label(p)).join('、')+'。左 '+pad(outputs[0])+' 经 '+ref(l.r)+' 到 '+pad(l.output)+'，右 '+pad(outputs[1])+' 经 '+ref(r.r)+' 到 '+pad(r.output)+'。模拟供电从 '+net(pre)+' 经 '+ref(bead)+' 到 '+net(supply)+' 和 '+pad(supply)+'。先测磁珠两侧供电，再核实输入时钟。'+(known?'':'导入数据缺少阻容值，请回查原图。'),
      evidence:t.desc(...inputs,...input,...outputs,l.far,r.far,l.output,r.output,l.cap,r.cap,pre,supply)
    };
  }
  const channels=pinGroup(['AIN0','AIN1','AIN2','AIN3']);
  const supply=at('VDD'),sda=at('SDA'),scl=at('SCL');
  if(!channels||!supply||!high(supply)||!sda||!scl||!distinct(...channels,supply,sda,scl))return;
  const paths=channels.flatMap(p=>t.near(p,bridge).flatMap(j=>{
    const far=t.far(j);
    if(!far||!signal(far)||!distinct(far,...channels,sda,scl))return [];
    const w=only(t.near(far,(o,q)=>label(q)==='WIPER'&&/TRIM|POT|电位器/i.test(id(o))));
    if(!w)return [];
    const ends=t.pinsOf(t.owner(w));
    return ends.length===3&&ends.some(ground)&&ends.some(v=>v.net===supply.net)?[{p,j,w}]:[];
  }));
  const path=only(paths);
  if(!path)return;
  const {p,j,w}=path;
  const check=/NC_TRACE/i.test(id(t.owner(j)))?'图上默认由铜线接通，实物要核对是否割断。':'实物要核对这处跳线是否接通。';
  const groups=ports(channels[0]).flatMap(a=>{
    const row=channels.map(q=>only(ports(q).filter(o=>t.owner(o)===t.owner(a))));
    if(row.every(q=>!!q))return [row];
    return [];
  }).sort((a,b)=>t.pinsOf(t.owner(a[0])).length-t.pinsOf(t.owner(b[0])).length);
  const comm=ports(sda).flatMap(a=>ports(scl).filter(b=>t.owner(a)===t.owner(b)).map(b=>[a,b]))
    .sort((a,b)=>t.pinsOf(t.owner(a[0])).length-t.pinsOf(t.owner(b[0])).length)[0];
  if(!groups.length||!comm)return;
  return {
    beginner:'旋钮 '+ref(w)+' 的两端接电源和地。转动它，中间脚的电压就会改变。电压通过跳线 '+ref(j)+' 送到 '+c.ref+' 的 '+net(p)+' 输入。芯片把测到的电压变成数字，主控读取这一通道时就能看到变化。'+check,
    engineer:c.ref+' 采集四路电压。'+groups[0].map((a,i)=>pad(a)+'→'+pad(channels[i])+' '+label(channels[i])).join('、')+'。'+pad(w)+' 经 '+ref(j)+' 接到 '+net(p)+'，同网还有 '+ports(p).map(pad).join('、')+'。'+check+'接外部信号前先检查是否与旋钮冲突。'+net(supply)+' 供给 '+pad(supply)+'。'+pad(comm[0])+' SDA，'+pad(comm[1])+' SCL。',
    evidence:t.desc(...channels,...groups[0],w,j,...ports(p),supply,sda,scl,...comm)
  };
}
