// Count at the part level. A fallback flag measures local rule coverage,
// not correctness. Never pool overlapping mutations into an accuracy score.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=require('node:path').resolve(__dirname,'..','competition');
const {version}=require('../extension.json');
const read=name=>JSON.parse(fs.readFileSync(root+'/'+name+'-v'+version+'.json','utf8'));
const w=read('wiring'),x=read('external');
assert.equal(w.version,version);assert.equal(x.version,version);
const spark=[...w.boards,...w.additional];
const all=[...spark,...x.boards];
const total=(items,fn)=>items.reduce((n,b)=>n+fn(b),0);
const sum=fn=>total(all,fn);
const pending=b=>b.after?.pending??b.pending;
const count=b=>b.after?.components??b.parts;
const proofs=all.flatMap(b=>b.resolved);
assert.equal(proofs.length,112);
const changes=total(proofs,p=>p.changes.length);
const baseline=require('../competition/wiring-v2.4.1.json');
const before=[...baseline.boards,...baseline.additional,...require('../competition/external-v2.4.1.json').boards];
all.forEach((b,i)=>{
  assert.equal(b.id??b.name,before[i].id??before[i].name);
  assert.equal(b.netlistSha256??b.sha256,before[i].netlistSha256??before[i].sha256);
  assert.deepEqual(b.resolved.map(p=>p.ref).sort(),pending(before[i]));
  assert.deepEqual(pending(b),[]);
});
const choices=all.flatMap(b=>b.confirmedThenRechecked);
for(const b of all){
  assert.equal(pending(b).length,b.after?.needsSummary??b.limited);
  if(b.before){
    assert.equal(b.before.pending.length,b.before.needsSummary);
    assert.deepEqual(b.after.pending.filter(ref=>!b.before.pending.includes(ref)),[],b.id+' 新增待补充');
  }
}
const links=['wiring','external'].map(s=>'['+s+']('+s+'-v'+version+'.json)');
const output=[
  '# 原理图 v'+version+' · 逐图复核清单','',
  '共 '+all.length+' 张图，'+sum(count)+' 条器件记录，其中 '+sum(b=>pending(b).length)+' 条仍带有需要补充讲解的标记。清单中的位号应结合接线和器件资料继续核对。未列出的器件也需要独立检查。','',
  '和 v2.4.1 逐项核对 '+proofs.length+' 条。每条核对预期用途、两版说明、少装影响、全部接线和端点排列。共改接 '+changes+' 次，每次均从原始图开始，核对依据随线更新。部分端点改接不会改变整个器件的用途。查看[来源与上游版本](../examples/validation-v240/README.md)和两份原始记录 '+links.join('、')+'。','',
  '| 原图 | 器件记录 | 先前待补 | 本版待补 | 仍需补充讲解的位号 |',
  '| --- | ---: | ---: | ---: | --- |',
  ...all.map((b,i)=>'| '+(b.id??b.name)+' | '+count(b)+' | '+pending(before[i]).length+' | '+pending(b).length+' | '+(pending(b).join('、')||'—')+' |'),
  '','## 接线和装配选择','',
  '- 对 '+choices.length+' 组可评估的功能逐组确认条件、保存、重新载入。再分别撤回某项条件 '+total(choices,c=>c.fields.length)+' 次，单独改接组内引脚 '+total(choices,c=>c.pins.length)+' 次，原选择均失效。条件由测试程序构造，没有进行现场测量。',
  '- 双接口专项有 '+total(w.mutations,m=>m.revisionTests.length)+' 次改接。电流检测专项有 '+total(x.boards,b=>b.sense?.counterexamples.length??0)+' 次改接。各专项使用的样板和引脚可能重叠，不能相加推算泛化准确率。',
  '- 另一组七张图预先指定的 '+total(x.boards,b=>b.protect.length)+' 个位置均未被列为可省装候选。详细条件在 [external.json](../examples/validation-v240/external.json)。',
  '','## 下一轮优先复核','',
  '1. 对继电器板，拆开看线圈驱动、续流器件和触点。核对控制端断电后的触点状态。不要凭位号决定保护器件能否省装。',
  '2. 对数据记录板，先检查电池、供电切换和电流测量焊桥，再讨论串口、存储和传感器能否分别去掉。',
  '3. 对另外七张图，优先核对多路上拉电阻排、不同工作电压的连接器和外接负载。保留同一封装内其余通道的用途。',
  '','运行 node scripts/check-v240-summary.cjs 可核对本页和归档数据。'
].join('\n')+'\n';
const dest=root+'/coverage-v'+version+'.md';
if(process.argv.includes('--save')){
  assert.equal(version,'2.10.0');fs.writeFileSync(dest,output);
}else assert.equal(fs.readFileSync(dest,'utf8').replaceAll('\r\n','\n'),output);
console.log(all.length+' 张图，'+sum(count)+' 个位置，'+sum(b=>pending(b).length)+' 项待补充，'+choices.length+' 组选择。');
