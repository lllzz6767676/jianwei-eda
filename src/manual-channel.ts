import type {Component} from './circuit';
import type {Wiring,Terminal} from './rewire-graph';
import {agrees,type Binding} from './active-manual';

// A user transcribes a single channel, for the current component only.
// Never evaluate text as code, fetch arbitrary URLs, persist or upload it.
export type Channel={binding:Binding;v:number;cmMin:number;cmMax:number;gain:number;low:number;high:number};
export function manualTemplate(p:Component){
  return JSON.stringify({model:p.partLabel||p.model||p.value,package:p.footprint,
    document:'',page:null,plus:'',minus:'',output:'',supply:'',ground:'',
    supplyV:null,cmMinV:null,cmMaxV:null,gain:null,lowV:null,highV:null},null,2);
}
export function userChannel(g:Wiring,p:Component,pin:string,text:string):Channel{
  const bad=(msg:string):never=>{throw Error(msg);};
  if(text.length>2000||!p.footprint||p.symbolConflict)bad('资料过长、封装缺失或标注冲突。');
  let x;
  try{x=JSON.parse(text);}catch{return bad('手册条目需要符合 JSON 格式。');}
  if(!x||!x.model||x.model!==(p.partLabel||p.model||p.value)||x.package!==p.footprint||
    typeof x.document!=='string'||!x.document.trim()||x.document.length>100||
    !Number.isInteger(x.page)||x.page<1||x.page>10000)bad('型号或封装不匹配，或缺少手册文号和页码。');
  const {supplyV:v,cmMinV:cmMin,cmMaxV:cmMax,gain,lowV:low,highV:high}=x;
  if(![v,cmMin,cmMax,gain,low,high].every(Number.isFinite)||
    !(v>0&&v<=100&&cmMin<cmMax&&cmMin>=-1&&cmMax<=v+1&&gain>=1&&gain<=1e9&&low>=0&&low<high&&high<=v))
    bad('请填写同一供电与负载条件下的电压范围和开环增益，增益使用 V/V。');
  const roles=new Map([['P1',x.plus],['M1',x.minus],['O1',x.output],['V+',x.supply],['V-',x.ground]]);
  if(new Set(roles.values()).size!==5)bad('五个物理脚号须互不相同。');
  const term=new Map<string,Terminal>();
  let role='';
  for(const [key,num] of roles){
    const hits=g.parts.get(p.id)?.filter(t=>t.pin.pin===String(num))||[];
    if(!num||hits.length!==1||g.cautions(hits[0].net.id).ambiguous||!agrees(key,hits[0]))
      bad('脚号 '+num+' 与图中端点或脚名不能唯一对应。');
    term.set(key,hits[0]);
    if(String(num)===pin)role=key;
  }
  if(!/^[PMO]/.test(role))bad('请选择所填通道的输入或输出脚。');
  const binding:Binding={part:p,term,role,mark:x.model,card:{kind:'amp',name:x.model,match:/^$/,package:/^$/,roles:'',
    source:'用户录入 · '+x.document+' · p.'+x.page,url:'',
    rule:'仅按录入值计算，未核验手册原文。供电 '+v+' V，共模 '+cmMin+'～'+cmMax+' V，限幅 '+low+'～'+high+' V。'}};
  return {binding,v,cmMin,cmMax,gain,low,high};
}
