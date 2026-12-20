import {dist, mm, type Part} from './model';
import {chipLike, endName, location, type End, type Net, type Role, type Study} from './study';
import {layerAdvice} from './multilayer';
import {partTip, netTip} from './tips';
import {assemblyNote, isUsb as usb, pairText, partContext, series, divider} from './circuit';

const list=(xs:string[],max=3)=>[...new Set(xs.filter(Boolean))].slice(0,max).join('、');
const signal=(n:Net)=>n.kind!=='供电'&&n.kind!=='地';
export const side=(p:Part)=>p.layer===2?'底层':p.layer===1?'顶层':'层待核对';
export const padFace=(e:End)=>e.pad.drill?'通孔':side(e.part);
export function padLabel(e:End){
  if(e.part.standalone)return e.part.ref;
  const same=e.part.pads.filter(a=>a.num===e.pad.num);
  const label=e.part.ref+'.'+(e.pad.num||'未编号');
  return same.length>1?label+' ['+(same.indexOf(e.pad)+1)+'/'+same.length+']':label;
}
export const padOrder=(a:End,b:End)=>String(a.pad.num).localeCompare(String(b.pad.num),'zh-CN',{numeric:true});
const peers=(n:Net,p:Part)=>n.ends.filter(e=>e.part!==p);

