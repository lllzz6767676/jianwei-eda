import type { Component } from './circuit';
import { purchaseTotal, sameProduct, type CatalogItem } from './catalog';
import type { Quote } from './pricing';

export interface Order { count:number; cents:number; unit?:number }
export interface CostLine {
  code:string; model:string; refs:string[]; omitted:string[];
  before:number; after:number; minimum?:number; increment?:number;
  oldOrder?:Order; newOrder?:Order; saving?:number;
  reason?:string; source?:string; date?:string;
}
export interface CostComparison {
  boards:number; rows:CostLine[]; before:number; after:number; quoted:number;
  changed:number; unresolved:number; saving:number; positions:number; removed:number;
}
export function validBatch(boards:number) {
  return Number.isSafeInteger(boards) && boards>=1 && boards<=1000000;
}
export function money(cents:number) {return (cents<0?'-':'')+'¥'+(Math.abs(cents)/100).toFixed(2);}
const norm=(s:string)=>s.trim().normalize('NFKC').toUpperCase();
const positive=(n?:number):n is number=>n!==undefined && Number.isSafeInteger(n) && n>=1;
function amount(count:number,price?:number):Order|undefined {
  if(!count)return {count:0,cents:0};
  const total=purchaseTotal(count,price);
  if(!total)return;
  const cents=Number(total.replace('.',''));
  if(Number.isSafeInteger(cents))return {count,unit:price,cents};
}

/** One procurement line per verified part number. Re-price both quantities on the
 * same schedule. An order-specific quote can never be extrapolated as a tier. */
function price(row:CostLine,catalog?:CatalogItem,quote?:Quote) {
  const m=catalog?.minimum;
  if (quote && !sameProduct(row,quote)) {row.reason='报价型号不符';return;}
  if (!quote && !catalog) { row.reason='缺少报价'; return; }
  const tier=quote?.tiers.filter(t=>t.kind!=='order').sort((a,b)=>b.quantity-a.quantity)??[];
  const exact=quote?.tiers.filter(t=>t.kind==='order')??[];
  const first=tier.at(-1)?.quantity;
  const minimum=quote?.minimum ?? m?.quantity ?? first ?? 1;
  const increment=quote?.increment ?? m?.increment ?? 1;
  row.source=quote?.source ?? catalog?.url;
  row.date=quote?.quotedAt ?? catalog?.checkedAt;
  if (!positive(minimum)||!positive(increment)) {row.reason='起购规则不明确';return;}
  row.minimum=minimum;row.increment=increment;
  function order(demand:number) {
    if (!demand) return amount(0);
    const count=Math.ceil(Math.max(minimum,demand)/increment)*increment;
    if (!positive(count)) {row.reason='订购数量超出范围';return;}
    if (quote) {
      const value=exact.find(t=>t.quantity===count)??tier.find(t=>t.quantity<=count);
      if (!value) {row.reason='报价未覆盖 '+count+' 件';return;}
      return amount(count,value.unitPrice);
    }
    if(!m||!catalog || m.available===false) {row.reason='未确认可购';return;}
    if(catalog.stock!=null && count>catalog.stock){row.reason='库存不足 '+count+' 件';return;}
    if(catalog.breaks?.length){
      const bands=catalog.breaks.filter(t=>positive(t.from) && count>=t.from && (t.through===undefined || positive(t.through)&&count<=t.through));
      if (bands.length!==1) {row.reason='数量档缺失或重叠';return;}
      return amount(count,bands[0].price);
    }
    if(count!==m.quantity){row.reason='仅有起购档报价';return;}
    return amount(count,m.unitPrice);
  }
  row.oldOrder=order(row.before);
  row.newOrder=order(row.after);
  if (!row.oldOrder || !row.newOrder) row.reason ||= '价格待核对';
  else row.saving=row.oldOrder.cents-row.newOrder.cents;
}

