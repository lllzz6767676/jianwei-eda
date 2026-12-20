'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const core=require('../build/test/src/model-core');
const {CircuitIndex}=require('../build/test/src/circuit');
const {parseNativeJlcNetlist}=require('../build/test/src/native-netlist');
const {projectBrief}=require('../build/test/src/project-brief');
const {boardConflicts}=require('../build/test/src/board-check');
const {termsFor}=require('../build/test/src/reading-terms');
const {readingStyle,organizeWiring}=require('../model/reading-style.cjs');
const cloud=require('../scripts/cloud-216/gateway-history.json');
const uno=require('../examples/uno-rev3/original.netlist.json');
const op=b=>core.makeAnalysisContext(parseNativeJlcNetlist(JSON.stringify(b)),'component','U5');
const q='A 路输入电压相等时 VIN 约是多少伏？B 路是否反相？';
test('按图倒算等压点，分别核实检测端、开关通道和跟随信号',()=>{
 const ctx=op(uno);
 const c=ctx.readingCheck.comparison;
 a.equal(c.threshold,6.6);
 a.equal(c.arms.reference,3.3);
 a.deepEqual(c.arms.upper,[10000]);
 a.deepEqual(c.arms.lower,[10000]);
 const check=text=>core.reviewAnalysis(ctx,text,['N1','N3','N4','N6','N7','N10'],q);
 const ok='A 路比较两个电压，等压时 CMP = 3.3 V，VIN 约为 6.6 V。B 路输出跟随 SCK，不会反相。';
 a.deepEqual(check(ok),[]);
 for(const extra of ['CMP 约为 1.65 V。','VIN = 3.3 V。','输出高电平使 T1 导通。','T1 用来通断 VIN 到 USBVCC 的供电。','B 路输出跟随 L13。'])
   a(check(extra+ok).length,extra);
 a.deepEqual(check('T1 的开关通道连接 +5V 和 USBVCC。'+ok),[]);
 const invalid=structuredClone(ctx);invalid.readingCheck.comparison.arms.lower[0]=5600;
 a(!core.validAnalysisContext(invalid));
 const changed=structuredClone(uno);
 changed.components.T1.pinInfoMap[3].net='OTHER';
 const next=op(changed);
 a(!next.readingCheck.comparison);
 for(const {id:model} of cloud){
   const prompt=ctx=>organizeWiring({model},ctx,core.analysisQuery(ctx,q));
   a.match(prompt(ctx),/S 脚 N\d+ \+5V 和 D 脚 N\d+ USBVCC/);
   a.doesNotMatch(prompt(ctx),/6\.6\s*(?:V|伏)/);
   a.doesNotMatch(prompt(next),/开关通道仅在|倒推/);
 }
});

const ctx={scope:'board',target:'整板',anchors:[],traces:[],netCount:7,componentCount:10,truncated:false,
 components:['VR7 TRIMPOT','JP8 JUMPER NC_TRACE','J6 HEADER','J2 HEADER','C5 1nF','R9 10k','R3 10k','U7 DRV8833 Motor Driver','P3 HEADER','X6 INPUT'],
 nets:['A2 = U7.7(AIN2), JP8.2, J6.1, J2.2','N$9 = JP8.1, VR7.2(WIPER)','GND = C5.1, R3.1, P3.1','3.3V = R9.2, P3.2','OUT = C5.2, X6.1','NFAULT = U7.4(NFAULT), P3.3, R9.1','EN = U7.6(EN), R3.2'].map((line,i)=>({id:'N'+(i+1),line}))};
