const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PageBackups,pageBody,geometryMatches,netlistProof}=require('../build/test/src/page-backup');
const {confirmRemoval}=require('../build/test/src/removal');
const p={scope:'test',page:'p1'};
const line=(type,id,value)=>JSON.stringify({id,type})+'||'+JSON.stringify(value)+'|\n';
const head=line('DOCHEAD','header',{docType:'SCH_PAGE',uuid:p.page});
const keep=line('COMPONENT','r',{x:4,y:6});
const target=line('COMPONENT','led',{x:6,y:4})+line('ATTR','name',{parentId:'led',value:'LED1'});
const source=head+keep+target,after=head+keep;
const state={live:new Map([['r','R1'],['led','LED1']]),components:new Map([['led','LED1'],['r','R1']]),
  pins:new Map([['r.1',{net:'GND',group:'r.1',label:'R1.1'}]]),specifications:new Map([['r','10k']])};
const setup=async(before=source)=>{
  const db=new Map();
  const b=new PageBackups({read:k=>db.get(k),write:async(k,v)=>{db.set(k,v);return true;}});
  const token=await b.prepare(p,before,state,['led']);
  let current=after,writes=0;
  const host={read:async()=>current,write:async s=>{writes++;current=s;return true;},inspect:async()=>state,confirm:async()=>true};
  return {b,token,host,writes:()=>writes,modify:s=>{current=s;},db};
};
test('删除后其他页接线发生变化，或在确认期间变化，均停止恢复并保留备份',async()=>{
  const retained={...state,live:new Map([['r','R1']]),components:new Map([['r','R1']])};
  for(const when of ['before','during']){
    const {b,token,host,writes}=await setup();
    await b.seal(p,token,after,retained);
    let changed=when==='before';
    host.inspect=async()=>changed?{...retained,pins:new Map()}:retained;
    host.confirm=async()=>{changed=true;return true;};
    await assert.rejects(b.restore(p,token,host),/接线已变化/);
    assert.equal(writes(),0);
    assert.equal(b.exportSource(p,token),source);
  }
});
test('损坏的备份清单不能诱发恢复写入',async()=>{
  const {b,token,host,db,writes}=await setup();
  await b.seal(p,token,after);
  const [[key,value]]=db;
  for(const patch of [{refs:['R99']},{netlist:'not-json'},{ids:['r','led'],refs:['R1','R2']}]){
    db.set(key,JSON.stringify({...JSON.parse(value),...patch}));
    await assert.rejects(b.restore(p,token,host),/备份/);
    assert.equal(writes(),0);
  }
});
test('删除前无法核实图页备份时拒绝写图，清单外的 ID 无法进入备份',async()=>{
  const backup=new PageBackups({read:()=>null,write:async()=>true});
  const fake=async()=>({key:'k',targets:[{id:'led',ref:'LED1'}],expected:state});
  let calls=0;
  await assert.rejects(confirmRemoval(fake,async()=>true,async()=>{calls++;return true;},
    async()=>state,ids=>backup.prepare(p,source,state,ids)),/回读/);
  assert.equal(calls,0);
  await assert.rejects(backup.prepare(p,source,state,['name']),/定位/);
  await assert.rejects(backup.prepare({...p,page:'p2'},source,state,['led']),/图页/);
  assert.throws(()=>pageBody('not a drawing',p.page),/图页/);
});
test('恢复前后必须对应同一图页和备份，取消没有写入，恢复只执行一次',async()=>{
  const {b,token,host,writes}=await setup();
  assert.equal(b.describe(p).ready,false);
  assert.equal(b.describe({...p,scope:'another'}),undefined);
  assert.deepEqual(Object.keys(b.describe(p)).sort(),['created','ready','refs','token']);
  await assert.rejects(b.restore(p,token,host),/没有/);
  await b.seal(p,token,after);
  assert.equal(b.exportSource(p,token),source);
  assert.equal(await b.restore(p,token,{...host,confirm:async()=>false}),'已取消恢复。');
  assert.equal(writes(),0);
  await assert.rejects(b.restore(p,'bad-token',host),/没有/);
  assert.match(await b.restore(p,token,host),/已恢复 LED1/);
  assert.equal(writes(),1);
  assert.equal(await host.read(),source);
  assert.equal(b.describe(p),undefined);
  await assert.rejects(b.restore(p,token,host),/没有/);
});
test('删除后编辑或确认时编辑均保留用户的改动，只提供备份导出',async()=>{
  for(const when of ['before','during']){
    const {b,host,writes,modify,token}=await setup();
    await b.seal(p,token,after);
    const edited=after.replace('"x":4','"x":7');
    if(when==='before')modify(edited);
    else host.confirm=async()=>{modify(edited);return true;};
    await assert.rejects(b.restore(p,token,host),/后续编辑/);
    assert.equal(await host.read(),edited);
    assert.equal(writes(),0);
    assert.equal(b.exportSource(p,token),source);
  }
});
test('保留器件移位、非零长度导线消失、额外器件消失时禁止直接恢复',async()=>{
  const wire=x=>line('WIRE','w',{})+line('LINE','l',{lineGroup:'w',startX:2,startY:2,endX:x,endY:2})+
    line('ATTR','net',{key:'NET',value:'GND',parentId:'w'});
  for(const [a,c] of [[source,after.replace('"x":4','"x":3')],[source+wire(5),after],[source+line('COMPONENT','q',{}),after]]){
    const {b,token}=await setup(a);
    await assert.rejects(b.seal(p,token,c),/其他图元变化/);
    assert.equal(b.describe(p).ready,false);
  }
  const {b,token}=await setup(source+wire(2));
  await b.seal(p,token,after);
  assert.equal(b.describe(p).ready,true);
});
test('重编号不影响位置比对，但位移与接线变化会使核对失败',()=>{
  assert.ok(geometryMatches(source,source.replace('"x":4','"zIndex":3,"x":4')+line('ATTR','hidden',{parentId:'r'})));
  assert.equal(geometryMatches(source,source.replace('"x":4','"x":5')),false);
  assert.notEqual(netlistProof(state),netlistProof({...state,pins:new Map()}));
  assert.notEqual(netlistProof(state),netlistProof({...state,specifications:new Map([['r','1k']])}));
});
