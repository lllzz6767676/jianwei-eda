const test = require('node:test');
const assert = require('node:assert/strict');
const { parseJlcNetlist } = require('../build/test/src/circuit');
const { assemblyPlan, assemblyVerdict, validAssembly, savedAssembly, readIntent } = require('../build/test/src/assembly');
const { AssemblyStore, assemblyScope } = require('../build/test/src/assembly-store');
const source = require('../examples/assembly-options.netlist.json');
const reset = require('../examples/button-rc-reset.netlist.json');
const sample = require('./fixtures/host-netlist.json');
const index = data => parseJlcNetlist(JSON.stringify(data));
const planAt = (board, ref) => assemblyPlan(board, board.componentFor('', ref));
const keep = readIntent({goal:'keep'});
const omit = readIntent({goal:'omit', noDebug:true, noAcceptance:true});

test('连续重置、保留、重置时，最后一次写入失败仍以本次重置为准',async()=>{
  let stored,count=0;
  const store=new AssemblyStore({read:()=>stored,write:async(k,v)=>{
    if(++count===3)return false;
    stored=v;
    return true;
  }});
  const plan=planAt(index(source),'R2');
  const results=await Promise.all([readIntent(),keep,readIntent()].map(intent=>store.put('board',plan,'r2',intent)));
  assert.deepEqual(results,[true,true,false]);
  assert.equal(stored.goal,'keep');
  assert.equal(store.read('board',plan),undefined);
});

test('装配记录损坏时暂停删除，直到用户重新保存选择',async()=>{
  let stored='broken-record';
  const store=new AssemblyStore({read:()=>stored,write:async(k,v)=>{stored=v;return true;}});
  const plan=planAt(index(source),'R2');
  assert.match(store.block('board',plan),/暂停/);
  await store.put('board',plan,'r2',omit);
  assert.equal(store.block('board',plan),undefined);
});

test('同一串联支路只登记一次，两种选法改变结论，两项确认可单独撤回', () => {
  for (const [data, ref, led] of [[source,'R2','D1'],[sample,'R14','LED1']]) {
    const board = index(data), p = planAt(board, ref), lamp = planAt(board, led);
    assert.equal(p.role, 'indicator'); assert.deepEqual(p, lamp);
    assert.equal(assemblyVerdict(p).status, '待确认');
    assert.equal(assemblyVerdict(p, keep).status, data===sample ? '待确认' : '应保留');
    for (const noDebug of [false,true]) for (const noAcceptance of [false,true]) {
      assert.equal(assemblyVerdict(p, {goal:'omit',noDebug,noAcceptance}).status, noDebug && noAcceptance ? '省装候选' : '待确认');
    }
    assert.deepEqual(readIntent({...omit, goal:'keep'}), keep);
    const saved = savedAssembly(p,p.parts[1].id,omit);
    assert.deepEqual(validAssembly(lamp, saved), saved);
    assert.equal(validAssembly(lamp, {...saved, partId:'different'}), undefined);
    assert.match(p.loss,/支路就断了/); assert.match(p.short,/绕过限流/);
  }
});

test('改一脚要重新确认，极性接反、增加负载和缺少极性均不产生省装候选', () => {
  const before = planAt(index(source),'R2'), saved = savedAssembly(before,'r2',omit);
  const changed = structuredClone(source); changed.components.r2.pinInfoMap[1].net = 'VDD_5V';
  const after = planAt(index(changed),'R2');
  assert.match(after.feature,/VDD_5V/); assert.equal(after.key,before.key);
  assert.equal(validAssembly(after,saved),undefined); assert.equal(assemblyVerdict(after).status,'待确认');
  for (const edit of [data=>{ data.components.r8.pinInfoMap[1].net = 'LED_A'; },
    data=>{ data.components.d1.pinInfoMap[1].name = 'K'; data.components.d1.pinInfoMap[2].name = 'A'; },
    data=>{ data.components.d1.pinInfoMap[1].name = '1'; },
    data=>{ data.components.d1.props.Description = '红外发射 LED，为外置接收器提供通信'; }]) {
    const data = structuredClone(source); edit(data);
    const p = planAt(index(data),'R2');
    assert.equal(p.role, 'unknown'); assert.equal(assemblyVerdict(p,omit).status, '待确认'); assert.equal(validAssembly(p,saved), undefined);
  }
});

test('保险丝、用途不明电阻和复位电路采用各自的判断依据', () => {
  const board = index(source), fuse = planAt(board,'F1'), unknown = planAt(board,'R8');
  assert.equal(assemblyVerdict(fuse, keep).status,'应保留');
  assert.equal(assemblyVerdict(fuse, omit).status,'待确认'); assert.match(fuse.short,/过流保护/);
  assert.match(fuse.evidence.join(' '), /J1\.1.*U1\.2/);
  assert.deepEqual([assemblyVerdict(unknown,keep).status, assemblyVerdict(unknown,omit).status],['待确认','待确认']);
  assert.match(unknown.evidence.join(' '), /U1\.4.*J2\.1/);
  assert.equal(savedAssembly(unknown,'r8',omit), undefined);
  const flag = savedAssembly(unknown,'r8',{goal:'review'});
  assert.equal(validAssembly(unknown, flag).goal,'review');
  const rc = index(reset);
  assert.equal(assemblyVerdict(planAt(rc,'SW2'),omit).status,'省装候选');
  for (const ref of ['R9','C8']) assert.equal(assemblyVerdict(planAt(rc,ref),omit).status,'待确认');
});

test('工程与原理图独立保存，连续点击按顺序提交，导出过滤旧接线及已撤回判断', async () => {
  const data = new Map(), events = [];
  const disk = {read:key=>data.get(key),write:async(key,value)=>{events.push(value?.goal); data.set(key,value); return true;}};
  const store = new AssemblyStore(disk), scope = assemblyScope('A','same');
  const board = index(source), p = planAt(board,'R2');
  const first = store.put(scope,p,'r2',keep);
  const second = store.put(scope,p,'d1',omit);
  assert.equal(store.collect(scope,board).length,1);
  assert.equal(store.collect(scope,board)[0].partId,'d1');
  await Promise.all([first,second]); assert.deepEqual(events,['keep','omit']);
  const restored = new AssemblyStore(disk);
  for (const other of [assemblyScope('B','same'),assemblyScope('A','different')]) assert.deepEqual(restored.collect(other,board),[]);
  assert.equal(restored.read(scope,p).noDebug,true);
  const changed = structuredClone(source); changed.components.r2.pinInfoMap[1].net='VDD_5V';
  assert.deepEqual(restored.collect(scope,index(changed)),[]);
  await restored.put(scope,p,'r2',readIntent());
  assert.deepEqual(restored.collect(scope,board),[]);
});

test('配置写入失败时当前会话仍能导出，下一次成功操作能恢复保存', async () => {
  const board = index(source), p = planAt(board,'R8');
  let working = false, stored;
  const store = new AssemblyStore({read:()=>stored,write:async(k,v)=>{if (!working) throw Error('storage'); stored=v; return true;}});
  assert.equal(await store.put('A',p,'r8',readIntent({goal:'review'})), false);
  assert.equal(store.collect('A',board)[0].partId,'r8');
  working=true; assert.equal(await store.put('A',p,'r8',readIntent()),true);
  assert.deepEqual(store.collect('A',board),[]);
});