test('整图提示保留跳线两侧的真实网名。六个模型和两种读者模式各自适配',()=>{
 a(core.validAnalysisContext(ctx));
 a(!core.validAnalysisContext({...ctx,audience:'invalid'}));
 const styles=new Set();
 for(const {id:model} of cloud){
   const cfg={model,profile:'siliconflow'};
   const input=organizeWiring(cfg,ctx,core.analysisQuery(ctx,'如何查线？'));
   a.match(input,/A2 \[N1\] ─ JP8 .*N\$9 \[N2\]/);
   a.match(input,/VR7|WIPER/);
   const beginner=readingStyle(cfg,{...ctx,audience:'beginner'});
   const engineer=readingStyle(cfg,{...ctx,audience:'engineer'});
   a.match(beginner,/高中生/);a.match(engineer,/工程师/);
   a.notEqual(beginner,engineer);styles.add(beginner);
 }
 a.equal(styles.size,6);
 a.match(core.readingInstruction,/默认铜线/);
 a.equal(termsFor('旋钮与跳线').length,2);
});
test('整图拦截有明确引脚证据的矛盾，省略端点时不按缺失作判断',()=>{
 for(const bad of ['实际经过 N$99。','割断 JP8 后仅剩 J6.1。','C5 隔直。','R9 10k 下拉。','R3上拉。','JP8 必须焊接。','故障信号送给驱动器。','P3 只送控制信号。']){
   a(boardConflicts(ctx,bad).length,bad);
   a(core.reviewAnalysis(ctx,bad,['N1']).length,bad);
   a.deepEqual(boardConflicts({...ctx,truncated:true},bad),[]);
 }
 for(const ok of ['R9 上拉，R3 下拉。','JP8 默认接通，断开后 J6.1 和 J2.2 仍接 A2。','C5 不是串联隔直。','请确认 JP8 有没有切断。','P3 的控制脚只传信号。'])
   a.deepEqual(boardConflicts(ctx,ok),[],ok);
 a.deepEqual(boardConflicts({...ctx,components:['U7 Other']},'故障信号送给驱动器。'),[]);
});
test('项目速览用器件 ID 追到滑动端，改线后不能借同名网络跨页',()=>{
 const parts=['U5','JP9','J7','VR6','J2'].map((ref,i)=>({ref,id:'id'+i,model:['ADC','JUMPER','HEADER','TRIMPOT','HEADER'][i]}));
 const pad=(i,pin,pinName)=>({componentId:'id'+i,pin,pinName});
 const lines=[
   {id:'n1',name:'AIN0',endpoints:[pad(0,'4','AIN0'),pad(1,'2'),pad(2,'3')]},
   {id:'n2',name:'N$2',endpoints:[pad(1,'1'),pad(3,'2','WIPER')]},
   {id:'n3',name:'AIN0',endpoints:[pad(4,'9')]},
   {id:'n4',name:'VCC',endpoints:[pad(0,'8','VDD')]}
 ];
 const brief=()=>JSON.stringify(projectBrief(new CircuitIndex(parts,lines)));
 a.match(brief(),/JP9 核实通断/);a.match(brief(),/VR6\.2 WIPER/);
 a.doesNotMatch(brief(),/J2\.9/);
 lines[2].endpoints.push(lines[1].endpoints.pop());
 a.doesNotMatch(brief(),/VR6\.2 WIPER/);
 parts[2].excluded='dnp';
 a.doesNotMatch(brief(),/J7\.3/);
});
test('断开旋钮、改动通道或更名后按新图读数，离线文字不随问题发出',()=>{
 const {boardPaths}=require('../build/test/src/device-path');
 const defs={U6:'ADS1115',J2:'HEADER',JP9:'JUMPER NC_TRACE',VR7:'TRIMPOT',J7:'HEADER'};
 const parts=Object.entries(defs).map(([ref,model])=>({ref,id:ref,model}));
 const pad=(componentId,pin,pinName)=>({componentId,pin:String(pin),pinName});
 const net=(name,...endpoints)=>({name,id:name,endpoints});
 const wires=[0,1,2,3].map(i=>net('CH'+i,pad('U6',4+i,'AIN'+i),pad('J7',9-i)));
 wires[1].endpoints.push(pad('JP9',1));
 wires.push(net('VCC',pad('U6',8,'VDD'),pad('VR7',1)),net('GND',pad('U6',3,'VSS'),pad('VR7',3)),
   net('SLIDE',pad('VR7',2,'WIPER'),pad('JP9',2)),net('I2_SDA',pad('U6',9,'SDA'),pad('J2',1)),
   net('I2_SCL',pad('U6',10,'SCL'),pad('J2',2)));
 const index=()=>new CircuitIndex(parts,wires);
 const local=()=>boardPaths(index())?.[0];
 a.match(local().beginner,/VR7.*JP9.*CH1/);
 a.match(local().engineer,/J7\.8→U6\.5 AIN1/);
 const wire=core.makeAnalysisContext(index(),'board');
 a.doesNotMatch(JSON.stringify(wire),/panelPaths|把测到的电压变成数字/);
 const slider=wires[1].endpoints.pop();
 a.equal(local(),undefined);
 wires[3].endpoints.push(slider);
 a.match(local().beginner,/CH3/);
 a.doesNotMatch(local().beginner,/CH1/);
 parts.find(p=>p.id==='JP9').excluded='dnp';
 a.equal(local(),undefined);
});
test('驱动器和音频板只在有型号、接线证据时提示信号方向及负载问题',()=>{
 const motor={...ctx,nets:ctx.nets.concat({id:'N8',line:'EN_N = U7.1(NSLEEP), P3.5'}),netCount:8};
 for(const s of ['NFAULT 这些细线只把控制信号送进 U7。','休眠脚拉低使能。'])
   a(boardConflicts(motor,s).length);
 a.deepEqual(boardConflicts(motor,'NFAULT 是故障输出。休眠脚拉低会休眠。'),[]);
 const audio={...ctx,components:['X6 PCM510XA'],nets:[{id:'N1',line:'LEFT = X6.6(OUTL), R8.1'}],netCount:1};
 a(boardConflicts(audio,'输出电压驱动耳机发声。').length);
 a.deepEqual(boardConflicts(audio,'不能判断是否能驱动耳机发声。'),[]);
 a.deepEqual(boardConflicts(ctx,'输出电压驱动耳机发声。'),[]);
});
