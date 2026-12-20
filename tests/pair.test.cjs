'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {paired}=require('../scripts/pair-fixtures.cjs');
const {matchPin,fromPad,asDrawing}=require('../build/test/pcb/src/pair');
const {rehearse,drawing,tracePad,variant}=require('../build/test/src/rehearsal');
const {reportHtml}=require('../build/test/src/rehearsal-report');
const {assemblyPlan,savedAssembly}=require('../build/test/src/assembly');
const {parseNativeJlcNetlist:parse}=require('../build/test/src/native-netlist');
const {CircuitIndex}=require('../build/test/src/circuit');
const {ix,d,j}=paired('stm32'),t={id:'gge11',pin:'1'},v={...t,pin:'2'};
const teach=()=>parse(JSON.stringify(require('../examples/learn.netlist.json')));
const clone=structuredClone;
test('主样板双向追线，选中唯一实物，未布线时不虚构通路',()=>{
  const f=tracePad(ix,t,j);
  assert.equal(f.pad.id,'e26e13');assert.equal(f.route.to,'LED2.2');assert.equal(f.route.segments.size,2);
  assert.deepEqual(fromPad(d,j,f.pad.id).target,t);
  const other=clone(j);other.board.tracks=[];
  const open=tracePad(ix,t,other);assert(open.pad);assert(!open.route);assert.equal(open.tracks.length,0);
  other.board.tracks=[f.tracks[0]];assert(!tracePad(ix,t,other).route);
  assert.match(tracePad(ix,{id:'gge1',pin:'13'},j).reason,/多个焊盘/);
});
test('同网独立焊盘不冒充原理图引脚，真实封装的对端仍须逐一相符',()=>{
  const board=clone(j),pin=matchPin(d,board,t).pad;
  const loose={id:'loose',ref:'测试点 1 #1',standalone:'test',footprint:'',pads:[{...pin,id:'loose'}]};
  board.board.parts.push(loose);
  assert.deepEqual(fromPad(d,board,pin.id).target,t);
  assert(!fromPad(d,board,'loose').target);
  delete loose.standalone;
  assert.match(matchPin(d,board,t).reason,/对端身份/);
  loose.standalone='pad';
  board.board.parts.find(p=>p.ref==='LED2').pads=[];
  assert.match(matchPin(d,board,t).reason,/端点集合/);
});
test('过期或跨工程、同网名异页、重标号和重用 ID 都不跳转',()=>{
  for(const mutate of [
    (a,b)=>b.target.project+='new',(a,b)=>b.target.sch+='new',(a,b)=>b.board.key+='other',
    (a,b)=>{b.origin='live';b.time=1;},
    a=>a.nets.push({...a.nets.find(n=>n.name==='$1N1790'),id:'other',endpoints:[]}),
    a=>a.components.find(c=>c.id===t.id).ref='R88',
    a=>a.components.push({...a.components.find(c=>c.id===t.id),sheetId:'page2'}),
    (a,b)=>b.board.parts.find(p=>p.uid===t.id).uid='unknown',
    (a,b)=>b.board.parts.find(p=>p.uid===t.id).pads.push({...b.board.parts.find(p=>p.uid===t.id).pads.find(p=>p.num==='1')})
  ]){
    const a=clone(d),b=clone(j);mutate(a,b);
    assert(matchPin(a,b,t).reason);assert(!fromPad(a,b,'e26e13').target);
  }
  const raw=clone(require('./fixtures/host-netlist.json'));raw.components[t.id].props.DNP='Yes';
  assert.match(matchPin(asDrawing(raw),j,t).reason,/装配/);
});
test('当前脚没变但另一个脚丢失，撤回装配候选，不牵连无关网络',()=>{
  const good=clone(j);
  good.board.parts.flatMap(p=>p.pads).find(p=>p.net==='NRST').net='NRST_ALTERED';
  assert(rehearse(ix,t,undefined,good).available);
  const broken=clone(j);
  broken.board.parts.find(p=>p.uid===t.id).pads=broken.board.parts.find(p=>p.uid===t.id).pads.filter(p=>p.num!=='2');
  assert(matchPin(d,broken,t).pad);
  const r=rehearse(ix,t,undefined,broken);
  assert(!r.available);assert.match(r.stop,/焊盘/);
});
test('仅改 R13.2 会重判 LED2 与共用 PC13 的支路，保存的保留决定与基线不变',()=>{
  const decision=savedAssembly(assemblyPlan(ix,ix.components.get(t.id)),t.id,{goal:'keep'});
  const before=JSON.stringify({decision,d,j});
  assert(!rehearse(ix,t,undefined,j,[decision]).available);
  const move={type:'move',net:'PC13'},r=rehearse(ix,v,move,j,[decision]);
  assert.match(r.warning,/电流源/);assert(!r.available);assert.match(r.calls.join(''),/R14/);
  assert.match(r.changedPeers.join(' '),/J1\.19/);
  assert.match(r.control.join(' '),/R13\.1/);
  assert.match(r.control.join(' '),/直接接线/);
  assert.match(r.board,/仍接 3V3/);
  assert.equal(before,JSON.stringify({decision,d:drawing(ix),j}));
  assert.equal(rehearse(ix,t,undefined,j).available,true);
  assert.match(rehearse(ix,t,{type:'omit'},j).broken,/LED2 不会亮/);
  assert(!tracePad(variant(ix,v,move),v,j).pad);
});
test('UNO 原厂单脚改线副本与预演一致，RN4 整包不放行，串口分开核对',()=>{
  const original=parse(JSON.stringify(require('../examples/uno-rev3/original.netlist.json')));
  const wired=parse(JSON.stringify(require('../examples/uno-rev3/rewired.netlist.json')));
  const pin={id:'ON',pin:'C'},move={type:'move',net:'IO0'};
  const after=variant(original,pin,move),r=rehearse(original,pin,move);
  const sets=ix=>drawing(ix).nets.map(n=>[n.name,n.endpoints.map(p=>p.componentId+'.'+p.pin).sort()]);
  assert.deepEqual(sets(after),sets(wired));assert.match(r.calls.join(''),/IO0/);
  assert.match(r.control.join(' '),/RX.*TX/);
  const guard=rehearse(original,{id:'RN4',pin:'1'},{type:'omit'});
  assert.equal(guard.protectedChannels.length,8);assert.match(guard.broken,/串口/);assert(!guard.available);
  assert.throws(()=>variant(original,{id:'RN4',pin:'1'},{type:'value',ohms:'1k'}));
});
test('两个 10k 不同职责，改值重新计算，断反馈或增加负载均停用原公式',()=>{
  const x=teach(),part=id=>({id,pin:'1'}),top=part('r2');
  assert.equal(x.components.get('r6').value,x.components.get('r7').value);
  assert.match(rehearse(x,part('r6')).current.role,/复位/);
  assert.match(rehearse(x,part('r7')).current.role,/采样/);
  const changed=rehearse(x,top,{type:'value',ohms:'22k'});
  assert.match(changed.current.term,/15\.75%/);assert.match(changed.after.term,/45\.95%/);
  for(const ohms of ['-1k','0','1V','1Ω V','100k'])assert.throws(()=>variant(x,top,{type:'value',ohms}));
  assert.match(rehearse(x,top,{type:'omit'}).broken,/停止原分压/);
  const moved={type:'move',net:'FB'};
  assert.match(rehearse(x,part('r7'),moved).calls.join(' '),/停止原分压/);
  assert(!rehearse(variant(x,part('r7'),moved),top).current.term);
});
test('等价的输入顺序与改动次序不改变结论',()=>{
  const copy=new CircuitIndex([...d.components].reverse(),d.nets.map(n=>({...n,endpoints:[...n.endpoints].reverse()})).reverse());
  for(const c of [{type:'move',net:'PC13'},{type:'omit'},{type:'value',ohms:'2200'},undefined])
    assert.deepEqual(rehearse(copy,v,c,j),rehearse(ix,v,c,j));
});
test('报告拒绝脚本、设备路径、密钥、账户与未列出的配置',()=>{
  const result=rehearse(ix,v,{type:'move',net:'PC13'},j);
  const html=reportHtml({title:'<script>alert(1)</script>',page:'C:\\Users\\secret\\project',anchor:'token=private-key',side:'abc@sample.com',position:'P1',time:'12',release:'RC',
    status:'sk-sensitive-secret',evidence:['Bearer Credential','https://test.invalid?x=secret'],config:'UNLISTED',result});
  assert.doesNotMatch(html,/<script|private-key|Credential|secret|@sample|UNLISTED|test.invalid|\\Users/i);
  assert.match(html,/PC13/);assert.match(html,/R13\.2/);assert.match(html,/恢复原图/);
});
