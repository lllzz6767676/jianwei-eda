const assert = require('node:assert/strict');
const test = require('node:test');
const { projectHtml } = require('../build/test/src/project-data');
const { captureProject } = require('../build/test/src/capture-project');
const marker = '<script type="application/json"><!--PROJECT_JSON--></script>';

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
