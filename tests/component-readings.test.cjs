const assert = require('node:assert/strict');
const test = require('node:test');
const {parseJlcNetlist} = require('../build/test/src/circuit.js');
const {componentCard} = require('../build/test/src/reader.js');
const {makeAnalysisContext, readAnalysis} = require('../build/test/src/analysis.js');

function component(ref,model,pins,props = {}) {
  return {props:{Designator:ref,'Manufacturer Part':model,...props},pinInfoMap:Object.fromEntries(
    pins.map(([number,name,net]) => [number,{number:String(number),name,net}]))};
}
function sample() {
  const signals = ['SCLK','MOSI','DC','CS'];
  const parts = {
    shift:component('U37','TXU0104RUTR',[
      [1,'VCCA','3V3'],[11,'VCCB','DISP_IO_1V8'],[12,'OE','RUN'],[6,'GND','GND'],
      ...signals.flatMap((s,i) => [[2+i,'A'+(1+i),'DISP_'+s+'_MCU'],[10-i,'B'+(1+i)+'Y','DISP_'+s+'_DRV']])]),
    host:component('U8','STM32F407',signals.map((s,i) => [i+1,'PA'+i,'DISP_'+s+'_MCU'])),
    socket:component('J3','display connector',signals.map((s,i) => [i+1,'D'+i,'DISP_'+s])),
  };
  for (const [i,s] of signals.entries())
    parts['r'+i] = component('R'+(20+i),'33R',[[1,'1','DISP_'+s+'_DRV'],[2,'2','DISP_'+s]]);
  return parts;
}
const parse = components => parseJlcNetlist(JSON.stringify({components}));
const card = (parts,id) => {const idx = parse(parts);return componentCard(idx,idx.components.get(id));};

test('四路转换器沿主控、两侧电源及串阻追到接口，换一脚后撤回完整屏幕通路',() => {
  const parts = sample(), initial = card(parts,'shift');
  assert.match(initial.beginner,/主控用 3\.3 V.*屏幕接口用 1\.8 V.*画面数据.*留空/);
  assert.match(initial.engineer,/U37\.2 \(A1\).*U37\.10 \(B1Y\)/);
  assert(initial.evidence.some(line => /U37\.10.*R20 → DISP_SCLK → J3\.1/.test(line)));
  assert.equal(initial.assembly.feature,'屏幕接口的信号电平转换');
  const downstream = structuredClone(parts);
  downstream.r0.pinInfoMap[2].net = 'DISP_MOSI';
  const crossed = card(downstream,'shift');
  assert.doesNotMatch(crossed.beginner,/发送命令和画面数据/);
  assert(crossed.evidence.some(line => /R20 → DISP_MOSI → J3\.2/.test(line)));
  parts.shift.pinInfoMap[10].net = 'SCOPE_ONLY';
  const open = card(parts,'shift');
  assert.match(open.engineer,/SCOPE_ONLY.*缺少外部端点/);
  assert.doesNotMatch(open.beginner,/发送命令和画面数据/);
  assert(!open.evidence.some(line=>line.includes('R20 → DISP_SCLK')));
  parts.scope = component('TP4','Test point',[[1,'TIP','SCOPE_ONLY']]);
  assert.match(card(parts,'shift').beginner,/DISP_SCLK_MCU 送到 SCOPE_ONLY/);
  parts.shift.pinInfoMap[12].net = 'GND';
  assert.match(card(parts,'shift').beginner,/输出处于关闭/);
});

test('同一类芯片按两路信号的方向和实际供电解释，区分固定方向和双向 I²C',() => {
  const parts = {chip:component('U14','TXU0202DCUR',[[1,'B2','TOUCH_INT'],[3,'VCCA','3V3'],[4,'A2Y','HOST_INT'],
    [5,'A1','HOST_RST'],[7,'VCCB','TOUCH_VCI_3V0'],[8,'B1Y','TOUCH_RST']]),
    a:component('J7','host',[[1,'I','HOST_INT'],[2,'R','HOST_RST']]),
    b:component('J9','touch',[[1,'I','TOUCH_INT'],[2,'R','TOUCH_RST']])};
  assert.match(card(parts,'chip').beginner,/HOST_RST 送到 TOUCH_RST.*TOUCH_INT 送到 HOST_INT/);
  assert.doesNotMatch(card(parts,'chip').engineer,/↔/);
  parts.chip = component('U14','TCA9406DCUR',[[1,'SDA_B','HOST_INT'],[3,'VCCA','3V0'],[4,'SDA_A','TOUCH_INT'],
    [5,'SCL_A','TOUCH_RST'],[7,'VCCB','3V3'],[8,'SCL_B','HOST_RST']]);
  assert.match(card(parts,'chip').beginner,/收发数据.*数据线和时钟线/);
  assert.match(card(parts,'chip').engineer,/TOUCH_INT.*↔ HOST_INT/);
});

