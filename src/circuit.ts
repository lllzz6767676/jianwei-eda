import {assemblyExclusion} from '../pcb/src/assembly-flags';
import {importedPassive} from '../pcb/src/imported-label';

export interface Component {
  id: string;
  ref: string;
  model: string;
  footprint?: string;
  partLabel?: string;
  symbolConflict?: string;
  value?: string;
  partNumber?: string;
  description?: string;
  catalogName?: string;
  bareTestPad?: true;
  boardFootprint?: true;
  excluded?: 'dnp' | 'no-bom';
  sheetId?: string;
  productUrl?: string;
  resistorSections?: { name: string; pins: [string, string] }[];
}

export interface Endpoint {
  componentId: string;
  pin: string;
  pinName?: string;
}

export interface Net {
  id: string;
  name: string;
  endpoints: Endpoint[];
  scope?: string;
}

export interface NetLabel {
  name: string;
  id?: string;
  sheetId?: string;
  scope?: string;
}

// All readers, including reopened HTML and revision imports, must see the same
// traversal order. Do not mutate host-owned arrays or depend on the OS locale.
function compare(a = '', b = '') {
  return a < b ? -1 : a > b ? 1 : 0;
}

function pinOrder(a: string, b: string) {
  const x = /^\d+$/.test(a), y = /^\d+$/.test(b);
  if (x !== y) return x ? -1 : 1;
  return (x && Number(a) - Number(b)) || compare(a,b);
}

function ordered<T>(items: T[], by: (a:T,b:T)=>number) {
  for (let i = 1; i < items.length; i++) {
    if (by(items[i - 1],items[i]) > 0) return [...items].sort(by);
  }
  return items;
}

export class CircuitIndex {
  readonly components: Map<string, Component>;
  readonly nets: Map<string, Net>;
  private readonly componentNets = new Map<string, Net[]>();

  constructor(components: Component[], nets: Net[]) {
    const parts = ordered(components, (a,b) => compare(a.ref,b.ref) || compare(a.sheetId,b.sheetId) || compare(a.id,b.id));
    this.components = new Map();
    for (const part of parts) {
      if (this.components.has(part.id)) throw new Error('器件标识重复，无法区分引脚归属。请检查位号和唯一标识。');
      const sections = part.resistorSections && ordered(part.resistorSections, (a,b) => compare(a.name,b.name)
        || compare(a.pins[0],b.pins[0]) || compare(a.pins[1],b.pins[1]));
      this.components.set(part.id, sections === part.resistorSections ? part : {...part, resistorSections:sections});
    }
    const byPin = (a: Endpoint, b: Endpoint) =>
      compare(this.components.get(a.componentId)?.ref, this.components.get(b.componentId)?.ref)
      || compare(a.componentId,b.componentId) || pinOrder(a.pin,b.pin) || compare(a.pinName,b.pinName);
    this.nets = new Map();
    for (const raw of ordered(nets, (a,b) => compare(a.name,b.name) || compare(a.scope,b.scope) || compare(a.id,b.id))) {
      if (this.nets.has(raw.id)) throw new Error('网络标识重复，无法区分接线。');
      const endpoints = ordered(raw.endpoints,byPin);
      const net = endpoints === raw.endpoints ? raw : {...raw,endpoints};
      this.nets.set(net.id,net);
    }
    // Walk a part from its lowest physical pin. Renaming a network must not
    // flip the two ends of a trace. Multiple pads on one net count once.
    const links = new Map<string, {pin:string; net:Net}[]>();
    for (const net of this.nets.values()) {
      for (const {componentId,pin} of net.endpoints) {
        const connected = links.get(componentId) ?? [];
        if (connected.at(-1)?.net !== net) connected.push({pin,net});
        links.set(componentId,connected);
      }
    }
    for (const [id,entries] of links) {
      this.componentNets.set(id, entries.sort((a,b)=>pinOrder(a.pin,b.pin)).map(e=>e.net));
    }
  }

  netsFor(componentId: string): Net[] {
    return this.componentNets.get(componentId) ?? [];
  }

  componentFor(id: string, ref?: string, sheetId?: string): Component | undefined {
    const exact = this.components.get(id);
    if (exact && (!ref || exact.ref === ref) && (!sheetId || !exact.sheetId || exact.sheetId === sheetId)) return exact;
    if (!ref) return undefined;
    const matches = [...this.components.values()].filter(component => component.ref === ref &&
      (!sheetId || !component.sheetId || component.sheetId === sheetId));
    return matches.length === 1 ? matches[0] : undefined;
  }

