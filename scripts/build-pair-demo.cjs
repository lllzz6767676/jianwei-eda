'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {paired,dir,version}=require('./pair-fixtures.cjs');
const {CircuitIndex}=require('../build/test/src/circuit');
const {drawing}=require('../build/test/src/rehearsal');
const {witness}=require('../build/test/pcb/src/live');
const read=f=>JSON.parse(fs.readFileSync(dir+'/'+f+'.html','utf8').match(/id="project-data">([\s\S]*?)<\/script>/)[1]);
const content=read('jianwei-handbook-demo'),learn=read('jianwei-learn').schematics[0],s=content.schematics[0];
const time=Date.now(),{j}=paired('stm32',time);
const actual=new CircuitIndex(s.components,s.nets);
assert.equal(witness(drawing(actual),j.board),j.revision,'保留图纸必须与网表一致');
s.name=j.title;s.joint=j;
s.pages[0].startObject='component:'+s.components.find(c=>c.ref==='R13').id;
s.pages[0].note='试试「图板复核」。从 R13 的 1 脚追到 LED2，再把 2 脚从 3V3 改接 PC13，查看为什么要撤回原判断。';
content.title='见微 · 从原理图追到焊盘';
delete content.start;
const start=(ix,ref)=>'component:'+([...ix.components.values()].find(c=>c.ref===ref)||[...ix.components.values()][0]).id;
for(const k of ['uno','buzzer']){
  const {ix,j,d,meta}=paired(k,time);
  const name=k==='uno'?'UNO Rev3 · 指示灯与串口':'SparkFun · 蜂鸣器';
  content.schematics.push({id:k,name,...d,joint:j,pages:[{id:'Sheet 1',name:'原厂网表',startObject:start(ix,k==='uno'?'ON':'R1'),
    note:k==='uno'?'选 ON.C 改接 IO0。查看 RN4 的其他脚为什么还要保留。':'沿开关器件或电阻追到焊盘。大面积铜皮的连通性需回原图核对。'}]});
  content.notice+='\n'+meta.author+' · '+meta.repo+' · '+meta.commit+'。从 EAGLE 转换网表、焊盘与走线，图纸以 CC BY-SA 4.0 分发。'+
    (k==='uno'?'https://docs.arduino.cc/hardware/uno-rev3/':'https://github.com/'+meta.repo+'/tree/'+meta.commit)+' https://creativecommons.org/licenses/by-sa/4.0/';
}
learn.id='teaching';learn.name='教学简图 · 无 PCB';learn.pages[0].startObject='component:'+learn.components.find(c=>c.ref==='R6').id;
learn.pages[0].note='教学简图，未配对实物板。比较 R6、R7，再改反馈电阻，注意计算前提。';
content.schematics.push(learn);
content.notice+='\n见微 '+version+' · 静态快照，原工程变更后需重新导入。';
const viewer=fs.readFileSync('dist/project-template.html','utf8');
const file=dir+'/jianwei-review-lab.html';
fs.writeFileSync(file,viewer.replace('<!--PROJECT_JSON-->',()=>JSON.stringify(content).replaceAll('<','\\u003c')));
console.log(file,content.schematics.map(s=>s.name+' '+s.components.length));
