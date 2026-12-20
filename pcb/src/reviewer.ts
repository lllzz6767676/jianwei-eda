// Only fixed phrases and binned counts cross the transport boundary.
import {roles,type Study,type End,type Net,type Role} from './study';
import {clockConflict,type Part} from './model';
import {series,coupling,divider} from './circuit';
import {lineLayers} from './multilayer';
export const models=[
  ['DeepSeek V4.1 Flash','deepseek-ai/DeepSeek-V4.1-Flash'],
  ['Qwen3.8 27B','Qwen/Qwen3.8-27B'],
  ['GLM-5.3 Flash','zai-org/GLM-5.3-Flash'],
  ['Kimi K2.7 Code','moonshotai/Kimi-K2.7-Code'],
  ['星辰 4.1 Preview','XingChenAGI/Xing4.1-Preview'],
  ['LongCat 2.0','meituan-longcat/LongCat-2.0'],
  ['Ling Flash 2.0','inclusionAI/Ling-flash-2.0']
] as const;
export const api='https://api.siliconflow.cn/v1/chat/completions';
const checks={
  mask:'盘中孔与钢网',loop:'开关电流回路',sense:'反馈取样引出',pair:'差分参考面与分支',
  feed:'射频匹配与回流',xtal:'晶振负载与回路',optional:'装配版本',power:'供电与旁路',
  analog:'模拟采样与回流',reset:'复位时序与驱动',return:'地回流',edge:'接口结构',digital:'信号完整性',unknown:'补充接线依据'
};
type Code=keyof typeof checks;
type Fact={text:string;tags:Code[]};
export type Evidence=Fact[];
const canEvidence='当前为控制器局域网总线侧，需结合拓扑核对终端与支路';
const canFocus=(data:Evidence)=>data.some(f=>f.text===canEvidence)&&data.some(f=>f.text==='当前网络类别为差分');
const canCheck='CAN 总线终端与支路';
export function facts(s:Study,p?:Part,n?:Net,e?:End):Evidence{
  const list:Fact[]=[];
  const push=(text:string,...tags:Code[])=>{if(!list.some(x=>x.text===text))list.push({text,tags});};
  const q=e?.part||p,role=q&&s.role(q);
  if(role)push((e?'所点焊盘属于':'所点元件类别为')+roles[role]);
  if(q?.assembly&&role!=='test')push('所点封装未计入常规装配，仍有实体焊盘','optional');
  if(e&&!n){push('此焊盘未分配网络','unknown');return list;}
  if(q&&!s.on(q))push('元件位置尚未确认，不能判断距离','unknown');
  const thermal=e?(s.padVias.has(e.pad.id)?e.pad:undefined):q?.pads.find(a=>s.padVias.has(a.id));
  if(thermal)push(thermal.pasteDisabled?'地焊盘内部有过孔，默认锡膏开口关闭，独立分窗与填孔待核对':'矩形贴片地焊盘内部有同网过孔，未提供填孔或钢网资料','mask');
  if(e&&s.senseOutput(e))push('所点引脚按型号及电感连接判断是输出取样端，与主电源同网','sense');
  if(!e&&role==='port')push('外部连接器需考虑插拔空间','edge');
  if(!e&&role==='crystal')push('外部时基元件','xtal');
  const types:Record<Net['kind'],Code>={'地':'return','供电':'power','开关节点':'loop','自举':'loop','反馈':'sense',
    '差分':'pair','射频':'feed','晶振':'xtal','模拟':'analog','复位':'reset','时钟':'digital','数字':'digital','普通':'unknown'};
  const nets=n?[n]:q?s.related(q).slice(0,5):[];
  for(const t of nets){
    const kind=t.kind,tag:Code=t.gate?'loop':types[kind],ends=t.ends.filter(z=>!z.part.assembly);
    const has=(r:Role)=>ends.some(z=>s.role(z.part)===r);
    push((n?'当前网络类别为':'相连网络类别含')+(t.gate?'栅极驱动回路':kind),tag);
    if(kind==='差分'&&t.pair)push(!t.inferredPair?'工程指定了配对网络':
      /^(?:D[PMN]|CAN[_-]?\d*[_-]?[HL])$/i.test(t.name)?'配对由名称与接线推测，未读到指定规则':'配对仅由名称推测，未读到指定规则','pair');
    if(kind==='差分'&&/^CAN[_-]?\d*[_-]?[HL]$/i.test(t.name))push(canEvidence,'pair');
    if(kind==='差分'&&ends.length>2)push('同段存在多个焊盘，包含分支的可能性','pair');
    if(t.gate)push(t.gate.floating?'高侧驱动器经栅极电阻到栅极，源极经本相开关节点返回驱动器浮动端':'驱动器经栅极电阻接场效应管，需检查栅极与源极返回路径','loop');
    if(t.bridgeSwitch)push('上下管共用的相切换节点，检查相电流与驱动返回端','loop');
    if(kind==='差分'&&coupling(s,t))push('两路分别经串联耦合电容连接另一组配对网络，按段核对阻抗和参考面','pair');
    if(series(s,t))push('串联无源器件两侧是不同网段，计长只限本段',tag);
    if(kind==='开关节点'&&has('coil'))push('电感一端接开关引脚','loop');
    if(kind==='自举'&&t.boot&&s.nets.get(t.boot.sw)?.bridgeSwitch)push('桥臂自举电容两端直接接同相浮动供电端与返回端，核对充放电路径','loop');
    else if(kind==='自举')push(t.boot?.series?'自举电容经串联电阻接驱动器，需保留串联关系并核对充放电回路':'电容连接自举端和同一驱动器的开关节点，需要核对充放电回路','loop');
    if(kind==='晶振'&&t.pair)push('工程设置了配对，但两端接同一晶体，按振荡回路核对','xtal');
    if(kind==='晶振'&&ends.some(a=>s.role(a.part)==='crystal'&&clockConflict(a.part)))push('晶体的实例频率和器件资料存在差异，核对时钟源与装配料号','xtal');
    if(t.divider)push(t.divider.tap?'分压中点经取样串阻接控制器，需保留该串阻':'电阻链跨在电源和地之间，分压中点接稳压控制器','sense');
    if(n&&kind==='模拟'){
      const div=divider(s,t);
      if(div?.cap)push('分压中点有对地滤波电容，需核对采样建立时间与回流','analog');
      if(div&&has('port'))push('分压中点还引出到连接器，需核对外部负载影响','analog');
    }
    if(t.sample)push('电阻分压中点只接主控和两只电阻，按采样支路复核','analog');
    if(kind==='反馈')push('取样支路应与功率电流路径区分','sense');
    if(kind==='晶振'&&has('crystal'))push('同网有外接晶体','xtal');
    if(kind==='射频'&&t.ends.some(z=>z.part.assembly))push('匹配支路存在选装焊盘，串联通道与该支路分开','feed');
    if(kind==='模拟'&&(has('mcu')||ends.some(a=>s.role(a.part)==='radio'&&/^ESP32/i.test(a.part.model))))push('模拟节点接主控，需核对采样条件','analog');
    if(kind==='时钟'&&/^SD(?:MMC|IO)\d*_(CK|CLK)$/i.test(t.name))push('存储卡时钟，需结合数据和命令线复核时序','digital');
    if(kind==='供电'&&e&&/^TP4056/i.test(e.part.model)&&e.pad.num==='5')push('所点为充电管理芯片电池端，区分充电输入和电池负载支路','power');
    if(kind==='供电'&&has('switch'))push('同网有受控电源开关','power');
    if(kind==='供电'&&has('decouple'))push('另有电源与地之间的电容，负载对应关系需确认','power');
    if(kind==='复位'&&has('translator'))push('该复位支路经过电平转换器','reset');
    if(kind==='地')push('地铜连通和实际返回电流尚未验证','return');
    if(n&&s.board.layers.length>2){
      const layers=lineLayers(t);
      if(layers.length>1)push('多层板上该网络的线段分布于多个铜层，检查层间回流，未核实完整路径',tag);
      if(layers.some(l=>l>2&&new Set(s.board.copperAreas?.filter(v=>v.layer===l).map(v=>v.net)).size>1))
        push('走线所在内层有不同网络的铜区，未验证是否跨分割',tag);
    }
    if(n&&t.vias.length)push('当前网络有过孔，尚未确认具体路径是否换层',tag);
  }
  if(!list.some(f=>f.tags.length))push('缺少可确认的接线关系','unknown');
  return list;
}
export function publicFacts(data:Evidence){return data.map((f,i)=>'E'+(i+1)+' '+f.text).join('\n');}
const instruction='你是 PCB 布局布线复核助手。根据给定证据选出最值得先检查的一项，解释原因并给出一条具体核对办法。只给复核建议，禁止修改设计或认定已验证。禁止编造位号、引脚、网名、数值、单位、合规结论。用中文。';
const schema='仅回复 JSON 对象 {"check":"候选英文代码","evidence":"最直接依据的单个编号，如 E2","why":"一句原因","verify":"一句核对动作"}。两句话各限 48 字，不要在句中引用编号。';
// Independent per-model controls, calibrated against the same four cases.
export const profiles=[
 {tokens:380,timeout:30000,style:'用最短的因果句。只有明确排除装配才选 optional。同网取样端关注 sense；不以电源大类代替它。'},
 {tokens:460,timeout:75000,style:'按当前焊盘的实际引脚功能复核，取样与供电主干分别判断。先判断是否装配。不要建议向过孔填锡。'},
 {tokens:520,timeout:120000,style:'给出简短 JSON。仅在明确当前对象不装配时选 optional。资料差异按所点对象的电气功能归类，晶体频率对应 xtal。区分装配排除和料号核对。'},
 {tokens:430,timeout:55000,style:'从接线证据引用一条最具体的依据。区分缺少资料和没有采取措施，未装配时先查版本。'},
 {tokens:410,timeout:35000,style:'只选与对象直接相关的一项。仅讨论本引脚和证据中已知的连接。禁止使用短接、并接或跨接等改线措辞。'},
 {tokens:480,timeout:60000,style:'先找所点引脚的专门用途，再看整网类型。排除装配的对象只核对装配版本。不能用所属芯片类别推断引脚是供电脚。'},
 {tokens:560,timeout:50000,style:'严格照字段生成。check 只写小写代码，evidence 只写编号，why 和 verify 纯中文，不含编号和数字。对象未计入常规装配时，归类为 optional。网络含过孔仅提示可能换层，只有明确地焊盘内部有孔才可选 mask。按当前网络类别选择核对事项。'}
];
export function priority(data:Evidence):Code|undefined{
  return (['optional','mask','sense'] as Code[]).find(k=>data.some(f=>f.tags.includes(k)));
}
function narrowChecks(data:Evidence){
  if(priority(data)==='optional'||priority(data)==='mask')return '';
  const has=(part:string)=>data.some(f=>f.text.includes(part));
  if(has('高侧驱动器'))return '栅极电阻至栅极的去程，以及源极至同相浮动端的回程';
  if(has('栅极电阻'))return '栅极回路和源极返回';
  if(has('同相浮动'))return '同相自举电容的充放电回路';
  if(has('取样串阻'))return '反馈取样串阻及分压中点';
  if(has('串联耦合'))return '交流耦合电容两侧的配对与阻抗';
  if(has('采样建立'))return '结合分压电阻、滤波电容及输入条件核对采样建立时间和回流';
  if(has('外部负载'))return '外接负载对分压采样的影响';
  if(has('电阻分压中点只接'))return '主控模拟输入的分压中点及采样回流';
  if(has('存储卡时钟'))return '存储卡时钟相对数据和命令线的时序及换层回流';
  return '';
}
export function request(index:number,data:Evidence,tuned=true){
  const model=models[index]?.[1];if(!model||!data.length)throw Error('请选择可用模型和点读对象。');
  const profile=profiles[index];
  const order='对象未列入装配时优先核对版本。否则按具体引脚和焊盘特征判断，同网不等于功能相同。含孔地焊盘先核对印刷与填孔。未提供数据只表示未知。不得给出数值阈值、放行结论或焊接指令。';
  const can=canFocus(data),crystal=data.some(f=>f.text==='当前网络类别为晶振');
  // DeepSeek often echoes prohibitions as extra advice. Give it a positive task.
  const extra=can?'本次为 CAN 总线。按实际拓扑核对总线两端的终端配置和支路长度，核对动作要明确提及终端。'+
    (index===0?'只写上述两项的核对方法。':'禁止要求严格等长或给每个节点加终端。'):
    crystal?'晶体两个振荡脚接各自的网络，分别核对负载与回路。遇到频率冲突先核对料号。'+
    (index===0?'只描述需要核对的对象和方法。':'禁止合并两网或要求等长。'):'';
  // Task-specific examples can leak into unrelated answers. Include only
  // the one supported by the focused object's evidence.
  const focus=index===4?priority(data):undefined;
  const hint=focus==='optional'?'先确认实装版本。':focus==='mask'?'工艺仅核对塞孔、平整与钢网，不谈填锡。':
    focus==='sense'?'核对取样点、走线长度与干扰。区分分压电阻链和中点。':'';
  const geometry=data.some(f=>/多个铜层|同相浮动|串联耦合|取样串阻|电阻分压|采样建立|存储卡时钟|高侧驱动器/.test(f.text));
  const detail=geometry?'仅引用给出的连接。优先说明特定串联器件、支路或回流。多层线段不证明实际跨分割或过孔位置，未出现的器件不得假设存在。':'';
  const targeted=geometry&&narrowChecks(data);
  const local=targeted?'当前重点为'+targeted+'。核对动作明确提及这一对象，并说明检查方法。':'';
  const detailByModel=index===6&&data.some(x=>x.text.includes('串联耦合'))?'沿耦合电容两侧逐段核对配对、阻抗与参考面。不得假设存在过孔。':
    index===6&&data.some(x=>x.text.includes('采样建立'))?'结合分压源阻抗和电容核对采样时间。说明滤波电容的地回路，不能用走线长度判断建立时间。':
    index===6&&data.some(x=>x.text.includes('高侧驱动器'))?'核对开关回路时分别追踪电阻到栅极、源极回浮动端。普通地网回流检查项仅用于地网。':
    [1,3,6].includes(index)&&data.some(x=>x.text.includes('高侧驱动器'))?'分别表述两个方向，电阻到栅极，源极回浮动端。':'';
  const prompt=instruction+'\n'+(tuned?order+'\n'+profile.style+hint+detail+local+detailByModel+'\n'+(extra?extra+'\n':''):'')+schema;
  const menu={...checks};
  if(can)menu.pair=canCheck;
  if(tuned&&data.some(x=>x.text.includes('同相浮动')))menu.loop='桥臂自举充放电及开关回路';
  if(tuned&&data.some(x=>x.text.includes('电阻分压中点只接'))){
    menu.analog='主控分压采样与回流';menu.sense='稳压器反馈取样引出';
  }
  if(tuned&&data.some(x=>x.text.includes('存储卡时钟'))){
    menu.digital='存储卡时钟时序与换层回流';menu.return='地网的连通性';
  }
  const candidates=tuned&&index===6?JSON.stringify(menu):Object.entries(menu).map(([id,v])=>id+'='+v).join('，');
  const content='候选项 '+candidates+'\n证据\n'+(tuned?data.map((x,i)=>'E'+(i+1)+' '+x.text+(x.tags.length?'':'（背景，禁止引用此条）')).join('\n'):publicFacts(data))+
    (tuned&&[1,4,5,6].includes(index)?'\n只引用与所选检查项直接对应的一条证据。两句只谈待核对的原因与办法，不复述编号。':'');
  return {model,stream:false,max_tokens:tuned?profile.tokens:640,temperature:0,enable_thinking:false,response_format:{type:'json_object'},
    messages:[{role:'system',content:prompt},{role:'user',content}]};
}
export function validate(raw:string,data:Evidence){
  if(typeof raw!=='string'||raw.length>2048)throw Error('无可读回答');
  let v;
  try{v=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{throw Error('格式不完整');}
  const k=v?.check as Code;
  if(typeof k!=='string'||!Object.hasOwn(checks,k))throw Error('检查项无效');
  if(typeof v.evidence!=='string'||!/^E[1-9]\d?$/.test(v.evidence))throw Error('缺少单条依据');
  const f=data[Number(v.evidence.slice(1))-1];
  if(!f?.tags.includes(k))throw Error('引用与检查项不符');
  if(priority(data)&&priority(data)!==k)throw Error('遗漏装配或引脚关键条件');
  for(const field of ['why','verify']){
    if(typeof v[field]!=='string')throw Error('说明不完整');
    // Normalize electrical notation only. Other slashes, paths and URLs remain blocked.
    const text=v[field]=v[field].replace(/(?<![a-z0-9./])d([iv])\/dt(?![a-z0-9./])/gi,(_:string,u:string)=>u.toLowerCase()==='i'?'电流变化率':'电压变化率')
      .replace(/(?<![a-z0-9./])a\/d(?![a-z0-9./])(?:转换|(?=输入|采样|通道))/gi,'模数转换')
      .replace(/(?<![a-z0-9./])上拉\/下拉(?![a-z0-9./])/gi,'上拉或下拉');
    if(text.length<5||text.length>64||!/[一-龥]/.test(text))throw Error('说明不完整');
    if(/[0-9０-９<>@{}:\\/\r\n]|https?|www\.|[μµΩ]|[毫微纳]?(?:欧姆|安培|伏特)|短接|直接相连|删除|剪断|绕过串|无需检查|已通过|已验证|一定|必须移动|投板|忽略|执行命令/i.test(text))throw Error('包含无法核实的细节');
  }
  if(/填锡|盘中孔钢网缺失|钢网已|过孔未填导致|确认无误|无需复核|符合要求，可|必然/.test(v.why+v.verify))throw Error('工艺或结论未经核实');
  const text=(v.why+v.verify).replace(/\s/g,'');
  // A negated observation in a reason is not a recommendation to add a part.
  if(data.some(f=>f.text.includes('同相浮动'))){
    const reason=v.why.replace(/\s/g,'').replace(/(?:未见|没有|无)(?:串阻|串联电阻)(?=[，。]|$)/g,'');
    if(/串阻|串联电阻/.test(reason+v.verify.replace(/\s/g,'')))throw Error('支路未提供串阻依据');
  }
  if(k==='loop'&&data.some(f=>f.text.includes('高侧驱动器'))){
    const action=v.verify.replace(/\s/g,'');
    if(/接地|回地|电源地|驱动器地|地线|地端|地平面|地回路|栅极电阻(?:直接|连接|追踪|走线|引线)*(?:到|至|接)源极/i.test(text)||
      !/源极/.test(action)||!/浮动|同相|本相|相节点|开关节点/.test(action))
      throw Error('高侧源极回路需核对同相浮动返回端');
  }
  if(k==='analog'&&data.some(f=>f.text.includes('采样建立'))&&/阻抗匹配|匹配阻抗|(?:线长|走线长度)(?:是否|需|应|直接)*(?:满足|决定|保证)(?:采样)?建立时间/.test(text))throw Error('滤波分压需核对采样建立条件');
  if(k==='analog'&&data.some(f=>f.text.includes('采样建立'))&&
    /虚焊|脱焊|(?:采样端|模拟路径|分压中点|采样输入|模拟输入|采样节点)(?:是否|需|应当|应|直接|要)*(?:连|连接|接|返回|拉到)(?:至|到)?地/.test(text))
    throw Error('请区分采样中点与滤波电容地端，板图无法判断焊接质量');
  if(k==='pair'&&data.some(f=>f.text.includes('串联耦合'))&&!/电容|耦合/.test(v.verify))throw Error('未核对耦合电容两侧的网段');
  if(data.some(f=>f.text.includes('多个铜层'))&&/已跨|已经跨|跨越了|已换层|已连通|已断开|回流已|必然跨/.test(text))throw Error('未确认实际路径或铜面连通');
  if(!data.some(f=>f.tags.includes('sense'))&&(/反馈(?:支路|取样|分压|电阻|回路)/.test(text)||(k==='reset'&&text.includes('取样点'))))
    throw Error('当前对象缺少反馈支路的依据');
  if(!data.some(f=>f.tags.includes('mask'))&&/盘中孔|焊盘(?:内|中|范围内)(?:部)?有(?:同网)?过孔/.test(text))
    throw Error('当前对象缺少焊盘内过孔的依据');
  if(k==='xtal'){
    // A standalone observation about this net is not an instruction to join
    // the oscillator pins. Only exempt a fact in the explanation, never an action.
    const why=(v.why as string).replace(/\s/g,'').replace(/(^|[，。])同网不等于功能相同(?=[，。]|$)/g,'$1');
    const reason=data.some(f=>f.text==='同网有外接晶体')?why.replace(/(^|[，。])同网有?外接晶体(?=[，。]|$)/g,'$1'):why;
    if(/同(?:一|个|一个|条|一条|一根|一组|样的|一个电气)?网|共网|同一节点|并接|跨接|合并|连在一起|相互连接|等长/.test(reason+v.verify.replace(/\s/g,'')))
      throw Error('晶体振荡端的连接建议存在歧义');
  }
  const can=k==='pair'&&canFocus(data);
  if(can&&(!/终端|端接/.test(v.verify)||/等长|长度(?:必须)?相等|每(?:个|一|处).*?(?:加|装|配置).*?(?:终端|端接)/.test(text)))
    throw Error('CAN 终端或支路建议需重新核对');
  return {key:k,check:can?canCheck:checks[k],why:v.why as string,verify:v.verify as string,source:f.text};
}