// A board gives pin-to-net membership. Name inferred functions conservatively,
// especially where a whole rail is shared or no pin direction is available.
function purpose(s:Study,p:Part):[string,string]{
  const role=s.role(p),nets=s.for(p),other=s.related(p).filter(signal);
  const kind=(k:Net['kind'])=>nets.filter(n=>n.kind===k);
  const adjacent=(ns:Net[],r:Role)=>list(ns.flatMap(n=>peers(n,p).filter(e=>!e.part.assembly&&s.role(e.part)===r).map(e=>e.part.ref)));
  const rail=list(kind('供电').map(n=>n.name)),gnd=list(kind('地').map(n=>n.name));
  const target=s.anchors(p)[0];
  const signals=list(other.map(n=>n.name)),osc=kind('晶振'),diff=kind('差分');
  const lead=target?endName(target):'';
  const cross=other.find(n=>peers(n,p).some(e=>s.role(e.part)===(role==='light'?'limit':'light')));
  const model=p.model||p.footprint;
  if(role==='hole')return ['提供机械固定，结合机壳要求核对是否需要接地。',''];
  if(!nets.length)return ['没有读到焊盘网络。请先核对封装映射和 PCB 同步状态。','接线待核对'];
  if(role==='limit'||role==='light'){
    const pair=cross&&peers(cross,p)[0]?.part;
    if(pair&&cross&&cross.ends.length===2&&p.pads.length===2&&pair.pads.length===2){
      const led=role==='light'?p:pair,r=role==='light'?pair:p;
      const outer=(q:Part)=>s.for(q).find(n=>n!==cross)?.name;
      if(outer(r)&&outer(led)&&outer(r)!==outer(led)){
        const name=role==='light'?'指示灯':'限流电阻';
        return [r.ref+' 与 '+led.ref+' 串在 '+outer(r)+' 和 '+outer(led)+' 之间。'+r.ref+' 限制灯电流，任一件断开都会切断这条指示支路。',name];
      }
    }
  }
  if(role==='control'&&nets.length===2&&p.pads.length===2){
    if(other.length===1&&(rail||gnd)){
      const type=rail?'上拉':'下拉',at=lead?'（'+lead+'）':'';
      return [other[0].name+at+' 经 '+p.ref+' 接到 '+(rail||gnd)+'，可能用于'+type+'。外部没有驱动时，这条支路影响该节点的默认电平。',type+'候选'];
    }
    if(other.length===2)return ['电阻串接 '+other[0].name+' 与 '+other[1].name+'。两侧网名不同，先核对是串联限流、隔离还是端接。','串联电阻'];
  }
  switch(role){
    case 'mcu':{
      const groups=[osc.length?'振荡':null,diff.length?'差分通信':null,kind('复位').length?'复位':null,kind('时钟').length?'时钟':null].filter(Boolean);
      return [(model||p.ref)+' 是主控。'+(groups.length?'这块板上接有'+groups.join('、')+'网络。':'')+
        (rail?'电源相关网络有 '+rail+'，请逐脚核对供电和旁路。':'沿引脚表核对时钟、供电和外设。'),''];
    }
    case 'crystal':{
      const caps=adjacent(osc,'load');
      return [osc.length?'通过 '+list(osc.map(n=>n.name))+' 参与 '+(adjacent(osc,'mcu')||adjacent(osc,'rtc')||adjacent(osc,'chip')||'芯片')+' 的振荡回路。'+
        (caps?caps+' 提供负载电容，走线也会增加寄生电容。':'先确认晶体或有源时钟的接法。'):'核对时钟源型号、信号脚与负载要求。',''];
    }
    case 'load':return ['跨接 '+osc[0].name+' 与 '+gnd+'，为 '+(adjacent(osc,'crystal')||'振荡回路')+' 提供负载电容，影响频率与起振裕量。',''];
    case 'reset':return ['跨接 '+kind('复位')[0].name+' 与 '+gnd+'，有助于滤除'+(lead?' '+lead+' 上':'复位输入端')+'的短干扰。'+
      (adjacent(kind('复位'),'button')?'同网按键为 '+adjacent(kind('复位'),'button')+'。':''),'复位滤波电容'];
    case 'decouple':return ['跨接 '+rail+' 与 '+gnd+'，可在负载电流突变时提供局部电荷。'+
      (target&&s.on(p)&&s.on(target.part)?'按同网和位置，优先核对 '+lead+' 附近的供电回路。':'同一电源网上可能有多个负载，需核对配对关系。'),'旁路电容'];
    case 'port':return [diff.length?'引出 '+list(diff.map(n=>n.name),2)+' 等信号。'+
      (rail?'同时接有 '+rail+'，先确认供电方向。':'核对差分通道和接口定义。'):
      '将 '+(signals||rail||gnd)+' 等网络引到板外。'+(rail&&signals?'另有 '+rail+' 电源连接。':'核对外部连接器引脚顺序。'),''];
    case 'button':return [kind('复位').length&&gnd?'按键接在 '+kind('复位')[0].name+' 与 '+gnd+' 之间，闭合时可把复位线拉低。':
      '按下会改变触点之间的通断，核对 '+list(nets.map(n=>n.name))+' 的静态电平。',''];
    case 'ldo':case 'buck':return [(role==='ldo'?'用线性调节稳定供电。':'利用开关回路转换电压。')+
      (rail?'识别到 '+rail+'，输入和输出按手册核对。':'核对输入、输出及地的引脚定义。'),''];
    case 'feedback':return ['连接 '+kind('反馈')[0].name+'，可能参与输出取样或补偿。该节点受干扰时会影响稳压。',''];
    case 'coil':return [kind('开关节点').length?'与开关节点 '+kind('开关节点')[0].name+' 相连，可能承担储能或滤波。':'核对电感两端的电流路径和滤波用途。',''];
    case 'sense':return ['利用两端的压差检测支路电流，需分清载流端与取样端。',''];
    case 'esd':return ['为接口瞬态干扰提供泄放路径。沿 '+(signals||rail||gnd)+' 确认保护对象。',''];
    case 'filter':return ['参与 '+(signals||rail||gnd)+' 附近的模拟信号处理，按手册核对增益、滤波或采样用途。',''];
    case 'light':return ['用于指示状态，核对 '+list(nets.map(n=>n.name))+' 之间的极性和限流支路。',''];
    case 'radio':return ['无线或天线相关器件，先确认馈线、地和天线所在方向。',''];
    default:return ['接到 '+list(nets.map(n=>n.name))+'。'+(lead?'可沿同网追到 '+lead+'。':'')+'仅凭板图还不能确定具体用途，请核对型号和原理图。',''];
  }
}

