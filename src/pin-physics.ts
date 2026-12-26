import type {Net} from './circuit';
import {solveLinear,type DcPart} from './dc-solver';
import {Wiring,netLabel,rail,type Edge} from './rewire-graph';

// A rail is a boundary hypothesis, not a measured voltage. Control nets named
// after a supply must stay inside the circuit, even if they have a VCC prefix.
export function reference(n:Net,g?:Wiring){
  if(/(?:^|[_-])[!~#]?(?:EN|ENABLE|CE|OE|SENSE|DET|DETECT|MON|ADC|FB|PG|PGOOD|OK|FAULT|CTRL|SW|GOOD|DIV|MEAS|SDA|SCL|SCK|SDI|SDO|MISO|MOSI|CSB?|INT|IRQ|TXD?|RXD?|N?RST|RESET)\d*[!~#]?(?:$|[_-])/i.test(n.name))return;
  const power=/^(?:(?:[A-Z]{1,6}_?)?V(?:DD|CC)|V(?:DD|CC)(?:IO|INT|CORE|ANA|DIG|USB|PLL))\d*$/i;
  const ground=/^(?:(?:[A-Z]{1,6}_?)?(?:VSS|GND)|VSSIO)\d*$/i;
  const stated=rail(n);
  if(stated)return stated;
  if(power.test(n.name))return 'vcc';
  if(ground.test(n.name))return 'gnd';
  // A regulator output name alone could be an ordinary control. Require
  // a chip terminal and a local bypass to a named ground as corroboration.
  if(g&&/^(?:REG[NP]|V?REGOUT|V?LDO(?:OUT)?\d*)$/i.test(n.name)&&
    g.here(n.id).some(t=>/^(?:U|IC)\$?\d/i.test(t.part.ref)&&(!t.pin.pinName||t.pin.pinName.toUpperCase()===n.name.toUpperCase()))&&
    g.edges.get(n.id)?.some(e=>e.type==='C'&&rail(e.to.net)==='gnd'))return 'vcc';
  // An unnamed node fed to several power pins is also a conservative stop.
  // A single connector pin name is not enough to assign a rail.
  let supplies=0,grounds=0;
  for(const p of n.endpoints)if(p.pinName){
    if(power.test(p.pinName))supplies++;
    if(ground.test(p.pinName))grounds++;
  }
  if(supplies>=2&&!grounds)return 'vcc';
  if(grounds>=2&&!supplies)return 'gnd';
}
export type Influence={
  ohms:number;
  weights:{id:string;label:string;fraction:number}[];
  seconds?:number;
};
type Outcome={result:Influence;error?:never;floating?:never}|{result?:never;error:string;floating?:boolean};

// Reciprocity in a passive linear one-port. With all reference voltages
// zeroed, send a test current into the selected node. The fraction leaving
// each reference is its open-circuit voltage coefficient. No supply guess.
function port(g:Wiring,start:Net,omit?:string,closed?:string,taps?:Map<string,Edge>):Outcome{
  const boundary=new Map<string,Net>(),visited=new Set([start]),seen=new Set<string>();
  const circuit:DcPart[]=[];
  let capacitance=0,singlePole=true;
  for(const n of visited){
    if(g.cautions(n.id).uncertain)return {error:'装配或端点身份待核对。'};
    for(const e of g.edges.get(n.id)??[]){
      if(e.from.part.id===omit||seen.has(e.key))continue;
      if(e.type==='jumper'&&closed!==e.key){
        taps?.set(e.key,e);
        continue;
      }
      seen.add(e.key);
      const dest=e.to.net;
      if(e.type==='C'){
        if(n!==start||!reference(dest,g)||!e.value||e.value<=0)singlePole=false;
        else capacitance+=e.value;
        continue;
      }
      const r=e.type==='R'?e.value:0;
      if(r===undefined||!Number.isFinite(r)||r<0)return {error:e.from.part.ref+' 阻值不明，暂不算等效值。'};
      circuit.push({type:'R',id:e.key,a:n.id,b:dest.id,value:r});
      if(reference(dest,g))boundary.set(dest.id,dest);
      else visited.add(dest);
      if(visited.size>48||circuit.length>80||boundary.size>8)return {error:'偏置网络较大，请在直流求解中明确边界。'};
    }
  }
  if(!boundary.size)return {error:'没有追到固定参考端。',floating:true};
  for(const id of boundary.keys())circuit.push({type:'V',id:'v:'+id,a:id,b:null,value:0});
  const current=.001;
  circuit.push({type:'I',a:null,b:start.id,id:'test',value:current});
  const r=solveLinear(circuit);
  if(!r.ok)return {error:r.message};
  const ohms=r.nodes.get(start.id)!/current;
  const weights=[...boundary.values()].map(n=>({id:n.id,label:netLabel(g.ix,n),
    fraction:r.branches.get('v:'+n.id)!.amps/current}));
  if(!Number.isFinite(ohms)||ohms<0||weights.some(v=>!(v.fraction>=-1e-9&&v.fraction<=1+1e-9))||
      Math.abs(weights.reduce((sum,v)=>sum+v.fraction,0)-1)>1e-8)
    return {error:'参考端电流未通过自检。'};
  const seconds=capacitance*ohms;
  return {result:{ohms,weights:weights.filter(v=>v.fraction>1e-10),
    seconds:singlePole&&seconds>0&&Number.isFinite(seconds)?seconds:undefined}};
}

export function influence(g:Wiring,n:Net,preferred?:string){
  const taps=new Map<string,Edge>();
  const base=port(g,n,undefined,undefined,taps);
  const closed=base.result||base.floating?[...taps.values()].slice(0,4).map(e=>({
    ref:e.from.part.ref,contact:e.from.part.ref+'.'+e.from.pin.pin+' ↔ '+e.to.part.ref+'.'+e.to.pin.pin,
    after:port(g,n,undefined,e.key)
  })):[];
  const drop:{id:string;ref:string;after:Outcome}[]=[];
  if(base.result){
    const edges=new Map<string,Edge>();
    for(const e of g.edges.get(n.id)??[])if(e.type!=='jumper')edges.set(e.from.part.id,e);
    const ordered=[...edges].sort(([a],[b])=>Number(b===preferred)-Number(a===preferred));
    for(const [id,e] of ordered.slice(0,6)){
      // Re-extract after removal. Disconnected islands cannot load this node.
      drop.push({id,ref:e.from.part.ref,after:port(g,n,id)});
    }
  }
  return {base,drop,closed};
}
