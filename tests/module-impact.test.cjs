'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {atlas,describePoint}=require('../build/test/src/functional-map');
const {prove,auditPhysical}=require('../build/test/src/change-proof');
const {pointFor,evidence}=require('../build/test/src/proof-widget');
const {drawing}=require('../build/test/src/rehearsal');
const {diagramData,readHandoff}=require('../build/test/src/local-handoff');
function circuit(parts,pins){
 const nets=new Map();
 for(const [ref,list] of Object.entries(pins)){
  for(const [i,v] of list.entries()){
   if(!v)continue;
   const [name,pinName,pin=String(i+1)]=v.split(':');
   if(!nets.has(name))nets.set(name,{id:name,name,endpoints:[]});
   nets.get(name).endpoints.push({componentId:ref,pin,pinName});
  }
 }
 return new CircuitIndex(Object.keys(parts).map(ref=>({id:ref,ref,model:'',...parts[ref]})),Array.from(nets.values()));
}
const contacts=ix=>[...ix.nets.values()].flatMap(n=>n.endpoints.map(e=>[e.componentId,e.pin,n.name]));
const move=(ix,r,n,target,audit)=>prove(ix,{at:pointFor(ix,r,n),change:{type:'move',net:target}},audit);
function bridge(opts={}){
 const pins=['VIN','orange','black','gold','grey','GND','d','c','b','a','select','3V3'];
 if(opts.name)pins[1]+=':'+opts.name;
 if(opts.cut)pins[9]=null;
 if(opts.short)pins[2]='orange';
 return circuit({IC81:{model:'DRV8835',footprint:'WSON-12',...opts.chip},P56:{model:'header'},U12:{},J7:{},R99:{value:'39'},Q9:{},U15:{model:'LDO'}},
 {IC81:pins,P56:['orange','black','gold','grey'],U12:['remote','b','c','d','select','a2','ctrl'],J7:['VIN','GND','5V'],R99:['remote','a'],
 Q9:['GND:S','foo:G','tiny:D'],U15:['5V:VIN','GND:GND','ctrl:EN','3V3:VOUT']});
}
test('renamed two-channel part, resistor-mediated input, exact downstream and stable control',()=>{
 const ix=bridge(),raw=JSON.stringify(drawing(ix));
 const p=move(ix,'U12','1','a2');
 const h=p.impact.affected.find(x=>x.stage.includes('A 路'));
 assert(h.before.downstream.some(t=>t.tag==='P56.2'));
 assert(!p.impact.affected.some(x=>/B 路|Q9/.test(x.stage)));
 assert(p.impact.controls.some(t=>t.includes('B 路')));
 assert.equal(JSON.stringify(drawing(ix)),raw);
 const rec=evidence(ix,p,undefined,'test');
 assert(rec.nets.some(n=>n.name==='orange'&&n.endpoints.some(e=>e.ref==='P56')));
});
test('wrong package, missing pin, pin disagreement, symbol conflict, short and unknown suffix all withhold the channel',()=>{
 for(const o of [{chip:{footprint:'TSSOP-12'}},{cut:true},{name:'BOUT1'},{chip:{symbolConflict:'wrong device'}},{chip:{model:'DRV8835X'}},{short:true}]){
  const ix=bridge(o),r=describePoint(ix,pointFor(ix,'IC81','2'));
  assert(!r.sheet,JSON.stringify(o));
 }
});
test('mixed DRV8833 variants require the matching 16-pin map',()=>{
 for(const [pack,pin,correct,wrong] of [['HTSSOP-16','16','AOUT1','AIN1'],['WQFN-16','2','AOUT1','AOUT2']]){
  function fixture(tag){
   const pins=Array.from({length:16},(_,i)=>'S'+i);
   pins[+pin-1]+=':'+tag;
   return circuit({U78:{model:'DRV8833',footprint:pack}},{U78:pins});
  }
  assert.equal(atlas(fixture(correct)).stages.filter(x=>x.sheet).length,2);
  assert.equal(atlas(fixture(wrong)).stages.filter(x=>x.sheet).length,0);
 }
});
test('regulator enable fans out only on its supplied rail, no shared ground flood',()=>{
 const ix=bridge(),p=move(ix,'U12','7','a2');
 assert(p.impact.affected.some(v=>v.stage.includes('U15')&&v.level===0));
 for(const ch of ['A','B'])assert(p.impact.affected.some(v=>v.stage.includes(ch+' 路')&&v.level===1));
 assert(!p.impact.affected.some(x=>x.stage.includes('Q9')));
});
test('motor output conflict suspends only the implicated channel, preserving independent B',()=>{
 const ix=bridge(),a=auditPhysical(ix,contacts(ix).filter(([r,t])=>r!=='P56'||t!=='1'));
 assert(describePoint(ix,pointFor(ix,'IC81','10'),a).blocked);
 assert(!describePoint(ix,pointFor(ix,'IC81','7'),a).blocked);
 const p=move(ix,'IC81','10','a2',a);
 assert(!p.impact.affected.some(x=>x.stage.includes('A 路')));
 assert(p.impact.warnings.length);
});
test('changed return with verified LED input keeps only the path and suppresses the function',()=>{
 const ix=circuit({U67:{},R29:{value:'200'},LED7:{model:'LED'},P13:{}},
 {U67:['command','target'],R29:['command','feed'],LED7:['feed:A','GND:K'],P13:['GND']});
 const audit=auditPhysical(ix,contacts(ix).filter(x=>x[0]!=='P13'));
 const p=move(ix,'R29','1','target',audit);
 assert(p.impact.warnings.length);
 assert(p.impact.affected.some(x=>x.ports.some(y=>y.tag==='LED7.1')&&!x.downstream.length&&!x.conditional));
});
test('unknown actor and a capacitor cannot be traversed as a signal driver',()=>{
 const ix=circuit({C3:{value:'1nF'},IC8:{},Q8:{},J9:{}},{IC8:['OUT'],C3:['OUT','far'],Q8:['far:G','GND:S','load:D'],J9:['new','load']});
 assert.equal(move(ix,'IC8','1','new').impact.affected.length,0);
});
function divider(){
 return circuit({R72:{value:'30k'},R25:{value:'10k'},J3:{}},{R72:['VIN','test'],R25:['test','GND'],J3:['test','GND','VIN']});
}
test('loaded divider, boundary equality, conservation, stability and omitted lower arm',()=>{
 const ix=divider(),at=pointFor(ix,'J3','1'),plan={at,change:{type:'value',ohms:'45k'},resistor:'R72',input:2,limit:2/7,load:10000};
 const p=prove(ix,plan);
 for(const [x,d] of [[p.volts.a,7],[p.volts.b,10]]){
  assert(Math.abs(x.v-2/d)<1e-11);assert.equal(x.over,false);
  assert(Math.abs(x.amps*2-x.loadWatts-x.resistors.reduce((s,t)=>s+t.watts,0))<1e-12);
 }
 assert(!p.checks.some(x=>x.state==='flip'&&x.ref==='R25'));
 for(const load of [-3,NaN,Infinity,0,1e15,'2k'])assert.throws(()=>prove(ix,{...plan,load}));
 assert.throws(()=>prove(ix,{at,change:{type:'omit'},limit:3}));
});
test('local drawing transfer preserves identity and fails closed on a duplicate id or invalid owner',async()=>{
 const ix=bridge(),a=diagramData(ix,pointFor(ix,'IC81','4'));
 const send=x=>readHandoff([new Blob([JSON.stringify(x)])]);
 const copy=await send(a);
 assert.equal(copy.pin,'4');assert.equal(copy.ref,'IC81');
 await assert.rejects(send({...a,components:[...a.components,a.components[0]]}));
 await assert.rejects(send({...a,components:a.components.slice(1)}));
});