export function readPart(s:Study,p:Part){
  const tip=partTip(s,p),[fallback,label]=purpose(s,p),context=partContext(s,p);
  if(p.standalone)return {...tip,label:p.standalone==='test'?'独立测试点':'独立焊盘',
    what:(p.pads[0].net?'连接 '+p.pads[0].net+'。':'未分配网络。')+'该焊盘没有父封装，按图元区分同号焊盘。',
    where:p.standalone==='test'?'检查探针接触面、间距和夹具空间。':'核对焊接用途、开窗和机械间距。',
    avoid:'保留探测或焊接空间。',wire:'按本焊盘实际网络复核，勿依据同号推断连接。',measure:'',position:location(s,p)};
  let what=context?.what||fallback;
  if(context?.avoid&&!s.portIssues.has(p.id))tip.avoid=context.avoid;
  if(context?.wire)tip.wire=context.wire;
  if(context?.where)tip.where=context.where;
  if(context?.why)tip.why=context.why;
  const primary=s.anchors(p)[0],where=location(s,p);
  if(primary&&s.role(p)==='decouple'&&s.linkEnd(primary)){
    const next=s.nets.get(primary.pad.net)?.ends.find(e=>!e.part.assembly&&chipLike(s.role(e.part)));
    what='跨接 '+primary.pad.net+' 与地，邻近零欧串联电阻 '+endName(primary)+'。'+(next?'同网芯片端有 '+endName(next)+'。':'');
    tip.label='供电滤波候选';
    tip.where='先分清串联器件两侧的滤波和负载旁路，按实际回路核对位置。';
  }
  const near=primary&&p.pads.find(a=>a.net===primary.pad.net);
  const placed=s.on(p);
  let measure='',action=tip.where;
  if(primary&&near&&placed&&s.on(primary.part)){
    const d=dist(near,primary.pad);
    measure=padLabel({part:p,pad:near})+' ↔ '+padLabel(primary)+' 直距 '+mm(d);
    if(p.layer!==primary.part.layer&&!near.drill&&!primary.pad.drill)measure+='，分处两面';
    if(s.role(p)==='load'){
      const xtal=s.nets.get(near.net)?.ends.find(e=>s.role(e.part)==='crystal'&&s.on(e.part));
      if(xtal&&xtal.pad!==primary.pad){
        measure+=' · 到 '+endName(xtal)+' '+mm(dist(near,xtal.pad));
        action='兼顾 '+endName(xtal)+' 和 '+endName(primary)+'，复核振荡回路、接地与寄生，避免只按直距挪动电容。';
      }
    }
    if(d>120&&['reset','load','feedback','decouple'].includes(s.role(p))&&s.role(primary.part)!=='port'){
      action=s.role(p)==='reset'?'复位滤波电容离输入脚较远，建议移近 '+endName(primary)+'，按键可留在板边。':
        s.role(p)==='decouple'?'直距超过 3.05 mm 经验筛选值。先确认该电容服务的支路和实际电源回路，再决定是否调整。':
        '直距超过 3.05 mm 经验筛选值。'+action;
    }
  }
  const groundPad=p.pads.find(a=>s.padVias.has(a.id));
  if(groundPad)action+=p.ref+'.'+groundPad.num+' 范围内有 '+s.padVias.get(groundPad.id)+' 个同网过孔，'+(groundPad.pasteDisabled?'默认锡膏开口已关闭，核对独立分窗与填孔。':'核对填孔和钢网工艺。');
  if(p.assembly&&s.role(p)!=='test'){
    const nets=list(s.for(p).map(n=>n.name));
    what=assemblyNote(p)+(nets?'预留焊盘接到 '+nets+'。':'')+(s.role(p)==='load'?'核对晶振负载配置，未装时不计入外接电容。':'核对装配表后再判断支路是否生效。');
    action='保留焊盘空间，按选装方案复核位置。';
    tip.wire='检查空焊盘的支路和寄生影响，不能据此认定元件已接入。';
    tip.avoid='不要把选装位当作已装负载或保护器件。';
    tip.why='PCB 焊盘保留网络，实际装配以本批次用料表为准。';
  }
  if(s.stacked.has(p.id))action='先分开同面重叠的封装。'+action;
  else if(!s.board.outline)action='先确认板框。'+action;
  if(p.locked)action='已锁定，先核对固定位置。'+action.replace(/已锁定，先核对结构要求。|已锁定，先核对固定位置。/g,'');
  return {...tip,what,label:context?.label||(primary&&s.role(p)==='decouple'&&s.linkEnd(primary)?tip.label:label||tip.label),where:action,measure,position:where};
}

