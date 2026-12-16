// The Python entry point verifies source hashes and streams converted data.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {archivedModule}=require('./evaluate-history.cjs');
const {version}=require('../extension.json');
const read=file=>fs.readFileSync(file,'utf8').replaceAll('\r\n','\n');
async function verify(){
  const api=await archivedModule(read,[
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {evaluateCalculation} from './src/calculations';",
    "export {BoardPlan, eligible} from './src/board-plan';",
    "export {componentCard} from './src/reader';"
  ].join('\n'));
  const cases=JSON.parse(fs.readFileSync(0,'utf8'));
  const tests=require('../examples/validation-v240/external.json');
  assert.equal(cases.length,tests.length);
  const report={version,boards:[]};
  for(const [k,{name,netlist,protect}] of cases.entries()){
    assert.deepEqual(protect,tests[k].protect);
    assert.equal(netlist.source.sha256,tests[k].sha256);
    const i=api.parse(JSON.stringify(netlist)),p=new api.BoardPlan(i);
    const flags=p.features.filter(api.eligible);
    const potential=flags.flatMap(f=>f.plan.parts.map(a=>a.ref));
    assert.equal(p.selected().length,0);
    assert.equal(potential.length,new Set(potential).size);
    const parts=[...i.components.values()];
    for(const ref of protect){
      assert(parts.some(c=>c.ref===ref),name+' 缺少 '+ref);
      assert(!potential.includes(ref),name+' 不应把 '+ref+' 列为候选');
    }
    const cards=parts.map(c=>api.componentCard(i,c));
    for(const card of cards)assert(card.beginner.trim()&&card.engineer.trim());
    const limited=cards.filter(b=>b.needsModelSummary).length;
    const trace={name,resolved:require('./check-resolved.cjs')(api,name,netlist,i,p),source:netlist.source.schematic,sha256:netlist.source.sha256,parts:parts.length,limited,protect,
      pending:parts.filter((_,n)=>cards[n].needsModelSummary).map(p=>p.ref).sort(),
      conditional:flags.map(f=>[f.refs,f.plan.role]),unclassified:p.features.filter(f=>f.plan.role==='unknown').map(f=>f.refs)};
    if(name.includes('INA219')){
      const sample=api.componentCard(i,i.componentFor('','R5'));
      assert.equal(sample.calculation?.type,'sense',name+' 缺少分流电阻');
      assert.equal(api.componentCard(i,i.componentFor('','U1')).calculation?.type,'sense');
      const inputs={amps:'2',power:'0.25',span:'160'};
      const lines=api.evaluateCalculation(sample.calculation,inputs);
      assert.match(lines.join(' '),/200 mV.*0\.4 W.*202 mV.*0\.404 W.*超过测量量程.*超过降额/);
      const counterexamples=[];
      for(const [ref,pin] of [['R5','1'],['R5','2'],['U1','VIN+'],['U1','VIN-']]){
        const altered=structuredClone(netlist);
        const end=Object.values(altered.components[ref].pinInfoMap).find(p=>p.name===pin);
        assert(end);
        const from=end.net;
        end.net='REWIRED';
        const next=api.parse(JSON.stringify(altered));
        for(const target of ['U1','R5']){
          const card=api.componentCard(next,next.componentFor('',target));
          assert.notEqual(card.calculation?.type,'sense');
          assert.doesNotMatch(card.engineer,/两个差分输入分别接到/);
        }
        counterexamples.push([ref,pin,from,end.net]);
      }
      trace.sense={inputs,lines,counterexamples};
    }
    trace.confirmedThenRechecked=require('./check-choice-reset.cjs')(api,JSON.stringify(netlist));
    report.boards.push(trace);
    console.log(name,parts.length,limited,JSON.stringify(trace.conditional));
  }
  const output='competition/external-v'+version+'.json';
  if(process.argv.includes('--save')){
    assert.equal(version,'2.10.0');
    fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
  }else assert.deepEqual(JSON.parse(read(output)),report);
}
verify().catch(e=>{console.error(String(e.message).slice(0,285));process.exitCode=1;});
