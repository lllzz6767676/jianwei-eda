import type {Port} from './functional-map';

// A datasheet requirement is not a bench instruction. Exempt only the lookup
// verb. Keep every following verb, e.g. “查手册后测电阻”, in the safety scan.
export function unsafeResistance(text:string){
 const scan=text.replace(/查(?=(?:(?!电阻|阻值|通断|连通性|连续性|欧姆|蜂鸣)[^。，；！？查测量]){0,18}(?:手册|数据表|规格书|技术资料|datasheet))/gi,'阅');
 const action=/(?:测|量|查|检测|读出)[^。，；]{0,20}(?:电阻|阻值|通断|连续性|连通性|欧姆|蜂鸣)|万用表.{0,12}(?:电阻|欧姆|蜂鸣|通断)|(?:电阻|通断|阻值|连续性|连通性)(?:档|挡|测量|测试|实测|检查)|欧姆(?:表|档|挡)/g;
 for(const m of scan.matchAll(action)){
  const before=scan.slice(0,m.index);
  if(!/(?:断电|断开电源|切断电源)/.test(before)||!before.includes('放电')||
   /(?:无需|不用|不必|不需|未|不|免|无须|跳过)(?:先|要|进行)?(?:断电|断开电源|切断电源|放电)|(?:带电|通电|上电|供电状态下)(?:直接|时|后|再|进行|用万用表)*测/.test(scan)||
   /(?:上电|通电|带电|接通电源|恢复供电)/.test(before.slice(before.lastIndexOf('放电'))))return true;
 }
 return false;
}
export const tagPattern=String.raw`[A-Za-z][A-Za-z0-9_$]*\d+\.[A-Za-z0-9_$]+(?:\*\d+)?`;
const tokenRE=new RegExp('(?:^|[^A-Za-z0-9_$])('+tagPattern+')','g');
const likeTag=new RegExp('^'+tagPattern+'$');
export const lostRE=new RegExp('(?:^|[^\\w$])N(\\d+)(?:[（(][^（）()]{1,50}[）)])?\\s*(?:上|将|会|仅)?\\s*(?:失去?|移除|少了|去掉)\\s*('+tagPattern+')','g');
export function vocabulary(ports:Port[],allRefs:Set<string>){
 const tags=new Map(ports.map(p=>[p.tag,p]));
 const aliases=new Map<string,Port|null>();
 for(const p of ports){
  // P0.5 can be a port label or an actual component endpoint. A board
  // designator always wins, and ambiguous bare aliases are never trusted.
  if(!likeTag.test(p.name)||allRefs.has(p.name.split('.')[0]))continue;
  aliases.set(p.name,aliases.has(p.name)?null:p);
 }
 function* tokens(text:string){
  let last:Port|undefined,end=0;
  for(const t of text.matchAll(tokenRE)){
   const key=t[1],start=t.index!+t[0].length-key.length,after=start+key.length;
   const inLabel=last&&/^\s*[（(]\s*$/.test(text.slice(end,start))&&/^\s*[）)]/.test(text.slice(after));
   if(inLabel&&last!.name===key&&aliases.has(key))continue;
   const port=inLabel&&aliases.has(key)?undefined:tags.get(key)??aliases.get(key);
   yield {key,port,start,after};
   end=after;last=port??undefined;
  }
 }
 return {tokens,tags};
}
type Pair={ref:string;ends:Port[]};
type Slice={own:Port[];kept:Port[];more:boolean};
const literal=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export function relationshipProblem(text:string,pairs:Pair[],rows:Slice[]){
 // Separate coordinated subjects (“A 接甲、B 接乙”) before matching
 // two nets belonging to one part. Each clause is checked independently.
 const clauses=text.split(/[，,。；;！？]/).flatMap(t=>t.split(/(?<=(?:接|连|在)\s*[A-Za-z0-9_$~.+-]{1,60})、(?=[A-Za-z][A-Za-z0-9_$]*\d+\s*(?:仍|仅)?(?:接|连))/));
 for(const clause of clauses){
  // Local net degree can prove a single terminal, never the exclusive
  // source of a function across the whole schematic.
  const c=clause.replace(/\s/g,'');
  if(/(?:[唯惟]一的?(?!.{0,6}(?:端点|引脚|焊盘)).{0,14}(?:电源|供电|驱动|充电|控制|稳压|偏置|上拉|下拉|来源|通路|路径|芯片|器件|方案)|(?:全图|整板|全板|全局|图中|板上)(?:仅有|只有|只此))/.test(c)&&
     !/(?:无法|不能|不代表|不证明|不表示|是否|未必|尚未).{0,16}(?:[唯惟]一|仅有|只有|只此)/.test(c))
   return '局部接线不足以证明整板功能唯一';
  // “查手册中引脚悬空时的行为” describes a conditional test case.
  // Remove only that hypothesis, never an assertion in the same sentence.
  const claim=clause.replace(/(?:手册|数据表|规格书)[^，。；悬]{0,28}?(?:引脚|脚|端)\s*悬空(?:或高阻)?(?:时|状态下|状态的)(?=.{0,12}(?:行为|规定|说明|定义|条件|要求|设置|设定|含义|特性|影响|模式))/g,'');
  if(/(?:均|都|将|已|必然|直接|处于|变为|变成|因此|导致|造成|会|脚|端|焊盘|引脚)\s*悬空/.test(claim)&&
    !/(?:是否|无法|不能|不应|不一定|可能|待确认|需确认|允许|核对|若|如果|假如)/.test(clause))return '未装器件没有可断言为悬空的引脚，剩余网络状态需核对';
  if(/(?:^|[，；])(?:无|没有|不存在)(?:其他|替代|任何)(?:替代)?(?:驱动|供电|充电|导通|回流|偏置|通路|路径)/.test(clause.trim()))return '局部接线不能排除其他路径';
  if(/(?:其他|其余|整板|系统|全部|所有)[^，。；]{0,12}(?:供电|电源|功能|驱动|工作)[^，。；]{0,6}(?:不受|不会受到)[^，。；]{0,12}影响/.test(clause)&&
   !/(?:无法|不能|不可|不代表|不证明|是否|不说明|不表示)/.test(clause))return '当前接线不足以排除其他功能受到影响';
  if(/(?:仅|只)(?:保留|余下|剩|有|剩下|留下)(?:原有?)?焊盘/.test(clause.replace(/\s/g,''))&&rows.some(r=>r.more&&containsNet(clause,r.own[0].signal)))return '已省略的同网端点仍在';
  // Parallel descriptions may pair two subjects with two slash-separated
  // net lists. Validate by position rather than binding the last subject twice.
  // Validate both subjects before excluding the complete matched phrase
  // from the single-subject scan. Keep checking any text on either side.
  let rest=clause;
  for(const group of clause.matchAll(/([A-Za-z][\w$]*\d+)\s*[、和与及]\s*([A-Za-z][\w$]*\d+)\s*(?:仍|仅|分别)?\s*(?:分别)?\s*(?:接|连|跨接?)\s*([\w$~.+-]+(?:\/[\w$~.+-]+)?)\s*(?:与|和)\s*([\w$~.+-]+)\s*[、/]\s*([\w$~.+-]+)(?:\s*(?:和|与)\s*([\w$~.+-]+))?/g)){
   const nets=group[3].split('/');
   const expected=group[6]?[[nets[0],group[4]],[group[5],group[6]]]:[[nets[0],group[4]],[nets[1]??nets[0],group[5]]];
   const matched=[group[1],group[2]].map(ref=>pairs.find(p=>p.ref===ref));
   if(!matched.some(Boolean))continue;
   if(group[1]===group[2]||(group[6]&&nets.length>1)||matched.some((pair,i)=>!pair||
     !pair.ends.some((p,j)=>p.signal===expected[i][0]&&pair.ends[1-j].signal===expected[i][1])))
    return '并列邻件两端与实际接线不符';
   rest=rest.replace(group[0],'，');
  }
  for(const {ref,ends} of pairs){
   const single=new RegExp('(?:^|[^A-Za-z0-9_$])'+literal(ref)+'\\s*(?:仍|仅|只)?(?:的?另一端|一端)?\\s*(?:连接到|接在|接到|连到|接|连|在)\\s*([A-Za-z0-9_$~.+-]+)').exec(rest);
   if(single&&!/^[、和与]/.test(single[0])&&rows.some(r=>r.own[0].signal===single[1])&&!ends.some(p=>p.signal===single[1]))return '邻件端点与实际接线不符';
   const pattern=new RegExp('(?:^|[^A-Za-z0-9_$])'+literal(ref)+'\\s*(?:仍|依旧|只|仅)?\\s*(?:跨接?在?|(?:两端)?(?:分别)?(?:连接|接|接在|连|位于))\\s*([^、，；。\\s]+?)\\s*(?:与|和|及|、|到)\\s*([A-Za-z0-9_$~.+-]+)');
   const m=pattern.exec(rest);
   if(m&&!/^[、和与]/.test(m[0])&&/^[A-Za-z0-9_$~.+-]+$/.test(m[1])&&!ends.some((p,i)=>p.signal===m[1]&&ends[1-i].signal===m[2]))return '邻件两端与实际接线不符';
   if(new RegExp('(?:^|[^A-Za-z0-9_$])'+literal(ref)+'\\s*(?:的)?(?:另一端|一端)\\s*(?:未列出|未知|不明|未提供)').test(rest))return '已列出的邻件边界被误称为未知';
  }
 }
 return '';
}
export function containsNet(text:string,signal:string){
 const i=text.indexOf(signal);
 if(i<0)return false;
 const esc=literal(signal);
 return new RegExp('(?:^|[^A-Za-z0-9_$~.+-])'+esc+'(?![A-Za-z0-9_$~.+-])').test(text);
}
