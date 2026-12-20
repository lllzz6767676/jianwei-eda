const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const JSZip=require('jszip');
const {parseBoard,relocate,angle,dist,wireLength,mm,inside,envelope,intersects}=require('../build/check/model');
const {Study,kindOf,parallel}=require('../build/check/study');
const {partTip,netTip}=require('../build/check/tips');
const {partAdvice,routeAdvice,voltageDrop,changes,report}=require('../build/check/coach');
const sample=require('../examples/stm32.json');
const study=new Study(sample);
const ref=r=>sample.parts.find(p=>p.ref===r);
const blank=()=>({...sample,tracks:[],pours:[],vias:[],parts:sample.parts.map((p,i)=>relocate(p,{x:5000+200*i,y:p.y,angle:p.angle}))});

test('文字点读覆盖空板的全部元件和网络，不生成坐标或改变原板',()=>{
  const board=require('../blank.cjs'),initial=JSON.stringify(board);
  const s=new Study(board);
  assert.deepEqual([s.placed.size,s.pending.size,s.nets.size,board.tracks.length],[0,36,51,0]);
  for(const p of s.steps){
    const t=partTip(s,p);
    for(const text of [t.where,t.avoid,t.wire]){
      assert(text,p.ref);
      assert.doesNotMatch(text,/undefined|NaN|[0-9]°|坐标|预览|确认放置/);
    }
  }
  for(const n of s.nets.values()){
    const t=netTip(s,n);
    assert(t.how&&t.avoid&&t.width,n.name);
    assert.doesNotMatch(t.how+t.avoid+t.width,/undefined|NaN|预演|走线预览/);
  }
  const tip=ref=>partTip(s,s.steps.find(p=>p.ref===ref));
  assert.match(tip('USB1').where,/板边.*朝外/);
  assert.match(tip('USB1').wire,/U1.*X1、X2/);
  assert.match(tip('C5').where,/U1 的 7 脚/);
  assert.match(tip('X1').where,/U1 的 5、6 脚.*C11、C12/);
  assert.match(tip('C7').where,/各个电源脚/);
  assert.match(tip('H5').where,/弯针朝外/);
  assert.match(netTip(s,s.nets.get('USB_D+_PA12')).how,/USB_D-_PA11/);
  assert.match(netTip(s,s.nets.get('USB_D+_PA12')).avoid,/X1、X2.*J2/);
  assert.match(netTip(s,s.nets.get('OSC_IN')).avoid,/SWCLK/);
  assert.match(netTip(s,s.nets.get('OSC_IN')).width,/8 mil/);
  assert.match(netTip(s,s.nets.get('3V3')).avoid,/不同网络/);
  assert.equal(JSON.stringify(board),initial);
});
test('桌面编辑器 · 通孔焊盘混合单位校正，不重复换算',()=>{
  const {padWidth}=require('../build/check/model');
  assert.equal(padWidth('ELLIPSE',1.8,70.9,47.244).toFixed(3),'70.866');
  assert.equal(padWidth('OVAL',1.1,78.7,23.622).toFixed(3),'43.307');
  assert.equal(padWidth('ELLIPSE',70.9,70.9,47.244),70.9);
  assert.equal(padWidth('OVAL',10.6,59.1,0),10.6);
});

