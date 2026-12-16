import type { CircuitIndex, Component, Net } from './circuit';
import { connections, isRegulator, isZeroOhm, kind, pinRole } from './explanations';
import { bridge, ground, high, id, label, logic, type Pin } from './branch-context';

type Flow = 'power' | 'signal' | 'bias';
type Edge = { part: Component; from: Pin; to: Pin; description: string };
type End = { part: Component; pin: Pin };
type Walk = { end: End; steps: Edge[] };
export interface Route {
  text: string;
  parts: string[];
  nets: string[];
}
export interface PathChange {
  flow: Flow;
  from: string;
  to: string;
  before: Route;
  after?: Route;
  state: 'lost' | 'parallel' | 'removed' | 'unknown';
  protected: boolean;
}
export interface PathImpact {
  refs: string[];
  changes: PathChange[];
  limited: boolean;
}

const powerNet = (p: Pin) => high(p) || /^(?:V(?:IN|BAT|CC|DD)|VBUS|[APD]VDD|VUSB)(?:[_-].+)?$/i.test(p.net.name);
const supplyPin = /^(?:VCC|VDD|VDDIO|VIO|AVDD|DVDD|PVDD|VDDA|VIN|VBAT|VBUS)(?:[@_]?\d+)?$/;
const ambiguous = /(?:DNP|DNI|未装|不装|NO[_ -]?POP|NOT[_ -]?FITTED)/i;
const port = (c: Component) => ['usb','header'].includes(kind(c)) ||
  /^(?:J|JP|CONN?|CN|X)\d+$/i.test(c.ref) && /HEADER|TERMBLOCK|USB|BATT|JST|CONN|I2C_STANDARD|M0\d\b/i.test(id(c));
const tag = (x: End) => x.part.ref + '.' + x.pin.endpoint.pin;
const title = (p: Pin) => p.net.name || p.net.id;
const reverse = (e: Edge): Edge => ({...e, from:e.to, to:e.from});

function add<T>(map: Map<Net,T[]>, net: Net, value: T) {
  const list = map.get(net) ?? [];
  list.push(value);
  map.set(net,list);
}

// Nets are vertices. Passing through a package always requires an explicit
// pair of terminals. Supply edges and AC/signal edges never share a search.
class Graph {
  forward = new Map<Net,Edge[]>();
  back = new Map<Net,Edge[]>();
  sources = new Map<Net,End[]>();
  sinks = new Map<Net,End[]>();
  links: Edge[] = [];
  connect(edge: Edge, both = false) {
    this.links.push(edge);
    const arc = (e: Edge) => {
      add(this.forward,e.from.net,e);
      add(this.back,e.to.net,reverse(e));
    };
    arc(edge);
    if (both) arc(reverse(edge));
  }
}

