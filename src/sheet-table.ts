// Coordinates are in unrotated PDF user space. Only accept literal cells,
// with a fresh, ordered header on the same page. Never fill a missing limit.
export type Word={s:string;x:number;y:number;w:number;h:number};
export type Limits=Partial<Record<'min'|'typ'|'max',number>>;
export type Row=Limits & {page:number;section:string;context:string;label:string;unit:string;raw:string;shared:boolean};
export type Sheet={pages:number;hash:string;hits:string[];tables:Row[];pins:string[];missing:number;skipped:number};
const mid=(w:Word)=>w.x+w.w/2;
function join(items:Word[]){
  return items.map((w,i)=>((i&&w.x-items[i-1].x-items[i-1].w>1.1)?' ':'')+w.s).join('').replace(/\s+/g,' ').trim();
}
function layout(items:Word[]){
  const rows:Word[][]=[];
  for(const w of items.filter(w=>w.s&&w.h>1).sort((a,b)=>b.y-a.y||a.x-b.x)){
    const last=rows.at(-1);
    if(!last||last[0].y-w.y>Math.min(3.5,Math.max(w.h,last[0].h)*.38))rows.push([w]);
    else last.push(w);
  }
  return rows.map(row=>row.sort((a,b)=>a.x-b.x));
}
const unit=/^(?:[pnuµμmkMG]?(?:V|A|F|Ω|Ω|W|s|Hz|H|S|C|Ohm|ohm)|°C|℃|dB|%|[Dd]eg(?:rees?)?|DEGREES?|°|ppm)(?:\/(?:°C|[µμumn]?s|V|A|W|[mkM]?Hz))?$/;
const names:Record<string,keyof Limits>={min:'min',minimum:'min',最小:'min',最小值:'min',typ:'typ',typical:'typ',典型:'typ',典型值:'typ',max:'max',maximum:'max',最大:'max',最大值:'max'};
const header=(w:Word)=>w.s.toLowerCase().replace(/\.$/,'');
function columns(row:Word[]){
  const u=row.filter(w=>/^(?:units?|单位)$/.test(header(w)));
  const group=row.filter(w=>Object.hasOwn(names,header(w))).map(w=>({name:names[header(w)],x:mid(w)}));
  if(u.length!==1||group.length<2||group.length>3||group.map(x=>x.name).join(' ')!==
    ['min','typ','max'].filter(s=>group.some(x=>x.name===s)).join(' '))return;
  const ux=mid(u[0]),xs=[...group.map(x=>x.x),ux],gaps=xs.slice(1).map((x,i)=>x-xs[i]);
  if(Math.min(...gaps)<12)return;
  return {group,ux,left:xs[0]-gaps[0]*.5,right:ux-gaps.at(-1)!/2,radius:gaps.at(-1)!*.53};
}
const sectionPatterns:[RegExp,string][]=[
  [/absolute\s*maximum|limiting values|绝对最大|极限参数/i,'绝对最大额定值'],
  [/recommended\s*operating|工作条件|推荐工作/i,'推荐工作条件'],
  [/electrical\s*(characteristics|specifications)|static characteristics|电气特[征性]|电性能/i,'电气特性'],
  [/timing (?:requirements|characteristics)|switching characteristics|时序特性/i,'时序特性'],
  [/thermal (?:information|resistance)|esd ratings|package dimensions|封装尺寸/i,'其他额定或封装数据']
];
const literal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,2})?$/;
export function extractPage(items:Word[],page:number,pin:string){
  const rows=layout(items),tables:Row[]=[],pins:string[]=[];
  let section='未分类',context='',start=-1,cols:ReturnType<typeof columns>,pinTable=false,skipped=0;
  const lines=rows.map(join);
  for(const [i,row] of rows.entries()){
    const line=lines[i],which=line.length<140&&sectionPatterns.find(([re])=>re.test(line));
    if(which){section=which[1];start=i;cols=undefined;pinTable=false;}
    if(/pin\s*(?:functions|descriptions?|assignments?|number|names?)|引脚(?:说明|描述|功能)/i.test(line)&&line.length<120)pinTable=true;
    if(pinTable&&pin&&row.some(w=>w.s.split(/[\s,、]+/).includes(pin))&&line.length>=4&&line.length<=280)
      pins.push('p.'+page+' · '+line);
    const next=columns(row);
    if(next){
      cols=next;pinTable=false;
      context=lines.slice(Math.max(start,i-6,0),i).join(' ').slice(-420);
      continue;
    }
    if(!cols)continue;
    if(row.some(w=>/^(units?|单位)$/.test(header(w)))){cols=undefined;continue;}
    const {group,ux,left,right,radius}=cols;
    const val=row.filter(w=>mid(w)>=left&&mid(w)<right&&!/^\(\d{1,2}\)$/.test(w.s));
    if(!val.length||!val.some(w=>/\d/.test(w.s)))continue;
    const cells:Limits={};
    let bad=false;
    const claimed=new Set<keyof Limits>();
    for(const w of val){
      const s=w.s.replace(/[−–]/g,'-');
      const near=group.map(g=>({...g,dx:Math.abs(mid(w)-g.x)})).sort((a,b)=>a.dx-b.dx);
      const best=near[0];
      if(best.dx+1.5>=near[1].dx||claimed.has(best.name)||w.x<left-3||w.x+w.w>right+3){bad=true;break;}
      claimed.add(best.name);
      if(/^[-—]+$/.test(s))continue;
      if(!literal.test(s)){bad=true;break;}
      cells[best.name]=Number(s);
    }
    const nums=[cells.min,cells.typ,cells.max].filter(x=>x!==undefined);
    if(bad||!nums.length||nums.some((x,k)=>!Number.isFinite(x)||k>0&&x<nums[k-1])){skipped++;continue;}
    const y=val[0].y,dy=val[0].h*1.1;
    const close=rows.slice(Math.max(0,i-2),i+3).filter(r=>Math.abs(r[0].y-y)<=dy);
    const unitCell=(r:Word[])=>r.find(w=>mid(w)>=right&&Math.abs(mid(w)-ux)<radius&&unit.test(w.s));
    const exact=unitCell(row),others=close.flatMap(r=>unitCell(r)??[]);
    const u=exact??(others.length===1?others[0]:undefined);
    if(!u||row.some(w=>mid(w)>=right&&Math.abs(mid(w)-ux)<radius&&w!==u)){skipped++;continue;}
    const nearby=close.filter(r=>r===row||!r.some(w=>mid(w)>left&&mid(w)<right&&/\d/.test(w.s)));
    const label=nearby.map(r=>join(r.filter(w=>mid(w)<left||mid(w)>ux+radius))).filter(Boolean).join(' · ');
    if(!label||label.length>260||!/[a-zA-Z\u4e00-\u9fff]/.test(label)){skipped++;continue;}
    const shared=!exact||nearby.length>1;
    tables.push({page,section,context,unit:u.s,label,...cells,shared,raw:nearby.map(join).join(' / ').slice(0,480)});
  }
  return {tables,pins,skipped,text:lines.join('\n')};
}
export function marks(text:string,candidates:string[]){
  const tokens=new Set(text.toUpperCase().match(/[A-Z0-9][A-Z0-9_/-]*/g));
  return [...new Set(candidates.map(x=>x.trim().toUpperCase()).filter(x=>/^(?=.*[A-Z])(?=.*\d)[A-Z\d][A-Z\d_/-]{3,55}$/.test(x)&&tokens.has(x)))];
}
export function eligibleFrequency(r:Row){
  if(!['电气特性','时序特性'].includes(r.section)||r.shared||!r.typ||r.typ<=0||
    !/(?:switching|oscillator|free.running|PWM)\s*(?:clock\s*)?frequency|开关频率|振荡频率/i.test(r.label))return;
  const scale=new Map([['MHz',1e6],['kHz',1e3],['Hz',1]]).get(r.unit);
  if(scale&&r.typ*scale<=1e8)return r.typ*scale;
}
// Single-unit comparison only, no inference about the operating safety of
// the board. A typical value, absolute maximum or partial row is not a range.
export function checkRange(r:Row,value:number){
  if(!['推荐工作条件','电气特性','时序特性'].includes(r.section)||r.shared||
     r.min===undefined||r.max===undefined||r.min>=r.max||!Number.isFinite(value))return;
  return value<r.min?'低于本行下限':value>r.max?'高于本行上限':'落在本行区间内';
}
