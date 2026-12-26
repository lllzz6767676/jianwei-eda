'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {atlas,describePoint}=require('../build/test/src/functional-map');
const {prove,auditPhysical}=require('../build/test/src/change-proof');
const {pointFor}=require('../build/test/src/proof-widget');
const {study}=require('../build/test/src/active-reading');
const {activePacket,checkActive}=require('../build/test/src/active-ai');
const {graph}=require('../build/test/src/pin-reading');
function make(items){
 const nets=new Map(),components=[];
 for(const [ref,[opt,...rows]] of Object.entries(items)){
  components.push({id:ref,model:'',ref,...opt});
  rows.forEach((t,i)=>{
   if(!t)return;
   const [id,pinName,pin=String(i+1)]=t.split(':');
   if(!nets.has(id))nets.set(id,{id,name:id,endpoints:[]});
   nets.get(id).endpoints.push({componentId:ref,pinName,pin});
  });
 }
 return new CircuitIndex(components,Array.from(nets.values()));
}
const wires=ix=>[...ix.nets.values()].flatMap(n=>n.endpoints.map(e=>[e.componentId,e.pin,n.id]));
const read=(ix,r,p,a)=>describePoint(ix,pointFor(ix,r,p),a);
const serial=(b='(RXD3/IRQ)P0.8',a='P0.2(TXD3/PWM1)',far='violet:RXI',extra)=>make({
 U79:[{},'violet:'+a,'cyan:'+b,'other:RXD2',extra],J42:[{footprint:'1X06'},far,'cyan:TXO'],TP6:[{model:'TEST-POINT'},'violet']});
