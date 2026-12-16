const assert = require('node:assert/strict');
const test = require('node:test');
const { CircuitIndex, parseJlcNetlist } = require('../build/test/src/circuit');
const { componentCard, netCard } = require('../build/test/src/reader');
const { assemblyPlan, savedAssembly, validAssembly } = require('../build/test/src/assembly');
const { makeAnalysisContext } = require('../build/test/src/analysis');
const { BoardPlan } = require('../build/test/src/board-plan');
const { verifyArchive } = require('../scripts/check-order-summary.cjs');

test('盲测原始成绩、题目、输入和六种换序记录可离线核验',verifyArchive);

const parse = components => parseJlcNetlist(JSON.stringify({components}));
const card = (index, ref) => componentCard(index, index.componentFor('',ref));
const pin = (number, name, net) => ({number,name,net});
function sharedRail() {
  return {
    up:{Designator:'U1', DeviceName:'NCP1117', pins:[pin(4,'OUT','+5V'),pin(2,'OUT','+5V'),pin(1,'GND','GND'),pin(3,'VIN','+9V')]},
    down:{Designator:'U2', DeviceName:'AP2112K-3.3', pins:[pin(5,'VOUT','+3V3'),pin(2,'GND','GND'),pin(1,'IN','+5V')]},
    cap:{Designator:'C2', Value:'100nF', pins:[pin(2,'','GND'),pin(1,'','+5V')]},
  };
}

function snapshot(index) {
  return {
    cards:[...index.components.values()].map(p=>componentCard(index,p)),
    nets:[...index.nets.values()].map(n=>netCard(index,n)),
    features:new BoardPlan(index).features.map(f=>[f.id,f.plan,f.blocked]),
    board:makeAnalysisContext(index,'board'),
    detail:makeAnalysisContext(index,'component',index.componentFor('','C2').id,{followConnectedDevices:true}),
  };
}

test('同一电源网兼作上下级稳压器的输出和输入，保留各焊盘并说明布局未知',()=>{
  for (const withLoad of [false,true]) {
    const data = sharedRail();
    if (withLoad) data.chip = {Designator:'U3',pins:[pin(1,'VDD','+5V')]};
    const index = parse(data), c = card(index,'C2');
    assert.match(c.assembly.feature,/共用电源旁路/);
    assert.match(c.engineer,/无法确定.*布局/);
    assert.match(c.beginner,/输出脚和输入脚/);
    for (const text of [c.engineer,c.evidence.join(' '),c.assembly.evidence.join(' '),netCard(index,index.nets.get('+5V')).engineer]) {
      assert.match(text,/U1.*2.*OUT.*U1.*4.*OUT.*U2.*1.*IN/);
    }
    assert.deepEqual(index.netsFor('up').map(n=>n.name),['GND','+5V','+9V']);
  }
});

test('换序不能决定电容属于哪一级，改线和明确不装配则能改变判断',()=>{
  for (const [id,role] of [['up','输入'],['down','输出']]) {
    for (const edit of ['rewire','dnp']) {
      const data = sharedRail();
      if (edit === 'dnp') data[id].DNP = true;
      else for (const p of data[id].pins) if (p.net === '+5V') p.net = 'OTHER';
      const c = card(parse(data),'C2');
      assert.equal(c.assembly.feature,'+5V 上的'+role+'电容');
      assert.match(c.engineer,new RegExp(role+'端'));
    }
  }
});

test('器件、引脚、网络和端点乱序不改判，建索引时不修改上游数组',()=>{
  const data = sharedRail(), index = parse(data), expected = snapshot(index);
  for (const row of Object.values(data)) row.pins.reverse();
  assert.deepEqual(snapshot(parse(Object.fromEntries(Object.entries(data).reverse()))),expected);
  const parts = [...index.components.values()].reverse();
  const nets = [...index.nets.values()].reverse().map(n=>({...n,endpoints:[...n.endpoints].reverse()}));
  const original = structuredClone({parts,nets});
  assert.deepEqual(snapshot(new CircuitIndex(parts,nets)),expected);
  assert.deepEqual({parts,nets},original);
});

test('缺少器件 ID 的数组按图页和位号确定身份，缺失的网名可从同网补全',()=>{
  const rows = Object.values(sharedRail());
  for (const row of rows) for (const p of row.pins) if (p.net === '+5V') {
    p.netId='N5';
    if (row.Designator !== 'U1') delete p.net;
  }
  const index = parse(rows);
  assert.equal(index.nets.get('N5').name,'+5V');
  assert.deepEqual(snapshot(index),snapshot(parse([...rows].reverse())));
  const copies = ['A','B'].map(sheetId=>({...rows[2],sheetId}));
  assert.equal(parse(copies).components.size,2);
  assert.throws(()=>parse([rows[2],rows[2]]),/标识重复/);
  rows[2].pins[1].net = 'GND';
  for (const order of [rows,[...rows].reverse()]) assert.throws(()=>parse(order),/冲突/);
});

test('已确认的省装选择在换序后有效，实际改接一个焊盘会撤销确认',()=>{
  const {components} = structuredClone(require('../examples/assembly-options.netlist.json'));
  const plan = data => {
    const index = parse(data);
    return assemblyPlan(index,index.componentFor('','R2'));
  };
  const before = plan(components);
  const saved = savedAssembly(before,'r2',{goal:'omit',noDebug:true,noAcceptance:true});
  assert.ok(saved);
  const reversed = Object.fromEntries(Object.entries(components).reverse());
  assert.deepEqual(validAssembly(plan(reversed),saved),saved);
  reversed.r2.pinInfoMap[1].net='VDD_5V';
  assert.equal(validAssembly(plan(reversed),saved),undefined);
});
