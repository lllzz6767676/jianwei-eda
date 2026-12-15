const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {CircuitIndex} = require('../build/test/src/circuit');
const {parseNativeJlcNetlist} = require('../build/test/src/native-netlist');
const {makeAnalysisContext,validAnalysisContext} = require('../build/test/src/analysis');
const {assemblyPlan,assemblyVerdict,canOmit} = require('../build/test/src/assembly');
const {BoardPlan} = require('../build/test/src/board-plan');
const {dualChannel,sensingDivider} = require('../build/test/src/topology');
const open = file=>parseNativeJlcNetlist(fs.readFileSync(file,'utf8'));
const uno = ()=>open('examples/uno-rev3/original.netlist.json');
const sensor = ()=>open('examples/field-boards/qwiic-tmp117/original.netlist.json');
const part = (i,ref)=>i.componentFor('',ref);
const permit = {goal:'omit',portAccessible:true,portIndependent:true,noDebug:true,noAcceptance:true};
function setChoice(index){
  const b=new BoardPlan(index);
  b.update([{id:part(index,'J3').id,intent:permit}]);
  assert.deepEqual(b.selected().map(f=>f.refs),['J3']);
  return b;
}
function edit(i,ref,pin,change){
  const id=part(i,ref).id;
  const nets=[...i.nets.values()];
  const n=nets.find(x=>x.endpoints.some(e=>e.componentId===id&&e.pin===pin));
  const end=n.endpoints.find(e=>e.componentId===id&&e.pin===pin);
  change(end,n,nets);
  return new CircuitIndex([...i.components.values()],nets);
}
test('双运放的比较与电压跟随在同一物理器件内，不能删掉整颗',()=>{
  const i=uno(),p=part(i,'U5'),r=dualChannel(i,p);
  assert.match(r.engineer,/RN1A.*RN1B.*T1.3.*6\.6 V.*SCK.*RN2A.*电压跟随器/);
  assert.match(r.beginner,/同时失去电源开关/);
  assert(!canOmit(assemblyPlan(i,p)));
});
test('改掉排阻一条支路、关断 PMOS、关断排阻或多挂一条负载，不沿用原来的等压估算',()=>{
  for(const ref of ['T1','RN1','extra']){
    const i=uno();
    if(ref==='extra')i.netFor({name:'CMP'}).endpoints.push({componentId:'unknown',pin:'12'});
    else part(i,ref).excluded='dnp';
    const r=dualChannel(i,part(i,'U5'));
    assert.doesNotMatch(r.engineer,/6\.6 V/);
    assert.match(r.engineer,/电压跟随器/);
  }
});
test('保留另一通道，撤回被改接的反馈与错误的型号假设',()=>{
  const i=edit(uno(),'U5','6',(e,n,nets)=>{
    n.endpoints.splice(n.endpoints.indexOf(e),1);
    nets.find(n=>n.name==='GND').endpoints.push(e);
  });
  const u=part(i,'U5'),r=dualChannel(i,u);
  assert.match(r.engineer,/6\.6 V/);
  assert.doesNotMatch(r.engineer,/电压跟随器|驱动 L/);
  u.value='unverified';
  assert.equal(dualChannel(i,u),undefined);
});
test('模型输入仅含实际相邻排阻通道和两端网络编号，无手算结论',()=>{
  const ctx=makeAnalysisContext(uno(),'component','U5');
  assert(validAnalysisContext(ctx));
  assert.equal(ctx.packageSummary,undefined);
  assert.equal(ctx.anchors.length,3);
  const all=ctx.anchors.join(' ');
  assert.match(all,/RN1\.1.*CMP.*RN1\.8.*VIN.*RN1\.2.*RN1\.7.*GND.*RN2\.1.*RN2\.8.*L13/);
  assert.doesNotMatch(all,/6\.6 V|跟随器|RN1\.4/);
  for(const m of all.matchAll(/\[(N\d+)\]/g))assert(ctx.nets.some(n=>n.id===m[1]));
});
function network(){
  const comp=(id,model,value)=>({id,ref:id,model,value});
  const net=(id,...pins)=>({id,name:id,endpoints:pins.map(([componentId,pin,pinName])=>({componentId,pin,pinName}))});
  return new CircuitIndex([comp('IC6','TPS389001DSER'),comp('R1','R','20k'),comp('R2','R','1k'),comp('R3','R','10k')],[
    net('5V',['R1','1']),net('A',['R1','2'],['R2','1']),net('X',['IC6','1','SENSE'],['R2','2'],['R3','1']),
    net('GND',['R3','2']),net('RST',['IC6','6','RESET'])
  ]);
}
test('三电阻分压按串联顺序和单位计算，各器件能追到同一检测端',()=>{
  const i=network();
  for(const p of i.components.values()){
    const r=sensingDivider(i,p);
    assert.match(r.engineer,/5V → R1 → R2 → X → R3 → GND.*21000 Ω.*10000 Ω.*1\.6129 V.*3\.565 V.*3\.5867 V/);
  }
});
test('未知芯片、复位脚接地时只保留分压结果，撤回芯片专用阈值',()=>{
  const other=network();
  part(other,'IC6').model='other';
  const text=sensingDivider(other,part(other,'R2')).engineer;
  assert.match(text,/1\.6129 V/);assert.doesNotMatch(text,/3\.565 V/);
  const i=network();i.nets.get('RST').name='GND';
  assert.doesNotMatch(sensingDivider(i,part(i,'IC6')).engineer,/3\.565 V/);
});
test('串联节点额外挂载、分压电阻不装或阻值未知，均不得按理想分压器直接计算',()=>{
  for(const mode of ['extra','dnp','value','short','floating']){
    const i=network();
    if(mode==='extra')i.nets.get('A').endpoints.push({componentId:'extra',pin:'2'});
    if(mode==='dnp')part(i,'R1').excluded='dnp';
    if(mode==='value')part(i,'R3').value='TBD';
    if(mode==='short')part(i,'R2').value='0R';
    if(mode==='floating')i.nets.get('GND').name='Z';
    assert.equal(sensingDivider(i,part(i,'R3')),undefined,mode);
  }
});
test('Qwiic 只提议一个物理接口，少一项确认均不能成为候选',()=>{
  const i=sensor(),f=assemblyPlan(i,part(i,'J3'));
  assert.equal(f.keepPort,'J2');
  assert(!canOmit(assemblyPlan(i,part(i,'J2'))));
  for(const key of Object.keys(permit).slice(1)){
    assert.equal(assemblyVerdict(f,{...permit,[key]:false}).status,'待确认');
  }
  const selected=setChoice(i);
  assert.deepEqual(selected.selected().map(feature=>feature.refs),['J3']);
  assert.match(selected.decisionsCsv(),/J3.*J2.*通信/);
  assert.equal(selected.compare(10,[],[]).removed,1);
});
test('重复接口必须同型号同网、有完整引脚、且能在同一个 IC 上找到两条信号和供电',()=>{
  for(const mutation of ['id','dnp','model','label','num','device','power','chipDnp','third']){
    let i=sensor();
    const keep=part(i,'J2');
    if(mutation==='id')i=edit(i,'J2','3',(e,n,nets)=>{
      n.endpoints.splice(n.endpoints.indexOf(e),1);nets.push({...n,id:'other',endpoints:[e]});
    });
    if(mutation==='third'){
      const third={...keep,id:'J17',ref:'J17'};
      for(const n of i.netsFor(keep.id))n.endpoints.push({...n.endpoints.find(e=>e.componentId===keep.id),componentId:third.id});
      i=new CircuitIndex([...i.components.values(),third],[...i.nets.values()]);
    }
    if(mutation==='dnp')keep.excluded='no-bom';
    if(mutation==='model')keep.model='other';
    if(mutation==='chipDnp')part(i,'U1').excluded='dnp';
    if(mutation==='label')i=edit(i,'J3','3',e=>e.pinName='SCL');
    if(mutation==='num')i=edit(i,'J3','2',e=>e.pin='6');
    if(mutation==='device')i=edit(i,'U1','6',e=>e.pinName='GPIO');
    if(mutation==='power')i=edit(i,'U1','5',e=>e.pinName='OE');
    assert(!canOmit(assemblyPlan(i,part(i,'J3'))),mutation);
  }
});
test('重载同一方案保留已确认接口，接收芯片或共享网络变化时作废',()=>{
  for(const mode of ['model','net','ref']){
    const i=sensor(),saved=setChoice(i).saved();
    assert.equal(new BoardPlan(i,saved).selected().length,1);
    if(mode==='model')part(i,'U1').model='new-model';
    if(mode==='net')i.netFor({name:'SDA'}).endpoints.push({componentId:'new',pin:'3'});
    if(mode==='ref')part(i,'J2').ref='J1';
    assert.equal(new BoardPlan(i,saved).selected().length,0);
  }
});
