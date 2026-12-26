import { Part, dist, mm, widthText } from './model';
import { portOf } from './edge';
import { Study, Net, Role, Signal, roles, st103, endName, pinName, lengthText } from './study';

const placement:Record<Role,[string,string]> = {
  test:['留出针床或探头接触空间，检查所在面和阻焊开窗。','测试点是测量位置，先查测试治具要求。'],
  bead:['放在供电分区的入口，两端滤波元件靠近相关负载。','按工作电流核对直流压降和实际阻抗。'],
  mic:['先对齐外壳声孔和密封圈，再核对声孔禁布区。','声道、板孔及装配方向会影响拾音。'],
  switch:['紧凑排列输入、输出电容，预留开关和负载的载流路径。','先分清受控电源与上游母线。'],
  translator:['放在两个电压域之间，旁路电容分别贴近供电脚。','核对信号方向、使能和上电次序。'],
  rtc:['先安排低频晶振，再给备用供电和通信线留空间。','振荡引脚容易受到相邻快速信号干扰。'],
  monitor:['取样电阻和定时电容靠近各自引脚，避免大电流路径。','先分清取样、定时与复位输出。'],
  charger:['按输入、开关节点和电池端安排器件，给大电流回路及散热留空间。','充电电流设定脚与功率节点需要分别处理。'],
  hole:['先按外壳图纸固定孔位，给螺钉头、垫片和工具留空。','孔位决定可用面积，应先于电气布局确认。'],
  radio:['先按模组图纸确定板边方向和天线净空，再摆周边器件。','铜皮、金属和外壳会改变天线性能，净空按具体模组核对。'],
  port:['对齐外壳或底板，插口朝外，保留插拔空间。','先固定机械位置，再为相连芯片留出走线通道。'],
  button:['放在手指能按到的位置，确认按键行程。','按键由结构决定，复位滤波电容可单独靠近芯片。'],
  mcu:['旋转主控，给晶振、电源脚和通信引脚留出线空间。','固定接口后再定朝向，可减少交叉和后续换层。'],
  chip:['让相连的接口和外围器件面对各自引脚。','给供电、地和关键信号各留出口，减少折返。'],
  ldo:['安排在输入与负载之间，输入和输出电容分靠各自引脚。','缩短供电回路，按功耗给散热留空间。'],
  buck:['先摆输入陶瓷电容靠近 VIN 和功率地，再按手册排电感与反馈。','高频开关电流经过的回路要小，开关节点会干扰采样。'],
  crystal:['和两只负载电容一起摆，优先靠近振荡引脚。','短连接能减少寄生电容与干扰，检查是否还引到其他接口。'],
  load:['放在晶振与对应振荡脚之间，接地端走短。','额外引线也会改变晶振看到的负载。'],
  reset:['把滤波电容留在复位输入旁，地端就近接地。','电容在芯片输入旁，更有利于滤掉沿线窜入的干扰。'],
  decouple:['电源端朝供电脚，地端朝就近的地连接。','芯片突然需要电流时，供电和回流这一圈越小越好。'],
  coil:['先核对电感用途。若为降压电感，紧邻开关脚，给散热留空。','开关节点要紧凑，避免影响反馈和弱信号。'],
  esd:['放在外部接口旁，进板信号先经过保护焊盘。','缩短泄放通路，防止长支路削弱保护。'],
  feedback:['分压和补偿件靠近反馈脚，从规定的输出点单独取样。','反馈线容易受开关干扰，可能引起稳压波动。'],
  sense:['放在被测电流路径上，测量线从焊盘独立引出。','避免大电流铜线的压降混进测量值。'],
  filter:['让输入侧朝向信号源，采样或滤波件紧凑排列。','高阻和小信号路径对附近快速翻转的电压敏感。'],
  light:['放在看得到的位置，核对灯罩、极性和丝印。','先满足可见性，把安静区域留给晶振和模拟输入。'],
  limit:['跟着对应指示灯摆，给关键线路让路。','串联限流支路的位置通常比晶振和去耦灵活。'],
  control:['先认清两端用途，再靠近对应控制脚或接口。','上拉、串联和反馈电阻的摆法不同，确认用途后再定方向。'],
  part:['沿实际接线靠近相关器件，给关键引脚让路。','暂未确定专门用途，请按手册与接线核对。']
};
const rules:Record<Signal,[string,string,string]>={
  '自举':['让自举电容紧靠驱动芯片的自举端和开关端，缩短充放电回路。','按驱动芯片手册核对脉冲电流路径。','远离反馈、采样与晶振支路。'],
  '射频':['沿馈线依次核对匹配元件和天线端，保持参考面连续。','用实际叠层和射频阻抗目标复核线宽与地间距。','减少支路和换层，避开电感及开关节点。'],
  '地':['优先使用连续地铜，检查狭窄连接和孤岛。','结合返回电流核对有效铜宽。','避免在快速信号下方横切地铜。'],
  '供电':['先找电源入口和负载，主干与支路分开算。','按电流、铜厚、温升与压降定宽。','避开采样回路，检查换层过孔和最窄处。'],
  '开关节点':['按手册缩短开关脚到电感的路径，控制铜面面积。','按峰值电流、散热和参考布局选择。','远离反馈、晶振、复位及模拟输入。'],
  '反馈':['从指定输出采样点单独引回，缩短分压中点至反馈脚的走线。','按芯片手册及项目规则核对。','避开电感、SW 铜皮和脉冲电流路径。'],
  '晶振':['引脚到晶体尽量短，减少支路和换层，按手册处理地。','优先短直，避免无意义的等长绕线。','远离 SW、快速时钟和 PWM。'],
  '差分':['成对同层，保持间距与参考面连续，核对支路及换层。','用实际叠层和目标阻抗反算线宽及间距。','避开地缝、开关节点和其他快速信号。'],
  '模拟':['前端到采样脚短直，必要时成对取样。','核对输入阻抗、滤波器和地参考。','远离 PWM、时钟、开关电感和大电流回路。'],
  '复位':['滤波放在芯片端，避免与快速信号长距离并行。','优先降低耦合。','避开时钟、PWM 及开关节点。'],
  '时钟':['优先短直并保持下方参考面连续，换层处检查回流。','根据边沿和长度复核阻抗及端接。','绕开晶振、复位和弱信号。'],
  '数字':['从驱动端到接收端，缩短分支，先保证返回路径。','仅适用于短距离、低速、低电流。','避开晶振和高阻输入。'],
  '普通':['先核对用途与电流，再确定路径。','确认是低速小信号后再用普通规则。','核对相邻时钟、开关节点与敏感输入。']
};
export function routeAdvice(n:Net){
  const [how,note,avoid]=rules[n.kind];
  const low=['复位','数字','晶振','模拟','时钟'].includes(n.kind);
  const w=n.rule?.def;
  const start=low&&w?'工程默认 '+widthText(w)+'。':
    n.kind==='差分'&&/USB|^D[+-]/i.test(n.name)?'若为 USB 2.0，常见差分目标 90 Ω。':'';
  return {how,width:start+note,avoid};
}
export function partAdvice(s:Study,p:Part){
  const r=s.role(p),pins=s.anchors(p),near=pins.map(endName).join('、');
  const [action,why]=placement[r];
  let where=near?'靠近 '+near+'。':'';
  if(r==='mcu'||r==='chip'){
    const ns=s.for(p);
    const legs=(kind:Signal)=>ns.filter(n=>n.kind===kind).flatMap(n=>n.ends.filter(e=>e.part===p).map(e=>e.pad.num)).slice(0,6).join('、');
    if(legs('晶振'))where+='为 '+legs('晶振')+' 脚附近预留晶振区。';
    if(legs('差分'))where+='让 '+legs('差分')+' 脚朝向接口通道。';
  }
  if(r==='decouple'&&pins[0]&&s.role(pins[0].part)==='port')where='邻近候选为 '+near+'，先确认电容是否服务接口。';
  if(p.locked)where='已锁定，先核对固定位置。'+where;
  const highlight=s.related(p);
  const focus=highlight.find(n=>['开关节点','晶振','差分','反馈','复位','模拟'].includes(n.kind))||highlight[0]||s.for(p)[0];
  const path=pins.map(e=>{
    const a=p.pads.find(a=>a.net===e.pad.net)!;
    const known=s.on(p)&&s.on(e.part);
    const route=s.path(p,e);
    return p.ref+'.'+a.num+' → '+pinName(e)+(known?' · 直距 '+mm(dist(a,e.pad)):' · 待定位')+(route?' · 可见线段 '+mm(route.length):'');
  });
  const avoidRole=['decouple','reset','load','crystal','feedback','sense','filter'].includes(r);
  const others=s.routes.filter(n=>!s.for(p).includes(n)&&
    (avoidRole?['时钟','开关节点']:['晶振','反馈','模拟']).includes(n.kind));
  const priority=(n:Net)=>n.ends.reduce((d,e)=>Math.min(d,dist(e.pad,p)),Infinity);
  if(s.on(p))others.sort((a,b)=>priority(a)-priority(b));
  const avoid=others.slice(0,3).map(n=>n.name).join('、');
  const extra=['decouple','reset'].includes(r)?'两端都要短，检查邻近的接地路径。':
    r==='port'&&p.pads.some(a=>a.drill)&&p.pads.length>8?'先给电源和关键网络留通道，核对底板孔距和 1 脚方向。':
    r==='crystal'||r==='load'?rules['晶振'][0]:r==='limit'?'确认小电流后，按普通信号规则走线。':focus?routeAdvice(focus).how:'先核对焊盘网络。';
  return {where:where+action,why,path,focus,extra,avoid:avoid?'优先避开 '+avoid+'。':focus?routeAdvice(focus).avoid:'请先确认连接关系。'};
}
export const docs={
  fc135:['EPSON Q13FC13500005 · 频率与料号','https://www.lcsc.com/product-detail/Crystals_Seiko-Epson-Q13FC13500005_C841881.html'],
  tps54540:['TI · TPS54540 自举与反馈','https://www.ti.com/lit/ds/symlink/tps54540.pdf'],
  tps61170:['TI · TPS61170 升压转换','https://www.ti.com/product/TPS61170'],
  tja1044:['NXP · TJA1044 CAN 收发器','https://www.nxp.com/products/TJA1044'],
  ch340:['沁恒 · CH340 USB 转串口','https://www.wch.cn/products/CH340.html'],
  espS3:['乐鑫 · ESP32-S3 PCB 布局','https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32s3/pcb-layout-design.html'],
  txu:['TI · TXU0101 电平转换','https://www.ti.com/product/TXU0101'],
  tps62825:['TI · TPS62825 降压转换','https://www.ti.com/product/TPS62825'],
  tps2553:['TI · TPS2553-1 配电开关','https://www.ti.com/product/TPS2553-1'],
  rtc:['NXP · PCF85063A 实时时钟','https://www.nxp.com/products/PCF85063A'],
  shouhan:['首韩 Type-C 16PIN 2MD (073) · 尺寸图，第 1 页','https://atta.szlcsc.com/upload/public/pdf/source/20250421/4251387FDD0B70FDBB4F5FD36EE975AA.pdf#page=1'],
  stm:['STM32F103x8/B 引脚与复位 · 图 8、31','https://www.st.com/resource/en/datasheet/stm32f103c8.pdf'],
  supply:['ST AN2586 · §6.4 去耦','https://www.st.com/resource/en/application_note/an2586-stm32-hardware-design-guidelines-stmicroelectronics.pdf#page=21'],
  osc:['ST AN2867 · 振荡器布局','https://www.st.com/resource/en/application_note/cd00221665-oscillator-design-guide-for-stm8afals-stm32-mcus-and-mpus-stmicroelectronics.pdf'],
  usb:['TI SWCA124 · USB 2.0 布线参考','https://www.ti.com/lit/an/swca124/swca124.pdf#page=2'],
  buck:['TI SNVA721A · 降压布局示例','https://www.ti.com/lit/an/snva721a/snva721a.pdf'],
  esd:['TI SLVA680A · 接口保护','https://www.ti.com/lit/an/slva680a/slva680a.pdf'],
  return:['TI SCAA082A · 回流与串扰','https://www.ti.com/lit/an/scaa082a/scaa082a.pdf'],
  copper:['ADI · 铜线直流电阻估算','https://www.analog.com/en/resources/technical-articles/layout-considerations-for-nonisolated-dcdc-converters.html'],
  stack:['嘉立创 · 叠层及阻抗计算','https://jlcpcb.com/pcb-impedance-calculator']
};
export function references(s:Study,p?:Part,n?:Net){
  const role=p&&s.role(p), kinds=n?[n.kind]:p?s.for(p).map(n=>n.kind):[];
  const stm=p&&st103(p)||p&&s.anchors(p).some(e=>st103(e.part))||n&&n.ends.some(e=>st103(e.part));
  const items:string[][]=[];
  const attached=p?[p]:n?n.ends.map(e=>e.part):[];
  if(attached.some(a=>/^Q13FC13500005$/i.test(a.model)))items.push(docs.fc135);
  if(attached.some(a=>/^TPS54540/i.test(a.model)))items.push(docs.tps54540);
  if(attached.some(a=>/^TPS61170/i.test(a.model)))items.push(docs.tps61170);
  if(attached.some(a=>/^TJA1044/i.test(a.model)))items.push(docs.tja1044);
  if(attached.some(a=>/^CH340/i.test(a.model)))items.push(docs.ch340);
  if(attached.some(a=>/ESP32-S3/i.test(a.model)))items.push(docs.espS3);
  if(attached.some(a=>/TXU0101/i.test(a.model)))items.push(docs.txu);
  if(attached.some(a=>/TPS62825/i.test(a.model)))items.push(docs.tps62825);
  if(attached.some(a=>/TPS2553.*-1/i.test(a.model)))items.push(docs.tps2553);
  if(attached.some(a=>/PCF85063A/i.test(a.model)))items.push(docs.rtc);
  if(p&&portOf(p)?.kind==='usb'&&portOf(p)?.known)items.push(docs.shouhan);
  if(stm)items.push(docs.stm,docs.supply);
  if(kinds.includes('晶振')&&stm)items.push(docs.osc);
  if(kinds.includes('差分')){
    if(/USB|^D[+-]/i.test(n?.name||p?.ref||''))items.push(docs.usb);
    items.push(docs.stack);
  }
  if((role==='buck'||kinds.includes('反馈'))&&!attached.some(a=>/^TPS61170|^IP6559/i.test(a.model)))items.push(docs.buck);
  if(role==='esd')items.push(docs.esd);
  if(kinds.includes('供电'))items.push(docs.copper);
  return [...items,docs.return];
}
export function voltageDrop(amps:number,length:number,copper:number,width:number,budget:number){
  if(![amps,length,copper,width,budget].every(x=>Number.isFinite(x)&&x>0&&x<=1e6))return;
  // 20 °C copper. length and width in mm, copper in µm, budget in mV.
  const factor=17.241*amps*length/copper;
  if(!Number.isFinite(factor/width)||!Number.isFinite(factor/budget))return;
  return {drop:factor/width,required:factor/budget};
}
export function changes(before:Study,current:Study){
  const diff:string[]=[];
  for(const p of current.steps){
    const prev=before.parts.get(p.id);
    if(!prev){diff.push(p.ref+' 新增');continue;}
    if(!before.on(prev)&&current.on(p)){
      diff.push(p.ref+' 已移入板框 · '+p.angle+'°');continue;
    }
    if(dist(p,prev)>.01||prev.angle!==p.angle||prev.layer!==p.layer)
      diff.push(p.ref+' 平移 '+mm(dist(p,prev))+'，'+prev.angle+'° → '+p.angle+'°'+(prev.layer!==p.layer?'，换面':''));
  }
  for(const p of before.steps)if(!current.parts.has(p.id))diff.push(p.ref+' 移除');
  for(const n of current.routes){
    const old=before.nets.get(n.name);if(!old){diff.push(n.name+' 新增');continue;}
    if(Math.abs(old.length-n.length)>.01||n.vias.length!==old.vias.length||lengthText(n)!==lengthText(old))
      diff.push(n.name+' · '+lengthText(old)+' → '+lengthText(n));
  }
  for(const n of before.routes)if(!current.nets.has(n.name))diff.push(n.name+' 移除');
  const a=new Set(before.findings.map(f=>f.title)),b=new Set(current.findings.map(f=>f.title));
  for(const title of a)if(!b.has(title))diff.push('不再提示 · '+title);
  for(const title of b)if(!a.has(title))diff.push('新增提示 · '+title);
  return diff;
}
export function partCount(s:Study,ids?:Set<string>){
  const rows=s.steps.filter(p=>!ids||ids.has(p.id)),n=rows.filter(p=>p.standalone).length;
  return (rows.length-n)+' 件'+(n?' + '+n+' 个独立焊盘':'');
}
export function report(s:Study,prev?:Study){
  const {board:b}=s;
  return ['见微 PCB 点读 · '+b.name,partCount(s)+' · '+s.nets.size+' 个网络 · 板框外或待定位 '+partCount(s,s.pending),
    '几何初查。未求解回流、阻抗、载流温升或 EMC。投板前需在 EDA 重铺铜、运行 DRC 并核对结构。',...b.warnings,
    '', '待复核',...s.findings.map(f=>'['+f.source+'] '+f.title+'  '+f.detail),
    '', '与本次基线比较',...(prev?changes(prev,s):[]),
    '', '布局顺序',...s.steps.map((p,i)=>(i+1)+'. '+p.ref+' · '+roles[s.role(p)]+' · '+partAdvice(s,p).where),
    '', '网络清单',...s.routes.map(n=>n.name+' · '+n.kind+' · '+lengthText(n)+' · '+routeAdvice(n).width),
    '', '参考资料',...Object.values(docs).map(x=>x.join('  '))].join('\n');
}