function topology(index: CircuitIndex) {
  const power = new Graph(), signal = new Graph(), bias: Edge[] = [];
  const rails = new Set<Net>(), invalid = new Set<string>(), names = new Map<string,number>();
  for (const c of index.components.values()) names.set(c.ref,(names.get(c.ref) ?? 0)+1);
  const parts = [];
  const conductors=new Map<Net,Net[]>();
  for (const part of index.components.values()) {
    if (part.excluded || ambiguous.test([part.model,part.value].join(' ')) || bridge(part)) continue;
    const pins = connections(index,part);
    if (names.get(part.ref)! > 1 || new Set(pins.map(p=>p.endpoint.pin)).size !== pins.length) {
      invalid.add(part.id);
      continue;
    }
    const chip = logic(part), reg = isRegulator(part), connector = port(part);
    for (const p of pins) {
      if (powerNet(p) || (chip && supplyPin.test(label(p))) ||
          (reg && ['vin','vout'].includes(pinRole(part,p.endpoint) ?? ''))) rails.add(p.net);
    }
    const type=kind(part),bead=/FERRITE[_ -]?BEAD|磁珠/i.test(id(part));
    const link=type==='fuse'?'保险丝':bead?'磁珠':type==='resistor'&&isZeroOhm(part)?'零欧电阻':'';
    if (!part.resistorSections&&!chip&&link&&pins.length===2&&!pins.some(ground)) {
      add(conductors,pins[0].net,pins[1].net);
      add(conductors,pins[1].net,pins[0].net);
    }
    parts.push({part,pins,chip,reg,connector,type,bead,link});
  }
  // Propagate rail membership through unnamed fuse/bead segments as well.
  for (const net of rails) for (const next of conductors.get(net)??[]) rails.add(next);
  for (const {part,pins,chip,reg,connector,type,bead,link} of parts) {
    if (reg) {
      const one = (role:string) => {
        const group=pins.filter(p=>pinRole(part,p.endpoint)===role);
        return group.length && group.every(p=>p.net===group[0].net) ? group[0] : undefined;
      };
      const from=one('vin'),to=one('vout');
      if (from && to && from.net!==to.net && !ground(from) && !ground(to) &&
        pins.some(p=>ground(p) && /^(?:GND|VSS|AGND|PGND)(?:[@_]?\d+)?$/.test(label(p)))) {
        power.connect({part,from,to,description:'稳压'});
      }
      continue;
    }
    const [a,b]=pins;
    if (pins.length===2 && a.net!==b.net && !part.resistorSections && !chip &&
        (type==='resistor' || type==='fuse' || bead)) {
      const rail=pins.find(p=>rails.has(p.net)||ground(p));
      const line=pins.find(p=>!rails.has(p.net)&&!ground(p));
      if (link && !pins.some(ground))
        power.connect({part,from:a,to:b,description:link},true);
      if (!rail) signal.connect({part,from:a,to:b,description:link||'串接电阻'},true);
      else if (line && !link) bias.push({part,from:rail,to:line,description:'电阻支路'});
      continue;
    }
    for (const pin of pins) {
      if (ground(pin) || /^(?:N[.]?C[.]?|DNU|GND|VSS|SHIELD|PAD|EP)$/.test(label(pin))) continue;
      const end={part,pin};
      if (rails.has(pin.net)) {
        // Ordinary VCC header pins may be outputs. Only take identifiable
        // input ports as possible entry points, never every tap on a rail.
        if ((connector || /^(?:BATTERY|电池)/i.test(part.model)) &&
          (/^(?:VIN|VBUS|VBAT|VUSB|V_BAT|V_IN)(?:[_-].*)?$/i.test(title(pin)) ||
           /^(?:VIN|VBUS|VBAT|VUSB)$/.test(label(pin)) || /电源输入|POWER INPUT/i.test(id(part)))) {
          add(power.sources,pin.net,end);
        }
        if (chip && supplyPin.test(label(pin))) add(power.sinks,pin.net,end);
      } else if (chip || connector || type==='led') {
        add(signal.sources,pin.net,end);
        add(signal.sinks,pin.net,end);
      }
    }
  }
  return {power,signal,bias,invalid};
}

function route(start:End|undefined, steps:Edge[], end:End): Route {
  const describe=(e:End)=>tag(e)+(e.pin.endpoint.pinName && e.pin.endpoint.pinName!==e.pin.endpoint.pin?' ('+e.pin.endpoint.pinName+')':'');
  const first=steps[0]?.from ?? end.pin;
  const text=start ? [describe(start),title(first)] : [title(first)];
  for (const e of steps) text.push(e.part.ref+'.'+e.from.endpoint.pin+' → '+e.part.ref+'.'+e.to.endpoint.pin+' · '+e.description,title(e.to));
  text.push(describe(end));
  return {text:text.join('  ›  '), parts:[...(start?[start.part.id]:[]),...steps.map(e=>e.part.id),end.part.id],
    nets:[first,...steps.map(e=>e.to)].map(p=>p.net.id)};
}

/** Recompute reachability after dropping all proposed parts at once. No
 * change to net membership, no traversal across chips, supplies or DNP pads.
 * A search hitting a bound must never turn into a claim that a path is cut. */