test('电容的定时和旁路看接线，晶体管的参数不能被识别为石英晶体',() => {
  const parts = {watch:component('U6','TPS389001DSER',[[1,'SENSE','DIV'],[2,'GND','GND'],[4,'VDD','VCC'],[5,'CT','DELAY'],[6,'RESET#','EN']]),
    cap:component('C9','100nF',[[1,'1','DELAY'],[2,'2','GND']]),
    q:component('T4','S8050',[[1,'1','CTL'],[2,'2','GND'],[3,'3','LOAD']],{Description:'晶体管类型:NPN'})};
  assert.match(card(parts,'watch').beginner,/监看 DIV.*通过 EN/);
  assert.match(card(parts,'cap').beginner,/等多久.*启动或复位/);
  parts.cap.pinInfoMap[1].net = 'VCC';
  assert.doesNotMatch(card(parts,'cap').beginner,/等多久/);
  assert.match(card(parts,'q').beginner,/三极管.*控制电流/);
  assert.doesNotMatch(card(parts,'q').beginner,/晶体振动|节拍/);
});

test('模型短讲解必须引用当前对象的实际脚号和整条网名，历史请求保持原输出',() => {
  const parts = sample(), ctx = makeAnalysisContext(parse(parts),'component','shift');
  const x = ctx.nets.find(n=>n.line.startsWith('DISP_SCLK_MCU =')).id, y = ctx.nets.find(n=>n.line.startsWith('DISP_SCLK_DRV =')).id;
  const summary = {beginner:'这颗芯片把时钟信号转换成另一侧可以读取的电压。',engineer:'U37.2 接 DISP_SCLK_MCU，U37.10 接 DISP_SCLK_DRV，构成时钟通道。',pins:[{pin:'2',net:x},{pin:'10',net:y}]};
  const reply = cardSummary => JSON.stringify({answer:'电平转换器连接了两侧的时钟网络。',citations:[x,y],cardSummary});
  assert.deepEqual(readAnalysis(reply(summary),ctx,true).cardSummary,summary);
  assert.equal(readAnalysis(reply(summary),ctx).cardSummary,undefined);
  for (const bad of [{...summary,pins:[{pin:'2',net:y},{pin:'10',net:x}]},{...summary,pins:[summary.pins[0]]},
    {...summary,engineer:summary.engineer.replace('U37.2','U37.21')},{...summary,engineer:summary.engineer.replace('DISP_SCLK_DRV','DISP_SCLK_DRV_X')}])
    assert.equal(readAnalysis(reply(bad),ctx,true).cardSummary,undefined);
});

test('核对器件作用时保留手册里的引脚定义和使能条件',() => {
  const {passages} = require('../model/handbooks.cjs');
  const chosen = passages([
    ['Contents','Pin functions ........ 2'],
    ['Pin functions','Pin 2 A1 Input','Pin 10 B1Y Output','12 OE Output enable. Low sets high-impedance.'],
    ['Recommended operating conditions','VCCA 1.1 V to 5.5 V'],
  ],{topic:'device'});
  assert.equal(chosen[0].page,2);
  assert.match(chosen[0].text,/A1 Input.*B1Y Output/);
});

