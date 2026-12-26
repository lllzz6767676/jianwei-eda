import type {Wiring,Terminal} from './rewire-graph';
import type {Component} from './circuit';

type Kind='amp'|'sense'|'adjust'|'charge'|'open'|'fet'|'pnp';
export type Card={kind:Kind;name:string;match:RegExp;package:RegExp;roles:string;source:string;url:string;rule:string;
  floatingProgram?:{source:string;rule:string};thresholds?:[number,number,number]};
const lm={kind:'amp' as const,source:'TI SLOS263Y · p.3–7 · §5、6.3、6.8',url:'https://www.ti.com/lit/ds/symlink/lmv324.pdf',
  rule:'单电源 2.7～5.5 V。5 V、25 ℃ 时按 0～4 V 输入共模窗口筛查。输出摆幅取决于负载。'};
const charge={kind:'charge' as const,source:'Microchip DS20001984H · p.11、15 · 表 3-1、§5.1.2',
  url:'https://ww1.microchip.com/downloads/en/DeviceDoc/MCP73831-Family-Data-Sheet-DS20001984H.pdf',
  floatingProgram:{source:'Microchip DS20001984H 第 13 页 §4.3',rule:'充电设定电阻应接在 PROG 和 VSS 之间。若 PROG 实际浮置，该芯片禁用充电。'},
  rule:'恒流阶段设定 IREG(A) = 1000 / RPROG(Ω)，仅对 PROG 到 VSS 的设定电阻。预充、恒压和热调节会改变电流。'};
