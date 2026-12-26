import {devicePath} from './device-path';
import {conditionalReading} from './network-lessons';
import {stageLimit} from './stage-analysis';
import { circuitLesson, type Lesson } from './circuit-lesson';
import { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { explainComponent, explainNet } from './explanations';
import type { PriceResult, ProductIdentity } from './pricing';
import type { AnalysisContext } from './analysis';
import { calculateFor, type Calculation } from './calculations';
import { assemblyPlan, type AssemblyPlan, type AssemblyIntent } from './assembly';
import { handbookFor } from './handbook';
import { shuntConnections } from './passive-evidence';
import { arrayCircuit, arrayObservations } from './resistor-arrays';
import { chipInsight } from './chip-facts';

export const REQUEST_TOPIC = 'schematic-reader:request';
export const VIEW_TOPIC = 'schematic-reader:view';
export const READER_FRAME_ID = 'reader-panel';
export const MODE_KEY = 'reading-mode';
export const modes = ['engineer', 'beginner', 'both'] as const;
export const readings = [{ mode: 'beginner', title: '入门' }, { mode: 'engineer', title: '工程师' }] as const;
export type Mode = typeof modes[number];

export function readMode(value: unknown): Mode {
  return modes.find(mode => mode === value) ?? 'both';
}

export type Jump={source:import('../pcb/src/pair').Identity;revision:string;target:import('../pcb/src/pair').TargetPin;time:number};
export type Request =
  | { action:'pair'; selectionKey?:string;expected?:Jump; details?:boolean; point?:import('./pin-reading').Point }
  | { action: 'guide'; key?: string }
  | { action: 'plan-scan' }
  | { action: 'plan-save'|'plan-delete'; token:string; choices:import('./board-plan').ChoiceInput[] }
  | { action: 'restore'|'backup-file'; token:string }
  | { action: 'ready' }
  | { action: 'retry-read' }
  | { action: 'catalog-record'; record: import('./catalog').CatalogItem }
  | { action: 'mode'; mode: Mode }
  | { action: 'assembly'; token: string; intent: AssemblyIntent }
  | { action: 'remove'; token: string; scope: import('./removal').RemovalScope; chosen?:string[] }
  | { action: 'open-product' }
  | { action: 'import'; text: string; quotedAt: string; filename: string };

export interface Card {
  lesson?: Lesson;
  needsCheck?: string;
  kind: 'component' | 'net';
  title: string;
  detail?: string;
  engineer: string;
  beginner: string;
  needsModelSummary?: true;
  evidence: string[];
  endpoints: string[];
  mainEndpoints?: string[];
  price?: PriceResult;
  calculation?: Calculation;
  assembly?: AssemblyPlan;
  handbook?: ReturnType<typeof handbookFor>;
  chip?: NonNullable<ReturnType<typeof chipInsight>>['info'];
  identity?: ProductIdentity;
}

export interface View {
  pinData?:{components:Component[];nets:Net[];key:string;pin?:string;revision:number};
  retryRead?:boolean;
  overview?:{key:string;label:string}[];
  invalidateReview?:boolean;
  pairData?:{components:Component[];nets:Net[];key?:string;point?:import('./pin-reading').Point;page:string;title:string;joint?:import('../pcb/src/pair').Joint;
    choices?:import('./assembly').SavedAssembly[];error?:string;details?:boolean};
  guideData?: { components:Component[]; nets:Net[]; key?:string };
  impact?: import('./path-impact').PathImpact;
  planning?: import('./board-plan').BoardInput;
  recovery?: import('./page-backup').BackupLabel;
  mode: Mode;
  selectionKey?: string;
  card?: Card;
  analysis?: { panelPaths?: ReturnType<typeof import('./device-path').boardPaths>; selected?: AnalysisContext; board: AnalysisContext; pages?:AnalysisContext[]; selectedManuals?: import('./handbook').ManualPart[]; boardManuals?: import('./handbook').ManualPart[] };
  assemblyReview?: { token: string; intent: AssemblyIntent; ref?: string; options?:{id:string;ref:string}[] };
  hint?: string;
  notice?: string;
}

export function product(component: Component): ProductIdentity {
  return { code: component.partNumber, model: component.model, url: component.productUrl };
}

export function endpointText(index: CircuitIndex, pin: Endpoint): string {
  const ref = index.components.get(pin.componentId)?.ref ?? pin.componentId;
  const name = pin.pinName && pin.pinName !== pin.pin ? `/${pin.pinName}` : '';
  return `${ref} · ${pin.pin}${name}`;
}

export function netTitle(index: CircuitIndex, net: Net): string {
  if (net.name) return net.name;
  const ends = net.endpoints.slice(0, 2).map(pin => endpointText(index, pin));
  return ends.length ? `未命名网络（${ends.join(' ↔ ')}）` : '未命名网络';
}

export function componentCard(index: CircuitIndex, component: Component): Card {
  if(component.symbolConflict){
    const note=component.symbolConflict;
    const endpoints=index.netsFor(component.id).flatMap(net=>net.endpoints.filter(p=>p.componentId===component.id)
      .map(p=>component.ref+'.'+p.pin+' → '+(net.name||'未命名网络')));
    return {kind:'component',title:component.ref+' · 型号待核对',beginner:note,engineer:note,evidence:[note],endpoints};
  }
  const detail = component.value || component.model;
  const explanation = explainComponent(index, component);
  const array = arrayCircuit(index, component);
  if (array) {
    delete explanation.needsModelSummary;
    const {beginner, engineer, evidence} = arrayObservations(index, array);
    Object.assign(explanation, {beginner, engineer, evidence});
  }
  const shunt = shuntConnections(index, component);
  if (shunt?.kind === 'differential-to-ground') {
    delete explanation.needsModelSummary;
    const signal = shunt.signal.net.name || shunt.signal.net.id, other = shunt.other.net.name || shunt.other.net.id;
    explanation.beginner = '这颗电阻把 ' + signal + ' 这一根线接到地。配对传信号的另一根线 ' + other + ' 没接到它。电缆末端如果需要一颗跨在两根线之间的电阻，就要先查清接法。';
    explanation.engineer = component.ref + '.' + shunt.signal.endpoint.pin + ' 接 ' + signal + '，另一端接地。差分对的另一个端点为 ' +
      endpointText(index, shunt.other.endpoint) + '（' + other + '）。这颗电阻提供单边负载，是否承担偏置要结合其余端接网络核对。';
  }
  const assembly = assemblyPlan(index, component, explanation);
  if (assembly.summary && (explanation.needsModelSummary || assembly.role === 'test-point' || assembly.role === 'solder-link')) {
    delete explanation.needsModelSummary;
    Object.assign(explanation, assembly.summary, {evidence:assembly.evidence});
  }
  if (assembly.role === 'bus-pullup' && assembly.omissionReview) {
    const mux = assembly.busReview === 'mux';
    const effect = mux ? '这个脚还能做别的事。要先确认程序怎么用它，再决定能不能少装。' :
      '这根线上还有需要检查的接线。先按图保留，不要用普通上拉电阻的算法判断能否少装。';
    explanation.beginner = component.ref + ' 让芯片松开这根线后，线上的电压可以升回去。' + effect;
    explanation.engineer = assembly.feature + '。' + assembly.omissionReview +
      (mux ? '下方仅按开漏总线估算。' : '暂不按单电源并联上拉计算。');
  }
  if (assembly.designIssue && assembly.role === 'indicator' && assembly.branch) {
    const [source, resistor, led] = assembly.branch.labels;
    explanation.beginner = resistor+' 限制流过指示灯 '+led+' 的电流。图上由芯片的 '+source+' 脚给灯供电，手册不允许这样接。要用灯，先改接法。'+
      (assembly.omissionReview || '产品、调试和出厂检查都不用这盏灯时，可以考虑把灯和电阻一起留空。');
  }
  // Preserve the connection-specific diagnosis and the independently computed
  // assembly plan. A library description can add a nominal capability only.
  const chip = !array && !shunt ? chipInsight(index,component) : undefined;
  if (chip) {
    const {info,lines}=chip;
    const extra:string[]=[];
    if(info){
      extra.push(info.basis+' · '+info.title+'。'+info.verify);
      if(explanation.needsModelSummary && !explanation.functional && !assembly.designIssue && chip.beginner && chip.engineer){
        explanation.beginner=chip.beginner;
        explanation.engineer=chip.engineer;
        if(info.basis!=='引脚组合推测')delete explanation.needsModelSummary;
      } else if (explanation.beginner.includes(info.title) && !explanation.engineer.includes(info.title)) {
        explanation.engineer='标称用途为'+info.title+'。'+explanation.engineer;
      } else if (!explanation.beginner.includes(info.title) && !explanation.engineer.includes(info.title) &&
        !assembly.designIssue && !/断开|孤立|悬空|只接到|没有完整|仅剩/.test(explanation.engineer) &&
        info.basis!=='引脚组合推测') {
        explanation.beginner='按'+info.basis+'，这个器件用于'+info.title+'。'+explanation.beginner;
        explanation.engineer='标称用途为'+info.title+'。'+explanation.engineer;
      }
    }
    explanation.evidence=[...new Set([...explanation.evidence,...lines,...extra])];
  }
  // Education is read-only. Never use a teaching example to decide whether
  // a part may be omitted or to override an existing circuit warning.
  const branch = !assembly.designIssue && !array && !shunt ? circuitLesson(index,component) : undefined;
  if(branch && (branch.lesson.stage || !explanation.functional) && ('matched' in branch || explanation.needsModelSummary)){
    const nominal=branch.lesson.title==='输出反馈调节'&&chip?.info&&chip.info.basis!=='引脚组合推测'?chip.info.title:'';
    explanation.beginner=nominal?branch.beginner.replace('负责稳压','用于'+nominal):branch.beginner;
    explanation.engineer=(nominal?nominal+'。':'')+branch.engineer;
    explanation.evidence=[...new Set([...branch.evidence,...explanation.evidence])];
    delete explanation.needsModelSummary;
  }
  const partial = !branch && !assembly.designIssue && !array && !shunt ? conditionalReading(index,component) : undefined;
  if(partial){
    explanation.beginner=partial.beginner;
    explanation.engineer=partial.engineer;
    explanation.evidence=[...new Set([...partial.evidence,...explanation.evidence])];
    // A qualified observation never clears an unresolved classification.
  }
  const path=!array&&!shunt&&!branch&&!partial&&!assembly.designIssue&&devicePath(index,component);
  if(path){
    explanation.beginner=path.beginner;
    explanation.engineer=path.engineer;
    explanation.evidence=[...new Set([...path.evidence,...explanation.evidence])];
    delete explanation.needsModelSummary;
  }
  return {
    ...(branch ? {lesson:branch.lesson} : {needsCheck:partial?.check??stageLimit(index,component)}),
    kind: 'component', ...(chip?.info ? {chip:chip.info} : {}),
    title: detail ? `${component.ref} ${detail}` : component.ref,
    detail: component.model && !/^[RCL]$/i.test(component.model) && detail !== component.model ? component.model : undefined,
    ...explanation,
    handbook: handbookFor(index,{part:component}), identity: product(component),
    calculation: calculateFor(index, { part: component }),
    assembly,
    endpoints: index.netsFor(component.id).flatMap(net => net.endpoints.filter(pin => pin.componentId === component.id)
      .map(pin => `${endpointText(index, pin)} → ${net.name || '未命名网络'}`)),
  };
}

export function netCard(index: CircuitIndex, net: Net): Card {
  const explanation = explainNet(index, net);
  return {
    kind: 'net',
    title: netTitle(index, net),
    detail: `${net.endpoints.length} 个端点`,
    ...explanation,
    handbook: handbookFor(index,{net}),
    calculation: calculateFor(index, { net }),
    endpoints: net.endpoints.map(pin => endpointText(index, pin)),
    mainEndpoints: explanation.keyEndpoints?.map(pin => endpointText(index, pin)),
  };
}
