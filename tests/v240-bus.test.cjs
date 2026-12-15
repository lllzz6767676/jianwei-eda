const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {parseNativeJlcNetlist:parse}=require('../build/test/src/native-netlist');
const {CircuitIndex}=require('../build/test/src/circuit');
const {BoardPlan,eligible}=require('../build/test/src/board-plan');
const {componentCard}=require('../build/test/src/reader');
const {calculateFor,evaluateCalculation}=require('../build/test/src/calculations');
const {assemblyPlan,assemblyVerdict}=require('../build/test/src/assembly');
const {alternateBus}=require('../build/test/src/i2c-signals');
test('网名带 SPI 编号、空格、斜杠时提示复用，避免把单词中间的子串算进去',()=>{
  for(const n of ['SDA/PICO','SPI2_SDA','SCK SCL','SDI/SDA'])assert.equal(alternateBus(n),true,n);
  for(const n of ['SDA','SCL1','DSPIS','SCLAMP'])assert.equal(alternateBus(n),false,n);
});
const sensor='Temperature_Sensor_TMP102_Qwiic';
const fresh=board=>JSON.parse(fs.readFileSync('examples/validation-v240/'+board+'/original.netlist.json','utf8'));
const read=v=>parse(JSON.stringify(v));
const get=(i,r)=>i.componentFor('',r);
const port=i=>new BoardPlan(i).features.filter(f=>eligible(f)&&f.plan.role==='parallel-port').map(f=>f.refs);
const testInputs={cb:'100',tr:'300',vol:'0.4',iol:'3'};
function names(board,d,c){
  for(const p of Object.values(board.components))for(const pin of Object.values(p.pinInfoMap)){
    if(pin.net==='SDA')pin.net=d;
    else if(pin.net==='SCL')pin.net=c;
  }
  return board;
}

