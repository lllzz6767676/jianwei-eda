import {netLabel,resistText,type Wiring,type Edge,type Terminal} from './rewire-graph';
import type {Net,Endpoint} from './circuit';
import {reference} from './pin-physics';

// Identify a particular return path, never associate arbitrary channels of
// a multi-amplifier by matching the first OUT and IN- labels in a package.
export function feedback(g:Wiring,pin:Endpoint,n:Net){
  const group=g.parts.get(pin.componentId);
  if(!group||!/^(-IN|IN-)$/.test(pin.pinName?.toUpperCase()||'')||group[0].part.symbolConflict)return;
  const unique=(re:RegExp)=>{
    const hits=group.filter(t=>re.test(t.pin.pinName||''));
    return hits.length===1?hits[0]:undefined;
  };
  const input=unique(/^(?:IN\+|\+IN)$/i),out=unique(/^OUT$/i);
  if(!out||!input||!unique(/^(-IN|IN-)$/i)||new Set([n.id,input.net.id,out.net.id]).size!==3||
      reference(out.net,g)||g.cautions(out.net.id).uncertain||g.cautions(input.net.id).uncertain)return;
  const edges=g.edges.get(n.id)||[];
  const direct=edges.filter(e=>e.type==='R'&&e.to.net===out.net);
  if(!direct.length)return;
  const tag=(t:Terminal)=>t.part.ref+'.'+t.pin.pin;
  const ref=(e:Edge)=>e.from.part.ref;
  const names=direct.map(ref).join('、');
  const parallel=direct.length>1&&direct.every(e=>e.value&&e.value>0)?
    1/direct.reduce((sum,e)=>sum+1/e.value!,0):undefined;
  const returns=edges.flatMap(e=>{
    if(e.type!=='R'||e.to.net===out.net||g.cautions(e.to.net.id).uncertain)return [];
    const hops=g.edges.get(e.to.net.id)?.filter(t=>t.type==='jumper'&&t.to.net===out.net);
    if(hops?.length!==1||g.here(e.to.net.id).length!==2)return [];
    const arm=hops[0];
    const nc=/(?:^|[_ -])(?:NC[_ -]TRACE|NORMALLY[_ -]CLOSED)(?:$|[_ -])/i.test(arm.from.part.model||'');
    return [(nc?'焊桥标注提示可能默认接通，需核对铜桥。':'')+
      '若 '+tag(arm.from)+' 与 '+tag(arm.to)+' 接通，'+ref(e)+' 也接入反馈。'];
  });
  const intent=tag(out)+' 经 '+names+' 回到反相输入。若器件在线性放大区工作，这条负反馈会让两输入端的电压趋近。';
  const engineering='同相端 '+tag(input)+' 接 '+netLabel(g.ix,input.net)+'。'+
    (parallel?'若 '+names+' 均装配，这几条直接反馈支路并联约为 '+resistText(parallel)+'。':'')+returns.slice(0,2).join('');
  return {intent,engineering,input};
}
