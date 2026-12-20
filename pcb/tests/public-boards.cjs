// Opt-in, read-only regression on locally cached public designs. Never opens EDA
// or contacts a model. Layout of the fixtures is documented in docs/v073-web.md.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {parseBoard}=require('../build/check/model');
const {Study}=require('../build/check/study');
const {readPart,readPad}=require('../build/check/readout');
const {RouteIndex}=require('../build/check/follow');
const root=path.resolve(process.argv[2]||'build/web071');
const version=process.argv[3]||require('../extension.json').version;
assert.match(version,/^\d+\.\d+\.\d+$/);
const fixtures={buck:[55],pd:[231,208,4],f405:[287],hub:[28,22],power:[84],stm:[178],
  usb:[159],ink:[452],keys:[535],split:[477,162,425]};
const freePads={'ink-0':5,'keys-0':7,'split-0':4,'split-2':4};
const counts={boards:0,pads:0,standalone:0,NC:0,peer:0,route:0,native:0,clicks:0};
for(const [name,sizes] of Object.entries(fixtures))for(const [i,size] of sizes.entries()){
  const file=rel=>path.join(root,name,rel);
  const title=name+'-'+i;
  const b=parseBoard(fs.readFileSync(file('board'+i+'.epcb2'),'utf8'),title);
  const s=new Study(b),idx=new RouteIndex(b);
  const free=b.parts.filter(p=>p.standalone).length;
  assert.equal(free,freePads[title]||0,title);
  assert.equal(s.pads.size,size+free,title);
  counts.standalone+=free;
  assert.equal(s.pending.size,0,title);
  counts.boards++;
  for(const p of b.parts){
    const r=readPart(s,p);
    assert(r.what&&r.where,p.ref);
    for(const pad of p.pads){
      counts.pads++;
      const hit={primitiveId:pad.id,primitiveType:'Pad',parentComponentPrimitiveId:p.standalone?undefined:p.id,net:pad.net};
      assert.equal(idx.padOf(hit),pad.id,title);
      const q=readPad(s,s.pads.get(pad.id));
      assert(q.how&&!/NaN|undefined|Infinity/.test(q.how+q.metric+q.width),title);
      if(!pad.net){counts.NC++;assert(!q.net&&!q.peer&&!q.route,title);}
      if(q.peer){
        counts.peer++;
        assert(pad.net&&q.peer.pad.net===pad.net&&q.peer.part.id!==p.id&&!q.peer.part.assembly,title);
      }
      if(q.route){counts.route++;assert(q.peer&&Number.isFinite(q.route.length)&&q.route.length>0,title);}
    }
  }
  const part=ref=>b.parts.find(p=>p.ref===ref);
  const role=ref=>readPart(s,part(ref)).label;
  const net=n=>s.nets.get(n);
  if(title==='f405-0'){
    assert.equal(net('PH0').kind,'晶振');
    assert(s.findings.some(v=>v.title.includes('X7')&&v.detail.includes('32.768 kHz')));
    assert.equal(net('CAN1H').pair,'CAN1L');assert.equal(net('CAN1-TX').kind,'数字');
  }
  if(title==='pd-0'){assert.match(role('U1'),/快充/);assert.equal(net('DP').pair,'DM');}
  if(name==='buck')assert.equal(role('C5'),'自举电容');
  if(name==='stm')assert.equal(part('U4').pads.length,5);
  if(name==='usb')assert.equal(net('SW_EN').kind,'复位');
  if(name==='power')assert.equal(role('R3'),'自举串联电阻');
  if(name==='ink'){
    assert(b.outline.openPath&&!b.outline.exact);
    const end=s.pads.get(part('U1').pads.find(p=>p.num==='6').id);
    assert.match(readPad(s,end).how,/R30.*R31.*C11/);
  }
  if(name==='keys')assert.equal(net('USB_OTG_D+').pair,'USB_OTG_D-');
  if(title==='split-1')assert.equal(net('P0.00').kind,'晶振');
  if(!['buck','pd','f405','hub','power','stm'].includes(name))continue;
  const source=file('capture'+(i?'-'+i:'')+'-'+version+'.json');
  const c=JSON.parse(fs.readFileSync(source,'utf8'));
  assert.equal(c.board.key,b.key,title);assert.deepEqual(c.errors,[]);
  assert.equal(c.pads.length,size);assert.equal(new Set(c.pads.map(v=>v[0])).size,size);
  const native=new Study(c.board);
  for(const p of b.parts)assert.equal(readPart(native,native.parts.get(p.id)).label,role(p.ref),title);
  for(const [id,num,network,x,y] of c.pads){
    const {pad}=s.pads.get(id);
    assert.equal(pad.num,num);assert.equal(pad.net||'',network);
    assert(Math.hypot(pad.x-x,pad.y-y)<=.16,title);
    counts.native++;
  }
  assert.equal(c.clicks.length,3);
  for(const hit of c.clicks){assert.equal(hit[3],true,title);counts.clicks++;}
}
assert.equal(counts.standalone,20);assert.equal(counts.pads-counts.standalone,3307);assert.equal(counts.native,1097);
console.log(JSON.stringify(counts));
