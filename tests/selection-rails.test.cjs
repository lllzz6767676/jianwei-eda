const test=require('node:test');
const assert=require('node:assert/strict');
const {focusPad}=require('../build/test/pcb/src/live');
const {wiringConflicts}=require('../build/test/src/wiring-review');
const {assemblyReading}=require('../build/test/src/assembly-reading');

const key={project:'project-a',pcb:'pcb-a',sch:'sheet-a'};
const pad={id:'pad-1',x:250,y:55,w:38,h:30};
function editor(t,rows) {
  const stats={clear:0,select:0,read:0,zoom:[],pcb:key.pcb};
  const eda={
    dmt_Project:{getCurrentProjectInfo:async()=>({uuid:key.project})},
    dmt_Pcb:{getCurrentPcbInfo:async()=>({uuid:stats.pcb,parentProjectUuid:key.project})},
    dmt_Board:{getAllBoardsInfo:async()=>[{parentProjectUuid:key.project,schematic:{uuid:key.sch},pcb:{uuid:key.pcb}}]},
    pcb_SelectControl:{
      clearSelected:async()=>{stats.clear++;return true;},
      doSelectPrimitives:async ids=>{assert.deepEqual(ids,[pad.id]);stats.select++;return true;},
      getAllSelectedPrimitives_PrimitiveId:async()=>rows[Math.min(stats.read++,rows.length-1)]
    },
    dmt_EditorControl:{
      zoomTo:async(...r)=>{stats.zoom.push(r);return {};},
      zoomToSelectedPrimitives:async tab=>{stats.zoom.push(tab);return {};}
    }
  };
  const old=global.eda;
  global.eda=eda;
  t.after(()=>{if(old===undefined)delete global.eda;else global.eda=old;});
  return stats;
}
test('定位只选一次，等待 EDA 从空选区或旧快照更新到唯一的目标焊盘',async t=>{
  const r=editor(t,[[],['stale'],[pad.id]]);
  await focusPad(pad,'tab',key,()=>true);
  assert.deepEqual([r.clear,r.select,r.read],[1,1,3]);
  assert.deepEqual(r.zoom,[[250,55,850/38,'tab']]);
});
test('选中多个对象时超时，不把非唯一选区当定位成功',async t=>{
  const r=editor(t,[[pad.id,'other']]);
  await assert.rejects(focusPad(pad,'tab',key,()=>true),/未确认唯一/);
  assert.equal(r.select,1);assert.equal(r.zoom.length,0);
});
test('等待定位时换板或退出不抢回画布',async t=>{
  const r=editor(t,[[],[pad.id]]);
  const get=global.eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId;
  global.eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId=async()=>{r.pcb='other';return get();};
  await assert.rejects(focusPad(pad,'tab',key,()=>true),/板组|切换/);
  await assert.rejects(focusPad(pad,'tab',key,()=>false),/切换/);
  assert.equal(r.zoom.length,0);assert.equal(r.select,1);
});
test('不支持居中定位的客户端仍可在目标标签页查看选区',async t=>{
  const r=editor(t,[[pad.id]]);global.eda.dmt_EditorControl.zoomTo=async()=>false;
  await focusPad(pad,'tab',key,()=>true);
  assert.deepEqual(r.zoom,['tab']);
});
const ctx={scope:'board',target:'整板',components:[],traces:[],anchors:[],
  nets:[{id:'N9',line:'3.3V = LDO1.5(VOUT)'},{id:'N10',line:'3V3 = U1.9(VDD), C7.2'}]};
test('供电链跨越同电压异名网时，即使两条网络均已引用，也要提示核对',()=>{
  const answer='经 LDO1 的 VIN 输入、VOUT 输出到 3.3V（N9），再由 3V3（N10）给 U1 的 VDD 供电。';
  const r=assemblyReading(ctx,{answer,citations:['N9','N10']});
  assert.match(r.warnings.join(''),/3\.3V（N9）和 3V3（N10）.*两条不同/);
  assert.match(wiringConflicts(ctx,'3V3 与 3.3V 是同一条网络。').join(''),/核对/);
  assert.match(wiringConflicts({...ctx,nets:[{id:'N1',line:'1V8 = A.1'},{id:'N4',line:'1.8V = B.2'}]},
    '输出为 1V8，再由 1.8V 供电。').join(''),/N1.*N4/);
});
test('不同电源独立叙述、明确经过器件、条件判断、片段只含一条网时不误拦',()=>{
  for(const s of ['输出为 3.3V。3V3 给 U1 供电。','3.3V 经过 FB1 接到 3V3。','3.3V 和 3V3 不是同一条网。','不能认为 3.3V 和 3V3 直接相连。','如果 3.3V 与 3V3 直连，需要核对电流。','电压是 3.3V，网名是 3V3。'])
    assert.deepEqual(wiringConflicts(ctx,s),[],s);
  assert.deepEqual(wiringConflicts({...ctx,nets:ctx.nets.slice(0,1)},'3.3V 直接连接 3V3。'),[]);
});
