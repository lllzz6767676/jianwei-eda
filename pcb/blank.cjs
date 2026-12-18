// STM32 lesson starts with the netlist and an empty outline. The reference
// board remains a read-only fixture for regression tests.
const sample=require('./examples/stm32.json');
const positions={
  J1:[2100,655],J2:[2100,-655],USB1:[3450,395],SW1:[3460,-65],
  H3:[3460,-320],H4:[3460,-510],H5:[4110,-320],U1:[3990,395],
  LDO1:[3830,-72],X1:[3770,-340],X2:[3925,-340],
};
const rows=[
  ['C1','C2','C3','C4','C5','C6','C7','C8','C9','C10','C11','C12','C13','C14'],
  ['R9','R10','R11','R12','R13','R14','R15','R16','R17','LED1','LED2']
];
rows.forEach((refs,i)=>refs.forEach((ref,j)=>positions[ref]=[1160+215*j,-925-236*i]));
const parts=sample.parts.map(p=>{
  const [x,y]=positions[p.ref];
  return {...p,x,y,pads:p.pads.map(a=>({...a,x:a.x+x-p.x,y:a.y+y-p.y}))};
});
const blank={...sample,key:'kurisu-stm32-empty',name:'STM32F103C8T6',parts,
  tracks:[],vias:[],pours:[],warnings:[],keepouts:[]};
module.exports=blank;

// Run explicitly to create a separate EDA project. Never re-create or rewrite
// a project the learner may have started working on.
if(require.main===module){
  const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
  const source=path.join(__dirname,'../sample/cli-converted/stm32');
  const title='STM32F103C8T6-从零布局',dir=path.join(__dirname,'projects',title);
  assert(!fs.existsSync(dir),'该练习工程已存在，保持原样。');
  const original=fs.readFileSync(path.join(source,'pcb/PCB1_1.epcb2'),'utf8');
  const records=[],shift=new Map();
  let pcb=false;
  // Remove the finished copper, artwork and old crystal-specific copper exclusion.
  const skip=new Set(['VIA','POURED','POUR','TEARDROP','ARC','LINE','IMAGE','STRING','REGION']);
  for(const line of original.split(/\r?\n/)){
    if(!line.trim())continue;
    const i=line.indexOf('||'),head=JSON.parse(line.slice(0,i));
    const d=JSON.parse(line.slice(i+2).replace(/\|$/,''));
    if(head.type==='DOCHEAD')pcb=d.docType==='PCB';
    if(!pcb){records.push(line);continue;}
    if(head.type==='META')d.source??='';
    if(skip.has(head.type)||head.type==='ELE_PLACEHOLDER'&&skip.has(d.dataType))continue;
    if(head.type==='COMPONENT'){
      const p=parts.find(p=>p.id===head.id);
      assert(p&&!d.locked);
      shift.set(head.id,[p.x-d.x,p.y-d.y]);d.x=p.x;d.y=p.y;
    }
    if(head.type==='ATTR'&&Number.isFinite(d.x)&&Number.isFinite(d.y)){
      const [dx,dy]=shift.get(d.parentId);
      d.x=+(d.x+dx).toFixed(4);d.y=+(d.y+dy).toFixed(4);
    }
    if(head.type==='LAYER'&&head.id==='["LAYER",57]')d.show=false;
    records.push(line.slice(0,i+2)+JSON.stringify(d)+'|');
  }
  assert.equal(shift.size,36);
  const meta=JSON.parse(fs.readFileSync(path.join(source,'stm32.eprj3'),'utf8'));meta.name=title;
  fs.mkdirSync(path.join(__dirname,'projects'),{recursive:true});
  fs.mkdirSync(dir);fs.mkdirSync(path.join(dir,'pcb'));
  fs.cpSync(path.join(source,'sch'),path.join(dir,'sch'),{recursive:true});
  fs.copyFileSync(path.join(__dirname,'examples/LICENSE'),path.join(dir,'LICENSE'));
  fs.writeFileSync(path.join(dir,title+'.eprj3'),JSON.stringify(meta,null,2));
  fs.writeFileSync(path.join(dir,'pcb/PCB1_1.epcb2'),records.join('\n').replace(/\|$/,''));
}
