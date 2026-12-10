const test = require('node:test');
const assert = require('node:assert/strict');
const { parseJlcNetlist } = require('../build/test/src/circuit');
const { assemblyPlan, assemblyVerdict, savedAssembly, validAssembly } = require('../build/test/src/assembly');
const { makeAnalysisContext, analysisQuery, validAnalysisContext } = require('../build/test/src/analysis');
const { assemblyReading, withAssemblyReview } = require('../build/test/src/assembly-reading');
const { removalPreview, confirmRemoval } = require('../build/test/src/removal');
const original = require('../examples/uno-rev3/original.netlist.json');
const rewired = require('../examples/uno-rev3/rewired.netlist.json');
const price = require('../examples/uno-rev3/pricing.json');

const index = raw => parseJlcNetlist(JSON.stringify(raw));
const planAt = (board, ref) => assemblyPlan(board, board.componentFor('', ref));
const omit = {goal:'omit', noDebug:true, noAcceptance:true};
const keep = {goal:'keep'};

test('排阻的四个符号按物理焊盘配成一颗料，两个串口方向均有芯片脚可查', () => {
  const board = index(original);
  assert.deepEqual(board.components.get('RN4').resistorSections.map(s => s.pins), [['1','8'],['2','7'],['3','6'],['4','5']]);
  const plan = planAt(board, 'RN4');
  assert.match(plan.evidence[0], /RN4\.1 → IO1 .*ZU4\.3.*RN4\.8 → M8TXD .*U3\.8/);
  assert.match(plan.evidence[1], /RN4\.2 → IO0 .*ZU4\.2.*RN4\.7 → M8RXD .*U3\.9/);
  assert.match(plan.evidence[2], /RN4\.3 → \+5V.*RN4\.6 → N\$3/);
  assert.match(plan.evidence[3], /RN4\.4 → \+5V.*RN4\.5 → N\$3/);
  assert.equal(assemblyVerdict(plan, omit).status, '待确认');
  assert.equal(assemblyVerdict(plan, keep).status, '应保留');
});

test('只许可省独立灯珠；需求、灯脚和同封装其他通道的改动都会触发重新判断', () => {
  const board = index(original), lamp = planAt(board, 'ON');
  assert.deepEqual(lamp.parts.map(p => p.ref), ['ON']);
  assert.equal(assemblyVerdict(lamp, keep).status, '应保留');
  assert.equal(assemblyVerdict(lamp, omit).status, '省装候选');
  assert.equal(assemblyVerdict(lamp, {...omit, noAcceptance:false}).status, '待确认');
  assert.deepEqual(planAt(board, 'RX').parts.map(p => p.ref), ['RX']);
  assert.deepEqual(planAt(board, 'TX').parts.map(p => p.ref), ['TX']);
  const saved = savedAssembly(lamp, 'ON', omit);
  const onePin = structuredClone(original);
  onePin.components.ON.pinInfoMap.C.net = 'IO0';
  assert.deepEqual(onePin, rewired);
  const other = planAt(index(onePin), 'ON');
  assert.equal(validAssembly(other, saved), undefined);
  assert.equal(assemblyVerdict(other, omit).status, '待确认');
  assert.match(other.verify, /IO0.*电平/);
  const peer = structuredClone(original);
  peer.components.RN4.pinInfoMap[7].net = '+5V';
  assert.equal(validAssembly(planAt(index(peer), 'ON'), saved), undefined);
});

test('缺少物理通道证据或同一组端子重复时不推定引脚排列；已知料号可复核', () => {
  const raw = structuredClone(original);
  const pack = raw.components.RN4;
  for (const pin of Object.values(pack.pinInfoMap)) { delete pin.eagleGate; delete pin.eaglePin; }
  assert.equal(index(raw).components.get('RN4').resistorSections, undefined);
  assert.equal(assemblyVerdict(planAt(index(raw), 'ON'), omit).status, '待确认');
  pack.props['Manufacturer Part'] = 'CAY16-102J4LF';
  assert.deepEqual(index(raw).components.get('RN4').resistorSections.map(s => s.pins), [['1','8'],['2','7'],['3','6'],['4','5']]);
  pack.pinInfoMap[2].number = '1';
  assert.equal(index(raw).components.get('RN4').resistorSections, undefined);
  const ambiguous = structuredClone(original);
  ambiguous.components.RN4.pinInfoMap[8].eaglePin = '1';
  assert.equal(index(ambiguous).components.get('RN4').resistorSections, undefined);
});

