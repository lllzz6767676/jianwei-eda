// Run the old and current analysis on identical, public netlists without a model service.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {fileReader,archivedModule}=require('./evaluate-history.cjs');
const {template}=require('./project-template.cjs');
const root=path.resolve(__dirname,'..');
const version=require('../extension.json').version;
const baseline='d611ab3507e9fb3de6e5437042b37f6c10f2382d';
const read=f=>fs.readFileSync(path.join(root,f),'utf8').replaceAll('\r\n','\n');
const sources=require('../examples/validation-v240/sources.json');
const eligiblePorts={Qwiic_Twist:'J4',Qwiic_Button:'J3',SparkFun_Qwiic_Buzzer:'J3',Temperature_Sensor_TMP102_Qwiic:'J2'};
const cases=[
 ['Temperature_Sensor_TMP102_Qwiic','温度传感器','R1','展开右侧「详细复核 → I²C 上拉复核」。试填总电容 100 pF、上升时间上限 300 ns 和外部上拉 4700 Ω。'],
 ['OpenLog_Artemis','数据记录板','J6','在整板取舍中预演去掉存储卡，保留主控。查看 SCK 同网端点，核对共用器件。'],
 ['Qwiic_Button','带灯按键','S1','灯和按键共用封装。点 S1 核对灯脚和开关触点。'],
 ['Qwiic_Micro_OLED','OLED 显示屏','C2','点 C2 看电荷泵两端，点 OLED1 看控制线。'],
 ['Qwiic_Twist','旋转编码器','SW1','点 SW1 了解 A、B 相和按压信号。'],
 ['SparkFun_Qwiic_Buzzer','蜂鸣器','LS1','点 LS1 和 Q3 查看发声通路。点 R4 了解电源指示灯和焊桥。']
];
const config={goal:'omit',portAccessible:true,portIndependent:true,noDebug:true,noAcceptance:true};
const inspect=(lib,source)=>{
  const index=lib.parse(source);
  const plan=new lib.BoardPlan(index);
  const ports=plan.features.filter(f=>f.plan.role==='parallel-port'&&lib.eligible(f));
  const cards=[...index.components.values()].map(c=>lib.componentCard(index,c));
  const stats={components:cards.length,nets:index.nets.size,needsSummary:cards.filter(c=>c.needsModelSummary).length,
    unclassified:cards.filter(c=>c.assembly.role==='unknown').length,ports:ports.map(f=>f.refs),
    pending:[...index.components.values()].filter((_,n)=>cards[n].needsModelSummary).map(p=>p.ref).sort()};
  return {index,plan,ports,stats};
};
async function main(){
  const common="export {parseNativeJlcNetlist as parse} from './src/native-netlist';export {componentCard} from './src/reader';export {BoardPlan,eligible} from './src/board-plan';";
  const old=await archivedModule(await fileReader(baseline,'v2.3.1'),common);
  const api=await archivedModule(read,common+"export {projectHtml} from './src/project-data';export {previewTrim} from './src/trim-preview';export {evaluateCalculation} from './src/calculations';");
  const checkChoiceReset=require('./check-choice-reset.cjs');
  const boards=[],schematics=[];
  let proof;
  for(const [id,label,ref,note] of cases){
    const source=read('examples/validation-v240/'+id+'/original.netlist.json');
    const meta=sources.find(x=>x.title===id);
    assert.equal(JSON.parse(source).source.sha256,meta.sha256);
    const current=inspect(api,source),before=inspect(old,source).stats;
    const {index,plan,stats}=current;
    assert.equal(before.components,stats.components);assert.equal(before.nets,stats.nets);
    assert.deepEqual(stats.ports,eligiblePorts[id]?[eligiblePorts[id]]:[]);
    assert.equal(plan.selected().length,0);
    assert(index.componentFor('',ref));
    const card=api.componentCard(index,index.componentFor('',ref));
    assert(!card.needsModelSummary&&card.beginner&&card.engineer&&card.evidence.length,id);
    if(id==='Temperature_Sensor_TMP102_Qwiic'){
      const inputs={other:'4700',vol:'0.4',iol:'3',cb:'100',tr:'300'};
      const calc=card.calculation;
      const messages=api.evaluateCalculation(calc,inputs);
      assert.match(messages.join('\n'),/199\.116 ns.*\n.*398\.231 ns.*上升太慢/);
      proof={ref,inputs,branch:calc.branch,messages};
    }
    if(id==='OpenLog_Artemis'){
      const preview=api.previewTrim(index,plan,'存储卡','主控');
      assert.equal(preview.items[0].refs,'J6');
      assert(preview.items[0].edges.find(e=>e.name==='SCK').remaining.some(t=>t.startsWith('Q1.')));
      assert.equal(preview.items[0].status,'review');
    }
    boards.push({id,resolved:require('./check-resolved.cjs')(api,id,JSON.parse(source),index,plan),confirmedThenRechecked:checkChoiceReset(api,source),netlistSha256:createHash('sha256').update(source).digest('hex'),before,after:stats,
      sample:{ref,beginner:card.beginner,engineer:card.engineer,evidence:card.evidence}});
    schematics.push({id,name:label,components:[...index.components.values()],nets:[...index.nets.values()],
      pages:[{id:'netlist',name:'接线视图',note,startObject:'component:'+ref}]});
    console.log(id,stats.components,'条，需补讲解',before.needsSummary,'→',stats.needsSummary);
  }
  // The extra set exposed a mixed SPI/I²C label. Keep both sizes of
  // the same board here as regressions, not independent board families.
  const additional=[];
  for(const meta of require('../examples/validation-v240/holdout/sources.json')){
    const id=meta.id,source=read('examples/validation-v240/holdout/'+id+'/original.netlist.json');
    assert.equal(JSON.parse(source).source.sha256,meta.sha256);
    const {index,plan,stats}=inspect(api,source);
    assert.deepEqual(stats.ports,id==='Qwiic_Keypad'?['J4']:[]);
    const pulls=plan.features.filter(f=>f.plan.role==='bus-pullup');
    const multiplexed=id.endsWith('DHCX-full')||id.includes('BMP384');
    if(multiplexed){
      assert.deepEqual(pulls.map(f=>f.refs).sort(),['R1','R2']);
      assert(pulls.every(f=>!api.eligible(f)&&f.plan.busReview==='mux'));
      const device=api.componentCard(index,index.componentFor('','U1'));
      assert.match(device.engineer,/I²C 与 SPI/);
    }
    additional.push({id,resolved:require('./check-resolved.cjs')(api,id,JSON.parse(source),index,plan),confirmedThenRechecked:checkChoiceReset(api,source),netlistSha256:createHash('sha256').update(source).digest('hex'),
      before:inspect(old,source).stats,after:stats,modeReview:pulls.filter(f=>f.plan.busReview==='mux').map(f=>f.refs)});
  }
  // Each variant starts from its original, changing exactly one assignment.
  const mutations=[];
  const inputs=cases.filter(([id])=>eligiblePorts[id]).map(([id])=>['examples/validation-v240/'+id,eligiblePorts[id]]);
  inputs.push(['examples/validation-v240/holdout/Qwiic_Keypad','J4']);
  for(const [dir,ref] of [...inputs,['examples/field-boards/qwiic-tmp117','J3'],['examples/field-boards/qwiic-pca9615','J2']]){
    const raw=read(dir+'/original.netlist.json'),src=JSON.parse(raw);
    const {plan,ports}=inspect(api,raw);
    assert.equal(ports[0].refs,ref);
    plan.update([{id:ports[0].id,intent:config}]);assert.equal(plan.selected().length,1);
    const saved=plan.saved(),records=[];
    for(const target of [ref,ports[0].plan.keepPort]){
      const pads=Object.values(src.components[target].pinInfoMap).filter(p=>p.net);
      assert.equal(pads.length,4);
      for(const pin of pads){
        const from=pin.net;
        for(const to of [...pads.filter(p=>p!==pin).map(p=>p.net),'UNRELATED_TEST_NET']){
          pin.net=to;
          const changed=new api.BoardPlan(api.parse(JSON.stringify(src)),saved);
          assert.equal(changed.selected().length,0);
          assert(!changed.features.some(p=>p.plan.role==='parallel-port'));
          records.push([target,pin.number,from,to]);
          pin.net=from;
        }
      }
    }
    assert.equal(records.length,32);
    mutations.push({dir,revisionTests:records});
  }
  const report={version,baseline,scope:'六张初测图与六张追加图，七组双接口的逐脚改接。根据首轮观察改进过规则，结果属于回归，不能推算陌生工程的准确率。',boards,additional,proof,mutations};
  const output=path.join(root,'competition/wiring-v'+version+'.json');
  const variant=path.join(root,'build/dist/v'+version+'/jianwei-lab-demo.html');
  // This drawing is an independent teaching example, not an Adafruit netlist.
  schematics.push({id:'sense-example',name:'电流采样（教学示例）',
    components:[
      {id:'U3',ref:'U3',model:'INA219'},{id:'R8',ref:'R8',model:'R',value:'0.1Ω/1%'},
      {id:'J9',ref:'J9',model:'接线端子'}
    ],nets:[['到负载','IN−','2','1'],['输入端','IN+','1','2']].map(([id,pinName,pin,pad])=>({
      id,name:id,endpoints:[{componentId:'U3',pin,pinName},{componentId:'R8',pin:pad},{componentId:'J9',pin:pad}]
    })),
    pages:[{id:'netlist',name:'局部接线',note:'仅演示差分输入，省略供电和通信。展开「详细复核 → 电流采样复核」，试填 2 A、160 mV、0.25 W，查看量程和功耗。',startObject:'component:R8'}]
  });
  const notice=['前六张硬件和派生接线资料 © SparkFun Electronics · CC BY-SA 4.0 · https://creativecommons.org/licenses/by-sa/4.0/',
    '将原 EAGLE 原理图转换为按引脚连接的网表视图。展示网络连接，不保留原始布局。第七页为自建电流检测教学片段，计算示例使用假设参数。',
    ...sources.map(s=>s.schematicUrl+' SHA-256 '+s.sha256)].join('\n');
  const page=api.projectHtml(await template(),{id:'wiring-lab',title:'见微 · 六张公开板复核',notice,schematics,
    start:{schematic:cases[0][0],page:'netlist',object:'component:R1',mode:'both'}});
  if(process.argv.includes('--save')){
    assert.equal(version,'2.10.0');
    fs.mkdirSync(path.dirname(variant),{recursive:true});
    fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');fs.writeFileSync(variant,page);
  }else{
    assert.deepEqual(JSON.parse(fs.readFileSync(output,'utf8')),JSON.parse(JSON.stringify(report)));
    assert.equal(createHash('sha256').update(fs.readFileSync(variant,'utf8').replaceAll('\r\n','\n')).digest('hex'),
      createHash('sha256').update(page.replaceAll('\r\n','\n')).digest('hex'));
  }
  console.log('共',mutations.flatMap(r=>r.revisionTests).length,'次单脚改线均撤回旧选择。');
}
main().catch(err=>{console.error(String(err.stack).slice(0,500));process.exitCode=1;});
