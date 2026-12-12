import type { BoardPlan } from './board-plan';
import { csvCell, money, validBatch } from './board-cost';

export type Stage='before'|'after';
export interface Payment {
  lot:string; count:string; board:string; parts:string; assembly:string; other:string;
  receipt?:string;
}
export interface Measurement {
  refs:string; item:string; unit:string; min:string; max:string; before:string; after:string;
}
export interface TestData {
  before:Payment; after:Payment; conditions:string; measures:Measurement[];
  sameScope:boolean; sameTest:boolean; log?:string;
}
export interface BenchPlan { batch:number; items:{refs:string;feature:string;loss:string;check:string}[] }
export function planForBench(plan:BoardPlan,batch:number):BenchPlan{
  return {batch,items:plan.selected().map(f=>({
    refs:f.refs,feature:f.plan.feature,loss:f.plan.loss,check:f.plan.keepPort?
      f.plan.keepPort+' 的供电、I²C 读写和线束连接':f.plan.role==='bus-pullup'?'总线高低电平、上升时间和连续通信':
      f.plan.role==='reset-button'?'上电和调试复位':'主功能、调试和验收流程，核对指示灯变化'
  }))};
}
const costs=['board','parts','assembly','other'] as const;
function cents(s:string){
  if(!/^\d{1,9}(?:\.\d{1,2})?$/.test(s.trim()))return;
  const [whole,fraction='']=s.trim().split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}
function amount(row:Payment){
  let sum=0;
  for(const k of costs){
    const value=cents(row[k]);
    if(value===undefined)return;
    sum+=value;
  }
  return sum;
}
function reading(s:string){
  const value=Number(s);
  if(/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s.trim())&&Number.isFinite(value))return value;
}
export function checkMeasurement(m:Measurement){
  const [min,max,a,b]=[m.min,m.max,m.before,m.after].map(reading);
  if(!m.item.trim()||!m.unit.trim()||min===undefined||max===undefined||a===undefined||b===undefined||min>max)return '待补测';
  if(a<min||a>max)return '原板超限';
  return b<min||b>max?'裁剪板超限':'范围内';
}
export function benchReport(plan:BenchPlan,data:TestData){
  const {before:a,after:b}=data;
  const before=amount(a),after=amount(b);
  const checks=data.measures.map(checkMeasurement);
  const issues:string[]=[];
  const equalBatch=validBatch(plan.batch)&&[a,b].every(p=>/^[1-9]\d*$/.test(p.count.trim())&&Number(p.count)===plan.batch);
  if(!plan.items.length)issues.push('先在功能清单中确认本次拟省的位号。');
  if(!equalBatch)issues.push('原板和裁剪板的交付数量必须都等于当前方案板数。');
  const lots=a.lot.trim()&&b.lot.trim()&&a.lot.trim().toUpperCase()!==b.lot.trim().toUpperCase();
  if(!lots)issues.push('填写两个不同的批次或样板编号。');
  if(before===undefined||after===undefined)issues.push('按实付填写全部费用，确实没有的项目填 0。');
  if(!data.sameScope)issues.push('确认币种、费用范围、税运和余料口径一致。');
  const proofs=[a.receipt,b.receipt,data.log];
  const different=proofs.every(h=>h&&/^[0-9a-f]{64}$/.test(h))&&new Set(proofs).size===3;
  if(!different)issues.push('需分别留存两批付款凭证和测试记录，不能重复使用同一份文件。');
  if(!data.conditions.trim()||!data.sameTest)issues.push('写明并确认两次测试的供电、固件、负载和方法一致。');
  const selected=new Set(plan.items.map(p=>p.refs));
  const tested=new Set(data.measures.map(m=>m.refs));
  const missing=plan.items.filter(p=>!tested.has(p.refs));
  if(missing.length)issues.push('缺少对应测试记录的位号为 '+missing.map(p=>p.refs).join('、')+'。');
  if(data.measures.some(m=>!selected.has(m.refs)))issues.push('测试记录与当前裁剪位号不一致。');
  const failed=checks.some(c=>c.endsWith('超限'));
  if(!checks.length||checks.includes('待补测'))issues.push('补齐测试项目、单位、合格范围和两组实测值。');
  if(failed)issues.push('实测超限，请先排查，不建议按此方案投产。');
  const ready=issues.length===0;
  const delta=ready&&before!==undefined&&after!==undefined?before-after:undefined;
  const status=failed?'实测超限':delta===undefined?'待补证':delta>0?'登记费用下降':delta<0?'登记费用上升':'登记费用不变';
  return {status,issues,before,after,checks,delta,
    perBoard:delta===undefined?undefined:delta/100/plan.batch};
}

export const paymentKeys=['lot','count','board','parts','assembly','other'] as const;
export const paymentLabels=['批次或样板编号','实际交付板数','PCB（元）','元件（元）','贴装（元）','其他含税运（元）'];
export const measureKeys=['item','unit','min','max','before','after'] as const;
export const measureLabels=['保留功能或指标','单位','下限','上限','原板实测','裁剪板实测'];
export function benchCsv(label:string,plan:BenchPlan,data:TestData,witness:string){
  const r=benchReport(plan,data);
  const total=(v?:number)=>v===undefined?'未填全':money(v);
  const yes=(v:boolean)=>v?'已确认':'待确认';
  return '\ufeff'+[
    ['见微 · 实板验收',label,'每批板数',plan.batch,'方案 SHA-256',witness],
    ['状态',r.status,'原板减裁剪板',r.delta===undefined?'待核':total(r.delta),'每板差额（元）',r.perBoard?.toFixed(4)??'待补证'],
    ['说明','基于人工录入。文件摘要只能比对文件，无法证明内容真实、测试完整或费用变化的原因。'],
    ...r.issues.map(x=>['待处理',x]),
    ['位号','功能','裁剪影响','应复测'],
    ...plan.items.map(p=>[p.refs,p.feature,p.loss,p.check]),
    ['版本',...paymentLabels,'合计','付款凭证 SHA-256'],
    ...([data.before,data.after]).map((row,i)=>[i?'裁剪板':'原板',...paymentKeys.map(k=>row[k]),total(i?r.after:r.before),row.receipt]),
    ['费用口径一致',yes(data.sameScope),'测试条件一致',yes(data.sameTest)],
    ['测试条件',data.conditions,'测试记录 SHA-256',data.log],
    ['对应裁剪位号',...measureLabels,'结论'],
    ...data.measures.map((m,i)=>[m.refs,...measureKeys.map(k=>m[k]),r.checks[i]])
  ].map(line=>line.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
