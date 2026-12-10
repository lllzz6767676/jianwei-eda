const test = require('node:test');
const assert = require('node:assert/strict');
const nativeUno = require('./fixtures/native-uno.json');
const { parseJlcNetlist } = require('../build/test/src/circuit.js');
const { readSchematicNetlist } = require('../build/test/src/capture-project.js');
const { parseNativeJlcNetlist } = require('../build/test/src/native-netlist.js');
const { componentCard } = require('../build/test/src/reader.js');
const { makeAnalysisContext } = require('../build/test/src/analysis.js');

const device = (index, ref) => index.componentFor('', ref);
const raw = JSON.stringify(nativeUno);

// Extracted from a local import of Arduino's original A000066 EAGLE file in JLCEDA Pro V4.1.128.
test('原生入口恢复 UNO 排阻门映射，串口保留结论可追到原有端点', async t => {
  const original = parseJlcNetlist(raw);
  assert.equal(device(original, 'RN4').resistorSections, undefined);
  const host = {
    sch_ManufactureData: {
      getNetlistFile: t.mock.fn(async (_name, format) => {
        assert.equal(format, 'JLCEDA');
        return { text: async () => raw };
      }),
    },
  };
  const before = global.eda;
  t.after(() => { global.eda = before; });
  global.eda = host;
  const index = await readSchematicNetlist();
  assert.equal(host.sch_ManufactureData.getNetlistFile.mock.callCount(), 1);
  assert.deepEqual(index.nets, original.nets);
  const pack = device(index, 'RN4');
  assert.equal(pack.value, '1K');
  assert.deepEqual(pack.resistorSections.map(({ name, pins }) => [name, ...pins]), [
    ['A', '1', '8'], ['B', '2', '7'], ['C', '3', '6'], ['D', '4', '5'],
  ]);
  assert.match(componentCard(index, pack).engineer, /A、B 通道连接串口.*保留整个 RN4/);

  const lamp = device(index, 'ON');
  const card = componentCard(index, lamp);
  assert.match(card.beginner, /只留空 ON.*RN4 的其他通道仍然接通/);
  assert.match(card.engineer, /C、D 通道并联.*等效 500 Ω.*\+5V .*ON\.A.*GND/);
  const analysis = makeAnalysisContext(index, 'component', 'ON');
  assert.match(analysis.packageSummary, /保留整个 RN4/);
  const lines = analysis.nets.map(net => net.line);
  assert.ok(lines.some(line => /^N\$3 =/.test(line) && /ON\.A/.test(line) && /TP_ONL\.X/.test(line)));
  assert.ok(lines.some(line => /^IO1 =/.test(line) && /RN4\.1.*ZU4\.3.*TXD/.test(line)));
  assert.ok(lines.some(line => /^M8TXD =/.test(line) && /RN4\.8.*U3\.8.*RXD1/.test(line)));
  assert.ok(lines.some(line => /^IO0 =/.test(line) && /RN4\.2.*ZU4\.2.*RXD/.test(line)));
  assert.ok(lines.some(line => /^M8RXD =/.test(line) && /RN4\.7.*U3\.9.*TXD1/.test(line)));
});

test('原生排阻适配按具体库器件、封装和物理引脚确认', () => {
  const change = edit => {
    const netlist = structuredClone(nativeUno);
    edit(Object.values(netlist.components).find(part => part.props.Designator === 'RN4'));
    return parseNativeJlcNetlist(JSON.stringify(netlist));
  };
  for (const bad of [
    row => { row.props.DeviceName = 'another-library_4R-N_CAY16'; },
    row => { row.props['Origin Footprint'] = 'SOIC08'; },
    row => { delete row.pinInfoMap['8']; },
    row => { row.pinInfoMap['8'].number = '7'; },
    row => { row.pinInfoMap['8'].name = '1'; },
    row => { row.pinInfoMap['8'].eagleGate = 'G'; },
  ]) {
    const rejected = change(bad);
    assert.equal(device(rejected, 'RN4').resistorSections, undefined);
    assert.equal(makeAnalysisContext(rejected, 'component', 'ON').packageSummary, undefined);
  }
  assert.equal(device(change(row => { row.props.Designator = 'U99'; }), 'U99').resistorSections.length, 4);
  assert.equal(device(change(row => { row.props.Name = 'custom'; }), 'RN4').value, undefined);
});
