const assert = require('node:assert/strict');
const { test } = require('node:test');
const { CircuitIndex } = require('../build/test/src/circuit.js');
const { readSelection } = require('../build/test/src/selection.js');

const shape = (id, type, state = {}) => ({
  getState_PrimitiveId: () => id,
  getState_PrimitiveType: () => type,
  ...Object.fromEntries(Object.entries(state).map(([key, value]) => [`getState_${key}`, () => value])),
});
const realPart = shape('raw-part', 'Component', { ComponentType: 'part', UniqueId: 'export-key', Designator: 'R13' });
const wireGroup = shape('raw-wire', 'Wire', { Net: 'NRST' });
const partRef = shape('ref-label', 'Attribute', { Key: 'Designator', Value: 'R13', ParentPrimitiveId: 'raw-part' });
const wireLabel = shape('net-label', 'Attribute', { Key: 'Name', Value: 'NRST', ParentPrimitiveId: 'raw-wire' });
const powerLabel = shape('power-label', 'Attribute', { Key: 'Global Net Name', Value: '3.3V', ParentPrimitiveId: 'netflag' });
const powerFlag = shape('netflag', 'Component', { ComponentType: 'netflag', Net: '3.3V' });
const byId = new Map([['raw-part', realPart], ['raw-wire', wireGroup], ['netflag', powerFlag]]);
const attributes = new Map([['ref-label', partRef], ['power-label', powerLabel]]);

function select(...shapes) {
  return readSelection({
    selected: async () => shapes,
    get: async id => byId.get(id),
    attribute: async id => attributes.get(id),
    component: async id => byId.get(id),
  }, 'page-a');
}

test('host Text snapshot of a designator resolves through its actual owning component', async () => {
  assert.deepEqual(await select(shape('ref-label', 'Text')), { kind: 'component', id: 'export-key', ref: 'R13', sheetId: 'page-a' });
  assert.equal(await select(shape('unrelated-text', 'Text')), undefined);
});

test('true net attribute on wire resolves by its owner and never uses text proximity', async () => {
  assert.deepEqual(await select(wireLabel), { kind: 'net', primitiveId: 'raw-wire', label: { name: 'NRST', sheetId: 'page-a', scope: undefined } });
  assert.equal(await select(shape('part-name', 'Attribute', { Key: 'Name', Value: 'NRST', ParentPrimitiveId: 'raw-part' })), undefined);
});

test('power flag visible text and incomplete selected component resolve to the same global net', async () => {
  const fromText = await select(shape('power-label', 'Text'));
  assert.equal(fromText.label.scope, 'global');
  assert.equal(fromText.label.name, '3.3V');
  assert.deepEqual(await select(shape('netflag', 'Component', { ComponentType: 'netflag', Net: '' })), fromText);
});

test('independent local and global nets remain distinct when display names match', () => {
  const a = { id: 'a', name: 'BIAS', scope: 'sheet:page-a', endpoints: [] };
  const b = { id: 'b', name: 'BIAS', scope: 'sheet:page-b', endpoints: [] };
  const global = { id: 'g', name: 'BIAS', scope: 'global', endpoints: [] };
  const index = new CircuitIndex([], [a, b, global]);
  assert.equal(index.netFor({ name: 'BIAS', sheetId: 'page-a', scope: 'sheet:page-a' }), a);
  assert.equal(index.netFor({ name: 'BIAS', sheetId: 'page-b', scope: 'global' }), global);
  assert.equal(index.netFor({ name: 'BIAS', sheetId: 'page-a' }), undefined);
  assert.equal(index.netFor({ name: 'BIAS', id: 'b' }), b);
});

test('a repeated label in the same scope needs an unambiguous net ID', () => {
  const label = { name: 'BIAS', scope: 'sheet:page-a', sheetId: 'page-a' };
  const index = new CircuitIndex([], ['first', 'second'].map(id => ({ ...label, id, endpoints: [] })));
  assert.equal(index.netFor(label), undefined);
  assert.equal(index.netFor({ ...label, id: 'second' }).id, 'second');
});