const cards:Card[]=[
  {...lm,name:'LMV324',match:/^LMV324(?:I?(?:D|PW)R?)?$/,package:/^(?:SO(?:IC)?0?14|TSSOP14|PW14)$/,roles:'O1 M1 P1 V+ P2 M2 O2 O3 M3 P3 V- P4 M4 O4'},
  {...lm,name:'LMV358',match:/^LMV358(?:I?(?:D|PW|DGK)[RT]?)?$/,package:/^(?:(?:MS|TS)?SO(?:IC|P)?0?8|MSOP0?8|VSSOP0?8)$/,roles:'O1 M1 P1 V- P2 M2 O2 V+'},
  {...lm,name:'LMV321',match:/^LMV321(?:I?(?:DBV|DCK)[RT]?)?$/,package:/^(?:SOT235|SC705)$/,roles:'P1 V- M1 O1 V+'},
  {kind:'sense',name:'HX711',match:/^HX711$/,package:/^SO(?:IC|P)?16L?$/,roles:'VSUP BASE AVDD VFB AGND VBG INA- INA+ INB- INB+ PD_SCK DOUT XO XI RATE DVDD',
    source:'Avia HX711 · p.1–4 · 图 1、模拟电源',url:'https://cdn.sparkfun.com/assets/b/f/5/a/e/hx711F_EN.pdf',
    rule:'外接调整管稳压时 VFB 跟随 VBG（典型 1.25 V），AVDD 设计值至少比 VSUP 低 0.1 V，二者供电范围 2.6～5.5 V。'},
  {kind:'pnp',name:'MMBT4403',match:/^MMBT4403(?:LT1G?)?$/,package:/^SOT233?$/,roles:'B E C',
    source:'onsemi MMBT4403L · p.1 · 引脚图',url:'https://www.onsemi.com/pdf/datasheet/mmbt4403lt1-d.pdf',rule:'PNP 管，依次为基极、发射极、集电极。'},
  {kind:'adjust',name:'LM1117',match:/^LM1117(?:I?(?:MP|MPX|T)?-ADJ(?:\/NOPB)?)?$/,package:/^SOT223(?:3|4)?$/,roles:'ADJ OUT IN TAB',
    source:'TI SNOS412Q · p.3、6、11 · 表 6-1、图 8-1',url:'https://www.ti.com/lit/ds/symlink/lm1117.pdf',
    rule:'仅按可调型假设。OUT 比 ADJ 高约 1.25 V，25 ℃ 取流出 ADJ 的典型电流 60 μA。固定型 1 脚是地，须核实订货后缀。'},
  {kind:'open',name:'SN74LVC1G07',match:/^SN74LVC1G07(?:(?:DBV|DCK|DRL)[RT]?)?$/,package:/^(?:SOT235|SC705|SOT553)$/,roles:'NC A GND Y VCC',
    source:'TI SN74LVC1G07 · p.3、9 · 引脚表、§7.4',url:'https://www.ti.com/lit/ds/symlink/sn74lvc1g07.pdf',
    rule:'供电 1.65～5.5 V。A 低时 Y 拉低，A 高时 Y 为高阻。释放后看外部偏置。'},
  {...charge,name:'MCP73831/2',match:/^MCP7383[12](?:T?-[2345](?:AC|DC|AT|MC)I?\/?I?OT)?$/,package:/^SOT235$/,roles:'STAT VSS VBAT VDD PROG'},
  {...charge,name:'MCP73831/2',match:/^MCP7383[12](?:T?-[2345](?:AC|DC|AT|MC)I?\/?I?MC)?$/,package:/^DFN8$/,roles:'VDD VDD2 VBAT VBAT2 STAT VSS NC PROG EP'},
  {kind:'fet',name:'2N7002',match:/^(?:MOSFET-NCHANNEL)?2N7002$/,package:/^SOT233?$/,roles:'G S D',thresholds:[1,2,2.5],
    source:'Nexperia 2N7002 · p.1、5 · 表 2、7',url:'https://assets.nexperia.com/documents/data-sheet/2N7002.pdf',
    rule:'25 ℃、ID=250 μA、VDS=VGS 时，VGS(th) 为 1～2.5 V，典型 2 V。阈值不能证明充分导通。'},
  {kind:'fet',name:'2N7002PW',match:/^(?:MOSFET-NCHANNEL)?2N7002PW$/,package:/^(?:SOT323|SC703?)$/,roles:'G S D',thresholds:[1.1,1.75,2.4],
    source:'Nexperia 2N7002PW · p.2、6 · 表 2、7',url:'https://assets.nexperia.com/documents/data-sheet/2N7002PW.pdf',
    rule:'25 ℃、ID=250 μA、VDS=VGS 时，VGS(th) 为 1.1～2.4 V，典型 1.75 V。阈值不能证明充分导通。'}
];
export type Binding={card:Card;part:Component;term:Map<string,Terminal>;role:string;conflict?:string;mark:string};
const aliases:Record<string,string[]>={
  'V+':['+V','VCC','VCC+','VDD'],'V-':['-V','VCC-','VSS','GND'],AGND:['GND'],VSS:['GND'],VDD:['VIN'],
  Y:['B'],VDD2:['VDD'],VBAT2:['VBAT'],M:['-IN','IN-','-'],P:['+IN','IN+','+'],O:['OUT','OUTPUT'],TAB:['OUT','VOUT'],OUT:['VOUT'],IN:['VIN'],
  G:['GATE'],D:['DRAIN'],S:['SOURCE'],B:['BASE'],C:['COLLECTOR'],E:['EMITTER']
};
export function roleText(role:string){
  const what:Record<string,string>={M:'反相输入',P:'同相输入',O:'输出'};
  return /^[MPO]\d$/.test(role)?'通道 '+role[1]+' '+what[role[0]]:role;
}
export function agrees(role:string,p:Terminal){
  let s=(p.pin.pinName||'').trim().toUpperCase().replace(/@\d+$/,'');
  if(!s||s===p.pin.pin||s===role)return true;
  const amp=/^([MPO])(\d)$/.exec(role);
  if(amp){
    const group=s.match(/^([1-4A-D])(?=[+-]|IN|OUT)|(?<=[+-]|IN|OUT)([1-4A-D])$/);
    if(group){
      if(![amp[2],'ABCD'[+amp[2]-1]].includes(group[0]))return false;
      s=s.replace(group[0],'');
    }
  }
  return !!aliases[amp?.[1]||role]?.includes(s);
}
// Do not use a substring hit in a description as identification. EAGLE
// imports may carry both an ordering code and a library identifier.
export function bindManual(g:Wiring,p:Component,pin:string):Binding|undefined{
  const explicit=[p.partLabel,p.value,p.model].map(v=>v?.trim().toUpperCase()).filter((s):s is string=>!!s);
  const known=(s:string)=>cards.filter(c=>c.match.test(s));
  const labels=explicit.filter(s=>known(s).length);
  const fallback=p.model?.toUpperCase().split('_').filter(s=>known(s).length)??[];
  const mark=labels[0]||fallback[0];
  if(!mark)return;
  const pkg=(p.footprint||'').toUpperCase().replace(/[-_\s]/g,'');
  const list=known(mark),match=list.filter(c=>c.package.test(pkg)),card=match[0]||list[0];
  const names=card.roles.split(' '),term=new Map<string,Terminal>();
  let conflict=p.symbolConflict;
  if(!match.length)conflict='封装缺失或不匹配，不能套用该脚表。';
  if(explicit.some(s=>s.startsWith(card.name)&&!card.match.test(s)&&!s.includes('_')))
    conflict='型号后缀与手册条目不符。';
  if([...labels,...fallback].some(s=>known(s)[0].name!==card.name)||
      !labels.length&&!!p.partLabel&&p.partLabel.toUpperCase()!==mark)
    conflict='标注和库型号不一致，先确认完整订货号。';
  for(const t of g.parts.get(p.id)||[]){
    const n=t.pin.pin;
    const role=/^[1-9]\d*$/.test(n)?names[Number(n)-1]:undefined;
    if(!role||term.has(role)||!agrees(role,t)||g.cautions(t.net.id).ambiguous)
      conflict='脚号、脚名或归属冲突，请检查 '+p.ref+'.'+n+' 与封装映射。';
    else term.set(role,t);
  }
  if(term.has('TAB')&&term.get('TAB')!.net!==term.get('OUT')?.net)conflict='散热片与输出网络不一致。';
  if(term.has('NC'))conflict='空脚存在网络归属，需确认封装定义。';
  if(names.includes('EP'))for(const [a,b] of [['EP','VSS'],['VDD2','VDD'],['VBAT2','VBAT']])
    if(!term.has(a)||term.get(a)?.net!==term.get(b)?.net)conflict='先核对 DFN 重复电源脚和散热焊盘。';
  const role=names[Number(pin)-1];
  if(!role||term.get(role)?.pin.pin!==pin)conflict||='所选脚未能唯一映射。';
  return {card,mark,part:p,term,role,conflict};
}
