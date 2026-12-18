import { type Board, type Point, type Track, dist } from './model';
import type { Target } from './protocol';

export type Hit={primitiveId:string;primitiveType?:string;parentComponentPrimitiveId?:string;net?:string};
type Contact=Point & {net:string;parent?:string};
const wireTypes=new Set(['track','line','arc','via']);
const isWire=(h:Hit)=>wireTypes.has(h.primitiveType?.toLowerCase()||'');

function onCenterline(p:Point,t:Track){
  if(t.arc)return dist(p,t.a)<.01||dist(p,t.b)<.01;
  const x=t.b.x-t.a.x,y=t.b.y-t.a.y;
  const k=Math.max(0,Math.min(1,((p.x-t.a.x)*x+(p.y-t.a.y)*y)/(x*x+y*y||1)));
  return Math.hypot(p.x-t.a.x-k*x,p.y-t.a.y-k*y)<.01;
}

// Build once per analysis. Looking up a snap never scans all routes or re-reads the file.
export class RouteIndex {
  private contacts=new Map<string,Contact>();
  private tracks=new Map<string,Track>();
  private parts=new Set<string>();
  private nets=new Set<string>();
  constructor(board:Board){
    for(const part of board.parts){
      this.parts.add(part.id);
      for(const pin of part.pads){
        this.contacts.set(pin.id,{x:pin.x,y:pin.y,net:pin.net,parent:part.id});
        if(pin.net)this.nets.add(pin.net);
      }
    }
    for(const v of board.vias)if(v.net){this.contacts.set(v.id,v);this.nets.add(v.net);}
    for(const t of board.tracks)if(t.net){this.tracks.set(t.id,t);this.nets.add(t.net);}
  }
  selected(hit:Hit):Target|undefined{
    const id=hit.primitiveId;
    if(this.parts.has(id))return {id};
    const pin=this.contacts.get(id);
    const net=pin?.net||this.tracks.get(id)?.net||hit.net;
    if(net&&this.nets.has(net))return {net};
    const parent=pin?.parent||hit.parentComponentPrimitiveId;
    if(parent&&this.parts.has(parent))return {id:parent};
  }
  snapped(p:Point,hit:Hit){
    const id=hit.primitiveId,pin=this.contacts.get(id),track=this.tracks.get(id);
    // In 4.1.128 getAllPins rounds to 0.1 mil, while the cursor keeps full precision.
    // A wide pad/track under the pointer alone is not a snap.
    const net=pin&&Math.abs(pin.x-p.x)<=.051&&Math.abs(pin.y-p.y)<=.051?pin.net:
      track&&onCenterline(p,track)?track.net:undefined;
    return net&&(!hit.net||hit.net===net)?net:undefined;
  }
  committed(items:Hit[],preferred?:string){
    // Desktop 4.1 sends Track IDs without a net, sometimes several at once.
    // Resolve them against the *new* board. Never pick an arbitrary net from a batch.
    const names=new Set<string>();
    for(const h of items){
      if(!isWire(h))continue;
      const net=this.tracks.get(h.primitiveId)?.net||this.contacts.get(h.primitiveId)?.net||
        (h.net&&this.nets.has(h.net)?h.net:undefined);
      if(!net||h.net&&net!==h.net)return;
      names.add(net);
    }
    if(names.size===1)return [...names][0];
    if(preferred&&names.has(preferred))return preferred;
  }
}

const whole=(v:number)=>Math.abs(v-Math.round(v))<1e-6;

// While routing the editor can also align the cursor with the *previous* pad.
// A crossing directly above that pad can look just like a new starting point.
export class SnapCursor {
  private point?:Point;
  private at=0;
  private pending?:string;
  private shown?:string;
  private origin?:Point & {net:string};
  private wait=false;
  constructor(private index:RouteIndex,private isDimmed?:()=>Promise<boolean|undefined>){}
  reset(){
    this.pending=this.shown=undefined;
    this.origin=undefined;
  }
  async sample(p:Point|undefined,hitAt:(p:Point)=>Promise<Hit|undefined>,now:number){
    if(!p){this.point=undefined;this.pending=this.shown=undefined;return;}
    const grid=whole(p.x)&&whole(p.y);
    if(!this.point||this.point.x!==p.x||this.point.y!==p.y){
      this.point={x:p.x,y:p.y};this.at=now;this.pending=undefined;
      this.wait=grid;
      const hit=await hitAt(p);
      this.pending=hit&&this.index.snapped(p,hit);
      const from=this.origin;
      if(from&&this.pending&&this.pending!==from.net){
        const dx=Math.abs(from.x-p.x),dy=Math.abs(from.y-p.y);
        const aligned=(dx<.001&&whole(p.y))||(dy<.001&&whole(p.x))||
          (Math.abs(dx-dy)<.001&&(whole(p.x)||whole(p.y)));
        if(grid||aligned){
          const dim=await this.isDimmed?.();
          if(dim===true||(dim===undefined&&aligned&&!grid))this.pending=undefined;
          if(dim===false)this.wait=false;
        }
      }
      if(!this.pending)this.shown=undefined;
    }
    if(!this.pending||this.pending===this.shown)return;
    if(this.wait&&now-this.at<45)return;
    this.shown=this.pending;
    this.origin={...this.point,net:this.shown};
    return this.shown;
  }
}

// A negative hint only. 4.1.128 dims the silkscreen while a trace is being
// drawn. Unknown themes, hidden silkscreen or too few samples yield no hint.
export function dimmedSilk(rgb:Uint8ClampedArray,color:string){
  if(!/^#[0-9a-f]{6}$/i.test(color))return;
  const full=parseInt(color.slice(1),16),dim=(full&0xfcfcfc)>>>2;
  if(full===dim)return;
  let light=0,dark=0;
  for(let i=0;i<rgb.length;i+=4){
    const pixel=(rgb[i]<<16)|(rgb[i+1]<<8)|rgb[i+2];
    if(pixel===full)light++;
    if(pixel===dim)dark++;
  }
  if(dark>=12&&dark>light*5)return true;
  if(light>=12&&light>dark*5)return false;
}
