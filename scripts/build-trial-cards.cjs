'use strict';
// Prepared after the first evaluation. These pages are for future tests only.
const fs=require('node:fs'),{dir,paired}=require('./pair-fixtures.cjs');
const path=dir+'/trials';
fs.mkdirSync(path,{recursive:true});
const viewer=fs.readFileSync('dist/project-template.html','utf8');
for(const [key,k] of [['A','oled09'],['B','oled13']]){
  const {j,d,meta}=paired(k,Date.now());
  const data={title:'练习 '+key+' · 陌生原理图',notice:meta.author+' · '+meta.repo+' · https://github.com/'+meta.repo+'/tree/'+meta.commit+
    ' · 已将原 EAGLE 文件转换为接线与 PCB 对照。图纸采用 CC BY-SA 4.0 · https://creativecommons.org/licenses/by-sa/4.0/',
    schematics:[{id:k,name:meta.repo,...d,joint:j,pages:[{id:'Sheet 1',name:'Sheet 1',startObject:'component:J1'}]}]};
  fs.writeFileSync(path+'/'+key+'.html',viewer.replace('<!--PROJECT_JSON-->',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
  fs.copyFileSync('examples/paired/'+k+'.zip',path+'/'+key+'-EAGLE.zip');
}
const head='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>见微 · 读图任务卡</title><style>body{max-width:760px;font:16px/1.8 system-ui;color:#18384a;padding:3vw;margin:auto}h1{font-size:26px}b{color:#005e56}header{border-bottom:3px solid #0f706a}li{padding:.4em}article{border:1px solid #bcd3d5;border-radius:10px;margin:1em 0;padding:1em}div{height:2em;border-bottom:1px dashed #94a5ac}small{color:#526575}</style>';
function card(name,title,goal,tasks,retell){
  fs.writeFileSync(path+'/'+name+'.html',head+'<header><small>见微　/　独立读图　/　每轮 8 分钟</small><h1>'+title+'</h1></header>'+
    '<p>匿名编号 ______　轮次 ____　图纸 A / B　工具 □ 仅 EDA　□ EDA 加见微</p><article><b>任务</b><p>'+goal+'</p><ol>'+
    tasks.map(t=>'<li>'+t+'</li>').join('')+'</ol></article><p>第一次找到目标时说「找到了」，指出对应位置。遇到不确定的地方请写明还缺什么证据。只看工程副本，无需联网或改动原文件。</p>'+
    '<b>用自己的话交接</b><p>'+retell+'</p><div></div><div></div><div></div><p>最难判断的是 ____________________________</p><small>完成后交给主持人。换图时合上上一轮记录，不拍摄或上传任何工程。</small></html>');
}
card('beginner','初学者 · 一根时钟线经过了谁','从连接器 J1 的 4 脚开始。找到这条线上连接的一颗电阻。',
  ['指出电阻的位号、阻值、连接到时钟线的脚号和板上焊盘。','沿另一脚找到下一个器件。它什么时候能让这条线在没人拉低时保持高电平？','假设不装这颗电阻，什么会改变？还需要检查什么，才能说这块板能正常通信？'],
  '不照读屏幕，讲清楚这颗电阻怎样起作用。为什么仅看阻值还不够？');
card('engineer','工程师 · 时钟支路改版复核','接手一块显示板。有人说外部已有上拉，可以省掉板上接至 J1.4 的这颗电阻。请独立复核。',
  ['定位电阻的网络、脚号、封装面与焊盘，列出相连的接收端和另一端的供电条件。','只假设这颗电阻的 1 脚改接 SDA。列出失去的路径、新增负载、原来未改动的支路，核对现有 PCB。','给同事写一条带证据的处置意见，指出外部上拉、装配与测量条件。'],
  '列出最短证据路径和待实测项。哪些判断需要撤回？什么条件下才能考虑不装？');
fs.writeFileSync(path+'/results.csv','\uFEFF匿名编号,经验组,顺序组,轮次,图纸,工具,总时限秒,首次正确定位秒,总用时秒,独立完成0或1,误判次数,是否提示,换图复述0或1,未完成原因,匿名反馈\r\n');
fs.writeFileSync(path+'/feedback.txt','仅填匿名编号、使用版本、系统与公开样例代号。请勿附原图、截图、私有网名、路径、密钥、姓名或账号。\n编号 ____　版本 ____　系统 ____　样例 ____\n我原本想确认 ____\n我按顺序点击了 ____\n我以为会看到 ____　实际看到 ____\n我还不确定 ____　希望补充的证据 ____\n');
console.log(path);
