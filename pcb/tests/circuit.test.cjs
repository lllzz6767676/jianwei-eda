const test=require('node:test'),assert=require('node:assert/strict');
const {Study,endName}=require('../build/check/study');
const {readPart,readPad}=require('../build/check/readout');
const {RouteIndex}=require('../build/check/follow');
const {assemblyState}=require('../build/check/model');

const part=(ref,x,nets,model='',assembly)=>({
  id:ref,ref,model,assembly,x,y:0,footprint:'',value:'',layer:1,angle:0,locked:false,
  pads:nets.map((net,i)=>({id:ref+'.'+(i+1),net,num:String(i+1),x,y:i*24,w:16,h:16,rect:true,angle:0,drill:0}))
});
const board=(parts,tracks=[],vias=[])=>({name:'test',key:'test',parts,tracks,vias,layers:[1,2,15,16],
  outline:{left:0,right:1400,bottom:-500,top:500,radius:0,polygon:[],exact:true},
  keepouts:[],pours:[],pairs:[],widths:[],warnings:[]});
const pad=(s,id)=>readPad(s,s.pads.get(id));
const read=(s,id)=>readPart(s,s.parts.get(id));
const line=(id,x,x2,layer=1)=>({id,net:'DATA',layer,width:4,a:{x,y:0},b:{x:x2,y:0},arc:0});

test('三个 USB 通道独立推断，串阻只供追踪，选端和计长留在本段',()=>{
  const usb=k=>['DP','DM'].map(p=>k+'_'+p);
  const a=usb('USB_CONN'),b=usb('CPU_USB'),c=usb('MODEM_USB');
  const raw=board([part('J1',100,a,'USB'),part('U1',450,b,'ESP32'),part('U2',710,c,'ML307'),
    part('R1',200,[a[0],b[0]]),part('R2',230,[a[1],b[1]])]);
  const s=new Study(raw);
  for(const [plus,minus] of [a,b,c]){
    assert.equal(s.nets.get(plus).pair,minus);
    assert.equal(s.nets.get(minus).inferredPair,true);
  }
  const t=pad(s,'J1.1');
  assert.equal(endName(t.peer),'R1.1');
  assert.match(t.how,/按网名推测.*CPU_USB_DP.*U1\.1/);
  assert.equal(readPad(s,s.pads.get('J1.1'),'U1.1').peer,t.peer);
  raw.pairs=[[a[0],'OTHER']];
  assert.equal(new Study(raw).nets.get(a[0]).pair,'OTHER');
});
test('排除选装匹配位，保留同网串联端，另列射频口',()=>{
  const a='MODEM_RF_CHIP',b='MODEM_RF_ANT';
  const s=new Study(board([part('U1',100,[a],'ML307'),part('C1',130,[a,'GND'],'','excluded'),
    part('R1',250,[a,b]),part('J1',400,[b])]));
  assert.equal(endName(pad(s,'U1.1').peer),'R1.1');
  assert.match(pad(s,'U1.1').how,/MODEM_RF_ANT.*J1\.1/);
});
test('仅同层同网且点击焊盘内部时容忍微小栅格偏差，四层板不猜测跨层通路',()=>{
  const a=part('U1',100,['DATA']),b=part('U2',300,['DATA']);
  const raw=board([a,b],[line('grid',100.77,200),line('cross',85,120),line('back',100,200,2)]);
  const idx=new RouteIndex(raw),at=(id,x=100,net='DATA')=>idx.padAtTrack({primitiveId:id,net},{x,y:0});
  assert.equal(at('grid'),'U1.1');
  for(const hit of [at('cross'),at('back'),at('grid',115),at('grid',101,'OTHER')])assert.equal(hit,undefined);
  raw.tracks=[line('t1',100,200),line('t2',200,300)];
  assert.equal(pad(new Study(raw),'U1.1').route.length,200);
  raw.vias=[{id:'v',net:'DATA',x:200,y:0,diameter:18,drill:8}];
  b.layer=raw.tracks[1].layer=2;
  assert.equal(pad(new Study(raw),'U1.1').route,undefined);
});
test('偏心出线按实有线段计长，不虚接微小断点或过线',()=>{
  const a=part('U1',100,['DATA']),b=part('U2',300,['DATA']);
  a.pads[0].w=13.8;
  const raw=board([a,b],[line('start',102.73,200),line('end',200,300)]);
  const hit=()=>new RouteIndex(raw).padAtTrack({primitiveId:'start'},a);
  assert.equal(hit(),'U1.1');
  assert(Math.abs(pad(new Study(raw),'U1.1').route.length-197.27)<1e-9);
  raw.tracks[1].a.x+=.01;
  assert.equal(pad(new Study(raw),'U1.1').route,undefined);
  raw.tracks[0].a.x=104;
  assert.equal(hit(),undefined);
  raw.tracks=[line('tiny',100,101),line('rest',101,300)];
  assert.equal(pad(new Study(raw),'U1.1').route.length,200);
});
test('电感两侧区分开关、反馈取样和输出电容，缺失拓扑时不推断 FB',()=>{
  const raw=board([part('U1',100,['EN','','3V3','GND','DC_SW','VBAT'],'TPS6282533DMQR'),
    part('L1',190,['DC_SW','3V3']),part('C1',110,['3V3','GND'])]);
  const s=new Study(raw);
  assert.equal(pad(s,'U1.5').net.kind,'开关节点');
  assert.match(pad(s,'U1.3').how,/FB.*L1\.2/);
  assert.equal(endName(s.anchors(s.parts.get('C1'))[0]),'L1.2');
  raw.parts[1].pads[0].net='OTHER';
  assert.doesNotMatch(pad(new Study(raw),'U1.3').how,/FB/);
});
test('未列入 BOM 的晶振电容保留焊盘，不充当已装配负载',()=>{
  assert.equal(assemblyState({DNP:'YES'},false),'dnp');
  const s=new Study(board([part('U1',100,['RTC_OSCI','RTC_OSCO'],'PCF85063A'),
    part('Y1',150,['RTC_OSCI','RTC_OSCO']),part('C1',600,['RTC_OSCI','GND'],'',assemblyState({},false))]));
  assert.match(read(s,'Y1').what,/C1 未列入 BOM/);
  assert.match(read(s,'C1').what,/未装时/);
  assert.equal(endName(pad(s,'U1.1').peer),'Y1.1');
  assert.equal(s.findings.some(f=>f.part==='C1'),false);
});
test('背光反馈电阻和 ADC 分压滤波按实际邻接关系区分',()=>{
  const k='SCREEN_LED_K',m='VBAT_ADC',rail='VBAT_SENSE_SW';
  const s=new Study(board([part('U1',100,['EN','GND','BL_SW','VBAT',k],'PAM2804AAB010'),
    part('R1',130,[k,'GND']),part('U2',200,[m],'ESP32'),part('R2',250,[rail,m]),
    part('R3',290,[m,'GND']),part('C1',320,[m,'GND'])]));
  assert.equal(read(s,'R1').label,'背光取样电阻');
  assert.match(pad(s,'U1.5').how,/R1\.1/);
  assert.equal(read(s,'R2').label,'分压上臂');
  assert.equal(read(s,'R3').label,'分压下臂');
  assert.equal(read(s,'C1').label,'采样滤波电容');
  assert.match(pad(s,'U2.1').how,/R2、R3.*C1/);
});