  netFor(label: NetLabel): Net | undefined {
    if (label.id && this.nets.has(label.id)) return this.nets.get(label.id);
    const matches = [...this.nets.values()].filter(net => net.name === label.name &&
      (!label.scope || !net.scope || net.scope === label.scope) &&
      (!label.sheetId || !net.scope?.startsWith('sheet:') || net.scope === `sheet:${label.sheetId}`));
    const scoped = label.scope ? matches.filter(net => net.scope === label.scope) : [];
    const candidates = scoped.length ? scoped : matches;
    return candidates.length === 1 ? candidates[0] : undefined;
  }
}

type Row = Record<string, unknown>;
export function record(value: unknown): Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
}

export function firstText(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    if (typeof value === 'string' && value.trim() && !value.trim().startsWith('={')) return value.trim();
  }
  return undefined;
}

export function componentMetadata(props: Row): Omit<Component, 'id' | 'ref' | 'sheetId'> {
  const excluded=assemblyExclusion(props);
  const conflict=importConflict(props);
  const supplier = firstText(props.Supplier);
  const supplierCode = firstText(props['LCSC Part #'], props['LCSC Part Number'],
    !supplier || /LCSC|立创/i.test(supplier) ? props['Supplier Part'] : undefined);
  return {
    model: firstText(props['Manufacturer Part'], props['Manufacturer Part Number'], props.model, props.DeviceName, props.Name, props.Value) ?? '',
    ...(firstText(props['Origin Footprint'],props.FootprintName)?{footprint:firstText(props['Origin Footprint'],props.FootprintName)}:{}),
    ...(props['Origin Footprint']&&firstText(props.Name)?{partLabel:firstText(props.Name)}:{}),
    ...(conflict?{symbolConflict:conflict}:{}),
    value: firstText(props.Value)??(!props.Value?importedPassive(firstText(props.Designator)??'',props.Name,props['Origin Footprint']):undefined),
    ...(/(?:^|[_ -])(?:STACKABLE|SHIELD(?:[_ -]HEADERS?)?|VIAS[_ -]ONLY|BOARD[_ -]SOCKET)(?:[_ -]|$)/i.test(
      firstText(props.FootprintName,props['Origin Footprint'])??'')?{boardFootprint:true as const}:{}),
    ...(excluded ? {excluded} : {}),
    partNumber: supplierCode && /^C[1-9]\d*$/i.test(supplierCode) ? supplierCode.toUpperCase() : undefined,
    description: firstText(props.Description, props['LCSC Part Name'], props.DeviceName, props.FootprintName),
    ...(firstText(props['LCSC Part Name']) && firstText(props.Description) ? { catalogName: firstText(props['LCSC Part Name']) } : {}),
    ...(/^TP(?:\d|_)/i.test(firstText(props.Designator) ?? '') && /^(?:TP|TESTPOINT)[_ -].*NO[_ -]?PASTE/i.test(firstText(props.FootprintName) ?? '') ? {bareTestPad:true as const} : {}),
    productUrl: firstText(props['LCSC URL'], props['Supplier Link'], props['Supplier URL'], props.Datasheet, props.Link),
  };
}

// A reused library symbol can describe a different IC. Compare complete
// numeric stems within one family, ignoring suffixes such as package codes.
function importConflict(props:Row){
  if(!props['Origin Footprint']||!/^(?:U|IC)\$?\d/i.test(firstText(props.Designator)||''))return;
  const label=firstText(props['Manufacturer Part'],props['Manufacturer Part Number'],props.Value,props.Name);
  const stem=label?.match(/^([A-Z]{2,7})(\d{3,})[A-Z\d-]*$/i);
  if(!stem)return;
  const parts=(firstText(props.DeviceName)||'').split(/[_\s]+/);
  const ids=parts.map(s=>s.match(/^([A-Z]{2,7})(\d{3,})[A-Z\d-]*$/i)).filter(m=>m&&m[1].toUpperCase()===stem[1].toUpperCase());
  if(ids.length===1&&ids[0]![2]!==stem[2])
    return '器件标注 '+label+' 与库符号 '+ids[0]![0]+' 的型号不同。请按实际料号和封装核对脚号，暂不采用符号脚名判断功能。';
}

