'use strict';
// These teaching schematics use the same netlists as the connection tests.
// The reader gets only part identities and wiring. No saved conclusions.
const fs=require('node:fs'),path=require('node:path');
const {version}=require('../extension.json');
const {projectHtml}=require('../build/test/src/project-data');
const {amp,mos,level}=require('./stage-examples.cjs');
const ink='#15354b',blue='#1461a2',teal='#087767',rust='#b4531e',gray='#496679';
function t(x,y,label,size=20,color=ink,anchor='start',weight=500){
  return '<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" text-anchor="'+anchor+'" font-weight="'+weight+'">'+label+'</text>';
}
const pin=(x,y,v)=>t(x,y,v,18,gray,'middle');
const tag=(x,y,v,color=teal)=>t(x,y,v,19,color,'middle',700);
const shape=(d,color=ink,fill='none',width=3)=>'<path d="'+d+'" fill="'+fill+'" stroke="'+color+'" stroke-width="'+width+'" stroke-linejoin="round" stroke-linecap="round"/>';
const part=(id,v)=>'<g data-component="'+id+'">'+v+'</g>';
const net=(id,d,color=teal)=>'<path data-net="'+id+'" d="'+d+'" fill="none" stroke="'+color+'" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>';
const dot=(x,y,c=teal)=>'<circle cx="'+x+'" cy="'+y+'" r="5.5" fill="'+c+'"/>';
const box=(x,y,w,h,bg,edge='none',r=8)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+bg+'" stroke="'+edge+'" stroke-width="2.5"/>';
const ground=(x,y)=>net('GND','M'+x+' '+y+'v12m-17 0h34m-27 7h20m-14 7h8',gray);
function resistor(x,y,id,value,vertical=false){
  return part(id,vertical?box(x-11,y-41,22,82,'#fff',ink,1)+t(x+24,y-4,id.toUpperCase(),21,ink,'start',700)+t(x+24,y+20,value,19,gray):
    box(x-41,y-11,82,22,'#fff',ink,1)+t(x,y-23,id.toUpperCase()+'  '+value,20,ink,'middle',700));
}
function frame(n,title,line,art,foot){
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 554" font-family="Microsoft YaHei, sans-serif">'+
    box(1,1,1038,552,'#fff')+box(25,21,54,41,teal)+t(52,50,'0'+n,23,'#fff','middle',700)+t(96,51,title,28,ink,'start',700)+
    t(1012,49,line,19,gray,'end')+shape('M26 80H1014','#d6e5ea','none',2)+art+
    box(26,485,988,49,'#eef6f8')+t(48,517,'试一试',20,teal,'start',700)+t(146,517,foot,20,ink)+'</svg>';
}
function opamp(inv){
  const input=inv?'SENSE':'GND',pos=inv?'VREF':'SENSE';
  return frame(inv?4:3,inv?'反相放大与采样':'同相放大与采样','输入变化 10 mV，输出会怎么变？',
    part('j1',box(28,208,101,211,'#f4f8fb',ink)+t(78,243,'J1',24,ink,'middle',700)+pin(78,278,inv?'信号':'地')+
      pin(78,374,inv?'基准':'信号')+shape('M115 275H129M115 371H129'))+
    net('+5V','M78 208V160M64 160H92',blue)+tag(78,147,'+5V',blue)+ground(78,419)+
    net(input,'M129 275H199',inv?teal:gray)+tag(166,252,input,inv?teal:gray)+resistor(240,275,'r1','10k')+
    net('FB_A','M281 275H422M337 275V135H489M337 206H453',rust)+dot(337,275,rust)+dot(337,206,rust)+tag(371,253,'FB_A',rust)+
    resistor(494,206,'r2','20k')+part('c1',shape('M489 114V156M499 114V156')+t(511,116,'C1  1nF',20,ink,'start',700))+
    net('AMP_OUT','M499 135H648V323H726M535 206H648M608 323H648',blue)+dot(648,206,blue)+dot(648,323,blue)+tag(679,357,'AMP_OUT',blue)+
    net(pos,'M129 371H422')+tag(227,351,pos)+
    part('u1',shape('M422 225V421L608 323Z',ink,'#f4f8fb')+t(440,284,'−',27)+t(440,379,'+',26)+
      t(478,330,'U1',25,ink,'start',700))+pin(500,359,'运放')+
    resistor(767,323,'r3','1k')+net('SAMPLE','M808 323H905M855 323V394')+dot(855,323)+tag(862,296,'SAMPLE')+
    part('u2',box(905,241,107,127,'#eff8f5',ink)+t(958,280,'U2',24,ink,'middle',700)+pin(958,330,'ADC1'))+
    part('c2',shape('M831 394H879M831 404H879')+t(892,397,'C2',21,ink,'start',700)+t(892,423,'100nF',19,gray))+
    net('GND','M855 404V428',gray)+ground(855,428),
    inv?'点 R1 看信号怎样进入负输入，再点 R2，把输出变化方向与上一页对照。':
      '点 R2 改变反馈，再沿蓝色输出线点 R3 和 C2，看信号如何到达 ADC1。');
}
function fet(p){
  const source=p?'+5V':'GND',a=p?228:342,b=p?342:228,s=p?180:390,d=p?390:180;
  const dz=p?1:-1;
  return frame(p?6:5,p?'P 沟道高边开关':'N 沟道低边开关','控制脚松开后，谁决定开关状态？',
    part('j1',box(840,181,147,197,'#f4f8fb',ink)+t(913,223,'J1',24,ink,'middle',700)+pin(913,253,'电源接口')+
      shape('M872 285H894M872 334H894')+t(906,293,'+5V',21,blue)+t(906,341,'GND',21,gray))+
    net('+5V','M638 130H784V285H872',blue)+tag(641,115,'+5V',blue)+net('GND','M638 440H784V334H872',gray)+ground(638,440)+
    part('u1',box(36,218,143,132,'#eff8f5',ink)+t(108,258,'U1',24,ink,'middle',700)+pin(108,292,'GPIO7')+pin(108,326,'主控'))+
    net('CTRL','M179 285H263')+tag(220,263,'CTRL')+resistor(304,285,'r4','100Ω')+
    net('GATE','M345 285H536M433 285V'+(p?273:297))+tag(486,p?322:262,'GATE')+dot(433,285)+
    resistor(433,p?232:338,'r5','10k',true)+
    net(source,'M433 '+(p?191:379)+'V'+s+'H638M638 '+a+'V'+(p?130:440),rust)+dot(638,s,rust)+tag(487,s+(p?-16:29),source,rust)+
    net('LOAD','M638 '+b+'V'+(d-41*dz)+'M638 '+(d+41*dz)+'V'+(p?440:130),blue)+
    resistor(638,d,'r6','1k',true)+tag(703,b+(p?3:13),'LOAD',blue)+
    part('q1',shape('M536 285H560M560 242V328M575 240V265M575 274V296M575 305V330M575 252H638V228M575 318H638V342M575 285H610V'+(p?252:318))+
      shape(p?'M583 278L597 285L583 292Z':'M597 278L583 285L597 292Z',ink,ink,2)+
      t(636,293,'Q1',25,ink,'start',700)+t(685,293,p?'PMOS':'NMOS',19,gray)+
      t(539,273,'G',18,teal)+t(611,242,p?'S':'D',18,gray)+t(611,345,p?'D':'S',18,gray)),
    '点 Q1 选栅极电平，再点 R5 看驱动释放时的偏置。比较 R4 和 R6 流过的电流。');
}
const sheets=[amp(),amp(true),mos(),mos(true)].map((d,i)=>{
  const id='s'+i,svg=i<2?opamp(i===1):fet(i===3);
  for(const c of d.components)if(!svg.includes('data-component="'+c.id+'"'))throw Error(c.ref);
  for(const n of d.nets)if(!svg.includes('data-net="'+n.id+'"'))throw Error(n.id);
  return {id,name:['03 同相放大','04 反相放大','05 低边开关','06 高边开关'][i],...d,
    pages:[{id:'page'+i,name:i<2?'采样前端':'栅极驱动',svg,startObject:i<2?'component:r2':'component:q1',
      note:'教学简图 · 省略芯片供电脚，点位号或连线查网表。引脚号仅用于本示例。'}]};
});