// Choose a relevant pin on the *same* net. This is a comparison point, not
// an autorouter destination or an assertion that a connection is unfinished.
function orderPeers(s:Study,n:Net,start:End){
  const r=s.role(start.part);
  const bridge=series(s,n);
  const anchor=s.anchors(start.part).find(q=>q.pad.net===n.name);
  const sense=n.kind==='供电'&&s.senseOutput(start);
  const priority=(e:End)=>{
    const t=s.role(e.part);
    if(e.part===start.part)return 12;
    if(e.part.assembly)return 10;
    if(sense&&e.pad===sense.output.pad)return -1;
    if(bridge)return e.pad===(start.part===bridge.e.part?bridge.local.pad:bridge.e.pad)?0:3;
    if(n.kind==='供电'&&r==='port'&&t==='switch')return 0;
    if(n.kind==='供电'&&r==='radio'&&t==='bead')return -1;
    if(n.kind==='供电'&&r==='switch'&&t==='port'&&/(?:_(?:\d+V\d+|VOUT)|^VBUS_DS\d+)$/i.test(n.name))return -1;
    if(n.kind==='供电'&&r==='decouple'&&e.pad===anchor?.pad)return -1;
    if(n.kind==='差分'){
      if(r==='port'&&chipLike(t)||chipLike(r)&&t==='port'&&(usb(e.part)||/^CAN/i.test(n.name)))return 0;
      if(t==='esd')return 1;
    }
    if(n.kind==='晶振'&&chipLike(r)&&t==='crystal')return 0;
    if(n.kind==='复位'&&chipLike(r)&&t==='reset')return 0;
    if(n.kind==='开关节点'&&t==='coil')return 0;
    if(n.kind==='供电'&&chipLike(r)&&t==='decouple'&&s.anchors(e.part).some(q=>q.pad===start.pad))return 0;
    if(e.pad===anchor?.pad)return 1;
    if(n.kind==='供电'&&t==='decouple')return 2;
    return chipLike(t)?3:4;
  };
  const score=(e:End)=>s.on(start.part)&&s.on(e.part)?dist(start.pad,e.pad):Infinity;
  return n.ends.filter(e=>e.pad!==start.pad).sort((a,b)=>priority(a)-priority(b)||score(a)-score(b)||
    a.part.ref.localeCompare(b.part.ref,'zh-CN',{numeric:true})||padOrder(a,b));
}
// On a controller, the relevant placement changes from pin to pin. Only
// measure a direct same-net span. The capacitor behind a resistor is not a peer.
function padPlacement(s:Study,start:End,n:Net){
  if(start.part.assembly)return '';
  const measure=(a:End,b:End)=>a.pad.net===b.pad.net&&s.on(a.part)&&s.on(b.part)?
    endName(a)+' 到 '+endName(b)+' 直距 '+mm(dist(a.pad,b.pad))+'。':'';
  if(n.boot&&n.boot.ic.pad===start.pad){
    const {cap,series}=n.boot;
    return (series?series.part.ref+' 与 ':'')+cap.part.ref+' 紧靠驱动器，兼顾开关返回端。'+measure(start,series||cap);
  }
  if(n.divider?.tap&&n.divider.ic.pad===start.pad){
    const {hi,lo,tap}=n.divider;
    return [hi.part.ref,lo.part.ref,tap.part.ref].join('、')+' 紧凑布置，缩短反馈引线。'+measure(start,tap);
  }
  if(n.gate){
    const {fet,resistor}=n.gate;
    const gatePad=s.nets.get(fet.pad.net)?.ends.find(t=>t.part===resistor.part);
    if(gatePad)return resistor.part.ref+' 优先靠近 '+endName(fet)+'。'+measure(gatePad,fet);
  }
  const d=divider(s,n);
  if(d&&d.input.pad===start.pad){
    const target=d.cap||d.low;
    const note=d.cap?'滤波电容 '+d.cap.part.ref+' 就近接入，结合分压源阻抗核对采样时间。':
      '分压下臂 '+d.low.part.ref+' 靠近输入和采样参考地。';
    return note+measure(start,target);
  }
  if(n.kind==='差分'&&s.role(start.part)==='port'){
    const r=series(s,n);
    if(r)return '预留插拔空间，核对 '+r.e.part.ref+' 与另一路串联器件的对应位置。';
  }
  return '';
}

