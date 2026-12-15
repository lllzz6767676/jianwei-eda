export interface Component {
  id: string;
  ref: string;
  model: string;
  value?: string;
  partNumber?: string;
  description?: string;
  catalogName?: string;
  bareTestPad?: true;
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

export class CircuitIndex {
  readonly components: Map<string, Component>;
  readonly nets: Map<string, Net>;
  private readonly componentNets = new Map<string, Net[]>();

  constructor(components: Component[], nets: Net[]) {
    this.components = new Map(components.map(component => [component.id, component]));
    this.nets = new Map(nets.map(net => [net.id, net]));
    for (const net of this.nets.values()) {
      for (const componentId of new Set(net.endpoints.map(pin => pin.componentId))) {
        const connected = this.componentNets.get(componentId) ?? [];
        connected.push(net);
        this.componentNets.set(componentId, connected);
      }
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
  const flag=(v:unknown)=>String(v??'').trim().toLowerCase();
  const no=(v:unknown)=>['no','false','0','否'].includes(flag(v));
  const dnp=['dnp','dni','不贴装','不装配'].includes(flag(props.Value))||[props.DNP,props.DNI,props['Do Not Populate'],props['不贴装']].some(v=>['yes','1','true','是','dnp','dni'].includes(flag(v))) ||
    no(props.Populate) || ['dnp','dni','不贴装','不装配'].includes(flag(props.Assembly));
  const noBom=[props['Add into BOM'],props['Add to BOM'],props['BOM'],props['加入BOM']].some(no);
  const supplier = firstText(props.Supplier);
  const supplierCode = firstText(props['LCSC Part #'], props['LCSC Part Number'],
    !supplier || /LCSC|立创/i.test(supplier) ? props['Supplier Part'] : undefined);
  return {
    model: firstText(props['Manufacturer Part'], props['Manufacturer Part Number'], props.model, props.DeviceName, props.Name, props.Value) ?? '',
    value: firstText(props.Value),
    ...(dnp ? {excluded:'dnp' as const} : noBom ? {excluded:'no-bom' as const} : {}),
    partNumber: supplierCode && /^C[1-9]\d*$/i.test(supplierCode) ? supplierCode.toUpperCase() : undefined,
    description: firstText(props.Description, props['LCSC Part Name'], props.DeviceName, props.FootprintName),
    ...(firstText(props['LCSC Part Name']) && firstText(props.Description) ? { catalogName: firstText(props['LCSC Part Name']) } : {}),
    ...(/^TP(?:\d|_)/i.test(firstText(props.Designator) ?? '') && /^(?:TP|TESTPOINT)[_ -].*NO[_ -]?PASTE/i.test(firstText(props.FootprintName) ?? '') ? {bareTestPad:true as const} : {}),
    productUrl: firstText(props['LCSC URL'], props['Supplier Link'], props['Supplier URL'], props.Datasheet, props.Link),
  };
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
    const id = firstText(row.primitiveId, row.id, Array.isArray(items) ? props['Unique ID'] : key) ?? key;
    const sheetId = firstText(row.sheetId, row.pageUuid, props['Sheet UUID']);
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
      const net = nets.get(netId) ?? { id: netId, name: electricalName ?? '', scope, endpoints: [] };
      if (!net.endpoints.some(endpoint => endpoint.componentId === id && endpoint.pin === pinNumber)) {
        net.endpoints.push({ componentId: id, pin: pinNumber, pinName: firstText(pin.name, pin.pinName) });
      }
      nets.set(netId, net);
    }
  }
  return new CircuitIndex(components, [...nets.values()]);
}
