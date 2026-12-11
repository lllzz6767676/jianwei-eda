const assert = require('node:assert/strict');
const test = require('node:test');
const { CircuitIndex, parseJlcNetlist } = require('../build/test/src/circuit.js');
const { explainComponent, explainNet } = require('../build/test/src/explanations.js');
const { makeAnalysisContext, validAnalysisContext } = require('../build/test/src/analysis.js');
const fixture = require('./fixtures/sample.json');
const host = require('./fixtures/host-netlist.json');

const board = parseJlcNetlist(JSON.stringify(host));
const omit = /(?:只省|省装|省略|省去|省掉|省下|不装|不焊|留空|暂缓|暂不焊)/;
const keep = /(?:保留|装齐|装上|要装|应装|必(?:须)?装|建议装|按[^。]{0,15}装|别省|不要省|不能省|不要删|不能删|别删)/;
const depends = /(?:如果|若|仅当|只在|除非|取决|需要|要用|不用|用不到|用不上|不需要|不要求|无需|无须|接受)/;

function explain(ref, index = board) {
  const component = [...index.components.values()].find(part => part.ref === ref);
  assert.ok(component, ref);
  return explainComponent(index, component);
}

function reads(ref, ...features) {
  const result = explain(ref);
  for (const feature of features) assert.match(result.beginner, feature, ref);
  return result;
}

test('同值电阻、逻辑单元和改线副本各自按实际引脚讲解', () => {
  const data = structuredClone(require('../examples/assembly-options.netlist.json'));
  const board = parseJlcNetlist(JSON.stringify(data));
  const r8 = explain('R8', board);
  for (const bit of ['U1 的 4 脚（AUX）','J2 的 1 脚（IO）','经过这颗电阻的路就断了']) assert(r8.beginner.includes(bit));
  for (const bit of ['AUX_IO','EXT_IO','1 kΩ','I = ΔV / R']) assert(r8.engineer.includes(bit));
  assert.match(explain('U1',board).beginner, /VDD_5V.*STAT_EN.*R2.*D1/);
  assert.match(explain('J1',board).beginner, /电源.*J1.*1 脚.*2 脚接地.*F1/);
  const extLine = index => explainNet(index, [...index.nets.values()].find(n => n.name === 'EXT_IO')).beginner;
  for (const bit of ['J2 的 1 脚','R8 的 2 脚','EXT_IO']) assert(extLine(board).includes(bit));
  data.components.r8.pinInfoMap[2].net = 'DIAG_TEST';
  data.components.r2.pinInfoMap[1].net = 'VDD_5V';
  const changed = parseJlcNetlist(JSON.stringify(data));
  assert.match(explain('R8',changed).beginner, /DIAG_TEST/);
  assert.doesNotMatch(explain('R8',changed).beginner, /J2/);
  assert.doesNotMatch(explain('U1',changed).beginner, /控制灯 D1/);
  assert.match(extLine(changed), /只找到一个接点.*J2 的 1 脚/);
  assert.doesNotMatch(extLine(changed), /R8/);
});

test('复位输入、测试点及缺少接线的器件说明具体能确认的内容', () => {
  const board = parseJlcNetlist(JSON.stringify(require('../examples/button-rc-reset.netlist.json')));
  assert.match(explain('U3',board).beginner,/RESET_N.*SW2.*接到地.*复位/);
  assert.match(explain('TP3',board).beginner,/TP3.*表笔.*RESET_N.*电压/);
  const empty = new CircuitIndex([{id:'x',ref:'Z3',model:'未知器件'}],[]);
  assert.match(explain('Z3',empty).beginner,/Z3.*没有引脚连接记录/);
  assert.doesNotMatch(explain('Z3',empty).beginner,/先按图装|要不要装/);
});