// A real public circuit, using the original terminal numbers, package
// identities and nets. The picture is a focused redraw of the two channels.
function uno(){
  const original=require('../examples/uno-rev3/original.netlist.json');
  const ix=require('../build/test/src/circuit').parseJlcNetlist(JSON.stringify(original));
  const {source}=original;
  const contact=(ref,pin,expected)=>{
    const c=ix.componentFor('',ref);
    const n=ix.netsFor(c.id).filter(n=>n.endpoints.some(e=>e.componentId===c.id&&e.pin===pin));
    if(n.length!==1||n[0].id!==expected||c.id!==ref)throw Error('UNO 接线已变 '+ref+'.'+pin);
  };
  for(const [ref,pins] of Object.entries({U5:['GATE_CMD','+3V3','CMP','GND','SCK','L13','L13','+5V'],
    T1:['USBVCC','+5V','GATE_CMD'],RN1:['CMP','CMP',,,,, 'GND','VIN'],RN2:['N$1',,,,,,,'L13']}))
    pins.forEach((n,i)=>contact(ref,String(i+1),n));
  contact('L','A','N$1');contact('L','C','GND');
  const unit=(top,letter,a,b,c,caption)=>part('U5',box(350,top,178,128,'#eff8f5',ink)+
    t(439,top+31,'U5'+letter,23,ink,'middle',700)+t(361,top+54,a+'  +',18,teal)+t(361,top+103,b+'  −',18,teal)+
    t(518,top+71,'OUT '+c,17,teal,'end')+t(448,top+107,caption,19,ink,'middle',700));
  const svg=frame(1,'UNO Rev3 的双运放','同一颗 U5，为什么一半接电源，一半接灯？',
    tag(60,149,'VIN')+net('VIN','M29 166H114')+
    part('RN1',box(114,155,82,22,'#fff',ink,1)+t(155,141,'RN1A  10k',19,ink,'middle',700))+
    net('CMP','M196 166H350M249 166V197',rust)+tag(276,148,'CMP',rust)+dot(249,166,rust)+
    part('RN1',box(238,197,22,61,'#fff',ink,1)+t(224,218,'RN1B',19,ink,'end',700)+t(224,241,'10k',18,gray,'end'))+
    ground(249,258)+tag(309,245,'+3V3',blue)+net('+3V3','M282 215H350',blue)+unit(118,'A','3','2','1','比较')+
    net('GATE_CMD','M528 183H703',blue)+tag(614,165,'GATE_CMD',blue)+
    part('T1',box(703,116,161,144,'#f5f8fb',ink)+t(782,152,'T1',22,ink,'middle',700)+t(715,190,'3  G',18,teal)+
      t(852,159,'D  1',18,teal,'end')+t(852,236,'S  2',18,teal,'end')+pin(779,215,'P 沟道'))+
    net('USBVCC','M864 153H996')+tag(936,136,'USBVCC')+net('+5V','M864 230H996',blue)+tag(938,214,'+5V',blue)+
    shape('M32 300H1008','#dae6eb','none',2)+unit(324,'B','5','6','7','跟随')+
    tag(85,353,'SCK')+net('SCK','M35 372H350')+net('L13','M528 389H677M599 389V459H298V421H350',blue)+
    dot(599,389,blue)+tag(593,370,'L13',blue)+
    part('RN2',box(677,378,82,22,'#fff',ink,1)+t(718,365,'RN2A  1k',19,ink,'middle',700))+
    net('N$1','M759 389H839')+part('L',shape('M839 370V408L874 389Z M875 370V408',ink,'#dff4ec')+
      shape('M858 368l13 -13m-6 0h6v6M875 368l13 -13m-6 0h6v6',teal,'none',2)+t(858,437,'L  指示灯',20,ink,'middle',700))+
    net('GND','M875 389H968V411',gray)+ground(968,411),
    '点 T1 看谁决定它的通断，点 U5 看同一封装里的两路任务。分压和限流用到了不同的排阻。');
  return {id:'uno',name:'01 UNO Rev3',components:[...ix.components.values()],nets:[...ix.nets.values()],
    pages:[{id:'uno-detail',name:'双运放',svg,startObject:'component:U5',note:'Arduino UNO Rev3 · CC BY-SA 4.0 · 按原网表重绘局部功能图，省略供电引脚、测试点与其他支路。'}],
    references:[{title:'硬件来源与许可',items:[
      {text:'Arduino UNO Rev3（A000066）。原始设计由 Arduino 发布，本页网表转换与局部重绘沿用原许可。',url:source.schematic,link:'原厂 CAD'},
      {text:'点击元件可查看原图中省略的端点信息。',url:source.licenseUrl,link:'CC BY-SA 4.0'}]}]};
}
function levelSheet(){
  const data=level();
  const row=(y,q,left,right,key,what)=> {
    const a=key+'_L',b=key+'_H';
    return net(a,'M165 '+y+'H428M300 '+y+'v-32')+dot(300,y)+tag(223,y-13,a)+
      net(b,'M612 '+y+'H875M740 '+y+'v-32',blue)+dot(740,y,blue)+tag(810,y-13,b,blue)+
      resistor(300,y-73,left,'4.7k',true)+resistor(740,y-73,right,'10k',true)+
      net('+3V3','M300 '+(y-114)+'v-12M286 '+(y-126)+'h28')+tag(300,y-137,'+3V3')+
      net('+5V','M740 '+(y-114)+'v-12M726 '+(y-126)+'h28',blue)+tag(740,y-137,'+5V',blue)+
      net('+3V3','M520 '+(y-59)+'v-30M506 '+(y-89)+'h28')+tag(520,y-101,'+3V3')+
      part(q,box(428,y-59,184,91,'#fff7ec',rust)+t(509,y-68,q.toUpperCase()+' · '+what,19,rust,'end',700)+
        t(440,y+6,'S',21,teal)+t(600,y+6,'D',21,blue,'end')+t(520,y-34,'G',20,rust,'middle',700)+
        t(520,y+7,'BSS138',21,ink,'middle',700));
  };
  const device=(x,ref,title,rail)=>part(ref,box(x,173,130,282,'#edf5fa',ink)+
      t(x+65,207,ref.toUpperCase(),23,ink,'middle',700)+pin(x+65,259,'SCL')+pin(x+65,422,'SDA')+
      t(x+65,318,title,22,ink,'middle',700)+pin(x+65,349,rail));
  const art=device(35,'u1','主控','3.3 V')+device(875,'u2','传感器','5 V')+
    row(252,'q1','r1','r2','SCL','时钟')+row(415,'q2','r3','r4','SDA','数据')+
    net('+3V3','M100 173V149M86 149H114')+tag(100,137,'+3V3')+net('+5V','M940 173V149M926 149H954',blue)+tag(940,137,'+5V',blue)+
    net('GND','M100 455V470H940V455',gray)+dot(520,470,gray)+tag(562,464,'GND',gray);
  const svg=frame(2,'两条线，两个电压','3.3 V 主控怎样和 5 V 传感器通信？',art,
    '点 Q1 让时钟线从两端分别拉低，再点 R2 追踪松开后高电平从哪来。');
  for(const c of data.components)if(!svg.includes('data-component="'+c.id+'"'))throw Error(c.ref);
  for(const n of data.nets)if(!svg.includes('data-net="'+n.id+'"'))throw Error(n.id);
  return {id:'shift',name:'02 I²C 电平转换',...data,pages:[{id:'two-rails',name:'两侧上拉',svg,startObject:'component:q1',
    note:'教学简图 · 以功能框表示 N 沟道 MOS 管。两侧共地，假设均为开漏接口且导通条件满足。'}]};
}
sheets.unshift(uno(),levelSheet());
const data={id:'stages-'+version,title:'见微 · 读懂这颗器件为什么在这里',schematics:sheets,
  start:{schematic:'uno',page:'uno-detail',object:'component:U5',mode:'beginner'}};
const out=path.resolve('build','dist','v'+version,'jianwei-stages.html');
fs.mkdirSync(path.dirname(out),{recursive:true});
// Keep the lesson focused on reading. The optional assembly workspace is still available.
const lesson=fs.readFileSync('dist/project-template.html','utf8')
  .replace('<span>原理图点读与装配取舍</span>', '<span>原理图点读　·　沿接线理解电路</span>')
  .replace('<section class="plan-sheet">','<details class="plan-sheet"><summary style="cursor:pointer">扩展练习　·　装配复核与方案保存</summary>')
  .replace('<div id="assembly-list"></div></section>', '<div id="assembly-list"></div></details>');
if(!lesson.includes('<details class="plan-sheet">')||!lesson.includes('id="assembly-list"></div></details>'))throw Error('教学页模板变化');
fs.writeFileSync(out,projectHtml(lesson,data));
console.log(out);