test('双口识别同时依赖设备脚和连接关系，允许编号与匿名线，拒绝相反标注与两条总线混配',()=>{
  for(const [s,t] of [['SDA','SCL'],['SDA1','SCL1'],['I2C1SDA','I2C1SCL'],['I2C1_SDA','I2C1_SCL'],['$1N42','$1N43'],['N$17','N$9']]){
    assert.deepEqual(port(read(names(fresh(sensor),s,t))),['J2']);
  }
  for(const [s,t] of [['SCL','SDA'],['SDA2','SCL1'],['I2C1SDA','I2C2SCL'],['DSDA','DSCL'],['GND','SCL'],['SDA','N$3'],['BOOT0','RESET']]){
    assert.deepEqual(port(read(names(fresh(sensor),s,t))),[],s+' '+t);
  }
  const x=names(fresh(sensor),'N$1','N$2');
  const a=Object.values(x.components.U1.pinInfoMap).find(p=>p.name==='SDA');
  a.name='GPIO1';
  assert.deepEqual(port(read(x)),[]);
  a.name='(SDA/RX)';
  assert.deepEqual(port(read(x)),[]);
});
test('复用引脚只允许复核上拉，不放行删电阻，设备端确有两根线时可分别评估扩展口',()=>{
  for(const [name,ref] of [['Qwiic_Button','J3'],['Qwiic_Twist','J4'],['SparkFun_Qwiic_Buzzer','J3']]){
    const i=read(fresh(name));
    assert.deepEqual(port(i),[ref]);
    const p=componentCard(i,get(i,'R2'));
    assert.match(p.assembly.omissionReview,/复用/);
    assert.equal(p.calculation.type,'i2c');
    assert.equal(assemblyVerdict(p.assembly,{goal:'omit',externalPullup:true,busMeasured:true}).status,'待确认');
  }
  for(const name of ['OpenLog_Artemis','Qwiic_Micro_OLED'])assert.deepEqual(port(read(fresh(name))),[]);
});
test('带上拉焊桥的真实 TMP102，外部 4.7 kΩ 与板内并联后 199 ns，少装后 398 ns 超出假定 300 ns',()=>{
  const i=read(fresh(sensor));
  const calc=componentCard(i,get(i,'R1')).calculation;
  assert.match(calc.branch,/JP3 → R1 → SDA/);
  assert.match(calc.assumption,/焊盘连通/);
  const go=inputs=>evaluateCalculation(calc,inputs).join('\n');
  assert.match(go({}),/待确认/);
  assert.doesNotMatch(go({}),/在所填上下限内/);
  const good=go({...testInputs,other:'4700'});
  assert.match(good,/2350 Ω.*199\.116 ns.*在所填上下限内/);
  assert.match(good,/少装 R1.*398\.231 ns.*上升太慢/);
  assert.match(go(testInputs),/未计外部上拉/);
  assert.match(go({...testInputs,other:'400'}),/灌电流要求超出/);
  assert.match(go({...testInputs,vol:'3.3'}),/VOL.*小于/);
  assert.match(go({...testInputs,tr:'20'}),/无可行阻值/);
  for(const raw of ['NaN','1e450','0','-1','1e300'])assert.match(go({...testInputs,other:raw}),/输入无效|超出可计算范围/);
});
function example(rail='3V3',extra=false){
  const parts=[['U1','chip'],['R1','R','4.7k'],['R2','R','10k'],['C1','C','100pF']];
  const nets=new Map();
  function pin(name,componentId,pin,pinName){
    if(!nets.has(name))nets.set(name,{id:name,name,endpoints:[]});
    nets.get(name).endpoints.push({componentId,pin,pinName});
  }
  pin('SDA','U1','6','SDA');
  if(extra)pin('SDA','U1','1','SCL');
  for(const r of ['R1','R2','C1'])pin('SDA',r,'1');
  pin('3V3','R1','2');pin(rail,'R2','2');pin('GND','C1','2');
  return new CircuitIndex(parts.map(([id,model,value])=>({id,ref:id,model,value})),[...nets.values()]);
}
test('总线电容下界、异压上拉和 SDA/SCL 同线都会中止不适用的计算或取消候选',()=>{
  const i=example(),calc=calculateFor(i,{part:get(i,'R1')});
  assert.match(evaluateCalculation(calc,{...testInputs,cb:'80'}).join(''),/小于图上/);
  assert.match(evaluateCalculation(calc,testInputs).join(''),/少装 R1.*10000 Ω/);
  const net=calculateFor(i,{net:i.nets.get('SDA')});
  assert.doesNotMatch(evaluateCalculation(net,testInputs).join(''),/少装 R1/);
  for(const idx of [example('5V'),example('GND'),example('3V3',true)]){
    const plan=assemblyPlan(idx,get(idx,'R1'));
    assert(plan.omissionReview);
    const card=componentCard(idx,get(idx,'R1'));
    assert.match(card.beginner,/先按图保留/);
    assert.match(card.engineer,/暂不按单电源/);
    assert.doesNotMatch(card.engineer,/可按并联电阻/);
    assert.match(evaluateCalculation(calculateFor(idx,{part:get(idx,'R1')}),testInputs).join(''),/暂停计算/);
  }
});
test('经常闭焊桥的电源灯只计算灯和电阻，交换极性、焊桥不装、端点分叉均撤回',()=>{
  for(const mode of ['normal','reversed','dnp','open','extra']){
    const i=read(fresh(sensor));
    if(mode==='reversed')for(const net of i.netsFor('D1'))for(const p of net.endpoints)if(p.componentId==='D1')p.pinName=p.pinName==='A'?'K':'A';
    if(mode==='dnp')get(i,'JP4').excluded='dnp';
    if(mode==='open')get(i,'JP4').model='JUMPER-SMT_2_NO';
    if(mode==='extra')i.netFor({name:'N$21'}).endpoints.push({componentId:'extra',pin:'1'});
    const b=new BoardPlan(i);
    const group=b.features.find(f=>f.members.includes(get(i,'D1').id));
    if(mode==='normal'){
      assert.equal(group.refs,'R6、D1');
      assert.match(group.plan.branch.labels.join(' → '),/3.3V → JP4 → R6 → D1 → GND/);
      assert(!b.parts.some(x=>x.ref==='JP4'));
      assert.match(calculateFor(i,{part:get(i,'R6')}).assumption,/JP4/);
    }else assert(!eligible(group),mode);
  }
});