test('排针挡住 USB 插口时仅指出遮挡，不指派位置',()=>{
  const board=require('../blank.cjs');
  const poses={H3:[3075,0,270],H4:[1825,15,270],H5:[1105,0,90],J1:[2085,380,0],J2:[2080,-380,180],USB1:[1520,-105,270]};
  const parts=board.parts.map(p=>{
    if(!poses[p.ref])return p;
    const [x,y,angle]=poses[p.ref];
    return relocate(p,{x,y,angle});
  });
  const s=new Study({...board,parts}),p=parts.find(t=>t.ref==='USB1');
  const tip=partTip(s,p);
  assert.match(tip.avoid,/H5.*左侧/);
  assert.doesNotMatch(tip.where+tip.avoid,/放右|移到|H3|旋转|坐标/);
  assert(!study.portIssues.has(p.id),'反面贴片不遮挡正面插口');
});
test('真实样板 · 全板清点、角色与不同电源网',()=>{
  assert.deepEqual([study.parts.size,study.nets.size,sample.tracks.length,sample.vias.length],[36,51,752,109]);
  assert.equal(study.role(ref('C5')),'reset');
  assert.equal(study.role(ref('C7')),'decouple');
  assert.equal(study.role(ref('C11')),'load');
  assert.equal(study.role(ref('R14')),'limit');
  assert.notEqual(study.nets.get('3V3'),study.nets.get('3.3V'));
  assert(study.findings.some(f=>f.net==='3.3V'&&f.other==='3V3'));
  assert.equal(study.nets.get('3V3').rule.def,15);
  assert.equal(study.nets.get('USB_D+_PA12').pair,'USB_D-_PA11');
  assert.match(routeAdvice(study.nets.get('USB_D+_PA12')).width,/90 Ω/);
  assert(!routeAdvice(study.nets.get('USB_D+_PA12')).width.includes('8 mil'));
  assert(study.findings.some(f=>f.title.includes('J1.18')));
  assert(!study.findings.some(f=>f.title.includes('OSC_IN 还接到')));
  assert.match(partAdvice(study,ref('C5')).path[0],/14.28 mm/);
  assert.match(partAdvice(study,ref('C7')).path[0],/0.74 mm.*2.17 mm/);
  assert.match(partAdvice(study,ref('C7')).path[1],/0.89 mm.*2.55 mm/);
});
test('删除换层过孔后不能跨层拼接出可见线段',()=>{
  const noVia=new Study({...sample,vias:[]});
  assert(!partAdvice(noVia,ref('C7')).path.some(x=>x.includes('可见线段')));
  const rewired=structuredClone(sample);
  rewired.parts.find(p=>p.ref==='C5').pads.find(a=>a.net==='NRST').net='3V3';
  const next=new Study(rewired);
  assert.equal(next.role(next.parts.get(ref('C5').id)),'decouple');
});
test('同面原点堆叠的元件仍需摆放，优先保留锁定件，区分正反面',()=>{
  const b=blank(),at={x:1850,y:0,angle:0};
  const fixed={...relocate(ref('C5'),at),layer:1,locked:true};
  const loose={...relocate(ref('C7'),at),layer:1};
  const back={...relocate(ref('C11'),at),layer:2};
  const s=new Study({...b,parts:[fixed,loose,back]});
  assert(s.on(fixed)&&s.on(back)&&!s.on(loose));
  assert.deepEqual([...s.stacked],[loose.id]);
  assert(s.findings.some(f=>f.title.includes('2 个元件的原点重合')));
});
test('干扰初筛区分同网、异层、短并行段和真实间距',()=>{
  const t={a:{x:0,y:0},b:{x:240,y:0},arc:0,layer:1,width:8,net:'ADC0'};
  const o={...t,net:'PWM',a:{x:20,y:20},b:{x:180,y:20}};
  assert.equal(kindOf('PWM'),'时钟');assert.equal(kindOf('ADC0'),'模拟');
  assert.deepEqual(parallel(t,o),{overlap:160,gap:12});
  assert(!parallel(t,{...o,layer:2}));assert(!parallel(t,{...o,net:t.net}));
  assert(!parallel(t,{...o,b:{x:110,y:20}}));
  assert(Math.abs(wireLength({...t,arc:180})-Math.PI*120)<1e-6);
  assert.equal(mm(100),'2.54 mm');
});
test('压降与报告',()=>{
  const q=voltageDrop(1,50,35,.25,50);
  assert(Math.abs(q.drop-98.52)<.01&&Math.abs(q.required-.4926)<.001);
  assert.equal(voltageDrop(0,50,35,.25,50),undefined);
  assert.equal(voltageDrop(NaN,50,35,.25,50),undefined);
  const text=report(study);assert.match(text,/OSC32_IN/);assert.match(text,/3V3/);
});
test('独立文件解析 · 背面焊盘镜像、板框、未知格式',()=>{
  const row=(type,id,d)=>JSON.stringify({type,id})+'||'+JSON.stringify(d)+'|';
  const t=[row('DOCHEAD','',{docType:'FOOTPRINT',uuid:'fp'}),
    row('PAD','p1',{centerX:25,centerY:15,num:'1',defaultPad:{width:18,height:30}}),
    row('DOCHEAD','',{docType:'PCB',uuid:'board'}),
    row('COMPONENT','e1',{x:500,y:100,angle:90,layerId:2}),
    row('ATTR','a',{parentId:'e1',key:'Footprint',value:'fp'}),
    row('PAD_NET',JSON.stringify(['PAD_NET','e1','1','p1']),{padNet:'NRST'}),
    row('POLY','outline',{layerId:11,path:['R',0,400,600,500,0,25]})].join('\n');
  const b=parseBoard(t,'test');
  assert.deepEqual([b.parts[0].pads[0].x,b.parts[0].pads[0].y,b.parts[0].pads[0].net],[515,125,'NRST']);
  assert(!inside(b.outline,{x:0,y:400}));
  assert.throws(()=>parseBoard('wrong','invalid'));
  assert.throws(()=>parseBoard(t,'test',undefined,'other'));
});
test('独立发布包仅有 PCB 菜单和本地资源',async()=>{
  const manifest=require('../extension.json'),file=path.resolve(__dirname,'../dist',manifest.name+'_v'+manifest.version+'.eext');
  const z=await JSZip.loadAsync(fs.readFileSync(file));
  assert.deepEqual(Object.keys(manifest.headerMenus),['pcb']);
  assert.deepEqual(Object.keys(z.files).sort(),['LICENSE','dist/index.js','extension.json','iframe/index.html']);
  const frame=await z.file('iframe/index.html').async('string');
  assert(!frame.includes('kurisu-stm32'));
  assert(!/<(?:script|link)\b[^>]+(?:src|href)=/i.test(frame));
  assert(frame.includes('<style>')&&frame.includes('sys_MessageBus'));
  const js=await z.file('dist/index.js').async('string');
  assert.match(js,/sch_PrimitiveComponent\.getAll\(/);
  assert.doesNotMatch(js.replaceAll('sch_PrimitiveComponent.getAll(',''),/sch_Primitive/);
  assert(!js.includes('fetch('));
  assert.doesNotMatch(js,/\.modify\(|pcb_Primitive\w+\.(create|delete)\(|beginCommandGroup|commitCommandGroup|rollbackCommandGroup/);
  assert.doesNotMatch(frame,/<svg|data-ghost|确认放置|放到 PCB|旋转 90|布线预演|推荐位置/);
});
test('跨菜单上下文重复开启、重新分析和关闭始终由同一个面板处理',async()=>{
  const {name,version}=require('../extension.json');
  const pack=await JSZip.loadAsync(fs.readFileSync(path.join(__dirname,'../dist',name+'_v'+version+'.eext')));
  const code=await pack.file('dist/index.js').async('string');
  const subs=new Map(),events=new Set(),counts={opens:0,shows:0,closes:0,reads:0};
  const add=id=>events.add(id);
  const eda={
    sys_MessageBus:{
      subscribe(topic,fn){assert(!subs.has(topic));subs.set(topic,fn);return {cancel:()=>subs.delete(topic)};},
      publish(topic,m){subs.get(topic)?.(m);},
      removePrivateMessageBus(){subs.clear();}
    },
    sys_Storage:{getExtensionUserConfig:()=>false},
    sys_IFrame:{
      openIFrame(){counts.opens++;return true;},
      showIFrame(){counts.shows++;return true;},
      closeIFrame(){counts.closes++;return true;}
    },
    pcb_Event:{addMouseEventListener:add,addNetEventListener:add,addPrimitiveEventListener:add,
      isEventListenerAlreadyExist:id=>events.has(id),removeEventListener:id=>events.delete(id)},
    dmt_Pcb:{getCurrentPcbInfo(){counts.reads++;return undefined;}}
  };
  const menu=()=>require('node:vm').runInNewContext(code+'\nedaEsbuildExportName',{eda,setTimeout,clearTimeout});
  await menu().openPcb();
  await menu().openPcb();
  await menu().refreshPcb();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(events.size,3);
  assert.equal(subs.size,1);
  assert.deepEqual(counts,{opens:1,shows:2,closes:0,reads:3});
  eda.sys_IFrame.showIFrame=()=>false;
  eda.sys_IFrame.isIFrameAlreadyExist=()=>false;
  await menu().openPcb();
  assert.equal(counts.opens,2);
  assert.equal(events.size,3);
  assert.equal(subs.size,1);
  await menu().closePcb();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(counts.closes,1);
  assert.equal(events.size+subs.size,0);
});