test('型号、使能极性和接口端点分别核对，重试仍错时保留原文和警示',async () => {
  const core = require('../build/test/src/model-core.js');
  const {analyze} = require('../scripts/model.cjs'), {config} = require('../model/providers.cjs');
  const parts = sample();
  const context = () => makeAnalysisContext(parse(parts),'component','U37',{followConnectedDevices:true});
  const before = context();
  const checked = {kind:'fixed-a-to-b',oeActive:'high',oeNet:before.nets.find(n=>n.line.startsWith('RUN =')).id,
    oeConnection:'separate-net',contacts:{B1Y:'J3.1',B2Y:'J3.2',B3Y:'J3.3',B4Y:'J3.4'}};
  assert.deepEqual(core.translatorCheckIssues(before,checked),[]);
  parts.r0.pinInfoMap[2].net = 'DISP_MOSI';
  const changed = context();
  assert.match(core.translatorCheckIssues(changed,checked).join(' '),/B1Y/);
  const joined = {...checked,contacts:{...checked.contacts,B1Y:'J3.2'},samePadIndependent:false};
  assert.deepEqual(core.translatorCheckIssues(changed,joined),[]);
  assert(core.translatorCheckIssues(changed,{...joined,samePadIndependent:true}).length);
  const {assemblyReading}=require('../build/test/src/assembly-reading.js');
  const questionable = assemblyReading(changed,{answer:'两路到同一脚，可能是接口复用，需确认。'});
  assert.equal(questionable.status,'shared-output');
  assert.match(questionable.conclusion,/B1Y、B2Y.*J3\.2.*不能分别/);
  assert(questionable.warnings.length);
  assert.equal(assemblyReading(before,{answer:'两路各自送到不同引脚。'}).status,undefined);
  const bad = 'U37 是四通道 RS-232 收发器，OE 需为低电平。';
  assert.equal(core.reviewAnalysis(before,bad,['N1']).length,2);
  assert.deepEqual(core.reviewAnalysis(before,'U37 不是 RS-232 收发器。OE 低电平时关闭输出。',['N1']),[]);
  const cfg = config({},{});
  const response = (answer,deviceCheck) => Response.json({message:{content:JSON.stringify({answer,citations:['N1'],deviceCheck})}});
  const replies = [response(bad,checked),response('U37 向接口传送四路数字信号，OE 高电平有效。',checked)];
  const fixed = await analyze(cfg,before,'能省吗？',async()=>replies.shift());
  assert.equal(fixed.deviceReview.status,'reviewed');
  assert.equal(fixed.attempts[0].answer,bad);
  assert.equal(fixed.attempts.length,2);
  const failed = await analyze(cfg,changed,'能省吗？',async()=>response(bad,checked));
  assert.equal(failed.deviceReview.status,'local-review');
  assert.equal(failed.groundStatus,'unverified');
  assert(failed.warnings.some(msg=>msg.includes('B1Y')));
  assert.equal(core.translatorReference('TXUN0104PWR').active,'low');
  assert.equal(core.translatorReference('TXU0104RUTR-X'),undefined);
  assert.equal(core.pdfUrl('https://www.ti.com/lit/ds/symlink/unknown.pdf'),undefined);
});

test('控制端的有效电平、同网供电和经电阻偏置分开验证，输入下拉不是串联信号路径',()=>{
  const core = require('../build/test/src/model-core.js');
  const parts = sample();
  parts.oe = component('R91','100k',[[1,'1','RUN'],[2,'2','GND']]);
  parts.bias = component('R92','100k',[[1,'1','DISP_SCLK_MCU'],[2,'2','GND']]);
  parts.control = component('U9','MCU',[[4,'GPIO4','RUN']]);
  const context = () => makeAnalysisContext(parse(parts),'component','U37',{followConnectedDevices:true});
  const ctx = context();
  const cite = [ctx.nets.find(n=>n.line.startsWith('RUN =')).id];
  assert.equal(core.reviewAnalysis(ctx,'OE 接高电平网络 RUN，确保芯片一直使能。时钟从 U8.1 经 R92 下拉至 U37.2。',cite).length,2);
  assert.deepEqual(core.reviewAnalysis(ctx,'OE 需要高电平才使能。RUN 有 R91 下拉，实际电平取决于 GPIO4。时钟从 U8.1 直达 U37.2，R92 下拉到地。',cite),[]);
  assert(core.reviewAnalysis(ctx,'有偏置电阻，因此当前配置下该芯片处于禁用状态。',cite).length);
  assert(core.reviewAnalysis(ctx,'A 侧（引脚 2、3）接 3.3V 电源网络。',cite).length);
  assert(core.reviewAnalysis(ctx,'若留空，由于 U37 内部有弱下拉，接口被拉低。',cite).length);
  const check={kind:'fixed-a-to-b',oeActive:'high',oeNet:cite[0],oeConnection:'separate-net',oeBias:'ground',
    contacts:{B1Y:'J3.1',B2Y:'J3.2',B3Y:'J3.3',B4Y:'J3.4'}};
  assert.deepEqual(core.translatorCheckIssues(ctx,check),[]);
  assert(core.translatorCheckIssues(ctx,{...check,oeBias:'supply'}).length);
  parts.shift.pinInfoMap[12].net='3V3';
  const tied=context(), power=tied.nets.find(n=>n.line.startsWith('3V3 =')).id;
  assert.deepEqual(core.translatorCheckIssues(tied,{...check,oeNet:power,oeConnection:'supply'}),[]);
});