test('可选模组和相邻器件分别解释供电、收发和测试端，单脚改接后按新线路描述', () => {
  const parts = [
    ['radio', 'J5', 'LTE Cat.1 模组'],
    ['sw', 'U3', 'TPS22965'],
    ['uart', 'U4', 'SN74LVC2G126'],
    ['cap', 'C2', '100uF'],
    ['dp', 'TP2', 'Test Point'],
    ['dm', 'TP3', 'Test Point'],
  ].map(([id, ref, model]) => ({id, ref, model}));
  const net = (name, ...endpoints) => ({
    name, id: name,
    endpoints: endpoints.map(([componentId, pin, pinName]) => ({componentId, pin, pinName})),
  });
  const nets = [
    net('GND', ['radio', '2', 'GND'], ['cap', '2'], ['sw', '5', 'GND']),
    net('CELL_PWR', ['radio','8','BAT'], ['sw','7','VOUT'], ['cap','1']),
    net('VBAT', ['sw','1','VIN']),
    net('PWR_EN', ['sw','3','ON']),
    net('CELL_TX', ['radio','4','TX'], ['uart','5','2A']),
    net('CELL_RX', ['radio','5','RX'], ['uart','6','1Y']),
    net('HOST_RX', ['uart','3','2Y']),
    net('HOST_TX', ['uart','2','1A']),
    net('CELL_DP', ['radio','6','USB_DP'], ['dp','1']),
    net('CELL_DM', ['radio','7','USB_DM'], ['dm','1']),
  ];
  const index = new CircuitIndex(parts,nets);
  const radio = explain('J5',index);
  assert.match(radio.beginner,/4G.*CELL_PWR.*串口.*保留/);
  assert.match(radio.engineer,/J5\.8.*CELL_PWR.*U3.*J5\.4.*U4\.5.*测试点/);
  assert.doesNotMatch(radio.engineer,/这块 4G 小板/);
  assert.match(explain('U3',index).engineer,/VBAT.*CELL_PWR.*J5.*PWR_EN/);
  assert.match(explain('U4',index).engineer,/HOST_TX → CELL_RX.*CELL_TX → HOST_RX/);
  assert.match(explain('C2',index).beginner,/J5.*供电线.*放电/);
  const context = makeAnalysisContext(index, 'component', 'J5', {followConnectedDevices: true});
  assert.ok(validAnalysisContext(context));
  assert.ok(context.nets.some(row => row.line.startsWith('HOST_RX =')));
  assert.ok(context.nets.some(row => row.line.startsWith('VBAT =')));
  const changed = structuredClone(nets);
  const power = changed.find(row => row.name === 'CELL_PWR');
  const [radioPin] = power.endpoints.splice(0,1);
  changed.push({ id:'ALT_BAT', name:'ALT_BAT', endpoints:[radioPin] });
  const rewired = explain('J5',new CircuitIndex(parts,changed));
  assert.match(rewired.engineer,/ALT_BAT/);
  assert.doesNotMatch(rewired.engineer,/U3 的 VOUT|CELL_PWR/);
});

test('指示灯支路按实际用途说明省装条件和失去的指示', () => {
  const power = reads('R13', /电源指示|通电指示|电源灯/, depends, omit);
  const gpio = reads('R14', /PC13|主控|程序|GPIO/, /灯|指示/, depends, omit);
  assert.ok(power.evidence.some(link => link.includes('LED2')));
  assert.ok(gpio.evidence.some(link => link.includes('LED1')));
  assert.notEqual(power.beginner, gpio.beginner);
  reads('LED2', /电源指示|通电指示|电源灯/, depends, omit);
  reads('LED1', /PC13|主控|程序|GPIO/, depends, omit);
});

test('复位上拉和手动复位按键各自说明省装后的效果', () => {
  reads('R15', /复位|NRST|重启|重新(?:开始|启动|运行)/, /3\s*[.．]\s*3\s*(?:V|伏)|3V3|供电电压|上拉|高电平|保持高/, keep);
  const button = reads('SW1', /按键|按钮|手动/, /复位|重启|重新(?:开始|启动|运行)/, depends, omit, keep);
  assert.ok(button.evidence.some(link => link.includes('NRST')));
});

test('USB-C 两个 CC 下拉及 D+ 上拉分别说明该功能所需的装配条件', () => {
  for (const ref of ['R9', 'R10']) {
    const cc = reads(ref, /供电|取电|受电/, /方向|正反|翻转|两只|两颗|另一侧/, keep);
    assert.match(cc.engineer, /CC[12]|Rd/);
  }
  const dplus = reads('R11', /数据|通信|识别|枚举/, /USB/, depends);
  assert.match(dplus.engineer, /D[+＋]/);
  assert.ok(dplus.evidence.some(link => link.includes('3.3V')));
});