function resistorSections(props: Row, raw: unknown): Component['resistorSections'] {
  const spec = [props.DeviceName, props.Description, props['LCSC Part Name'], props['Manufacturer Part'], props.model].join(' ');
  const documentedFamily = /\bCA[TY]16-\d{3,4}[FJG]4LF\b/i.test(spec);
  if (!documentedFamily && !/array.{0,12}resistor|resistor.{0,12}(?:array|network)|\b4R-N\b|resistor[ _-]*(?:\d+)?packs?\b|排阻|电阻阵列/i.test(spec)) return;
  if (!raw || typeof raw !== 'object') return;
  const pins = Object.entries(raw).map(([key, value]) => {
    const pin = record(value);
    return { number: firstText(pin.number, pin.pinNumber, record(pin.props)['Pin Number'], Array.isArray(raw) ? undefined : key),
      gate: firstText(pin.eagleGate), terminal: firstText(pin.eaglePin) };
  });
  if (pins.some(p => !p.number) || new Set(pins.map(p => p.number)).size !== pins.length) return;
  if (pins.some(p => p.gate || p.terminal)) {
    const gates = new Map<string, typeof pins>();
    for (const pin of pins) {
      if (!pin.gate || !/^[\w$-]{1,20}$/.test(pin.gate) || !['1','2'].includes(pin.terminal ?? '')) return;
      const group = gates.get(pin.gate) ?? [];
      group.push(pin); gates.set(pin.gate, group);
    }
    if (gates.size < 2 || gates.size > 8 || [...gates.values()].some(g => g.length !== 2 || g[0].terminal === g[1].terminal)) return;
    return [...gates].map(([name, group]) => ({name, pins: [group.find(p => p.terminal === '1')!.number!, group.find(p => p.terminal === '2')!.number!]}));
  }
  // Four isolated Bourns CAT/CAY16 elements. A footprint, an RN designator or a resistance alone does not establish this mapping.
  if (documentedFamily && pins.length === 8 && pins.every(p => /^[1-8]$/.test(p.number!))) {
    return ['A','B','C','D'].map((name, i) => ({name, pins: [String(i + 1), String(8 - i)]}));
  }
}

/** Use the electrical net keys exported by the host, including case, hierarchy and page prefixes. */
export function parseJlcNetlist(text: string): CircuitIndex {
  const parsed = record(JSON.parse(text.replace(/^\uFEFF/, '')));
  if (!parsed.components || typeof parsed.components !== 'object') throw new Error('无法识别嘉立创网表的器件数据');
  const components: Component[] = [];
  const nets = new Map<string, Net>();
  const items = parsed.components as Row;
  for (const [key, value] of Object.entries(items)) {
    const row = record(value);
    const props = { ...row, ...record(row.props) };
    const ref = firstText(props.Designator, props.designator, props.ref);
    if (!ref || props['Global Net Name'] || props['Off-Page Connector Name']) continue;
    const sheetId = firstText(row.sheetId, row.pageUuid, props['Sheet UUID']);
    // An array offset is not a component identity. Keep references on separate sheets distinct.
    const id = firstText(row.primitiveId, row.id, Array.isArray(items) ? props['Unique ID'] : key)
      ?? '@ref:' + JSON.stringify([sheetId,ref]);
    const pins = row.pinInfoMap ?? row.pins;
    const sections = resistorSections(props, pins);
    components.push({ id, ref, sheetId, ...componentMetadata(props), ...(sections ? { resistorSections: sections } : {}) });
    if (!pins || typeof pins !== 'object') continue;
    for (const [pinKey, pinRaw] of Object.entries(pins)) {
      const pin = record(pinRaw);
      const signal = record(pin.net);
      const electricalName = firstText(pin.net, signal.name, pin.netName);
      const electricalId = firstText(pin.netId, signal.id);
      const pinNumber = firstText(pin.number, pin.pinNumber, record(pin.props)['Pin Number'], Array.isArray(pins) ? undefined : pinKey);
      if ((!electricalName && !electricalId) || !pinNumber) continue;
      const declaredScope = firstText(pin.netScope, signal.scope);
      const scope = sheetId && /^(local|sheet)$/i.test(declaredScope ?? '') ? 'sheet:' + sheetId : declaredScope;
      const netId = electricalId || (scope ? `${scope}:${electricalName}` : electricalName!);
      const net: Net = nets.get(netId) ?? { id: netId, name: '', endpoints: [] };
      if ((net.name && electricalName && net.name !== electricalName) || (net.scope && scope && net.scope !== scope))
        throw new Error('同一网络标识的名称或作用域冲突，请核对网表。');
      net.name ||= electricalName ?? '';
      net.scope ??= scope;
      const pinName = firstText(pin.name, pin.pinName);
      const existing = net.endpoints.find(endpoint => endpoint.componentId === id && endpoint.pin === pinNumber);
      if (!existing) net.endpoints.push({ componentId: id, pin: pinNumber, pinName });
      else if (existing.pinName && pinName && existing.pinName !== pinName)
        throw new Error('同一焊盘的引脚名称冲突，请核对网表。');
      else existing.pinName ??= pinName;
      nets.set(netId, net);
    }
  }
  return new CircuitIndex(components, [...nets.values()]);
}