test('按完整订货料号核读三极管封装图，发射极改线后撤回对地下拉讲解',() => {
  const {packageDiagram} = require('../build/test/src/model-core.js');
  assert.equal(packageDiagram({code:'C111272',model:'S8050'}).npn.emitter,'2');
  assert.equal(packageDiagram({code:'C1',model:'S8050'}),undefined);
  const parts = {q:component('T7','S8050',[[1,'1','DRIVE'],[2,'2','GND'],[3,'3','GATE']],{'Supplier Part':'C111272'}),
    driver:component('R24','1k',[[1,'1','CTRL'],[2,'2','DRIVE']]),
    load:component('Q9','AO3401A',[[1,'G','GATE'],[2,'S','VBAT'],[3,'D','OUT']])};
  assert.match(card(parts,'q').beginner,/Q9 的开关控制脚/);
  assert.match(card(parts,'q').engineer,/发射极 T7\.2.*GND.*集电极 T7\.3.*GATE/);
  parts.q.pinInfoMap[2].net='MEASURE';
  assert.doesNotMatch(card(parts,'q').beginner,/Q9 的开关控制脚/);
});

test('省去 I²C 跨侧通路时，同侧时钟和数据各自保留，拒绝把两根线短接的模型建议',async()=>{
  const core = require('../build/test/src/model-core.js');
  const {assemblyReading} = require('../build/test/src/assembly-reading.js');
  const {analyze} = require('../scripts/model.cjs'), {config}=require('../model/providers.cjs');
  const parts={chip:component('U14','TCA9406DCUR',[[1,'SDA_B','HOST_DATA'],[3,'VCCA','3V0'],[4,'SDA_A','TOUCH_D'],[5,'SCL_A','TOUCH_C'],
    [6,'OE','TOUCH_RST'],[7,'VCCB','3V3'],[8,'SCL_B','HOST_CLK']]),
    host:component('U3','MCU',[[11,'GPIO','HOST_DATA'],[12,'GPIO','HOST_CLK']]),
    rtc:component('U5','RTC',[[4,'SDA','HOST_DATA'],[3,'SCL','HOST_CLK']])};
  const ctx=makeAnalysisContext(parse(parts),'component','U14',{followConnectedDevices:true});
  const id=name=>ctx.nets.find(n=>n.line.startsWith(name+' =')).id;
  const c=id('HOST_CLK'),d=id('HOST_DATA'),oe=id('TOUCH_RST'),citations=[c,d,oe];
  const wrong='可列为省装候选，但必须将 '+c+' 与 '+d+' 网络短接，否则主控侧总线会断开。';
  const modal=assemblyReading(ctx,{answer:wrong});
  assert.equal(modal.status,'i2c-bus');assert.match(modal.conclusion,/U3、U5|U5、U3/);
  assert.match(modal.conclusion,/时钟和数据必须保持分开/);assert(modal.warnings.length);
  for(const msg of ['必须将 HOST_DATA 短接到 HOST_CLK。','建议把 SDA 和 SCL 短接。',wrong])
    assert(core.reviewAnalysis(ctx,msg,citations).length);
  for(const msg of ['不要短接 '+c+' 与 '+d+'。','不能把 SDA 和 SCL 短接。','分别讨论跨接 SDA_A↔SDA_B 或 SCL_A↔SCL_B 的条件。'])
    assert.deepEqual(core.reviewAnalysis(ctx,msg,citations),[]);
  const ac=id('TOUCH_C'),ad=id('TOUCH_D');
  assert.deepEqual(core.reviewAnalysis(ctx,'只能把同一信号对应跨接（'+ac+'↔'+c+'、'+ad+'↔'+d+'）。严禁把 SCL 和 SDA 互相短接。',citations),[]);
  assert(core.reviewAnalysis(ctx,'必须将 TOUCH_C 与 3V3 短接、TOUCH_D 与 3V3 短接。严禁将 SDA 和 SCL 短接。',citations).some(w=>w.includes('电源或地')));
  const deviceCheck={kind:'i2c-bidirectional',oeActive:'high',oeNet:oe,oeConnection:'separate-net',clockDataBridge:false};
  assert.deepEqual(core.translatorCheckIssues(ctx,deviceCheck),[]);
  assert(core.translatorCheckIssues(ctx,{...deviceCheck,clockDataBridge:true}).length);
  const rejected=await analyze(config({},{}),ctx,'主控侧还需要通信，能短接吗？',async()=>Response.json({message:{content:JSON.stringify({answer:wrong,citations,deviceCheck})}}));
  assert.equal(rejected.attempts.length,2);assert.equal(rejected.groundStatus,'unverified');assert.equal(rejected.deviceReview.status,'local-review');
});
