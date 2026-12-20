const test=require('node:test'),assert=require('node:assert/strict');
const {parseBoard,clockConflict,clockRating,inside}=require('../build/check/model');
const {Study}=require('../build/check/study');
const {readPad,readPart}=require('../build/check/readout');
const {facts,validate,request,models}=require('../build/check/reviewer');
const {borderPiece,joinBorders}=require('../build/check/outline');
const part=(ref,x,nets,model='',footprint='',value='')=>({
  id:ref,ref,x,y:200,layer:1,angle:0,locked:false,model,footprint,value,
  pads:nets.map((net,i)=>({id:ref+'.'+(i+1),num:String(i+1),net,x,y:200+i*24,w:16,h:16,drill:0,angle:0,rect:true}))
});
const data=(parts,pairs=[])=>({name:'sample',key:'test',parts,tracks:[],vias:[],layers:[1,2],
  outline:{left:0,right:1200,top:1000,bottom:0,polygon:[],radius:0,exact:true},keepouts:[],pours:[],pairs,widths:[],warnings:[]});
const pad=(s,id)=>readPad(s,s.pads.get(id));
const read=(s,id)=>readPart(s,s.parts.get(id));
const atom=(type,id,b)=>JSON.stringify({type,id})+'||'+JSON.stringify(b)+'|';
function fixture(paths,override=false){
 const rows=[atom('DOCHEAD','',{docType:'DEVICE',uuid:'d'}),atom('META','m',{attributes:{Footprint:'f',Value:'10K'}}),
 atom('DOCHEAD','',{docType:'FOOTPRINT',uuid:'f'}),atom('META','m',{title:'R0603'}),
 atom('PAD','b',{num:'1',centerX:0,centerY:0,defaultPad:{width:20,height:30}}),
 atom('DOCHEAD','',{docType:'PCB',uuid:'pcb'}),atom('COMPONENT','x',{x:100,y:100,layerId:1}),
 atom('ATTR','a',{parentId:'x',key:'Device',value:'d'}),atom('ATTR','z',{parentId:'x',key:'Designator',value:'R1'}),
 atom('PAD_NET','["PAD_NET","x","1","b"]',{padNet:'SIG'})];
 if(override)rows.push(atom('ATTR','q',{parentId:'x',key:'Footprint',value:'gone'}));
 for(const [i,path]of paths.entries())rows.push(atom('POLY','s'+i,{layerId:11,width:8,path}));
 return rows.join('\n');
}
test('无实例封装时解析器件 UUID，显式覆盖丢失时拒绝串用库封装',()=>{
 const b=parseBoard(fixture([]),'sample');
 assert.equal(b.parts[0].footprint,'R0603');assert.equal(b.parts[0].pads[0].net,'SIG');
 assert.equal(b.parts[0].value,'10K');
 assert.throws(()=>parseBoard(fixture([],true),'sample'),/缺少封装/);
});
test('以绘图起点旋转矩形，九十度和一百八十度的板内判定正确',()=>{
 for(const path of [['R',400,0,400,250,180,20],['R',0,0,250,400,90,20]]){
  const b=parseBoard(fixture([path]),'sample');
  assert(inside(b.outline,{x:300,y:200}));assert(!inside(b.outline,{x:1,y:1}));
  assert.equal(new Study(b).pending.size,0);
 }
});
test('乱序圆角与分段板框能拼合，T 接点和较大缺口不伪造闭合轮廓',()=>{
 const paths=[[0,0,'L',200,0],[0,300,'L',0,0],[300,300,'L',300,100],[0,300,'L',300,300],[200.2,0,'ARC',90,300,100]];
 const b=parseBoard(fixture(paths),'sample');
 assert(!b.outline.exact&&!b.outline.openPath&&b.outline.polygon.length>10);
 assert(inside(b.outline,{x:262,y:32}));assert(!inside(b.outline,{x:297,y:3}));
 const split=paths.slice(0,4).concat([[200,0,'L',250,0],[300,0,'L',300,100]]);
 const g=parseBoard(fixture(split),'sample');
 assert(!g.outline||g.outline.openPath);
 const t=joinBorders([...paths,[300,300,'L',400,400]].map(p=>borderPiece(p,8)));
 assert.equal(t.loops.length,0);
 assert.equal(parseBoard(fixture([[0,0,'L',30,30]]),'sample').outline,undefined);
});
test('快充控制器和插座分开，裸 DP/DM 只在有共同 USB 插座时推断',()=>{
 const b=data([part('U1',50,['LX1','LX2','CC1','DP','DM'],'IP6559-C','QFN-48','Type-C 快充协议'),
 part('J1',200,['CC1','DP','DM','VBUS'],'TYPE-C 16Pin'),part('L1',300,['LX1','LX2'])]);
 const s=new Study(b);
 assert.match(read(s,'U1').label,/快充/);assert.equal(s.role(b.parts[1]),'port');
 assert.equal(s.nets.get('DP').pair,'DM');assert.equal(pad(s,'J1.2').peer.part.ref,'U1');
 assert.match(pad(s,'J1.1').how,/CC1 与 CC2/);
 assert(!new Study(data([b.parts[0]])).nets.get('DP').pair);
 b.parts.push(part('T1',400,['DN']));assert(!new Study(b).nets.get('DP').pair);
});
test('同一晶体跨接配对网时保留规则，优先提示振荡回路和频率冲突',()=>{
 const x=part('X7',550,['PH0','PH1'],'Q13FC13500005','CRYSTAL-SMD','8MHz');
 x.ratedHz=clockRating(x.model,'32.768kHz ±10ppm');
 const b=data([x,part('U2',100,['PH0','PH1'],'STM32F405'),part('C1',260,['PH0','GND'])],[['PH1','PH0']]);
 const s=new Study(b),n=s.nets.get('PH0');
 assert.equal(n.kind,'晶振');assert.equal(n.pair,'PH1');assert.equal(s.role(b.parts[2]),'load');
 assert.match(pad(s,'X7.1').how,/8 MHz.*32.768 kHz/);
 assert(s.findings.some(f=>f.title.includes('晶振频率')));
 assert(facts(s,undefined,n,s.pads.get('X7.1')).some(f=>f.text.includes('频率')));
 x.value='32768Hz';assert(!clockConflict(x));x.assembly='excluded';
 assert.equal(new Study(b).nets.get('PH0').kind,'差分');
});
test('跨电感开关端的自举电容保留串阻，启动配置脚和不相连电容不误报',()=>{
 const raw=data([part('U1',50,['BST','SW','VIN'],'MP8756'),part('R1',150,['BST','$1N1']),
 part('C3',200,['$1N1','SW']),part('L1',320,['SW','VOUT']),part('U4',550,['BOOT','GND'],'STM32')]);
 const s=new Study(raw);
 assert.match(pad(s,'U1.1').how,/经 R1/);assert.equal(pad(s,'U1.1').peer.part.ref,'R1');
 assert.equal(s.nets.get('BOOT').kind,'数字');
 raw.parts.push(part('J2',650,['$1N1']));assert(!new Study(raw).nets.get('BST').boot);
});
test('反馈电阻链只沿唯一串联中点识别，同时保持多路电源与地网隔离',()=>{
 const src=data([part('U1',100,['FB','SW','3V3'],'TPS54540'),part('L1',200,['SW','5V-1']),
 part('RH',300,['5V-1','$1N3'],'','R0603'),part('R2',360,['$1N3','FB']),part('RL',520,['FB','SGND'],'','R0603'),
 part('J1',700,['GND','SGND','5V-2','5V-1'])]);
 const s=new Study(src);
 assert.match(read(s,'RH').what,/RH、R2 和 RL/);
 assert.equal(s.nets.get('5V-1').kind,'供电');
 assert.match(pad(s,'RL.2').how,/独立网络/);assert.equal(pad(s,'RL.2').peer,undefined);
 assert.equal(pad(s,'R2.1').peer.part.ref,'RH');
 src.parts.push(part('R8',760,['$1N3','GND']));assert(!new Study(src).nets.get('FB').divider);
});
test('CAN 通道与逻辑侧分离，接口没有 USB 走线提示',()=>{
 const b=data([part('U1',120,['CAN1H','CAN1L','CAN1-TX','CAN1-RX'],'TJA1044'),part('CN1',500,['CAN1H','CAN1L']),part('CN2',700,['CAN2H','CAN2L'])]);
 const s=new Study(b);
 assert.equal(s.nets.get('CAN1H').pair,'CAN1L');assert.equal(s.nets.get('CAN1-TX').kind,'数字');
 assert.equal(read(s,'U1').label,'CAN 收发器');assert.match(read(s,'CN1').wire,/CAN/);assert.doesNotMatch(read(s,'CN1').wire,/USB/);
});
test('同一 Type-C 上的两组数据对不能互换，普通换层提示不能推断盘中孔',()=>{
 const nets=['USB_D+','USB_D-','USB_OTG_D+','USB_OTG_D-'];
 const s=new Study(data([part('J1',40,nets,'Type-C'),part('U1',350,nets.slice(0,2),'CH340C'),part('U2',520,nets.slice(2),'ESP32')]));
 assert.equal(s.nets.get(nets[0]).pair,nets[1]);assert.equal(s.nets.get(nets[2]).pair,nets[3]);
 assert.equal(read(s,'U1').label,'USB 转串口');assert.match(read(s,'J1').wire,/跨通道/);
 const f=facts(s,undefined,s.nets.get(nets[0]),s.pads.get('J1.1'));
 assert.throws(()=>validate(JSON.stringify({check:'mask',evidence:'E2',why:'假设焊盘内部有孔',verify:'核对填孔的工艺要求'}),f));
});
test('复核允许电流电压变化率记号，继续拒绝短接、路径和未经核对的数字',()=>{
 const run=text=>validate(JSON.stringify({check:'loop',evidence:'E1',why:text,verify:'沿原理图核对充放电回路'}),[{text:'开关节点',tags:['loop']}]);
 assert.match(run('高di/dt和dv/dt区域可能产生干扰').why,/电流变化率和电压变化率/);
 for(const bad of ['核对回路并短接控制器','请访问 https://example.com','请在文件夹/module/di/dt核对','改成线宽0.2毫米'])assert.throws(()=>run(bad));
});
test('复核拒绝把晶体两端接到同一个网的建议，即使分类和证据都正确',()=>{
 const f=[{text:'当前网络类别为晶振',tags:['xtal']}];
 const answer=verify=>validate(JSON.stringify({check:'xtal',evidence:'E1',why:'振荡回路影响起振',verify}),f);
 for(const t of ['核对晶振两端焊盘是否均连接至同一网络','把晶体两脚并接再复核','检查两端是否同一个网'])assert.throws(()=>answer(t));
 assert.equal(answer('分别核对振荡脚的负载及回流路径').key,'xtal');
});
test('同网含晶体的事实允许出现在原因里，不能放过后面的并网建议',()=>{
 const f=[{text:'当前网络类别为晶振',tags:['xtal']},{text:'同网有外接晶体',tags:['xtal']}];
 const run=(why,verify)=>validate(JSON.stringify({check:'xtal',evidence:'E2',why,verify}),f);
 for(const why of ['同网外接晶体，需分别核对两脚负载。','同网有外接晶体，先看振荡回路。','需按本网络单独核对，同网不等于功能相同。']){
   assert.equal(run(why,'核对各引脚所接的回路').key,'xtal');
   assert.throws(()=>run(why,'检查两个振荡脚是否接同一网络'));
   assert.throws(()=>run(why+'两端应当同网。','检查回流路径和负载'));
 }
});
test('复核按所点网络区分 CAN 终端与 USB 参考面，拒绝只谈等长或每个节点加终端',()=>{
 const s=new Study(data([part('U1',120,['CAN1H','CAN1L'],'TJA1044'),part('CN1',440,['CAN1H','CAN1L']),part('J1',630,['USB_D+','USB_D-'],'Type-C')]));
 const probe=id=>{const e=s.pads.get(id);return facts(s,undefined,s.nets.get(e.pad.net),e)};
 const can=probe('CN1.1'),usb=probe('J1.1');
 const reply=(f,verify)=>validate(JSON.stringify({check:'pair',evidence:'E2',why:'支路可能影响信号质量',verify}),f);
 for(const i of models.keys()){
   assert.match(request(i,can).messages[0].content,/总线两端/);
   assert.doesNotMatch(request(i,usb).messages[0].content,/总线两端/);
 }
 for(const v of ['检查两线的等长与阻抗','核对每个节点是否加装终端','核对分支与参考面'])assert.throws(()=>reply(can,v));
 assert.match(reply(can,'按拓扑核对总线两端的终端配置和分支长度').check,/CAN/);
 assert.equal(reply(usb,'核对分支与参考面').key,'pair');
});
test('复位复核不混入反馈示例和盘中孔，中文电阻术语不放宽路径限制',()=>{
 const f=[{text:'当前网络类别为复位',tags:['reset']},{text:'当前网络有过孔，尚未确认具体路径是否换层',tags:['reset']}];
 const run=verify=>validate(JSON.stringify({check:'reset',evidence:'E1',why:'复位时序需与接收器匹配',verify}),f);
 assert.doesNotMatch(request(4,f).messages[0].content,/取样点|反馈支路/);
 assert.match(request(4,[{text:'当前网络类别为反馈',tags:['sense']}]).messages[0].content,/取样点/);
 assert.match(run('核对复位引脚对应的上拉/下拉电阻').verify,/上拉或下拉/);
 for(const t of ['核对复位和反馈支路取样点','确认地焊盘内部有过孔','核对盘中孔工艺','打开路径/x/上拉/下拉','访问 https://example.com/上拉/下拉'])assert.throws(()=>run(t));
});
