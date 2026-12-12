const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openReader, closeReader } = require('../build/test/src/index.js');

test('opening from a fresh host session restores the saved mode and releases its listeners', async () => {
  const views = [];
  const listeners = new Map();
  global.ESYS_NetlistType = { JLCEDA_PRO: 'JLCEDA_PRO' };
  global.eda = {
    sys_Storage: { getExtensionUserConfig: key => key === 'reading-mode' ? 'engineer' : undefined },
    sys_MessageBus: {
      subscribe: () => ({ cancel() {} }),
      publish: (_topic, view) => views.push(view),
    },
    sch_Event: {
      addMouseEventListener: (id, _type, read) => listeners.set(id, read),
      addPrimitiveEventListener: (id, _type, read) => listeners.set(id, read),
      isEventListenerAlreadyExist: id => listeners.has(id),
      removeEventListener: id => listeners.delete(id),
    },
    sys_IFrame: { openIFrame: async () => true, closeIFrame: async () => true },
    dmt_Schematic: { getCurrentSchematicPageInfo: async () => ({ uuid: 'page' }) },
    sch_SelectControl: { getAllSelectedPrimitives: async () => [] },
    sch_Netlist: { getNetlist: async () => JSON.stringify({ components: {} }) },
  };

  try {
    await openReader();
    assert.equal(views.at(-1).mode, 'engineer');
    assert.equal(views.at(-1).analysis.board.scope, 'board');
    assert.equal(listeners.size, 2);
    const calls = [];
    global.eda.sch_SelectControl = {
      getAllSelectedPrimitives: async () => { throw new Error('objects unavailable'); },
      getAllSelectedPrimitives_PrimitiveId: async () => { calls.push('current'); return []; },
      getSelectedPrimitives_PrimitiveId: async () => { calls.push('legacy'); return []; },
    };
    const refresh = [...listeners.values()][0];
    await refresh();
    assert.deepEqual(calls, ['current']);
    delete global.eda.sch_SelectControl.getAllSelectedPrimitives_PrimitiveId;
    await refresh();
    assert.deepEqual(calls, ['current', 'legacy']);
  } finally {
    await closeReader();
    delete global.eda;
    delete global.ESYS_NetlistType;
  }
  assert.equal(listeners.size, 0);
});
