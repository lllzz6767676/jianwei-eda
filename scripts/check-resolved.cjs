// Assertions belong to the test fixtures. Production rules never inspect a board ID.
const assert=require('node:assert/strict');
const base=require('../competition/wiring-v2.4.1.json');
const old=[...base.boards,...base.additional,...require('../competition/external-v2.4.1.json').boards];
const targets=[
  'J3两线 J4报警 R5上拉',
  'BT1备用 J7复位 JP2测量 R1电池 R2使能 R22限流 R23限流 R24串口 R25串口 R29启动 R45中断 R47片选 R5充电 R6下臂 R7上臂',
  'J5中断 J7编程 R11中断上拉 R4限流',
  'R1电流基准 R13数据 R14时钟 R2复位 R3地址',
  'J10复位 J3两线 J5中断 J7编程 R1按键 R10预留 R11中断 R12红 R13绿 R14蓝 R4上拉 R5滤波 R7上拉 R9滤波',
  'R12音量 R13音量 R14回流 R15回流 R17回流 R5音量 R6限流 R7供电驱动 R8音量 R9回流',
  'J1中断 J3两线 J5复位 J6编程 R1复位 R4中断',
  'J4编程 K1触点 R1线圈串联 R2线圈驱动 R4指示灯 R6时钟 R7数据 R8复位 U3继电器控制',
  'J1两线 J3中断 J4地线 R3片选 R4限流 R5高电平 R6低电平',
  'R3片选 R4限流 R5高电平 R6低电平',
  'R3高电平 R4低电平',
  'J2中断 J3地线 R3高电平 R4低电平',
  'CONN3两线 CONN4两线 ECC1身份认证',
  'CONN3两线 CONN4两线 J1被测电流 R6地址下拉',
  'J1被测电流 R1地址下拉 R2地址下拉',
  'J1被测电流 JP1扩展排针 MS1扩展板接口 R6地址下拉 SW1复位',
  'R1开关控制指示 R2栅极下拉 R3电源指示 X1负载接线 X4负载开关',
  'CONN3两线 CONN4两线 R1限流 R3排阻 U2稳压',
  'CONN5两线 R1限流 R2时钟 R3数据',
];
assert.equal(targets.length,old.length);
assert.equal(targets.flatMap(s=>s.split(' ')).length,112);

module.exports=(api,id,raw,index,plan)=>{
  const n=old.findIndex(b=>(b.id??b.name)===id);
  assert(n>=0,id);
  const baseline=old[n];
  if(baseline.sha256)assert.equal(raw.source.sha256,baseline.sha256);
  const expected=targets[n].split(' ').map(s=>s.match(/^([A-Z]+\d+)(.+)$/).slice(1));
  assert.deepEqual(expected.map(x=>x[0]).sort(),baseline.after?.pending??baseline.pending,id);
  const candidates=plan.features.filter(api.eligible).flatMap(f=>f.plan.parts.map(p=>p.ref));
  const reversed=structuredClone(raw);
  reversed.components=Object.fromEntries(Object.entries(reversed.components).reverse());
  for(const c of Object.values(reversed.components))c.pinInfoMap=Object.fromEntries(Object.entries(c.pinInfoMap).reverse());
  const permuted=api.parse(JSON.stringify(reversed));
  const read=(i,r)=>api.componentCard(i,i.componentFor('',r));
  return expected.map(([ref,role])=>{
    const a=read(index,ref),f=a.assembly,tag=id+' '+ref;
    assert(!a.needsModelSummary&&!candidates.includes(ref),tag);
    assert(f.feature.includes(role)&&f.loss&&f.verify&&a.evidence.length,tag+' '+f.feature);
    assert(a.engineer.includes(ref)&&a.beginner.includes(f.loss)&&a.engineer.includes(f.loss),tag);
    assert(!/按器件引脚定义复核|还看不出拿掉|接线还不足以/.test(a.beginner+a.engineer),tag);
    assert.equal(read(permuted,ref).assembly.feature,f.feature,tag+' 排列影响判断');
    const changes=[];
    const copy=structuredClone(raw);
    for(const pin of Object.values(copy.components[ref].pinInfoMap).filter(p=>p.net)){
      const from=pin.net;
      assert(a.evidence.some(line=>line.includes(ref+'.'+pin.number)&&line.includes(from)),tag+' '+pin.number+' '+from);
      pin.net='JW_SINGLE_ENDPOINT';
      const altered=read(api.parse(JSON.stringify(copy)),ref);
      assert.notDeepEqual(altered.evidence,a.evidence,tag+' '+pin.number+' 证据未更新');
      if(altered.assembly.feature===f.feature){
        assert(altered.evidence.some(s=>s.includes(ref+'.'+pin.number)&&s.includes(pin.net)),tag+' 保留用途却未说明改线');
      }
      changes.push([pin.number,from,altered.assembly.feature]);
      pin.net=from;
    }
    assert(changes.length>0);
    if(f.role!=='resistor-array')assert(changes.some(x=>x[2]!==f.feature),tag+' 全部改线都没有改变角色');
    return {ref,role,feature:f.feature,beginner:a.beginner,engineer:a.engineer,evidence:a.evidence,
      verify:f.verify,excluded:!!f.excluded,changes};
  });
};