export function comparePurchases(parts:Component[], omitted:Set<string>, boards:number,
    records:CatalogItem[]=[], quotes:Quote[]=[]):CostComparison {
  if(!validBatch(boards))throw Error('请输入 1 到 1000000 之间的整数板数。');
  const prices=new Map(quotes.map(q=>[q.code,q]));
  const catalog=new Map<string,CatalogItem>();
  for (const item of records) {
    if (!item?.code || !item.model || !Number.isFinite(Date.parse(item.checkedAt))) continue;
    const old=catalog.get(item.code);
    if(!old || Date.parse(old.checkedAt)<=Date.parse(item.checkedAt))catalog.set(item.code,item);
  }
  const groups=new Map<string,CostLine>();
  const refs=new Set<string>(), duplicates=new Set<string>();
  for(const c of parts) {
    if(c.excluded||c.bareTestPad)continue;
    const ref=norm(c.ref);
    if(!ref||refs.has(ref))duplicates.add(ref);
    refs.add(ref);
  }
  let positions=0,removed=0;
  for(const c of parts){
    if (c.excluded || c.bareTestPad) continue;
    const code=c.partNumber?norm(c.partNumber):'';
    const key=code?'code:'+code:'id:'+c.id;
    let row=groups.get(key);
    if(!row) {
      row={code,model:c.model||'',refs:[],omitted:[],before:0,after:0};
      groups.set(key,row);
    }
    if(duplicates.has(norm(c.ref)))row.reason='位号缺失或重复';
    else if(!code||!/^C[1-9]\d*$/.test(code)) row.reason='缺少立创编号';
    else if(!c.model) row.reason='缺少型号';
    else if(norm(row.model)!==norm(c.model))row.reason='同一编号对应多个型号';
    row.refs.push(c.ref);
    row.before+=boards;
    positions++;
    if (omitted.has(c.id)) {row.omitted.push(c.ref);removed++;}
    else row.after+=boards;
  }
  const result:CostComparison={boards,rows:[...groups.values()],before:0,after:0,quoted:0,changed:0,unresolved:0,saving:0,positions,removed};
  for(const row of result.rows){
    const changed=!!row.omitted.length;
    if(changed)result.changed++;
    if(!row.reason){
      const item=catalog.get(row.code),quote=prices.get(row.code);
      if(item&&!sameProduct(row,item)&&!quote) row.reason='商城型号不符';
      else price(row,item&&sameProduct(row,item)?item:undefined,quote);
    }
    if (row.reason || row.saving===undefined || !row.oldOrder || !row.newOrder) {
      if(changed)result.unresolved++;
      continue;
    }
    result.quoted++;
    result.before+=row.oldOrder.cents;
    result.after+=row.newOrder.cents;
    result.saving+=row.saving;
    if (![result.before,result.after,result.saving].every(Number.isSafeInteger)) throw Error('合计金额超出可核算范围。');
  }
  result.rows.sort((a,b)=>Number(!!b.omitted.length)-Number(!!a.omitted.length)||Number(!!b.reason)-Number(!!a.reason)||a.code.localeCompare(b.code));
  return result;
}

// Treat supplier text, designators and network names as untrusted spreadsheet cells.
export function csvCell(value:unknown):string {
  let text=value==null?'':String(value);
  if (typeof value==='string' && /^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/u.test(text)) text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
}
export function costCsv(result:CostComparison){
  const yuan=(n?:number)=>n===undefined?'':Number((n/100).toFixed(2));
  return '\ufeff'+[
    ['板数','立创编号','型号','原位号','拟省位号','原需求','方案需求','起购','购买倍数','原购买','方案购买','原单价','方案单价','原小计/元','方案小计/元','预计节省/元','核对','报价日期','来源'],
    ...result.rows.map(r=>[result.boards,r.code,r.model,r.refs.join(' '),r.omitted.join(' '),r.before,r.after,r.minimum,r.increment,
      r.oldOrder?.count,r.newOrder?.count,r.oldOrder?.unit,r.newOrder?.unit,yuan(r.oldOrder?.cents),yuan(r.newOrder?.cents),
      yuan(r.saving),r.reason||'按报价核算',r.date,r.source])
  ].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