test('稳压器的输入输出与主控和稳压输出的电容分别给出装配理由', () => {
  const regulator = reads('LDO1', /5\s*(?:V|伏)/, /3\s*[.．]\s*3\s*(?:V|伏)/, /供电|稳压/, keep);
  assert.ok(regulator.evidence.some(link => link.includes('LDO1 · 1') && link.includes('+5V')));
  assert.ok(regulator.evidence.some(link => link.includes('LDO1 · 5') && link.includes('3.3V')));
  const enable = reads('R12', /启动|使能|开启|打开|开工/, /稳压|LDO/, keep);
  assert.ok(enable.evidence.some(link => link.includes('LDO1')));
  const outputCap = reads('C2', /稳压|LDO/, /输出|3\s*[.．]\s*3\s*(?:V|伏)/, keep);
  const mcuCap = reads('C6', /主控|3V3/, /供电|电源|电流|电压|去耦|旁路/, keep);
  assert.ok(outputCap.evidence.some(link => link.includes('LDO1')));
  assert.ok(mcuCap.evidence.some(link => link.includes('U1')));
  reads('U1', /主控|程序|固件/, /运行|控制/, keep, /[1一]\s*(?:号)?脚/);
});

test('主控供电电容的入门说明讲清短时用电变化和电压稳定的关系', () => {
  const capacitor = reads('C6', /主控|芯片/, /电压/, /突然|短时|短暂|瞬间|变化|起伏/,
    /放电|补(?:一点)?电|临时供电|释放.{0,4}(?:电荷|电能)/,
    /稳|减[少小].{0,16}(?:波动|起伏)|少.{0,4}(?:掉|降)|缓冲/, keep);
  assert.match(capacitor.engineer, /旁路|去耦/);
  assert.ok(capacitor.evidence.some(link => link.includes('U1') && link.includes('3V3')));
});

test('外部时钟和调试口的取舍受实际固件配置及操作方式约束', () => {
  for (const ref of ['X1', 'X2']) {
    const clock = reads(ref, /时钟|晶体|晶振/, /固件|程序|配置/, /确认|核对|依赖|需要|启用|取决/, keep);
    assert.ok(clock.evidence.some(link => link.includes('U1')));
  }
  const debug = reads('H5', /SWD|下载|烧录|调试|把程序写|向芯片写/, depends, omit);
  assert.ok(debug.evidence.some(link => link.includes('PA13/SWDIO')));
  assert.ok(debug.evidence.some(link => link.includes('PA14/SWCLK')));
  reads('H3', /跳线|启动/, /默认|电平|电压|悬空|固定|接地/, /装|焊|省|确认/);
});

test('支路多出其他端点或器件用途未知时，证据不足不支持省装', () => {
  const components = structuredClone(fixture.components);
  const nets = structuredClone(fixture.nets);
  const resistor = components.find(part => part.ref === 'R14');
  const extra = { id: 'extra-device', ref: 'Z21', model: 'UNVERIFIED' };
  components.push(extra);
  const branch = nets.find(net => net.endpoints.some(pin => pin.componentId === resistor.id && pin.pin === '1'));
  branch.endpoints.push({ componentId: extra.id, pin: '1' });

  const changed = new CircuitIndex(components, nets);
  for (const ref of ['R14', 'Z21']) {
    const result = explain(ref, changed);
    assert.match(result.beginner, /确认|核对|检查|无法判断|待查|不足|取决/, ref);
    assert.doesNotMatch(result.beginner, /可以省|可省略|可以不装|可以不焊|可以留空/, ref);
    assert.ok(result.evidence.some(link => link.includes(ref)), ref);
  }
});

test('零欧姆跨接件和极性反接的 LED 不被当作常规限流指示支路', () => {
  const zeroOhm = fixture.components.map(component => component.ref === 'R14'
    ? { ...component, model: '0 Ω', value: '0 Ω', description: '零欧姆电阻' }
    : component);
  const withLink = new CircuitIndex(zeroOhm, fixture.nets);
  const led = fixture.components.find(component => component.ref === 'LED1');
  const reversedNets = fixture.nets.map(net => ({
    ...net,
    endpoints: net.endpoints.map(pin => pin.componentId === led.id
      ? { ...pin, pinName: pin.pinName === 'K' ? 'A' : 'K' }
      : pin),
  }));
  const reversed = new CircuitIndex(fixture.components, reversedNets);

  for (const circuit of [withLink, reversed]) {
    for (const ref of ['R14', 'LED1']) {
      assert.doesNotMatch(explain(ref, circuit).engineer, /(?:指示灯限流|限制[^。]{0,12}灯[^。]{0,8}电流)/, ref);
    }
  }
});
