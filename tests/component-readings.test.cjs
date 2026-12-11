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
