const test=require('node:test');
const assert=require('node:assert/strict');
const {Study}=require('../build/check/study');
const {readPart,readPad,padLabel}=require('../build/check/readout');
const {RouteIndex,SnapCursor}=require('../build/check/follow');
const sample=require('../examples/stm32.json');
const blank=require('../blank.cjs');
const board=new Study(sample);
const part=(s,ref)=>s.steps.find(p=>p.ref===ref);
function pin(s,ref,num,index=0){
  const pad=part(s,ref).pads.filter(p=>p.num===String(num))[index];
  return s.pads.get(pad.id);
}

test('已布线板和空板 354 次逐脚点读，每个候选对端都属于当前焊盘的网络，原板保持不变',()=>{
  for(const b of [sample,blank]){
    const before=JSON.stringify(b),s=new Study(b);
    assert.equal(s.pads.size,177);
    for(const p of s.steps){
      const t=readPart(s,p);
      assert(t.what&&t.where&&t.avoid&&t.wire,p.ref);
      assert.doesNotMatch(t.what+t.where+t.measure,/undefined|NaN|Infinity/);
      if(b===blank)assert.equal(t.measure,'');
    }
    for(const e of s.pads.values()){
      const t=readPad(s,e);
      assert.equal(t.head,padLabel(e));
      assert(t.how);
      assert.doesNotMatch(t.how+t.metric+t.avoid+t.width,/undefined|NaN|Infinity/);
      if(b===blank)assert(!t.metric.includes('mm')&&!t.route);
      for(const peer of t.others)assert(peer.pad!==e.pad&&peer.pad.net===e.pad.net);
      if(t.peer)assert(t.others.includes(t.peer));
    }
    assert.equal(JSON.stringify(b),before);
  }
});

test('同类元件由实际接线区分限流、上拉、分支和复位用途，脚号随网络变化',()=>{
  const describe=ref=>readPart(board,part(board,ref));
  assert.match(describe('R14').what,/R14.*LED1.*PC13.*GND/);
  assert.match(describe('R15').what,/NRST.*3V3.*上拉/);
  assert.match(describe('C5').measure,/C5\.2.*U1\.7.*14\.28 mm/);
  assert.match(describe('C5').where,/复位.*U1\.7/);
  assert.match(describe('C11').what,/OSC_IN.*X1/);
  assert.match(describe('X1').what,/OSC_IN.*OSC_OUT.*U1.*C11.*C12/);
  const b=structuredClone(sample);
  b.parts.find(p=>p.ref==='R14').pads[0].net='3V3';
  b.parts.find(p=>p.ref==='C5').pads[0].net='3V3';
  const updated=new Study(b);
  assert.match(readPart(updated,part(updated,'R14')).what,/3V3.*GND/);
  assert.doesNotMatch(readPart(updated,part(updated,'C5')).what,/NRST|复位/);
});

test('不同电源和不同地不作为同网对端，换对照焊盘只改变度量',()=>{
  const from=pin(board,'C7',2),t=readPad(board,from);
  assert.equal(padLabel(t.peer),'U1.9');
  assert.match(t.metric,/0\.74 mm.*2\.17 mm/);
  assert.match(t.more,/两面/);
  assert.match(t.avoid,/不同网络/);
  const wrong=readPad(board,from,pin(board,'LDO1',5).pad.id);
  assert.equal(wrong.peer,t.peer);
  const measure=readPad(board,from,pin(board,'C8',2).pad.id);
  assert.equal(padLabel(measure.peer),'C8.2');
  assert.equal(measure.how,t.how);
  assert.notEqual(measure.metric,t.metric);
  const b=structuredClone(sample);
  b.parts.find(p=>p.ref==='C7').pads.find(a=>a.num==='1').net='AGND';
  const mixed=new Study(b);
  const info=readPart(mixed,part(mixed,'C7'));
  assert.equal(info.path.length,1);
  assert(!info.path[0].includes('GND'));
  const isolated=new Study({...sample,vias:[]});
  assert(!readPad(isolated,pin(isolated,'C7',2)).route);
});

test('USB 同网不同焊盘分别计长，同号屏蔽脚按物理 ID 区分，空脚不提供走线',()=>{
  const a=readPad(board,pin(board,'USB1',6)),b=readPad(board,pin(board,'USB1',8));
  assert.equal(a.net,b.net);
  assert.equal(padLabel(a.peer),'U1.33');
  assert.match(a.how,/USB_D-_PA11/);
  assert.match(a.width,/阻抗/);
  assert.notEqual(a.metric,b.metric);
  const p=readPad(board,pin(board,'USB1',13,0)),q=readPad(board,pin(board,'USB1',13,1));
  assert.notEqual(p.head,q.head);
  assert(!p.peer);
  assert.match(p.how,/参考铜面/);
  const missing=readPad(board,pin(board,'USB1',3));
  assert(!missing.net&&!missing.others.length&&!missing.width&&!missing.peer);
  assert.match(missing.how,/不要起线/);
  const one=new Study({...sample,parts:[part(board,'C5')],tracks:[],vias:[]});
  assert.match(readPad(one,pin(one,'C5',2)).how,/只读到这一个/);
});

test('复位线芯片端和按键端针对各自支路提示，晶振、接口和电源网不共用走法',()=>{
  const a=readPad(board,pin(board,'U1',7)),b=readPad(board,pin(board,'SW1',2));
  assert.equal(padLabel(a.peer),'C5.2');
  assert.notEqual(a.how,b.how);
  assert.match(b.how,/按键/);
  assert.match(readPad(board,pin(board,'J1',18)).how,/引到接口/);
  assert.match(readPad(board,pin(board,'C12',2)).how,/振荡节点/);
  assert.match(readPad(board,pin(board,'U1',36)).how,/旁路电容/);
});

test('吸附保留实际脚，拒绝父器件不符的点选和重复图元标识',async()=>{
  const routes=new RouteIndex(sample),cursor=new SnapCursor(routes),e=pin(board,'C5',2);
  const hit={primitiveId:e.pad.id,net:e.pad.net};
  assert.equal(await cursor.sample(e.pad,async()=>hit,0),'NRST');
  assert.equal(cursor.originPad,e.pad.id);
  assert(!routes.selected({...hit,parentComponentPrimitiveId:'wrong'}));
  assert(!routes.selected({...hit,net:'GND'}));
  cursor.reset();
  assert.equal(cursor.originPad,undefined);
  const corrupt=structuredClone(sample);
  corrupt.parts[1].pads[0].id=corrupt.parts[0].pads[0].id;
  assert.throws(()=>new Study(corrupt),/重复/);
});
