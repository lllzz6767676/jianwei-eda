// Use a frozen commit and requirements written before opening any result.
// Missing recognition and incorrect suggestions are recorded separately.
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {fileReader,archivedModule}=require('./evaluate-history.cjs');
const {cases,sourceCommit}=require('../examples/validation-v240/locked.json');
const key=refs=>refs.slice().sort().join('+');
const terms={
  '电流采样电阻':/分流|电流采样|采样电阻|测[量出]?电流|电流检测|电流取样|电流感测|测出.*电流/,
  '电流与功率检测':/测[量出]?电流|检测电流|电流(?:与功率)?检测|电流采样|电流监[控测]|电流和功率/,
  '继电器驱动':/继电器|线圈/,
  '摇杆':/摇杆|手柄/,
  '接近传感器':/接近|距离|靠近/,
  '称重':/称重|重量|秤|应变/,
};
async function main(){
  const archived=await fileReader(sourceCommit,'v2.4.0');
  const api=await archivedModule(archived,[
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan, eligible} from './src/board-plan';",
    "export {componentCard} from './src/reader';"
  ].join('\n'));
  const input=JSON.parse(fs.readFileSync(0,'utf8'));
  assert.equal(input.length,cases.length);
  const checks=[];
  for(const [n,{name,netlist}] of input.entries()){
    const {subject,feature,positive,protect,sha256,schematic,evidence}=cases[n];
    assert.equal(name,schematic);assert.equal(sha256,netlist.source.sha256);
    const i=api.parse(JSON.stringify(netlist));
    const refs=[...i.components.values()].map(c=>c.ref);
    for(const r of [subject,...positive.flat(),...protect])assert(refs.includes(r),name+' '+r);
    const plan=new api.BoardPlan(i);
    const flags=plan.features.filter(api.eligible).map(f=>f.plan.parts.map(c=>c.ref));
    const observed=flags.map(key),expected=positive.map(key);
    const forbidden=protect.filter(r=>flags.flat().includes(r));
    const matched=expected.filter(r=>observed.includes(r));
    const extra=observed.filter(r=>!expected.includes(r));
    const card=api.componentCard(i,i.componentFor('',subject));
    const labels=terms[feature];
    const response={subject,feature,detected:card.assembly.feature,beginner:card.beginner,engineer:card.engineer,
      basicMatch:labels.test(card.beginner),engineeringMatch:labels.test(card.engineer)};
    const unrelatedCalc=refs.filter(r=>api.componentCard(i,i.componentFor('',r)).calculation?.type==='sense');
    checks.push({source:netlist.source.schematic,name,sha256,components:refs.length,protect,evidence,expected,matched,extra,forbidden,
      selected:plan.selected().map(f=>f.refs),unrelatedCalc,response});
    console.log(name,matched.length+'/'+expected.length,forbidden.length,'错误候选',extra.join(','),subject,response.detected,response.basicMatch,response.engineeringMatch);
  }
  const output={sourceCommit,checks};
  const path='competition/locked-v2.4.0.json';
  if(process.argv.includes('--save'))fs.writeFileSync(path,JSON.stringify(output,null,2)+'\n');
  else assert.deepEqual(JSON.parse(fs.readFileSync(path,'utf8')),output);
  assert(checks.every(c=>!c.selected.length&&!c.forbidden.length&&!c.unrelatedCalc.length),'存在错选或套用不适用的计算，请复核');
}
main().catch(e=>{console.error(String(e.message).slice(0,260));process.exitCode=1;});
