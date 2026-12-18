'use strict';
const fs=require('node:fs'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {parseBoard}=require('../build/test/pcb/src/model');
const {parseNativeJlcNetlist:parse}=require('../build/test/src/native-netlist');
const {drawing}=require('../build/test/src/rehearsal');
const {witness}=require('../build/test/pcb/src/live');
const {version}=require('../extension.json'),dir='build/dist/v'+version;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const input='sample/cli-converted/stm32/pcb/PCB1_1.epcb2',sch='tests/fixtures/host-netlist.json';
function paired(k,time=0){
  let board,source,ix,meta;
  if(k==='stm32'){
    const b=fs.readFileSync(input),s=fs.readFileSync(sch);
    board=parseBoard(b.toString(),'STM32');
    ix=parse(s.toString());
    source={project:hash(Buffer.concat([b,s])),sch:hash(s),pcb:board.key};
    meta={repo:'STM32 · 最小系统板'};
  }else{
    const obj=JSON.parse(execFileSync('python',['-B','scripts/paired-eagle.py',k],{windowsHide:true,maxBuffer:32000000}));
    ({board,source,meta}=obj);
    ix=parse(JSON.stringify(obj.netlist));
  }
  const d=drawing(ix);
  const j={source,target:{...source},board,origin:'snapshot',title:meta.repo,revision:witness(d,board),time};
  return {ix,d,j,meta};
}
module.exports={paired,hash,input,sch,version,dir};
