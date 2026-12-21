const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openReader, closeReader } = require('../build/test/src/index.js');

function editor(t){
  const previous=global.eda,views=[],listeners=new Map(),messages=new Map();
  let selected='R2',reads=0;
  const raw=require('../examples/assembly-options.netlist.json');
  const source=JSON.stringify(raw);
  const event={
    addMouseEventListener:(id,_,fn)=>listeners.set(id,fn),
    addPrimitiveEventListener:(id,_,fn)=>listeners.set(id,fn),
    isEventListenerAlreadyExist:id=>listeners.has(id),removeEventListener:id=>listeners.delete(id)
  };
  global.eda={
    sys_Storage:{getExtensionUserConfig:()=>undefined,setExtensionUserConfig:async()=>true},
    sys_MessageBus:{subscribe(topic,fn){messages.set(topic,fn);return {cancel:()=>messages.delete(topic)};},
      publish(topic,data){if(topic==='schematic-reader:view')views.push(structuredClone(data));messages.get(topic)?.(data);}},
    sch_Event:event,
    sys_IFrame:{openIFrame:async()=>true,closeIFrame:async()=>true},
    dmt_Schematic:{getCurrentSchematicPageInfo:async()=>({uuid:'page',parentSchematicUuid:'drawing'}),
      getCurrentSchematicInfo:async()=>({uuid:'drawing',parentProjectUuid:'project'})},
    sch_SelectControl:{getAllSelectedPrimitives:async()=>{
      const ref=selected;
      return ref?[{getState_PrimitiveType:()=> 'Component',getState_ComponentType:()=> 'part',
        getState_PrimitiveId:()=>ref,getState_Designator:()=>ref,getState_UniqueId:()=>''}]:[];
    }},
    sch_Netlist:{getNetlist:async()=>{reads++;return source;}}
  };
  t.after(async()=>{await closeReader();global.eda=previous;});
  return {views,source,reads:()=>reads,select(ref){selected=ref;return listeners.get('reader-selection')('selected');}};
}

test('快速连续点选合并为一次网表读取，清空选区后撤回旧操作',async t=>{
  const f=editor(t);
  await openReader();
  assert.match(f.views.at(-1).card.title,/R2/);
  const burst=[];
  for(let i=0;i<40;i++){
    burst.push(f.select(i%2?'D1':'R2'));
    await new Promise(resolve=>setImmediate(resolve));
  }
  await Promise.all(burst);
  assert.equal(f.reads(),2);
  assert.match(f.views.at(-1).card.title,/D1/);
  await f.select('');
  const last=f.views.at(-1);
  assert.equal(last.card,undefined);
  assert.equal(last.selectionKey,undefined);
  assert.equal(last.assemblyReview,undefined);
});

test('偏好和装配存储同时不可用时，保留本机讲解且不提供删件操作',async t=>{
  const f=editor(t);
  eda.sys_Storage.getExtensionUserConfig=()=>{throw Error('storage not available');};
  await openReader();
  const last=f.views.at(-1);
  assert.equal(last.mode,'beginner');
  assert.match(last.card.title,/R2/);
  assert.match(last.notice,/装配/);
  assert.equal(last.assemblyReview,undefined);
  eda.sys_Storage.getExtensionUserConfig=()=>undefined;
  await f.select('D1');
  assert.ok(f.views.at(-1).assemblyReview.token);
  assert.doesNotMatch(f.views.at(-1).notice||'',/装配/);
});

test('读取选区超时可重试，迟到的旧网表不能覆盖当前选区',async t=>{
  const f=editor(t);
  await openReader();
  const original=eda.sch_Netlist.getNetlist,timer=global.setTimeout;
  let resume;
  eda.sch_Netlist.getNetlist=()=>new Promise(r=>{resume=()=>r(f.source);});
  t.mock.method(global,'setTimeout',(fn,ms,...args)=>timer(fn,ms>=10000?40:ms,...args));
  await Promise.race([f.select('D1'),new Promise(r=>timer(r,250))]);
  assert.match(f.views.at(-1).hint||'',/超时/);
  eda.sch_Netlist.getNetlist=original;
  await f.select('R2');
  const count=f.views.length;
  resume();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.views.length,count);
  assert.match(f.views.at(-1).card.title,/R2/);
});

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