test('asymmetric multi-input sensing is calculated on the full reference, including cross-coupling; a remote missing return suspends the numbers',()=>{
 const ix=circuit({R42:{value:'7k'},R43:{value:'2k'},R44:{value:'3k'},R45:{value:'22k'},R46:{value:'1k'},R47:{value:'10k'},U91:{},P76:{}},
 {R42:['one','mx'],R43:['mx','GND'],R44:['mx','mid'],R45:['two','my'],R46:['my','GND'],R47:['my','mid'],U91:['mx','my','mid'],P76:['one','two','GND']});
 const plan={at:pointFor(ix,'R42','2'),change:{type:'value',ohms:'8k'}};
 const p=prove(ix,plan),m=p.star,probe=m.probes.findIndex(x=>x.id==='my');
 assert.equal(m.columns.length,2);
 assert(m.columns[0].before.volts[probe]>m.columns[0].after.volts[probe]);
 for(const c of m.columns)for(const v of [c.before,c.after])assert(Math.abs(v.draw-v.watts)<1e-12);
 const altered=contacts(ix).filter(pin=>pin[0]!=='R45'||pin[1]!=='1');
 const bad=prove(ix,plan,auditPhysical(ix,altered));
 assert(!bad.star);
 assert(bad.status==='blocked'||bad.impact.warnings.length);
 const opened=prove(ix,{...plan,change:{type:'omit'}});
 assert(opened.star.columns[0].after.volts.every(v=>Math.abs(v)<1e-12));
});
test('identical shell tabs on one footprint are one electrical contact; differing nets or owners fail',()=>{
 const {contactList}=require('../build/test/src/local-handoff');
 const part={ref:'P33',pads:[{num:'S',net:'GND'},{num:'S',net:'GND'}]};
 assert.deepEqual(contactList({parts:[part]}),{contacts:[['P33','S','GND']],repeats:1});
 assert.throws(()=>contactList({parts:[part,part]}));
 part.pads[0].net='VIN';
 assert.throws(()=>contactList({parts:[part]}));
});
test('library-prefix LED needs matching polarity pins and is not inferred from LED driver or a substring',()=>{
 const lights=(model,extra={})=>{
  const pins=['a:PLUS','b:MINUS'];
  const ix=circuit({X55:{model,...extra}},{X55:pins});
  return atlas(ix).stages.filter(x=>x.domain==='指示').length;
 };
 assert.equal(lights('VendorX_Series_LED_0805'),1);
 assert.equal(lights('SCALED_FUSE'),0);
 assert.equal(lights('OTHER_LED_DRIVER'),0);
 const ix=circuit({X3:{model:'Co_LED_PCB'}},{X3:['t:SDA','v:SCL']});
 assert.equal(atlas(ix).stages.filter(s=>s.domain==='指示').length,0);
});
