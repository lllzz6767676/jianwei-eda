// Offline CLI acceptance, using new headless sessions and throwaway copies only.
// Pass the STM32 folder project (.eprj3) and the editor executable explicitly.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),JSZip=require('jszip');
const root=path.resolve(__dirname,'..');
const [, ,input,tool]=process.argv;
function cli(...args){
  const r=spawnSync(tool,args,{encoding:'utf8',windowsHide:true,maxBuffer:16e6,timeout:90000});
  if(!r.stdout?.trim().startsWith('{'))throw Error(r.stderr||r.stdout||r.error);
  const d=JSON.parse(r.stdout);if(!d.ok)throw Error(JSON.stringify(d.error));return d.value;
}
function exercise(src){
  let inside=false,num=0;
  const result=[];
  for(const row of src.split(/\r?\n/)){
    if(!row.trim())continue;
    const i=row.indexOf('||'),h=JSON.parse(row.slice(0,i)),d=JSON.parse(row.slice(i+2).replace(/\|$/,''));
    if(h.type==='DOCHEAD')inside=d.docType==='PCB';
    if(inside&&['VIA','POURED','POUR','TEARDROP','ARC','LINE'].includes(h.type))continue;
    if(inside&&h.type==='COMPONENT'){
      d.x=4400+num++*240;d.y=15;
      result.push(JSON.stringify(h)+'||'+JSON.stringify(d)+'|');
    }else result.push(row);
  }
  assert.equal(num,36);
  return result.join('\n');
}
async function run(){
  assert(input&&tool,'需提供测试用 STM32 .eprj3 和编辑器程序路径');
  const {name,version}=require('../extension.json');
  const pack=await JSZip.loadAsync(fs.readFileSync(path.join(root,'dist',name+'_v'+version+'.eext')));
  const entry=await pack.file('dist/index.js').async('string');
  const program=fs.readFileSync(path.join(__dirname,'adapter.js'),'utf8').replace('__HOST__',()=>entry);
  assert(['OFFLINE','HALF_OFFLINE'].includes(cli('mode','query').mode));
  const stages=[];
  for(const blank of [false,true]){
    const stage=fs.mkdtempSync(path.join(root,'build','eda-'));
    const project=path.join(stage,'stm32'),target=path.join(project,path.basename(input));
    fs.cpSync(path.dirname(path.resolve(input)),project,{recursive:true});
    const pcb=path.join(project,'pcb','PCB1_1.epcb2');
    if(blank)fs.writeFileSync(pcb,exercise(fs.readFileSync(pcb,'utf8')));
    const existing=cli('session','list'),sid=cli('open','--path',target,'--headless','true').sessionId;
    const ours=()=>cli('session','list').some(t=>t.sessionId===sid&&t.headless&&t.origin==='cli'&&t.path&&path.resolve(t.path)===target);
    assert(!existing.some(t=>t.sessionId===sid)&&ours(),'无法隔离测试会话');
    try{
      const file=path.join(stage,'check.js');
      fs.writeFileSync(file,[
        'let pages;for(let i=0;i<90&&!pages?.length;i++){await new Promise(r=>setTimeout(r,180));pages=await eda.dmt_Pcb.getAllPcbsInfo();}',
        'if(pages?.length!==1||pages[0].name!=="PCB1_1")throw Error("错误的测试板");',
        'const tab=await eda.dmt_EditorControl.openDocument(pages[0].uuid);',
        'if(!await eda.dmt_EditorControl.waitForDocumentReady(tab))throw Error("PCB 未就绪");',
        program
      ].join('\n'));
      const run=cli('invoke','--session',sid,'--code-file',file,'--timeout','60000');
      assert.deepEqual(run.errors,[]);
      assert.equal(run.located,'C5.2');
      assert.equal(run.selected.length,1);
      const state=run.states.find(t=>t.count);
      assert.equal(state.count,36);assert.equal(state.pads,177);assert.equal(state.tracks,blank?0:752);
      console.log(blank?'未布线副本只读点选':'已布线副本点选元件及走线',state.count,state.pads,state.tracks,run.ms+' ms');
      stages.push(run);
    }finally{
      if(ours())cli('session','close','--session',sid,'--destroy');
      const live=new Set(cli('session','list').filter(t=>t.status==='alive').map(t=>t.sessionId));
      assert(!live.has(sid),'测试会话仍未退出');
      if(existing.some(t=>t.status==='alive'&&!live.has(t.sessionId)))console.warn('有其他会话在测试时退出。本脚本只关闭自身新建且路径匹配的会话。');
    }
  }
  fs.writeFileSync(path.join(root,'build','native.json'),JSON.stringify(stages,null,2));
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
