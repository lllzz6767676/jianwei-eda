const assert = require('node:assert/strict');
const test = require('node:test');
const { projectHtml } = require('../build/test/src/project-data');
const { captureProject } = require('../build/test/src/capture-project');
const marker = '<script type="application/json"><!--PROJECT_JSON--></script>';

function exportFixture(t){
  const previous=global.eda;
  let project='original',current='A';
  const opened=[];
  const page=uuid=>({uuid,name:uuid,parentSchematicUuid:'drawing'});
  const source=JSON.stringify({components:{u:{props:{Designator:'R1'},pinInfoMap:{1:{net:'GND'}}}}});
  global.eda={
    dmt_Project:{getCurrentProjectInfo:async()=>({uuid:project,name:'test'})},
    dmt_Schematic:{
      getCurrentSchematicPageInfo:async()=>page(current),
      getAllSchematicsInfo:async()=>[{uuid:'drawing',name:'drawing',parentProjectUuid:'original',page:[page('A'),page('B')]}],
    },
    dmt_EditorControl:{openDocument:async id=>{opened.push(id);current=id;return id;},waitForDocumentReady:async()=>true},
    sch_ManufactureData:{getNetlistFile:async()=>new Blob([source]),getSvgFile:async()=>new Blob(['<svg/>'])},
    sch_PrimitiveComponent:{getAll:async()=>[]},sch_PrimitiveWire:{getAll:async()=>[]}
  };
  t.after(()=>{global.eda=previous;});
  return {opened,changeProject:()=>{project='copy';}};
}

test('工程副本与原工程图页编号相同时，导出不能混入另一工程或抢回页面',async t=>{
  const f=exportFixture(t);
  const svg=eda.sch_ManufactureData.getSvgFile;
  eda.sch_ManufactureData.getSvgFile=async()=>{
    if(f.opened.length)f.changeProject();
    return svg();
  };
  await assert.rejects(captureProject(),/工程|图页/);
  assert.deepEqual(f.opened,['B']);
});

test('编辑器不支持导线接口时仍能导出 SVG 和可识别的元件热点',async t=>{
  exportFixture(t);
  delete eda.sch_PrimitiveWire;
  eda.sch_PrimitiveComponent.getAll=async()=>[
    {getState_PrimitiveId:()=> 'p',getState_UniqueId:()=> 'u',getState_Designator:()=> 'R1'}
  ];
  const {schematics}=await captureProject();
  assert.equal(schematics[0].pages[0].svg,'<svg/>');
  assert.deepEqual(schematics[0].pages[0].componentIds,{p:'u'});
});

test('一条导线的无效坐标不会丢掉整份工程或生成错误热点',async t=>{
  exportFixture(t);
  eda.sch_PrimitiveWire.getAll=async()=>[
    {getState_Net:()=>'',getState_Line:()=>[null,0,1,2],getState_PrimitiveId:()=> 'broken'},
    {getState_Net:()=> 'GND',getState_PrimitiveId:()=> 'good'}
  ];
  const {schematics}=await captureProject();
  assert.deepEqual(schematics[0].pages[0].wireIds,{good:'GND'});
});

test('具名和未命名线段可以同时关联到已核实的同一网络',async t=>{
  exportFixture(t);
  eda.sch_PrimitiveComponent.getAll=async()=>[{
    getState_PrimitiveId:()=> 'r',getState_UniqueId:()=> 'u',getState_Designator:()=> 'R1',
    getAllPins:async()=>[null,{getState_PinNumber:()=> '1',getState_X:()=>3,getState_Y:()=>4}]
  }];
  eda.sch_PrimitiveWire.getAll=async()=>[
    {getState_Net:()=> 'GND',getState_PrimitiveId:()=> 'named'},
    {getState_Net:()=>'',getState_Line:()=>[3,4,5,8],getState_PrimitiveId:()=> 'unnamed'}
  ];
  const {schematics}=await captureProject();
  assert.deepEqual(schematics[0].pages[0].wireIds,{named:'GND',unnamed:'GND'});
});

test('project data round-trips markup and replacement syntax as inert JSON', () => {
  const project = { title:'</script>$&雪\u2028',schematics:[{pages:[{name:'$1'}]}] };
  const html = projectHtml(marker,project);
  assert.equal(html.match(/<\/script>/g).length,1);
  assert.deepEqual(JSON.parse(html.slice(html.indexOf('>')+1,html.lastIndexOf('<'))),project);
});

test('project export scopes each schematic netlist and restores the initial page after capture or failure', async () => {
  const previous = global.eda;
  let current = 'B', fail = '', changed = '';
  const calls = [];
  const page = uuid => ({uuid,name:uuid});
  const netlist = () => JSON.stringify({components:{one:{props:{Designator:current === 'C' ? 'C8':'R3'},pinInfoMap:{1:{net:'LOCAL'}}}}});
  global.eda = {
    dmt_Project:{ getCurrentProjectInfo:async()=>({uuid:'project',name:'board'}) },
    dmt_Schematic:{getCurrentSchematicPageInfo:async()=>page(current), getAllSchematicsInfo:async()=>[
      {uuid:'first',name:'first',parentProjectUuid:'project',page:[page('A'),page('B')]},
      {uuid:'second',name:'second',parentProjectUuid:'project',page:[page('C')]},
      {uuid:'other',name:'other',parentProjectUuid:'private',page:[page('Z')]},
    ]},
    dmt_EditorControl:{openDocument:async id=>{current=id;calls.push(id);return id;},waitForDocumentReady:async()=>true},
    sch_ManufactureData:{getNetlistFile:async()=>{if(current===fail)throw Error('bad netlist'); return new Blob([netlist()]);},
      getSvgFile:async()=>{if(current===changed)current='Z'; return undefined;}},
    sch_Netlist:{getNetlist:async()=>{throw Error('bad netlist');}},
  };
  try {
    const result = await captureProject();
    assert.deepEqual(result.schematics.map(s=>[s.pages.length,s.components[0].ref]),[[2,'R3'],[1,'C8']]);
    assert.deepEqual(calls,['A','B','C','B']);
    fail='C'; await assert.rejects(captureProject(),/bad netlist/); assert.equal(current,'B');
    fail=''; changed='A'; await assert.rejects(captureProject(),/活动图页发生变化/);
    assert.equal(current,'Z');
  } finally { global.eda=previous; }
});