export function readPad(s:Study,start:End,compareId?:string){
  const {pad,part}=start,net=s.nets.get(pad.net),head=padLabel(start);
  const others=net?orderPeers(s,net,start):[];
  // Measuring to another branch must not silently change the inferred load.
  const preferred=net?.kind==='地'?undefined:others.find(e=>e.part!==part&&!e.part.assembly&&!e.part.standalone);
  const peer=others.find(e=>e.pad.id===compareId)||preferred;
  const known=peer&&s.on(part)&&s.on(peer.part);
  const route=peer&&known?s.trace(start,peer):undefined;
  const metric=known?'直距 '+mm(dist(pad,peer.pad))+(route?' · 可见走线 '+mm(route.length):''):peer?'待定位后比较长度':'';
  const more=(s.role(part)==='test'?'':assemblyNote(part))+(peer?.part.assembly?'对照端未列入 BOM。':'')+
    (known&&peer.part.layer!==part.layer&&!pad.drill&&!peer.pad.drill?'两个贴片焊盘分处两面，检查换层和回流。':'');
  const base={net,head,others,peer,route,metric,more,placement:net?padPlacement(s,start,net):''};
  if(!net)return {...base,how:'未分配网络。先核对原理图、封装引脚映射和机械用途，确认前不要起线。',avoid:'',width:''};
  if(!others.length)return {...base,how:(part.standalone?'该网络只读到这一个独立焊盘。':'该网络只读到这一个封装焊盘。')+'请先核对测试点、独立焊盘和原理图，确认另一端后再走线。',avoid:'',width:''};
  const a=netTip(s,net),r=s.role(part);
  const other=preferred&&padLabel(preferred);
  let how=a.how;
  if(!preferred&&net.kind!=='地')how=others.some(e=>e.part.standalone)?'同网存在独立焊盘，请按实际测试或焊接用途核对。':others.some(e=>e.part!==part)?'其他封装未列入 BOM，核对测试点或选装支路后再决定接法。':'只读到同一封装上的其他焊盘，核对封装内部连接和原理图后再决定接法。';
  else if(net.kind==='地'){
    const vias=s.padVias.get(pad.id);
    how=(vias?'焊盘范围内有 '+vias+' 个同网过孔，核对塞孔、平整度与吸锡风险。'+(pad.pasteDisabled?'默认锡膏开口已关闭，核对钢网分窗。':''):'')+(net.name!=='GND'&&s.nets.has('GND')?'与 GND 是独立网络。按原理图核对规定的汇接点，勿跨网直连。':'')+'就近接入连续的 '+net.name+' 参考铜面，检查回流是否绕行。'+
      (r==='decouple'||r==='reset'||r==='load'?'缩短电容地端的回流路径。':'不要以最近的地脚代替地平面检查。');
  }else if(net.kind==='供电'&&s.senseOutput(start)){
    const sense=s.senseOutput(start)!;
    how='按型号和接线，该脚为 '+sense.pin+' 取样端。同网电感输出端为 '+endName(sense.output)+'，按手册核对取样点和引出方向。';
    return {...base,how,avoid:'取样线避开开关节点及大电流路径。',width:'按取样支路核对，供电主干另按实际负载定宽。'};
  }else if(net.kind==='供电'&&preferred&&r==='decouple'&&s.linkEnd(preferred)){
    how='沿 '+other+' 所在的零欧串联支路复核滤波与局部回地，检查同网负载端是否另有旁路。';
  }else if(net.kind==='供电'&&preferred&&r==='decouple'&&s.outputEnd(preferred)){
    how='沿 '+other+' 的电感输出端核对滤波回路。地端就近回地，反馈取样与开关铜面分开。';
  }else if(a.specific){
    how=a.how;
  }else if(net.kind==='供电'){
    how=r==='decouple'?(preferred&&chipLike(s.role(preferred.part))?'先核对 '+other+' 是否为对应供电脚。':'先确认这颗电容服务的负载。')+'电容与供电脚之间少绕行，地端就近回地。':
      preferred&&s.role(preferred.part)==='decouple'?'先核对旁路电容 '+other+'，缩短局部电源与地回路，再核对主干。':a.how;
  }else if(net.kind==='差分'){
    how=pairText(net)+'。'+(r==='port'&&!usb(part)?'先核对该接口支路是否需要，尽量缩短分叉。':
      r==='control'?'核对电阻支路用途，减小分支对主通道的影响。':'保持两线同层、间距稳定，检查参考面连续性。');
  }else if(net.kind==='复位'&&(r==='button'||r==='port')){
    how='从这条支路接入复位网，滤波电容留在芯片端。别让按键或排针决定滤波电容的位置。';
  }else if(net.kind==='晶振'&&r==='load'){
    how='从对应振荡节点就近接入，地端就近回地。避免长支路增加寄生电容。';
  }else if(net.kind==='晶振'&&r==='port'){
    how='先核对晶振信号是否需要引到接口。保留复用时，尽量缩短这段分支并复核起振裕量。';
  }else if((r==='limit'||r==='light')&&net.ends.length===2){
    how='沿这段指示支路连接，核对灯的极性，保留串联限流电阻。';
  }else if(r==='control'&&net.kind==='复位'){
    how='电阻支路就近接入复位网，核对上拉或下拉方向，优先缩短复位输入与滤波电容之间的连接。';
  }
  const layers=layerAdvice(s,net);
  if(layers&&!how.includes(layers))how+=layers;
  return {...base,how,avoid:a.avoid,width:a.width};
}
