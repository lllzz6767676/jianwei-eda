// Read-only replay of the five source exports and independently captured
// native pad lists. These public projects are not bundled with the extension.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {parseBoard}=require('../build/check/model');
const {Study}=require('../build/check/study');
const {readPad,readPart}=require('../build/check/readout');
const {RouteIndex}=require('../build/check/follow');
const root=path.resolve(process.argv[2]||'build/multi074');
const version=process.argv[3]||require('../extension.json').version;
assert.match(version,/^\d+\.\d+\.\d+$/);
const data={dock:[192,19,982,56],sky:[152,9,566,294],esc:[61,10,200,50],h7:[122,0,611,244],mini:[88,0,305,15]};
const out=[];
for(const [name,[components,loose,count,inner]] of Object.entries(data)){
  const read=f=>fs.readFileSync(path.join(root,name,f),'utf8');
  const b=parseBoard(read('board0.epcb2'),name),s=new Study(b),idx=new RouteIndex(b);
  const cap=JSON.parse(read('capture-'+version+'.json')),native=new Study(cap.board);
  assert.equal(b.key,cap.board.key);assert.deepEqual(cap.errors,[]);
  assert.deepEqual([...b.layers].sort((a,b)=>a-b),[1,2,15,16]);
  assert.equal(b.parts.filter(p=>p.standalone).length,loose);
  assert.equal(b.parts.length,components+loose);
  assert.equal(b.tracks.filter(t=>t.layer>2).length,inner);
  assert.equal(native.pads.size,count);assert.equal(s.pads.size,count);
  assert.equal(cap.pads.length,count);assert.equal(new Set(cap.pads.map(p=>p[0])).size,count);
  const stats={name,components,loose,pads:count,inner,clicks:cap.clicks.length,readMs:cap.readMs,maxDeltaMil:0,peer:0,isolated:0,traced:0};
  for(const p of b.parts){
    const x=readPart(s,p),y=readPart(native,native.parts.get(p.id));
    assert(x.what&&x.where);assert.equal(x.label,y.label,p.ref);
  }
  for(const [id,num,net,x,y] of cap.pads){
    for(const scan of [s,native]){
      const pin=scan.pads.get(id)?.pad;assert(pin,id);
      assert.equal(pin.num,num,id);assert.equal(pin.net||'',net,id);
      const delta=Math.hypot(pin.x-x,pin.y-y);
      assert(delta<=.16,id);stats.maxDeltaMil=Math.max(stats.maxDeltaMil,delta);
    }
    const e=s.pads.get(id),p=e.part,result=readPad(s,e);
    assert.equal(!!e.pad.drill,!!native.pads.get(id).pad.drill,'drill '+name+' '+p.ref+'.'+num);
    assert.equal(idx.padOf({primitiveId:id,primitiveType:'Pad',net,parentComponentPrimitiveId:p.standalone?undefined:p.id}),id);
    assert(result.how&&!/undefined|NaN|Infinity/.test(result.how+result.width+result.metric));
    if(!net){stats.isolated++;assert(!result.net&&!result.peer&&!result.route);}
    if(result.peer){
      stats.peer++;assert.equal(result.peer.pad.net,net);
      assert(result.peer.part!==p&&!result.peer.part.assembly&&!result.peer.part.standalone);
    }
    if(result.route){
      stats.traced++;assert(result.peer&&result.route.length>0&&Number.isFinite(result.route.length));
    }
  }
  assert.equal(stats.clicks,loose?4:3);
  assert(cap.clicks.every(row=>row[3]===true));
  const text=(ref,num)=>{const p=b.parts.find(p=>p.ref===ref);return readPad(s,s.pads.get(p.pads.find(a=>a.num===num).id)).how;};
  if(name==='dock'){
    assert.match(text('C12','1'),/C12.*C11.*耦合.*分段/);
    assert.match(text('U19','1'),/受控供电.*内层2/);
    assert.match(text('U7','53'),/UP_DM.*回流/);
  }
  if(name==='sky'){
    assert.match(text('U11','8'),/R52.*R53.*R51.*U11\.8/);
    assert.match(text('U11','5'),/C40.*R54.*U11\.5/);
    assert.match(text('USB1','6'),/R26.*OTG_FS_DP/);
  }
  if(name==='esc'){
    assert.match(text('U3','20'),/C9.*VS_A/);assert.doesNotMatch(text('U3','20'),/串阻/);
    assert.match(text('U3','19'),/R14.*Q1\.4.*VS_A.*U3\.18/);
    assert.match(text('U2','9'),/R3.*R4.*分压/);
  }
  if(name==='h7'){
    assert.match(text('U11','5'),/数据线.*命令线.*回流/);
    assert.match(text('U2','15'),/外接支路.*负载/);
    assert.match(text('X2','1'),/C15.*振荡/);
  }
  if(name==='mini'){
    assert.match(text('U5','1'),/L1.*D6.*升压/);
    assert.match(text('ESP32主控芯片','39'),/C13.*建立时间/);
    assert.match(text('U6','5'),/电池端.*充电输入/);
  }
  out.push(stats);
}
process.stdout.write(JSON.stringify(out,null,2)+'\n');
