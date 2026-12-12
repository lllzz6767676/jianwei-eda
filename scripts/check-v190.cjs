// Offline comparison on identical netlists. Never contact a model or an editor.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFile,writeFile}=require('node:fs/promises');
const path=require('node:path');
const {archivedModule,fileReader}=require('./evaluate-history.cjs');
const {loadFieldArchive}=require('./check-field-models.cjs');
const {prepareAssisted}=require('./check-uno-assisted.cjs');
const root=path.resolve(__dirname,'..');
const baseline='af33d1eccb8640323b07fc881faac591ba7d5376';
const output='competition/reliability-v1.9.0.json';
const read=async file=>(await readFile(path.join(root,file),'utf8')).replaceAll('\r\n','\n');
const hash=data=>createHash('sha256').update(data).digest('hex');
const boards=[
  ['最小系统板','tests/fixtures/host-netlist.json'],
  ['Arduino UNO Rev3','examples/uno-rev3/original.netlist.json'],
  ['Pro Micro USB-C','examples/field-boards/pro-micro-v20/original.netlist.json'],
  ['TMP117','examples/field-boards/qwiic-tmp117/original.netlist.json'],
  ['PCA9615','examples/field-boards/qwiic-pca9615/original.netlist.json'],
];
function cards(core,source){
  const index=core.parseJlcNetlist(source);
  const result={};
  for(const p of index.components.values()){
    const card=core.componentCard(index,p), plan=card.assembly;
    const verdict=core.assemblyVerdict(plan,{goal:'omit',noDebug:true,noAcceptance:true});
    assert.ok(!result[p.ref] && card.beginner && card.engineer && plan.verify,p.ref);
    result[p.ref]={role:plan.role, candidate:verdict.status==='省装候选', limited:!!card.needsModelSummary};
  }
  return result;
}
async function compare(before,current,original) {
  const results=[];
  for(const [name,file] of boards){
    const source=await read(file);
    assert.equal(hash(source),hash(await original(file)),name+' 的样本有变');
    const base=cards(before,source), now=cards(current,source);
    const refs=Object.keys(now).sort();
    assert.deepEqual(refs,Object.keys(base).sort());
    const match=(db,role)=>refs.filter(r=>db[r].role===role);
    const candidates=refs.filter(r=>now[r].candidate);
    assert.deepEqual(candidates,refs.filter(r=>base[r].candidate),name+' 的候选记录与基准不同，请复查');
    const unknown=match(now,'unknown'), testPoints=match(now,'test-point'), solderLinks=match(now,'solder-link');
    const recognized=refs.length-unknown.length-testPoints.length-solderLinks.length;
    const roles=Object.fromEntries([...new Set(refs.map(r=>now[r].role))].sort().map(role=>[role,match(now,role)]));
    const previousUnknown=match(base,'unknown');
    results.push({name,file,sha256:hash(source),total:refs.length,previousUnknown,recognized,roles,
      previousLimited:refs.filter(r=>base[r].limited),limited:refs.filter(r=>now[r].limited),candidates});
    console.log(name,refs.length,'条，通用提示',previousUnknown.length,'→',unknown.length,'，测试点',testPoints.length,'，焊桥',solderLinks.length);
  }
  return results;
}
async function replay(core){
  const uno=await loadFieldArchive('1.8.0','model/uno-cases.json');
  const assisted=await prepareAssisted(true);
  const field=await loadFieldArchive('1.7.1');
  const all=[];
  for(const [folder,keys,source] of [
    ['uno-runs-v1.8.0',['glm','kimi'],uno],
    ['uno-assisted-v1.8.0',['glm','kimi'],assisted],
    ['uno-reasoning-v1.8.0',['deepseek','xing'],uno],
    ['field-runs-v1.7.1',['glm5_3-flash','kimi-k2_7-code'],field],
  ]){
    for(const key of keys){
      const file='competition/'+folder+'/'+key+'.json', raw=await read(file), report=JSON.parse(raw);
      const cases=[];
      for(const row of report.cases){
        const test=source.cases.find(t=>t.input.id===row.id);
        assert.ok(test,row.id);
        for(const k of ['contextSha256','netlistSha256','question','ref','scope']) assert.equal(row[k],test.input[k],file+' '+row.id+' '+k);
        const id=row.id, answer=row.modelResult?.answer;
        if(!answer){cases.push({id,status:'no-answer'});continue;}
        const context=test.context;
        assert.equal(hash(JSON.stringify(context)),row.contextSha256);
        const warnings=core.wiringConflicts(context,answer);
        const local=core.assemblyReading(context,{answer});
        assert.ok(warnings.every(m=>local.warnings.includes(m)),id);
        cases.push({id,answerSha256:hash(answer),status:warnings.length?'flagged':'no-rule-hit',warnings});
      }
      all.push({file,sha256:hash(raw),model:report.model,cases});
    }
  }
  return all;
}
async function main(){
  const original=await fileReader(baseline,'v1.8.8');
  const entry="export {parseJlcNetlist} from './src/circuit.ts';export {componentCard} from './src/reader.ts';export {assemblyVerdict} from './src/assembly.ts';";
  const before=await archivedModule(original,entry);
  const isCurrent=require('../extension.json').version==='1.9.0';
  const versionReader=isCurrent?read:await fileReader('113a2a8712cb4899df0218724a02242c4692119d','v1.9.0');
  const current=await archivedModule(versionReader,entry+"export {wiringConflicts} from './src/wiring-review.ts';export {assemblyReading} from './src/assembly-reading.ts';");
  const rows=await compare(before,current,original);
  const reports=await replay(current), cases=reports.flatMap(r=>r.cases);
  const totals={};
  for(const c of cases)totals[c.status]=(totals[c.status]||0)+1;
  assert.equal(cases.length,40);
  assert.ok(reports.some(r=>r.cases.some(c=>c.id==='uno-on-io0' && c.warnings?.some(s=>s.includes('上拉')))));
  assert.ok(reports.some(r=>r.cases.some(c=>c.id==='uno-on-serial' && c.warnings?.some(s=>s.includes('排阻')))));
  const data={version:'1.9.0',baseline,
    definition:'按元件记录统计。角色覆盖不代表电气判断正确率。候选假定产品、调试和验收不需要该功能。历史回答只回放原始上下文，未重新请求 API。没有命中规则不能证明回答正确。',
    boards:rows,replay:{totals,reports}};
  if(process.argv.includes('--save')){
    assert.ok(isCurrent,'仅允许在 1.9.0 工作区重建该历史报告');
    await writeFile(path.join(root,output),JSON.stringify(data,null,2)+'\n');
  }else assert.deepEqual(data,JSON.parse(await read(output)),'结果与归档不同');
  console.log('离线回放',cases.length,'条，命中本版接线规则',totals.flagged,'，缺少回答',totals['no-answer'],'。已核对原始网表、提问与上下文。');
}
main().catch(e=>{console.error(e.message.slice(0,700));process.exitCode=1;});