test('成组收发依据同一外设、共同对端和两根独立线，反向接插件脚名不改变观察方向',()=>{
 const ix=serial(),p=read(ix,'J42','1');
 assert.match(p.title,/UART3.*TX/);assert.match(p.intro,/发送/);
 assert.deepEqual(new Set(p.steps.map(t=>t.tag)),new Set(['J42.1','J42.2','U79.1','U79.2','TP6.1']));
 assert.match(read(ix,'TP6','1').intro,/可测/);
 for(const x of [serial('RXD4'),serial('NOTRXD3'),serial(undefined,'TXT3'),serial(undefined,undefined,'violet:TXO'),
  serial(undefined,undefined,undefined,'brown:RXD3'),serial(undefined,undefined,'unrelated:RXI'),
  make({U1:[{},'a:TXD0','a:RXD0'],J1:[{},'a','a']})])
  assert(!atlas(x).stages.some(t=>t.bus));
});
test('伴线焊盘缺失撤回组合结论，当前线仍可读，其他网络缺口不连坐',()=>{
 const ix=serial(),omit=(part,n)=>auditPhysical(ix,wires(ix).filter(([r,p])=>r!==part||p!==n));
 assert.match(read(ix,'J42','1',omit('J42','2')).title,/伴线待核/);
 assert(read(ix,'J42','1',omit('J42','1')).blocked);
 assert.match(read(ix,'J42','1',omit('U79','3')).title,/UART3/);
});
test('I²C 伴线与 SPI 时钟必须在同一端口组，信号名和电源网不兜底',()=>{
 const x=make({U6:[{},'a:SDA4','b:SCL4','d:PB7(MISO)','e:PB8(MOSI)','f:PB9(SCK)'],J19:[{},'a','b','d','e','f']});
 assert.match(read(x,'J19','2').title,/I²C4.*SCL/);assert.match(read(x,'J19','4').title,/SPI.*MOSI/);
 for(const t of ['g:SCK','GND:SCK','f:SCK2','f:SSCK','f']){
  const u=make({U6:[{},'MISO:MISO','MOSI:MOSI',t],J19:[{},'MISO','MOSI','f','GND']});
  assert(!atlas(u).stages.some(s=>s.bus),t);
 }
});
test('复用引脚必须列出模拟输出风险，不能由相似网名或位号套用',()=>{
 const ix=make({U73:[{},'pu:(PWM6/AD1.7/AOUT)P0.8','AD1.7:RAD1.7'],JP8:[{footprint:'1X10'},'pu','AD1.7']});
 const p=read(ix,'U73','1');assert.match(p.title,/AD1.7/);assert.match(p.intro,/AOUT/);assert.match(p.next,/输出模式/);
 assert(!read(ix,'JP8','2').title.includes('复用'));
});
function charger(value='2k',extra,option={},vin='5V',prog='PROG'){
 return make({U93:[{model:'MCP73831',footprint:'SOT23-5',...option},'signal:STAT','GND:VSS','cell:VBAT',vin+':VDD','n:'+prog],
 R61:[{value},'n','GND'],J53:[{},'cell','GND'],...(extra?{J72:[{},extra]}:{})});
}
const plan=(ix,change,a)=>prove(ix,{at:pointFor(ix,'R61','1'),change},a);
test('充电设定的预演对比两次独立工作点，越界与断路撤回改后数值，不修改原网表',()=>{
 const ix=charger('3k'),a=auditPhysical(ix,wires(ix));
 const edit=plan(ix,{type:'value',ohms:'12k'},a);
 assert.equal(edit.status,'ready');
 const q=edit.impact.charges[0];assert.equal(q.output,'U93.3');assert.equal(q.after,1e6/12000);
 assert.equal(q.before,1e6/3000);assert.equal(ix.components.get('R61').value,'3k');
 assert(edit.impact.affected.some(s=>s.downstream.some(p=>p.tag==='J53.1')));
 for(const c of [{type:'value',ohms:'1k'},{type:'omit'},{type:'move',net:'signal'}]){
  const p=plan(ix,c,a);assert.equal(p.impact.charges[0].after,undefined);assert.match(p.headline,/待核对/);
 }
 const check=auditPhysical(ix,wires(ix).filter(([r])=>r!=='J53'));
 assert(read(ix,'R61','1',check).blocked);
 const r=plan(ix,{type:'value',ohms:'12k'},check);
 assert(r.status==='blocked'||!r.impact.charges.length);
});
test('多余直流路径、订货封装冲突、供电误接或错脚号时均不可声称已核实充电设定',()=>{
 for(const c of [charger('2k','n'),charger('2k',null,{footprint:'SO16'}),charger('2k',null,{},'AGND'),charger('2k',null,{},'5V','VBAT'),charger('1k')])
  assert(!atlas(c).stages.some(s=>s.charge));
});
test('盲题不带参考值，正文和表头分别核对电流量纲、换算倍率及引用',()=>{
 const ix=charger(),s=study(graph(ix),ix.components.get('U93'),'5');
 const packet=activePacket(ix,s,false);
 assert(!packet.preview.includes('500 mA')&&!packet.preview.includes('250 mA'));
 const check=(body,header='500|250')=>checkActive(packet,{answer:'【A|'+header+'】恒流阶段按设定支路计算。'+body,citations:packet.required}).issues;
 assert.equal(check('电流由 0.5 A 降至 250000 μA。').length,0);
 assert.equal(check('电流由 500 毫安降至 0.25 安。').length,0);
 for(const text of ['电流由 0.5 mA 降至 0.25 mA。','250 mA 到 500 mA','电流增大。','−500 mA','0.5毫安','0.5 MA','电流250 A','0.25 μA','恒流阶段一定输出 500 mA。'])assert(check(text).length,text);
 assert(check('等效电阻加倍。','0.5|0.25').some(s=>s.includes('安培')));
});
test('仅以相同端点判定别名，交换既有信号名或焊盘重复归属须暂停',()=>{
 const x=serial(),rows=wires(x);
 const replace=(a,b)=>rows.map(([r,p,k])=>[r,p,k==='cyan'?a:k==='violet'?b:k]);
 assert(auditPhysical(x,replace('net_X','net_Y')).results.get('cyan').alias);
 assert(!auditPhysical(x,replace('violet','cyan')).results.get('cyan').match);
 assert.throws(()=>auditPhysical(x,rows.concat([rows[0]])));
});
test('按端口坐标和共同编号复核标注组，不能只按网名拼凑接口',()=>{
 function board(t='PB33_S7_MISO:PB33',far='PB33_S7_MISO:SO',peer='PB22_S7_SCK:CLK'){
  return make({U5:[{},'PB22_S7_SCK:PB22','PB31_S7_MOSI:PB31',t],K8:[{},peer,'PB31_S7_MOSI:SI',far]});
 }
 const x=board(),p=read(x,'K8','1');
 assert.match(p.title,/SPI 标注组/);assert.match(p.detail,/PB33_S7_MISO/);
 assert.equal(p.steps.length,6);
 for(const y of [board('PB33_S7_MISO:PB23'),board('PB33_S6_MISO:PB33','PB33_S6_MISO:SO'),
  board(undefined,'other:SO'),board(undefined,undefined,'PB22_S7_SCK:MISO')])
  assert(!atlas(y).stages.some(s=>s.bus?.annotation));
 assert.equal(read(x,'K8','1',auditPhysical(x,wires(x).filter(([r,n])=>r!=='K8'||n!=='2'))).title,'伴线待核');
});
test('不装件只保留原理图布线，不能当作在装器件或穿越该器件推演',()=>{
 const x=make({J7:[{excluded:'dnp'},'a','b'],P6:[{},'a','b']});
 const c=read(x,'J7','1');assert(c.blocked&&c.wiringOnly);assert.deepEqual(c.steps.map(p=>p.tag),['P6.1']);
 assert(!read(x,'J7','1',auditPhysical(x,wires(x).slice(1))).wiringOnly);
 assert.throws(()=>prove(x,{at:pointFor(x,'J7','1'),change:{type:'move',net:'b'}}),/装配/);
});
