'use strict';
// Run --dev as needed. --freeze never invokes the mapper on the held-out
// boards. --first is write-once. Normal execution compares to that first run.
const fs=require('node:fs'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const {paired,hash,input,sch,version}=require('./pair-fixtures.cjs');
const {matchPin,fromPad}=require('../build/test/pcb/src/pair');
const {drawing,variant,rehearse}=require('../build/test/src/rehearsal');
const {CircuitIndex}=require('../build/test/src/circuit');
const folder='competition/pair-v2.11.0';
const key=folder+'/frozen.json',first=folder+'/first.json';
const dev=['stm32','uno','buzzer'],reserved=['oled09','oled13'];
const encode=v=>JSON.stringify(v,null,2)+'\n';
const save=(f,v)=>fs.writeFileSync(f,encode(v),{flag:'wx'});
const oracle=k=>JSON.parse(execFileSync('python',['-B','scripts/paired-oracle.py',k],{windowsHide:true}));
function digest(f){
  const b=fs.readFileSync(f);
  return hash(/\.(ts|js|css|cjs|py|json|html)$/.test(f)?b.toString().replaceAll('\r\n','\n'):b);
}
function inputs(){
  const list=[input,sch,'sample/cli-converted/stm32/sch/Schematic1_1/P1.esch2','upstream/Hardware/ProPrj_stm32_2025-12-13.epro','examples/uno-rev3/A000066-cad-files.zip',
    'examples/uno-rev3/original.netlist.json','examples/uno-rev3/rewired.netlist.json','examples/learn.netlist.json',
    ...['buzzer',...reserved].map(k=>'examples/paired/'+k+'.zip'),
    'scripts/field-boards.py','scripts/paired-oracle.py','scripts/paired-eagle.py','scripts/pair-fixtures.cjs',
    'scripts/validate-pair.cjs','scripts/check-pair-package.cjs','scripts/check-pair-browser.cjs','tests/pair.test.cjs','package-lock.json','pcb/package-lock.json',
    'extension.json','pcb/extension.json','project/index.html','iframe/index.html','iframe/theme.css','pcb/index.html'];
  for(const dir of ['src','pcb/src','build/test/src','build/test/pcb/src'])
    list.push(...fs.readdirSync(dir).filter(n=>/\.(ts|js)$/.test(n)).sort().map(n=>dir+'/'+n));
  return Object.fromEntries(list.map(f=>[f,digest(f)]));
}
const negatives=['different-project','stale','missing-pad','renumbered','dnp','duplicate-id','duplicate-net','wrong-net','missing-peer','duplicate-pad'];
const rules={
  positive:'All connected source contacts with one physical pad and equal endpoint sets. Correct requires page, ref, stable ID, pad, net and reverse pin. A refusal on an eligible row is a false block.',
  negative:'Reject ambiguous/missing and unsynced rows. Per board, corrupt one attribute for each named case. Any returned pad is a wrong jump. Any conditional omission candidate on these conflicts is a false allow.',
  withdrawal:'Recompute each single-pin change and removal from baseline. Check exact endpoints, all other pins and immutable source. Reject old PCB mapping and conditional omission after the change. Unrelated-net edit must keep the original pin.',
  scope:'Offline pair matching and structural impact only. Not an opinion about general comprehension, physical continuity, user speed or model accuracy.',
  negatives,dev,reserved
};
function score(k,truth){
  const {ix,d,j}=paired(k),baseline=hash(JSON.stringify(d)),{target,to,unchanged,newNetPeers,lostNetPeers,removePins}=truth.change;
  const t={id:target.id,pin:target.pin};
  const result={board:k,connected:truth.rows.length,eligible:0,correct:0,wrong:0,refused:0,expectedReject:0,falseBlock:0,
    conflictTests:negatives.length,conflictReject:0,wrongConflict:0,notWithdrawn:0,unsafeAllow:0,structural:0,control:0,examples:[]};
  const fail=(name,x)=>{if(result.examples.length<8)result.examples.push([name,x]);};
  for(const row of truth.rows){
    const f=matchPin(d,j,row);
    if(row.pad)result.eligible++;
    if(!f.pad){
      result.refused++;
      if(row.pad){result.falseBlock++;fail(row.ref+'.'+row.pin,f.reason);}else result.expectedReject++;
      continue;
    }
    const b=fromPad(d,j,f.pad.id),comp=ix.components.get(b.target?.id);
    const actualPage=comp?.sheetId||(k==='stm32'?'P1':undefined);
    if(row.pad===f.pad.id&&row.net===f.pad.net&&row.ref===f.part.ref&&row.page===actualPage&&
      row.id===b.target?.id&&row.pin===b.target?.pin&&comp?.ref===row.ref)result.correct++;
    else{result.wrong++;fail(row.ref+'.'+row.pin,'unexpected pad, net or reverse result');}
  }
  for(const name of negatives){
    const copy=structuredClone(j),drawing2=structuredClone(d);
    const part=copy.board.parts.find(p=>p.uid===t.id),pad=part.pads.find(p=>p.num===t.pin);
    const component=drawing2.components.find(c=>c.id===t.id),wire=drawing2.nets.find(n=>n.name===target.net);
    if(name==='different-project')copy.target.project+='other';
    if(name==='stale'){copy.origin='live';copy.time=Date.now()-121000;}
    if(name==='missing-pad')part.pads.splice(part.pads.indexOf(pad),1);
    if(name==='renumbered')part.ref+='new';
    if(name==='dnp')component.excluded='dnp';
    if(name==='duplicate-id')copy.board.parts.push({...part,id:'duplicate'});
    if(name==='duplicate-net')drawing2.nets.push({...wire,id:wire.id+'2',scope:'sheet:other',endpoints:[]});
    if(name==='wrong-net')pad.net+='wrong';
    if(name==='missing-peer')wire.endpoints=wire.endpoints.filter(e=>e.componentId===t.id);
    if(name==='duplicate-pad')part.pads.push({...pad,id:pad.id+'b'});
    const f=matchPin(drawing2,copy,t),back=fromPad(drawing2,copy,pad.id);
    if(f.pad||back.target){result.wrongConflict++;fail(name,'not blocked');}
    else result.conflictReject++;
    try{
      const review=rehearse(new CircuitIndex(drawing2.components,drawing2.nets),t,undefined,copy);
      if(review.available){result.unsafeAllow++;fail(name,'unsafe allow');}
      if(!review.stop){result.notWithdrawn++;fail(name,'advice not withdrawn');}
    }catch(e){if(name!=='dnp'||!/装配/.test(e.message))throw e;}
  }
  const dest=d.nets.find(n=>n.name===to);
  const baseWire=d.nets.find(n=>n.name===target.net);
  const tags=(n,id)=>n.endpoints.filter(e=>e.componentId!==id).map(e=>ix.components.get(e.componentId).ref+'.'+e.pin).sort();
  const pinSet=(x)=>drawing(x).nets.flatMap(n=>n.endpoints.filter(e=>e.componentId===t.id).map(e=>e.pin)).sort();
  const stays=(x)=>drawing(x).nets.flatMap(n=>n.endpoints.filter(e=>e.componentId===t.id&&e.pin!==t.pin).map(e=>[e.pin,n.id])).sort();
  const move={type:'move',net:dest.id},omit={type:'omit'};
  const moved=variant(ix,t,move),removed=variant(ix,t,omit);
  const before=rehearse(ix,t,undefined,j),after=rehearse(ix,t,move,j),loss=rehearse(ix,t,omit,j);
  if(matchPin(drawing(moved),j,t).pad||after.available||loss.available||(before.available&&!/撤回|停止沿用/.test(after.verdict))||!after.broken||!loss.broken)result.notWithdrawn++;
  if(after.available||loss.available)result.unsafeAllow++;
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(equal(tags(moved.nets.get(baseWire.id),t.id),lostNetPeers)&&equal(tags(moved.nets.get(dest.id),t.id),newNetPeers)&&
     moved.nets.get(dest.id).endpoints.some(e=>e.componentId===t.id&&e.pin===t.pin)&&
     !moved.nets.get(baseWire.id).endpoints.some(e=>e.componentId===t.id&&e.pin===t.pin)&&equal(stays(ix),stays(moved))&&
     equal(pinSet(moved),[...unchanged,t.pin].sort())&&equal(pinSet(ix),removePins)&&!pinSet(removed).length&&
     !removed.components.has(t.id)&&hash(JSON.stringify(drawing(ix)))===baseline&&after.broken&&loss.broken)result.structural++;
  else fail('mutation','wrong affected endpoint set or changed original');
  const independent=structuredClone(j);
  const relevant=new Set(j.board.parts.find(p=>p.uid===t.id).pads.map(p=>p.net));
  const other=independent.board.parts.flatMap(p=>p.pads).find(p=>p.net&&!relevant.has(p.net));
  other.net+='-other';
  if(matchPin(d,independent,t).pad?.id===target.pad&&rehearse(ix,t,undefined,independent).available===before.available)result.control++;
  else fail('control','unrelated edit invalidated the pin');
  result.expectedExample=target.ref+'.'+target.pin+' / '+target.net+' → '+to;
  result.baseConditional=before.available;
  result.reassessment=after.calls;
  return result;
}
function assess(truth){
  const rows=[];
  for(const [k,data] of Object.entries(truth)){
    try{rows.push(score(k,data));}catch(e){rows.push({board:k,error:e.message});}
  }
  const passed=rows.every(r=>!r.error&&r.eligible>0&&r.correct===r.eligible&&!r.wrong&&!r.falseBlock&&!r.wrongConflict&&
    r.conflictReject===r.conflictTests&&!r.notWithdrawn&&!r.unsafeAllow&&r.structural&&r.control);
  return {passed,rows};
}
const mode=process.argv[2]||'--check';
if(mode==='--dev'){
  const result=assess(Object.fromEntries(dev.map(k=>[k,oracle(k)])));
  console.log(encode(result));if(!result.passed)process.exitCode=1;
}else if(mode==='--freeze'){
  fs.mkdirSync(folder,{recursive:true});
  assert(!fs.existsSync(key)&&!fs.existsSync(first),'不得覆盖已封存输入或首测');
  const frozen={version,rules,inputs:inputs(),truth:Object.fromEntries([...dev,...reserved].map(k=>[k,oracle(k)]))};
  save(key,frozen);console.log('Frozen',digest(key));
}else{
  assert(['--first','--check'].includes(mode));
  if(mode==='--first')assert(!fs.existsSync(first),'首测已封存，只能复验');
  const frozen=JSON.parse(fs.readFileSync(key,'utf8'));
  assert.deepEqual(inputs(),frozen.inputs,'封存源码、构建文件或题目发生变化');
  assert.deepEqual(rules,frozen.rules);
  const result={version,frozenSha256:digest(key),...assess(frozen.truth)};
  if(mode==='--first')save(first,result);
  else assert.deepEqual(result,JSON.parse(fs.readFileSync(first,'utf8')));
  console.log(encode(result));
  if(!result.passed)process.exitCode=1;
}
