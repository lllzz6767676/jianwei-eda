// Rerun without a model service, hardware or local installation of the EDA.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const version = require('../extension.json').version;
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
const hash = s => createHash('sha256').update(s).digest('hex');
const permit = {goal:'omit',portAccessible:true,portIndependent:true,noDebug:true,noAcceptance:true};
async function main(){
  const core = await require('esbuild').build({stdin:{contents:[
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {explainComponent} from './src/explanations';",
    "export {makeAnalysisContext} from './src/analysis';",
    "export {BoardPlan,eligible} from './src/board-plan';",
  ].join('\n'),resolveDir:root},bundle:true,platform:'node',format:'esm',write:false});
  const api = await import('data:text/javascript;base64,'+Buffer.from(core.outputFiles[0].contents).toString('base64'));
  const readBoard = file => {
    const raw=read(file);
    return {source:{file,sha256:hash(raw)},open:(change)=>{
      if(!change)return api.parse(raw);
      const [ref,pin,from,to]=change,copy=JSON.parse(raw);
      const node=Object.values(copy.components).find(c=>c.props.Designator===ref);
      const pad=Object.values(node.pinInfoMap).find(p=>p.number===pin);
      assert.equal(pad.net,from);
      pad.net=to;
      return api.parse(JSON.stringify(copy));
    }};
  };
  const uno=readBoard('examples/uno-rev3/original.netlist.json');
  const trials=[];
  for(const [change,expected] of [
    [null,[true,true,true]],
    [['U5','6','L13','GND'],[true,false,false]],
    [['RN1','8','VIN','GND'],[false,true,true]],
    [['T1','3','GATE_CMD','GND'],[false,true,true]],
    [['RN2','8','L13','GND'],[true,true,false]]
  ]){
    const index=uno.open(change);
    const text=api.explainComponent(index,index.componentFor('','U5')).engineer;
    const actual=[text.includes('6.6 V'),text.includes('电压跟随器'),text.includes('RN2A 驱动 L')];
    assert.deepEqual(actual,expected,JSON.stringify(change));
    const plan=new api.BoardPlan(index);
    assert(!plan.features.some(f=>f.plan.parts.some(p=>p.ref==='U5')&&api.eligible(f)));
    trials.push({change,expected,actual,text});
  }
  const anchors=api.makeAnalysisContext(uno.open(),'component','U5').anchors;
  assert.equal(anchors.length,3);
  const ports=[];
  for(const [board,keep,remove] of [['tmp117','J2','J3'],['pca9615','J1','J2']]){
    const input=readBoard('examples/field-boards/qwiic-'+board+'/original.netlist.json');
    const plan=new api.BoardPlan(input.open());
    const f=plan.features.find(f=>f.refs===remove);
    assert.equal(f.plan.keepPort,keep);
    assert(!api.eligible(plan.features.find(f=>f.refs===keep)));
    const cases=[];
    for(let mask=0;mask<16;mask++){
      const intent={goal:'omit'};
      ['portAccessible','portIndependent','noDebug','noAcceptance'].forEach((k,i)=>{if((mask>>i)&1)intent[k]=true;});
      plan.update([{id:f.id,intent}]);
      const selected=plan.selected().map(p=>p.refs);
      assert.deepEqual(selected,mask===15?[remove]:[]);
      cases.push({mask,selected});
    }
    const blocked=[];
    for(const port of [keep,remove]){
      for(const [pin,from,to] of [['3','SDA','GND'],['4','SCL','SDA']]){
        const change=[port,pin,from,to];
        const next=new api.BoardPlan(input.open(change),plan.saved());
        assert.equal(next.selected().length,0);
        assert(!next.features.some(p=>p.plan.role==='parallel-port'));
        blocked.push(change);
      }
    }
    ports.push({...input.source,keep,remove,proof:f.plan.evidence,requirements:Object.keys(permit).slice(1),cases,blocked});
    console.log(board,keep+' 保留，'+remove+' 仅在四项都确认时入选。改动任一接口的 SDA 或 SCL 后撤回。');
  }
  const pilot=await require('./board-plan.cjs').compute({netlist:ports[0].file,boards:'1',choices:path.join(root,'examples/tmp117-pilot/choices.json')});
  assert.deepEqual(pilot.report.selected,['J3']);
  assert.equal(pilot.report.summary.removed,1);
  assert.equal(pilot.report.summary.differenceCents,null);
  const report={version,scope:'公开原图与受控改接副本，离线复核双运放、并联接口和装配选择。',
    dual:{...uno.source,checks:['A 路等压估算','B 路电压跟随器','B 路经排阻驱动灯'],trials,anchors},ports};
  const file='competition/validation-v'+version+'.json';
  if(process.argv.includes('--save')){
    assert.equal(version,'2.10.0');
    fs.writeFileSync(path.join(root,file),JSON.stringify(report,null,2)+'\n');
  }else{
    assert.deepEqual(JSON.parse(read(file)),report);
    const native=JSON.parse(read('competition/native-port-v'+version+'.json'));
    assert.equal(native.package.sha256,hash(fs.readFileSync(path.join(root,'build/dist/schematic-reader_v'+version+'.eext'))));
    assert.equal(native.sha256,hash(fs.readFileSync(path.join(root,native.upstream))));
    assert.deepEqual(native.product.confirmation.removed,['J3']);
    assert.equal(native.product.confirmation.retainedPinsChecked,42);
    assert.equal(native.product.restored.pins,46);
    assert.equal(native.product.restored.unchangedWhenCancelled,true);
    assert.equal(native.product.extensionNetworkRequests,0);
  }
  console.log('UNO 原图与 4 种改接、并联接口的需求组合和改线撤回均通过。');
}
main().catch(e=>{console.error(e.message.slice(0,600));process.exitCode=1;});
