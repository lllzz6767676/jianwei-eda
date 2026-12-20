import {Pad,Point,Track,wireLength,atPadEnd,dist} from './model';
import type {Net} from './study';

// Follow only endpoints that meet on the same layer. Only an explicit via
// connects layers. Do not bridge polygon pours, gaps, pad interiors or splits.
export function linePath(n:Net,from:Pad,layer:number,to:Pad,endLayer:number,sameLayerOnly=false){
  if(!n.tracks.length||n.tracks.length>3500||from.net!==n.name||to.net!==n.name)return;
  if(sameLayerOnly&&layer!==endLayer)return;
  const key=(p:Point,l:number)=>[l,p.x,p.y].join('/');
  type Link={to:string;len:number;t?:Track};
  const graph=new Map<string,Link[]>(),start='start',end='end';
  const terminals=[{id:start,pad:from,layer,center:new Set<string>(),offset:new Set<string>()},
    {id:end,pad:to,layer:endLayer,center:new Set<string>(),offset:new Set<string>()}];
  const connect=(a:string,b:string,len:number,t?:Track)=>{
    for(const [u,v] of [[a,b],[b,a]]){
      if(!graph.has(u))graph.set(u,[]);
      graph.get(u)!.push({to:v,len,t});
    }
  };
  for(const t of n.tracks){
    if(sameLayerOnly&&t.layer!==layer)continue;
    connect(key(t.a,t.layer),key(t.b,t.layer),wireLength(t),t);
    for(const p of [t.a,t.b]){
      for(const pin of terminals){
        if((t.layer===pin.layer||pin.pad.drill)&&atPadEnd(p,pin.pad))
          (dist(p,pin.pad)<.15?pin.center:pin.offset).add(key(p,t.layer));
      }
    }
  }
  // Prefer an actual centre connection. A short last segment inside a pad
  // must not disappear just because its other endpoint is also close.
  for(const pin of terminals)for(const k of pin.center.size?pin.center:pin.offset)connect(pin.id,k,0);
  if(!sameLayerOnly)for(const via of n.vias){
    const a=key(via,1),b=key(via,2);
    if(graph.has(a)&&graph.has(b))connect(a,b,0);
  }
  const scores=new Map([[start,0]]),prev=new Map<string,{node:string;t?:Track}>(),next=new Set([start]);
  while(next.size){
    let u='',d=Infinity;
    for(const v of next)if(scores.get(v)!<d){u=v;d=scores.get(v)!;}
    if(u===end)break;
    next.delete(u);
    for(const e of graph.get(u)||[]){
      if((scores.get(e.to)??Infinity)<=d+e.len)continue;
      scores.set(e.to,d+e.len);next.add(e.to);prev.set(e.to,{node:u,t:e.t});
    }
  }
  if(!scores.has(end))return;
  const segments=new Set<string>();
  let u=end;
  while(u!==start){
    const step=prev.get(u)!;
    if(step.t)segments.add(step.t.id);
    u=step.node;
  }
  return {segments,length:scores.get(end)!};
}
