import { CircuitIndex, Component, Endpoint, Net } from './circuit';
import { explainComponent, explainNet } from './explanations';
import type { PriceResult, ProductIdentity } from './pricing';
import type { AnalysisContext } from './analysis';
import { calculateFor, type Calculation } from './calculations';
import { assemblyPlan, type AssemblyPlan, type AssemblyIntent } from './assembly';

export const REQUEST_TOPIC = 'schematic-reader:request';
export const VIEW_TOPIC = 'schematic-reader:view';
export const MODE_KEY = 'reading-mode';
export const modes = ['engineer', 'beginner', 'both'] as const;
export const readings = [{ mode: 'beginner', title: '入门' }, { mode: 'engineer', title: '工程师' }] as const;
export type Mode = typeof modes[number];

export function readMode(value: unknown): Mode {
  return modes.find(mode => mode === value) ?? 'both';
}

export type Request =
  | { action: 'ready' }
  | { action: 'mode'; mode: Mode }
  | { action: 'assembly'; token: string; intent: AssemblyIntent }
  | { action: 'open-product' }
  | { action: 'import'; text: string; quotedAt: string; filename: string };

export interface Card {
  kind: 'component' | 'net';
  title: string;
  detail?: string;
  engineer: string;
  beginner: string;
  evidence: string[];
  endpoints: string[];
  mainEndpoints?: string[];
  price?: PriceResult;
  calculation?: Calculation;
  assembly?: AssemblyPlan;
}

export interface View {
  mode: Mode;
  card?: Card;
  analysis?: { selected?: AnalysisContext; board: AnalysisContext };
  assemblyReview?: { token: string; intent: AssemblyIntent };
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
  const detail = component.value || component.model;
  return {
    kind: 'component',
    title: detail ? `${component.ref} ${detail}` : component.ref,
    detail: component.model && detail !== component.model ? component.model : undefined,
    ...explainComponent(index, component),
    calculation: calculateFor(index, { part: component }),
    assembly: assemblyPlan(index, component),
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
    calculation: calculateFor(index, { net }),
    endpoints: net.endpoints.map(pin => endpointText(index, pin)),
    mainEndpoints: explanation.keyEndpoints?.map(pin => endpointText(index, pin)),
  };
}
