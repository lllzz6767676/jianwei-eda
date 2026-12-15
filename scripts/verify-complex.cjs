// Independent target list selected from the original EAGLE drawings, before
// the frozen version's first run. A text match is a screen, never accuracy.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {fileReader,archivedModule}=require('./evaluate-history.cjs');
const unseen=process.argv.includes('--unseen');
const {cases,sourceCommit}=unseen?require('../examples/validation-v250/unseen.json'):require('../examples/validation-v250/complex.json');
const terms={
  闪存:/闪存|断电后内容|程序或数据/,麦克风:/麦克风|声音/,充电:/充电/,
  光照:/光照|亮度|光线|感光|光敏|照明强度/,音频:/音频|喇叭|扬声器|声音|音量|功放/,
  稳压:/稳压|调节电压|电压调|调到|供电电压|降压/,彩灯:/彩灯|灯串|彩色|灯珠|串接的灯/,
  指示:/指示|发光|灯/,充电灯:/充电.*(?:灯|状态|指示)|灯.*充电/,
  充电电流:/充电(?:时|的|器的)?电流|充电快慢|充电速度/,按键采集:/按键|按钮/,
  存储卡:/存储卡|内存卡|SD 卡|卡座|读卡/,复位:/复位|重启|重新启动/,
  温度:/温度|测温/,环境:/湿度|气压|大气压/,备用:/备用|备份|后备|断电.*(?:计时|保存)/,
  总线:/通信|两线|数据|时钟|I²C/,电量:/电量|剩余容量|电池.*容量/,使能:/使能|启动|开启|开关脚/
};
async function main(){
  const compare=process.argv.includes('--compare');
  const read=compare?f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n'):await fileReader(sourceCommit,'112 cases');
  const api=await archivedModule(read,[
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan, eligible} from './src/board-plan';",
    "export {componentCard} from './src/reader';"
  ].join('\n'));
  const input=JSON.parse(fs.readFileSync(0,'utf8'));
  assert.equal(input.length,cases.length);
  const results=[];
  const initial=compare?(unseen?require('../competition/unseen-frozen-v2.5.0.json'):require('../competition/complex-frozen-v2.5.0.json')).results:undefined;
  for(const [k,{name,netlist}] of input.entries()){
    const {protect,sha256,targets,schematic,sheets}=cases[k];
    assert.equal(sha256,netlist.source.sha256);assert.equal(schematic,name);
    const src=JSON.stringify(netlist),i=api.parse(src),parts=[...i.components.values()];
    const plan=new api.BoardPlan(i),cards=parts.map(c=>api.componentCard(i,c));
    assert.equal(plan.selected().length,0);
    for(const card of cards)assert(card.beginner.trim()&&card.engineer.trim());
    for(const ref of protect)assert(i.componentFor('',ref),ref+' not found');
    const candidates=plan.features.filter(api.eligible).map(f=>f.plan.parts.map(p=>p.ref));
    const forbidden=protect.filter(ref=>candidates.flat().includes(ref));
    const checks=[];
    for(const [ref,pad,from,role] of targets){
      const before=cards[parts.indexOf(i.componentFor('',ref))];
      const copy=structuredClone(netlist),pin=copy.components[ref].pinInfoMap[pad];
      assert.equal(pin.net,from,name+' '+ref+'.'+pad);
      pin.net='JW_ISOLATED_PIN';
      const ix=api.parse(JSON.stringify(copy)),after=api.componentCard(ix,ix.componentFor('',ref));
      const basic=terms[role].test(before.beginner),technical=terms[role].test(before.engineer);
      const matched=basic&&technical&&!!before.evidence.length&&!before.needsModelSummary;
      const changed=before.assembly.feature!==after.assembly.feature;
      checks.push({ref,pad,from,role,detected:before.assembly.feature,basic,technical,matched,changed,
        beginner:before.beginner,engineer:before.engineer,evidence:before.evidence,
        after:{detected:after.assembly.feature,beginner:after.beginner,engineer:after.engineer,evidence:after.evidence}});
    }
    const pending=parts.filter((_,n)=>cards[n].needsModelSummary).map(p=>p.ref).sort();
    let recovered;
    if(compare){
      recovered=initial[k].pending.map(ref=>{
        const a=api.componentCard(i,i.componentFor('',ref));
        assert(!a.needsModelSummary&&a.evidence.length&&a.assembly.verify&&a.assembly.loss,name+' '+ref);
        assert(!candidates.flat().includes(ref),name+' '+ref+' 新讲解不应改变省装资格');
        return {ref,feature:a.assembly.feature,beginner:a.beginner,engineer:a.engineer,evidence:a.evidence,verify:a.assembly.verify};
      });
    }
    const confirmedThenRechecked=require('./check-choice-reset.cjs')(api,src);
    results.push({name,source:netlist.source.schematic,sha256,sheets,components:parts.length,nets:i.nets.size,pending,protect,
      candidates,forbidden,checks,...(compare?{recovered}:{}),confirmedThenRechecked});
    console.log(name,parts.length,pending.length,'pending','protected conflicts',forbidden,'potential',candidates);
    console.log(checks.map(q=>q.ref+' '+q.detected+' '+(q.matched?'✓':'?')+(q.changed?'Δ':'=')).join(' / '));
  }
  if(compare){
    const frozen=initial;
    assert.equal(frozen.length,results.length);
    for(const [k,b] of results.entries()){
      const prior=frozen[k];
      assert.equal(prior.sha256,b.sha256);
      assert.equal(prior.components,b.components);
      assert.equal(prior.nets,b.nets);
      assert.deepEqual(b.pending,[],b.name+' 仍待补充');
      assert.deepEqual(b.candidates,prior.candidates,b.name+' 候选发生变化，请单独审查');
      for(const q of b.checks){
        assert(q.matched&&q.changed,b.name+' '+q.ref+' 缺少双版功能或改线后仍沿用旧解释');
        if(q.role==='存储卡')assert.match(q.after.detected,/片选路径待核对/);
        if(q.role==='彩灯'&&!unseen)assert.doesNotMatch(q.after.beginner,/后面的灯即使有电/);
        if(['温度','环境','电量','总线','稳压','音频'].includes(q.role))assert.match(q.after.detected,/只有一个端点/);
      }
    }
  }
  const version=compare?require('../extension.json').version:'frozen';
  const output={sourceCommit,version,results};
  const file='competition/'+(unseen?'unseen-':'complex-')+(compare?'v'+version:version+'-v2.5.0')+'.json';
  if(process.argv.includes('--save')){
    if(!compare&&fs.existsSync(file))assert.deepEqual(JSON.parse(fs.readFileSync(file)),output);
    else fs.writeFileSync(file,JSON.stringify(output,null,2)+'\n');
  }else assert.deepEqual(JSON.parse(fs.readFileSync(file)),output);
  if(compare){
    assert(!results.some(x=>x.forbidden.length),'保护清单内出现了省装候选');
  }
}
main().catch(e=>{console.error(e.stack.slice(0,470));process.exitCode=1;});