export function pathImpact(index: CircuitIndex, targets: ReadonlySet<string>, keep: ReadonlySet<string> = new Set()): PathImpact {
  const refs=[...index.components.values()].filter(c=>targets.has(c.id)).map(c=>c.ref);
  const changes:PathChange[]=[];
  if (!refs.length) return {refs,changes,limited:false};
  const {power,signal,bias,invalid}=topology(index);
  let limited=invalid.size>0, budget=15000;
  const seen=new Set<string>();
  const search=(g:Graph, net:Net, backwards:boolean, removed:ReadonlySet<string>, stop?:Net) => {
    const queue=[{net,steps:[] as Edge[]}], visited=new Set([net]);
    const walks:Walk[]=[];
    let incomplete=false;
    const edges=backwards?g.back:g.forward, ends=backwards?g.sources:g.sinks;
    for (const at of queue) {
      if (budget--<=0) {incomplete=true;break;}
      for (const end of ends.get(at.net)??[]) {
        if (removed.has(end.part.id)) continue;
        if (walks.length>=48) {incomplete=true;break;}
        walks.push({end,steps:backwards?at.steps.map(reverse).reverse():at.steps});
      }
      if (walks.length>=48) {incomplete=true;break;}
      for (const e of edges.get(at.net)??[]) {
        if (removed.has(e.part.id)||visited.has(e.to.net)||e.to.net===stop) continue;
        if (at.steps.length>=10 || queue.length>=192) {incomplete=true;continue;}
        visited.add(e.to.net);
        queue.push({net:e.to.net,steps:[...at.steps,e]});
      }
    }
    limited ||= incomplete;
    return {walks,incomplete};
  };
  const evaluate=(flow:Flow, start:End|undefined, steps:Edge[], end:End)=>{
    if (budget--<=0 || changes.length>=96) {limited=true;return;}
    if (start?.part===end.part) return;
    const before=route(start,steps,end);
    if (new Set(before.nets).size!==before.nets.length || new Set(before.parts).size!==before.parts.length) return;
    const left=start?tag(start):title(steps[0].from), right=tag(end);
    const key=JSON.stringify([flow,...(flow==='signal'?[left,right].sort():[left,right]),...(!start?[steps[0].from.net.id]:[])]);
    if (seen.has(key)) return;
    seen.add(key);
    let after:Route|undefined, uncertain=false;
    const terminal=targets.has(end.part.id)||!!(start&&targets.has(start.part.id)&&flow==='signal');
    if (!terminal) {
      if (flow==='bias') {
        // A bias resistor is not a general-purpose bridge to every other
        // signal sharing the same supply. Require the original reference net.
        uncertain=invalid.size>0;
        for (const alt of bias) {
          if (targets.has(alt.part.id)||alt.from.net!==steps[0].from.net) continue;
          const rest=search(signal,alt.to.net,false,targets);
          uncertain ||= rest.incomplete;
          const match=rest.walks.find(w=>w.end===end);
          if (match) { after=route(undefined,[alt,...match.steps],end);break; }
        }
      } else {
        const remaining=search(flow==='power'?power:signal,end.pin.net,true,targets);
        uncertain=remaining.incomplete||invalid.size>0;
        const alt=remaining.walks.find(w=>flow==='power' ? w.end.part!==end.part :
          w.end.part===start?.part && w.end.pin.endpoint.pin===start.pin.endpoint.pin);
        if (alt) after=route(alt.end,alt.steps,end);
      }
    }
    changes.push({flow,from:left,to:right,before,after,state:terminal?'removed':after?'parallel':uncertain?'unknown':'lost',
      protected:keep.has(end.part.id)||!!(start&&keep.has(start.part.id))});
  };
  const empty=new Set<string>();
  for (const [flow,g] of [['power',power],['signal',signal]] as const) {
    for (const edge of g.links) {
      if (budget<=0||changes.length>=96) {limited=true;break;}
      if (!targets.has(edge.part.id)) continue;
      const skip=new Set([edge.part.id]);
      const left=search(g,edge.from.net,true,skip,edge.to.net);
      const right=search(g,edge.to.net,false,skip,edge.from.net);
      for (const a of left.walks) for (const b of right.walks) evaluate(flow,a.end,[...a.steps,edge,...b.steps],b.end);
      if (flow==='power'&&edge.description!=='稳压') {
        const other=search(g,edge.to.net,true,skip,edge.from.net);
        const dest=search(g,edge.from.net,false,skip,edge.to.net);
        for (const a of other.walks) for (const b of dest.walks) evaluate(flow,a.end,[...a.steps,reverse(edge),...b.steps],b.end);
      }
    }
    for (const list of g.sinks.values()) for (const end of list) {
      if (!targets.has(end.part.id)||budget<=0) continue;
      for (const w of search(g,end.pin.net,true,empty).walks) evaluate(flow,w.end,w.steps,end);
    }
    if (flow==='power') for (const list of g.sources.values()) for (const start of list) {
      if (!targets.has(start.part.id)||budget<=0) continue;
      for (const w of search(g,start.pin.net,false,empty).walks) evaluate(flow,start,w.steps,w.end);
    }
  }
  for (const edge of bias) {
    if (!targets.has(edge.part.id) || budget<=0) continue;
    for (const w of search(signal,edge.to.net,false,empty).walks) evaluate('bias',undefined,[edge,...w.steps],w.end);
  }
  const rank=(c:PathChange)=>Number(!c.protected)*8+(['lost','unknown','parallel','removed'].indexOf(c.state))*2+Number(c.flow!=='power');
  changes.sort((a,b)=>rank(a)-rank(b));
  return {refs,changes:changes.slice(0,12),limited:limited||changes.length>12||budget<=0};
}
