import type { BoardPlan } from './board-plan';
import type { Component } from './circuit';
import { csvCell } from './board-cost';
import { tabularRows } from './pricing';

// Per-board population only. Never treat an order quantity, a price row or
// the output of an LLM as authority to omit or delete a component.
export interface BomLine {
  line:number; refs:string[]; model:string; code:string;
  state:'装'|'不装'|'不明'; issues:string[];
}
type Level='差异'|'待核'|'一致'|'单列';
interface Check {
  ref:string; level:Level; title:string; detail:string; expected:string; actual:string;
  component?:Component; feature?:string; lines:BomLine[];
}
export interface BomReport {
  checks:Check[]; positions:number; retained:number; omitted:string[];
  matched:number; differences:number; uncertain:number; separate:number; swaps:string[];
}
const norm=(s:string)=>s.normalize('NFKC').trim().toUpperCase();
const head=(s:string)=>norm(s).replace(/[\s_.]/g,'');
const fields={
  refs:['Designator','Designators','Reference','Reference Designator','Refs','位号','元件位号','器件位号','元件标号'],
  count:['Quantity','QTY','数量','用量','单板用量','单板数量','每板用量'],
  model:['Manufacturer Part','Manufacturer Part Number','MPN','制造商型号','制造商料号','厂家型号','型号'],
  code:['Supplier Part','LCSC','LCSC Part','LCSC Part #','LCSC Part Number','立创编号','立创料号','立创商城编号','商品编号','供应商编号','立创商品编号','立创商城商品编号'],
  supplier:['Supplier','供应商'],
  install:['Mount','Populate','Fitted','Assembly','是否装配','装配','是否贴装','是否焊接','装配状态','贴装'],
  dnp:['DNP','DNI','Do Not Populate','不装','不贴装','不装配','是否不装配']
};
type Field=keyof typeof fields;
function columns(row:string[]){
  const labels=row.map(head),out={} as Record<Field,number>;
  for(const k of Object.keys(fields) as Field[]){
    const keys=fields[k].map(head);
    const indices=labels.map((s,i)=>keys.includes(s)?i:-1).filter(i=>i>=0);
    if(indices.length>1)throw Error('表头有重复字段「'+row[indices[0]]+'」，请只保留一列。');
    out[k]=indices[0]??-1;
  }
  return out;
}
function population(raw:string,dnp:boolean):BomLine['state']{
  const v=norm(raw);
  if(['DNP','DNI','DNL','NF','NOT FITTED','不贴装','不装','不焊','不装配'].includes(v))return '不装';
  if(['装','贴装','焊接','装配','安装','FIT','FITTED','POPULATE'].includes(v))return '装';
  if(['1','YES','Y','TRUE','是','√'].includes(v))return dnp?'不装':'装';
  if(['0','NO','N','FALSE','否','×'].includes(v))return dnp?'装':'不装';
  return '不明';
}
export function parseBomRows(rows:string[][]):BomLine[]{
  if(rows.length>20000)throw Error('单板 BOM 最多读取 20000 行，请拆分工程。');
  const header=rows.findIndex(r=>r.some(x=>fields.refs.map(head).includes(head(x))));
  if(header<0||header>10)throw Error('找不到位号列。请选择单板装配 BOM，表头应包含「位号」或 Designator。');
  const cols=columns(rows[header]);
  if(cols.dnp>=0&&cols.install>=0)throw Error('装配与 DNP 两列同时存在，请核对含义后保留一列。');
  const data:BomLine[]=[];
  let positions=0;
  for(let i=header+1;i<rows.length;i++){
    const row=rows[i];
    if(!row.some(x=>x?.trim()))continue;
    const at=(k:Field)=>(row[cols[k]]||'').trim();
    const line=i+1;
    if(row.some((s,n)=>s?.trim()&&!rows[header][n]?.trim()))throw Error('第 '+line+' 行有无表头的内容。多个位号应放在同一格内。');
    if(!at('refs'))throw Error('第 '+line+' 行没有位号，请移除合计行或补齐位号。');
    const refs=at('refs').normalize('NFKC').split(/[,、;\s]+/).filter(Boolean);
    if(!refs.length||refs.some(s=>s.length>80||!/^[\p{L}\d_][\p{L}\d_.+#-]*$/u.test(s)||/\d-(?:[a-z]+)?\d/i.test(s))){
      throw Error('第 '+line+' 行位号格式不明确。请逐个列出位号，如 R1、R2、R3，不用范围。');
    }
    positions+=refs.length;
    if(positions>20000)throw Error('请使用不超过 20000 个位置的单板 BOM。');
    const issues:string[]=[];
    const state=cols.dnp>=0?population(at('dnp'),true):cols.install>=0?population(at('install'),false):'装';
    if(state==='不明')issues.push('装配标记为空或含义不明');
    const count=norm(at('count'));
    if(!count)issues.push('未提供单板数量');
    else if(!/^\d+(?:\.0+)?$/.test(count)||Number(count)!==refs.length&&!(state==='不装'&&Number(count)===0)){
      throw Error('第 '+line+' 行数量「'+count.slice(0,32)+'」与 '+refs.length+' 个位号不符。请用单板数量，检查漏写、分列或重复。');
    }
    const code=norm(at('code')),model=at('model');
    const supplier=norm(at('supplier'));
    if(code&&supplier&&!/^(LCSC(?:\.COM)?|立创(?:商城)?)$/.test(supplier))issues.push('供应商不是立创商城，需核对编号来源');
    if(code.length>128||model.length>256)throw Error('第 '+line+' 行编号或型号过长，请核对表头。');
    data.push({line,refs,code,model,state,issues});
  }
  if(!data.length)throw Error('BOM 没有明细。请检查文件及表头。');
  return data;
}
export function parseBom(text:string){
  if(text.length>2*1024*1024||text.includes('\0')||text.includes('\uFFFD'))throw Error('请用 2 MB 内的 UTF-8 CSV 或制表符文本。');
  const content=text.replace(/^\uFEFF/,'');
  if((content.match(/[,\t;\r\n]/g)?.length??0)>220000)throw Error('表格过大，请只保留单板明细。');
  const label=fields.refs.map(head);
  const line=content.split(/\r\n?|\n/,11).find(l=>l.split(/[,\t;]/).some(v=>label.includes(head(v.replace(/^"|"$/g,'')))));
  const delimiter=line?.includes('\t')?'\t':line?.includes(';')?';':',';
  return parseBomRows(tabularRows(content,delimiter,true));
}
export function checkBom(plan:BoardPlan,data:BomLine[]):BomReport {
  const known=new Map<string,{ref:string;component?:Component;skip?:string;duplicate?:boolean}>();
  function add(item:{ref:string;component?:Component;skip?:string}){
    const key=norm(item.ref);
    const old=known.get(key);
    if(old)old.duplicate=true;
    else known.set(key,item);
  }
  plan.parts.forEach(component=>add({ref:component.ref,component}));
  plan.excluded.forEach(p=>add({ref:p.ref,skip:p.reason}));
  const omit=new Set(plan.selected().flatMap(f=>f.members));
  const omitted=plan.parts.filter(c=>omit.has(c.id)).map(c=>c.ref);
  const groups=new Map(plan.features.flatMap(f=>f.members.map(id=>[id,f.refs+' · '+f.plan.feature] as const)));
  const source=new Map<string,BomLine[]>();
  for(const row of data)for(const ref of row.refs){
    const key=norm(ref);
    if(!source.has(key))source.set(key,[]);
    source.get(key)!.push(row);
  }
  const checks:Check[]=[];
  for(const key of new Set([...known.keys(),...source.keys()])){
    const entry=known.get(key),component=entry?.component,lines=source.get(key)??[],row=lines[0];
    const ref=entry?.ref??key,skip=entry?.skip;
    const expected=entry?.duplicate?'待核':!entry?'图外':skip||(component&&omit.has(component.id)?'省装':'保留');
    const actual=lines.length>1?'重复列出':!row?'未列出':row.state;
    const result=(level:Level,title:string,detail:string)=>checks.push({ref,level,title,detail,expected,actual,lines,component,
      feature:component&&!entry?.duplicate?groups.get(component.id):undefined});
    if(entry?.duplicate||!key||key.includes('?'))result('待核','图纸位号不明确','请核对图页、重复位号或多单元器件。');
    else if(lines.length>1)result('差异','位号重复','同一位置出现 '+lines.length+' 次，请检查合并行和装配标记。');
    else if(!entry)result('差异','图纸未找到','请核对板号、版本和位号。');
    else if(row?.state==='不明')result('待核','装配标记不明','不能把空白标记当作已装或不装。');
    else if(skip&&skip!=='标记不装')result(row?.state==='装'?'待核':'单列',skip,'此位置不在采购范围内，不自动认定应装或可省。');
    else if(expected!=='保留'){
      if(row?.state==='装')result('差异',skip?'图纸标为不装，清单仍要装':'计划不装，清单仍要装',skip?'图纸已标记不装配。':'核对是否仍要取消这项功能，或改回保留。');
      else if(row?.issues.length)result('待核','明细待核',row.issues.join('、'));
      else result('一致',skip?'按图不装':'按方案省装',actual==='未列出'?'未在装配清单中列出。':'BOM 已明确标记不装。');
    }else if(!row||row.state==='不装')result('差异',row?'计划保留，清单标为不装':'计划保留，清单里缺这个位号',row?'BOM 标为不装，方案仍保留。':'清单缺少该位号。请核对是否漏项或另行手焊。');
    else {
      const code=norm(component?.partNumber??''),model=norm(component?.model??'');
      const valid=(s:string)=>/^C[1-9]\d*$/.test(s);
      const mismatch=[valid(code)&&valid(row.code)&&row.code!==code?'立创编号':'',model&&row.model&&model!==norm(row.model)?'型号':''].filter(Boolean);
      if(mismatch.length)result('差异',mismatch.join('和')+'不符','逐项核对替代料、封装和规格，不能只看数量。');
      else if(row.issues.length)result('待核','明细待核',row.issues.join('、'));
      else if(!valid(code)||!valid(row.code))result('待核','料号待核','图纸或 BOM 缺少可比的立创编号，无法完整核对物料。');
      else if(!model||!row.model)result('待核','型号待核','编号相同，仍有一侧缺少型号。');
      else result('一致','保留位相符','位号、编号和型号一致。');
    }
  }
  const order:Record<Level,number>={'差异':0,'待核':1,'一致':2,'单列':3};
  checks.sort((a,b)=>order[a.level]-order[b.level]);
  const n=(level:Level)=>checks.filter(c=>c.level===level).length;
  return {checks,swaps:equalCountConflicts(checks),positions:plan.parts.length,retained:plan.parts.length-omitted.length,omitted,
    matched:n('一致'),differences:n('差异'),uncertain:n('待核'),separate:n('单列')};
}
// Only pair a unique extra and missing placement for a fully identified SKU.
// Do not guess a substitution across multiple mixed or ambiguous lines.
function equalCountConflicts(checks:Check[]){
  const groups=new Map<string,Check[]>(),unsafe=new Set<string>();
  for(const c of checks){
    const code=norm(c.component?.partNumber||'');
    const row=c.lines[0];
    if(!code||!c.component?.model||!['保留','省装'].includes(c.expected)||c.level==='待核'||
       c.lines.length>1||row&&(row.issues.length||row.code!==code||norm(c.component.model)!==norm(row.model))){
      unsafe.add(code);
      for(const l of c.lines)unsafe.add(l.code);
      continue;
    }
    if(!groups.has(code))groups.set(code,[]);
    groups.get(code)!.push(c);
  }
  const messages:string[]=[];
  for(const [code,group] of groups){
    if(unsafe.has(code)||!/^C[1-9]\d*$/.test(code)||new Set(group.map(c=>norm(c.component!.model))).size!==1)continue;
    const needed=group.filter(c=>c.expected==='保留');
    const listed=group.filter(c=>c.actual==='装');
    const missing=needed.filter(c=>c.actual!=='装');
    const extra=listed.filter(c=>c.expected==='省装');
    if(needed.length===listed.length&&missing.length===1&&extra.length===1){
      const e=extra[0];
      messages.push(code+' 用量都是 '+needed.length+' 个。清单第 '+e.lines[0].line+' 行列了 '+e.ref+'，方案要保留的是 '+missing[0].ref+'。');
    }
  }
  return messages;
}
export function bomCsv(report:BomReport){
  return '\uFEFF'+[
    ['位号','当前方案','单板 BOM','核对状态','结论','原因','图纸编号','图纸型号','BOM 编号','BOM 型号','表中行号','功能'],
    ...report.checks.map(c=>[c.ref,c.expected,c.actual,c.level,c.title,c.detail,c.component?.partNumber,c.component?.model,
      c.lines.map(r=>r.code).join('、'),c.lines.map(r=>r.model).join('、'),c.lines.map(r=>r.line).join('、'),c.feature])
  ].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
