'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const JSZip=require('jszip'),{version,dir,hash}=require('./pair-fixtures.cjs');
const pcb=require('../pcb/extension.json').version;
const addText='见微 '+version+' 与 PCB 点读 '+pcb+' · 本地候选\r\n'+
  '1. 完整解压。在 Edge 或 Chrome 打开 jianwei-review-lab.html，选「仅离线点读」。无需 API 密钥。\r\n'+
  '2. R13 → 图板复核 → 点橙色焊盘看 LED2 → 返回 → 换到 2 脚 → 选 PC13 → 只改这只脚。\r\n'+
  '3. 看原判断为什么撤回。展开「导出离线复核报告」，确认分享内容后保存。模拟同名工程换板，再恢复原图。\r\n'+
  '4. jianwei-review.html 是本次改动的交接样例。jianwei-90s.mp4 为断网浏览器自动操作录屏，使用真实图板快照，模拟异板冲突，无配音。\r\n'+
  '5. 安装到嘉立创 EDA 专业版时，在高级 → 扩展管理器 → 已安装 → 导入，分别选择 plugins 中两个 eext。各自启用。原理图选高级 → 见微 · 原理图点读 → 开启点读。PCB 选高级 → 见微 · PCB 点读 → 开启 PCB 点读。\r\n'+
  '6. 同一板组的原理图和 PCB 都就绪后，选元件与脚号，到 PCB 定位。PCB 中点具体焊盘返回原理图。两分钟后重读。过期或不唯一时请先核对板组、封装与接线。改阻值、不装和换网均为单变量预演。请在副本熟悉操作。\r\n'+
  '7. 波形、装配、未收录的手册参数、铺铜和多层连通仍需独立核对。实机副本已验证定位。尚未在全局安装后对完整菜单、真人或实物验收。未正式发布。\r\n'+
  '8. trials 中有供未来使用的任务卡和未填结果表。图纸版权与来源见各页及 licenses。工程首测只评价指定端点、改动和冲突。结果文件在 evidence 内。\r\n';
async function pack(){
  const zip=new JSZip(),rows=[],opts={date:new Date('2026-12-16T00:00:00Z'),createFolders:false};
  const add=(entry,data)=>{zip.file(entry,data,opts);rows.push(hash(data)+'  '+entry);};
  const file=(entry,f)=>add(entry,fs.readFileSync(f));
  add('先读我.txt','\uFEFF'+addText);
  for(const f of ['build/dist/schematic-reader_v'+version+'.eext','pcb/dist/jianwei-pcb_v'+pcb+'.eext'])file('plugins/'+path.basename(f),f);
  for(const f of ['jianwei-review-lab.html','jianwei-review.html','jianwei-90s.mp4','jianwei-90s.srt'])file(f,dir+'/'+f);
  for(const sub of ['trials','evidence'])for(const f of fs.readdirSync(dir+'/'+sub).sort())file(sub+'/'+f,dir+'/'+sub+'/'+f);
  for(const f of ['first.json','frozen.json'])file('evidence/'+f,'competition/pair-v2.11.0/'+f);
  for(const [entry,source] of [['reader-MIT.txt','LICENSE'],['STM32-MIT.txt','upstream/LICENSE'],['third-party.txt','THIRD-PARTY-NOTICES.txt'],
    ['paired.md','examples/paired/README.md'],['UNO.md','examples/uno-rev3/README.md']])file('licenses/'+entry,source);
  for(const [entry,source] of [['Arduino','examples/uno-rev3/A000066-cad-files.zip'],['SparkFun','examples/paired/buzzer.zip']]){
    const sourceZip=await JSZip.loadAsync(fs.readFileSync(source));
    const item=Object.values(sourceZip.files).find(f=>/license\.(txt|md)$/i.test(f.name));
    assert(item);add('licenses/'+entry+'-'+path.basename(item.name),await item.async('nodebuffer'));
  }
  const note=(src)=>fs.readFileSync(src,'utf8').replace(/\[([^\]]+)\]\(([^)]+)\)/g,(all,label,url)=>{
    if(/^https:/.test(url))return all;
    const name=path.basename(url);
    for(const sub of ['','plugins/','trials/','evidence/','licenses/']){
      if(zip.file(sub+name))return '['+label+']('+sub+name+')';
    }
    if(['trial.md','demo.md'].includes(name))return '['+label+']('+name+')';
    return label+'（见源码仓库）';
  });
  for(const name of ['trial.md','demo.md'])add(name,note('competition/pair-v2.11.0/'+name));
  add('复核测试报告.md',note('competition/v2.11.0.md'));
  zip.file('SHA256SUMS.txt',rows.join('\n')+'\n',opts);
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  const name=dir+'/jianwei-review-kit.zip';
  await require('./release-safety.cjs').createScanner().inspect(name,bytes);
  const check=await JSZip.loadAsync(bytes,{checkCRC32:true});
  for(const row of rows)assert.equal(hash(await check.file(row.slice(66)).async('nodebuffer')),row.slice(0,64));
  fs.writeFileSync(name,bytes);console.log(name,rows.length,bytes.length,hash(bytes));
}
pack().catch(e=>{console.error(e.message);process.exitCode=1;});