test('同一份共享灯答复随接线刷新；盲测仅发网表，主动勾选复核才附本机结论', () => {
  const oldRaw = require('../competition/uno-runs-v1.8.0/kimi.json').cases[0].modelResult;
  for (const [source, drive] of [[original, /电压足够时.*一直亮/], [rewired,/IO0 电压足够低/]]) {
    const context = makeAnalysisContext(index(source), 'component', 'ON');
    const blind = analysisQuery(context, '这盏灯什么时候亮？');
    const card = assemblyReading(context, {answer:oldRaw.answer});
    assert.equal(card.status, 'package-review');
    assert.match(card.conclusion, drive);
    assert.match(card.conclusion, /500 Ω/);
    assert.match(card.conclusion, /保留整个 RN4/);
    assert.doesNotMatch(blind, /保留整个 RN4/);
    const assisted = withAssemblyReview(context);
    assert(validAnalysisContext(assisted));
    assert.match(analysisQuery(assisted, '这盏灯什么时候亮？'), drive);
    assert.equal(analysisQuery(context, '这盏灯什么时候亮？'), blind);
  }
});

test('保险丝留空和短接分别断路和绕过保护；串口排阻需在独立删除确认中列出', async () => {
  const board = index(original);
  const fuse = planAt(board, 'F1');
  assert.equal(fuse.role, 'fuse');
  assert.match(fuse.evidence.join(' '), /XUSB/);
  assert.match(fuse.evidence.join(' '), /USBVCC/);
  assert.match(fuse.loss, /切断/);
  assert.match(fuse.short, /失去.*过流保护/);
  const lamp = planAt(board, 'ON');
  const live = ['ON','RN4'].map(ref => ({id:'page-' + ref, unique:ref, ref}));
  const preview = (scope, chosen) => removalPreview(board, 'uno', 'trial', 'ON', lamp.signature, scope, live, chosen);
  assert.deepEqual(preview('part').targets.map(p => p.ref), ['ON']);
  assert.throws(() => preview('feature'), /独占/);
  const custom = preview('custom', ['ON','RN4']);
  assert.match(custom.loss, /串口/); assert.match(custom.loss, /M8TXD/); assert.match(custom.loss, /M8RXD/);
  const result = await confirmRemoval(async () => custom, async () => false, () => assert.fail('取消后执行了删除'), () => assert.fail('取消后查询存活器件'));
  assert.match(result, /取消/);
});

test('报价按 SKU 合并、按起订和倍数取整、逐行到美分，余下灯与排阻仍须采购', () => {
  const base = new Map();
  // All quote prices are exact ten-thousandths of a US dollar.
  for (const scenario of price.scenarios) for (const batch of scenario.batches) {
    let total = 0;
    for (const [i, part] of price.parts.entries()) {
      const used = batch.boards * part.designators.filter(ref => !scenario.omitted.includes(ref)).length;
      const ordered = used ? Math.ceil(Math.max(part.minimumOrder, used) / part.orderMultiple) * part.orderMultiple : 0;
      assert.equal(batch.used[i], used); assert.equal(batch.ordered[i], ordered);
      if (!ordered) continue;
      const [, unit] = part.tiers.filter(([min]) => min <= ordered).at(-1);
      total += Math.floor((ordered * Number(unit.replace('.', '')) + 50) / 100);
    }
    if (!scenario.omitted.length) base.set(batch.boards, total);
    assert.equal((total / 100).toFixed(2), batch.orderUsd);
    assert.equal(((base.get(batch.boards) - total) / 100).toFixed(2), batch.orderSavingsUsd);
  }
});
