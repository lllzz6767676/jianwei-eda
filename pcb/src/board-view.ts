import {type Part, type Point, type Box, type Track, bounds, rotate, offset, dist, dx,dy,mid,expand,intersects,toMM,padBox} from './model';
import {Study, type End, type Net, roles, stages} from './study';
import {type Target} from './protocol';
import {padLabel,side} from './readout';

type Boxed={part:Part;box:Box};
type Hit={key:string;text:string;target:Target};
type Mark={part?:Part;net?:Net;start?:End;peer?:End;route?:Set<string>};
const el=(id:string)=>document.getElementById(id)!;
const TAU=2*Math.PI;
const ruler=19;
const colors={top:'#fc353a',bottom:'#305bfe',inner:'#af64ef',silk:'#ffcb32',back:'#6cdbb3',via:'#bdbdc1'};
const layerKey=(n:number)=>n===1?'1':n===2?'2':'inner';
const copper=(n:number)=>n===1?colors.top:n===2?colors.bottom:colors.inner;
const fitBox=(b:Box):Point[]=>[{x:b.left,y:b.bottom},{x:b.right,y:b.top}];
// Work in mil, Y up. The transform to screen coordinates is applied once.
// The box is the local pad envelope, not an invented 3D body or courtyard.
function footprint(part:Part):Boxed{
  const pts:Point[]=[{x:0,y:0}];
  for(const a of part.pads){
    const q=rotate(offset(a,part),-part.angle);
    pts.push(...fitBox(padBox({...a,...q,angle:a.angle-part.angle})));
  }
  return {part,box:expand(bounds(pts),part.pads.length?7:30)};
}
function tracePath(t:Track){
  const path=new Path2D(),{a,b}=t;
  path.moveTo(a.x,a.y);
  if(Math.abs(t.arc)<.00001)path.lineTo(b.x,b.y);
  else{
    const sweep=t.arc*Math.PI/180,h=.5/Math.tan(sweep/2);
    const c={x:(a.x+b.x)/2-(b.y-a.y)*h,y:(a.y+b.y)/2+(b.x-a.x)*h};
    const angle=Math.atan2(a.y-c.y,a.x-c.x);
    path.arc(c.x,c.y,dist(a,c),angle,angle+sweep,sweep<0);
  }
  return path;
}
const labelTarget=(p:Part):Hit=>({key:'p'+p.id,text:p.ref+'  '+(p.model||p.footprint)+' · '+side(p),target:{id:p.id}});
const netTarget=(name:string):Hit=>({key:'n'+name,text:'网络  '+name,target:{net:name}});
function padTarget(e:End):Hit{
  return {key:'a'+e.pad.id,text:padLabel(e)+'  ·  '+(e.pad.net||'无网络'),target:{pad:e.pad.id}};
}
export class BoardView{
  private canvas=el('board') as HTMLCanvasElement;
  private ctx=this.canvas.getContext('2d')!;
  private s!:Study;
  private all!:Box;
  private footprints:Boxed[]=[];
  private wires:{track:Track;path:Path2D}[]=[];
  private labels:{box:Box;part:Part}[]=[];
  private selection:Mark={};
  private layers=new Set(['1','2','inner','labels','nets']);
  private origin={x:0,y:0};
  private zoom=1;
  private fitZoom=1;
  private w=0;
  private h=0;
  private dpr=1;
  private raf=0;
  private list='parts';
  private search=el('search') as HTMLInputElement;
  private drag?:{x:number;y:number;origin:Point;moved:boolean;pointer:number};
  private hover?:Hit;
  constructor(private select:(t:Target)=>void){
    new ResizeObserver(()=>this.resize()).observe(this.canvas);
    const c=this.canvas;
    c.addEventListener('wheel',e=>{
      e.preventDefault();
      this.zoomAt(Math.exp(-Math.max(-200,Math.min(200,e.deltaY))*.0025),this.position(e));
    },{passive:false});
    c.onpointerdown=e=>{
      if(e.button!==0&&e.button!==1||this.drag)return;
      c.setPointerCapture(e.pointerId);
      this.drag={...this.position(e),origin:this.origin,moved:false,pointer:e.pointerId};
      this.clearHover();
    };
    c.onpointercancel=c.onlostpointercapture=()=>{this.drag=undefined;c.style.cursor='crosshair';};
    c.onpointerleave=()=>this.clearHover();
    c.onpointermove=e=>{
      const q=this.position(e),p=this.world(q),drag=this.drag;
      el('cursor').textContent='X '+toMM(p.x).toFixed(2)+'   Y '+toMM(p.y).toFixed(2)+' mm';
      if(drag){
        if(e.pointerId!==drag.pointer)return;
        if(!drag.moved&&dist(q,drag)<4)return;
        drag.moved=true;
        c.style.cursor='grabbing';
        this.origin={x:drag.origin.x+(drag.x-q.x)/this.zoom,y:drag.origin.y+(q.y-drag.y)/this.zoom};
        this.draw();return;
      }
      const hit=this.hit(q),tip=el('hover');
      if(hit?.key!==this.hover?.key){this.hover=hit;this.draw();}
      c.style.cursor=hit?'pointer':'crosshair';
      tip.hidden=!hit;
      if(hit){
        tip.textContent=hit.text;
        tip.style.left=Math.max(ruler,Math.min(q.x+14,this.w-tip.offsetWidth-5))+'px';
        tip.style.top=Math.max(ruler,Math.min(q.y+17,this.h-tip.offsetHeight-5))+'px';
      }
    };
    c.onpointerup=e=>{
      const drag=this.drag;
      if(!drag||e.pointerId!==drag.pointer)return;
      this.drag=undefined;
      const point=this.position(e);
      if(!drag.moved&&dist(point,drag)<4&&e.button===0){
        const hit=this.hit(point);
        if(hit)this.select(hit.target);
      }
    };
    c.ondblclick=e=>{if(!this.hit(this.position(e)))this.fit();else this.zoomAt(1.7,this.position(e));};
    el('viewer').addEventListener('click',e=>{
      const b=(e.target as Element).closest('button');
      if(!b)return;
      const {layer,view}=b.dataset;
      if(layer){
        if(this.layers.has(layer))this.layers.delete(layer);else this.layers.add(layer);
        this.updateLayers();this.draw();
      }else if(view==='fit')this.fit();
      else if(view==='locate')this.locate();
      else if(view)this.zoomAt(view==='in'?1.35:1/1.35,this.center());
    });
    this.search.oninput=()=>this.drawItems();
    el('catalog').addEventListener('click',e=>{
      const b=(e.target as Element).closest('button');
      if(!b)return;
      if(b.dataset.list){this.list=b.dataset.list;this.drawItems();return;}
      if(b.dataset.id)this.select({id:b.dataset.id});
      if(b.dataset.net)this.select({net:b.dataset.net});
    });
  }
  private updateLayers(){
    document.querySelectorAll<HTMLButtonElement>('[data-layer]').forEach(b=>{
      b.setAttribute('aria-pressed',String(this.layers.has(b.dataset.layer!)));
      if(b.dataset.layer==='inner')b.hidden=!this.s.board.layers.some(t=>t>2);
    });
  }
  private resize(){
    const c=this.canvas;
    this.w=c.clientWidth;this.h=c.clientHeight;
    if(!this.w||!this.h)return;
    this.dpr=Math.min(3,window.devicePixelRatio||1);
    c.width=this.w*this.dpr;c.height=this.h*this.dpr;
    if(this.s)this.fit();
  }
  load(s:Study){
    this.s=s;
    this.selection={};this.drag=undefined;this.clearHover();
    this.search.value='';this.list='parts';
    this.layers=new Set(['1','2','inner','labels','nets']);this.updateLayers();
    const b=s.board;
    const pts:Point[]=b.outline?fitBox(b.outline):[];
    this.footprints=b.parts.map(footprint).sort((a,b)=>b.part.layer-a.part.layer||dx(b.box)*dy(b.box)-dx(a.box)*dy(a.box));
    for(const {part:p} of this.footprints){
      pts.push(p);
      for(const a of p.pads)pts.push(...fitBox(padBox(a)));
    }
    for(const t of b.tracks)pts.push(t.a,t.b);
    for(const v of b.vias)pts.push(v);
    this.all=expand(bounds(pts),20);
    this.wires=b.tracks.map(track=>({track,path:tracePath(track)})).sort((a,b)=>b.track.layer-a.track.layer);
    el('project').textContent=b.name;
    el('project').title=b.name;
    el('totals').textContent=s.pending.size?'待布局 '+s.pending.size+' 件':'走线 '+b.tracks.length+' 段  ·  过孔 '+b.vias.length;
    this.drawItems();
    this.resize();
  }
  private drawItems(){
    const dom=el('items'),s=this.s,key=this.search.value.trim().toLowerCase(),isPart=this.list==='parts';
    const match=(...values:string[])=>!key||values.join(' ').toLowerCase().includes(key);
    dom.replaceChildren();
    document.querySelectorAll<HTMLButtonElement>('[data-list]').forEach(b=>{
      b.setAttribute('aria-pressed',String(this.list===b.dataset.list));
      b.textContent=b.dataset.list==='parts'?'元件 '+s.parts.size:'网络 '+s.nets.size;
    });
    const group=(name:string,rows:HTMLButtonElement[])=>{
      if(!rows.length)return;
      const head=document.createElement('summary'),d=document.createElement('details');
      head.textContent=name+'  ('+rows.length+')';d.open=true;
      d.append(head,...rows);dom.appendChild(d);
    };
    const button=(id:string,name:string,info:string,desc:string)=>{
      const b=document.createElement('button'),title=document.createElement('b'),sub=document.createElement('span');
      b.dataset[isPart?'id':'net']=id;title.textContent=name;sub.textContent=info;b.title=desc;
      b.append(title,sub);return b;
    };
    if(isPart){
      for(const stage of stages)group(stage,s.steps.filter(p=>s.stage(p)===stage&&match(p.ref,p.model,p.value,p.footprint,roles[s.role(p)],...s.for(p).map(n=>n.name)))
        .map(p=>button(p.id,p.ref,roles[s.role(p)],p.ref+'  '+p.model+'  '+p.value)));
    }else{
      const all=[...s.nets.values()];
      for(const kind of new Set(all.map(n=>n.kind)))group(kind,all.filter(n=>n.kind===kind&&match(n.name,n.kind,...n.ends.map(e=>e.part.ref)))
        .map(n=>button(n.name,n.name,n.ends.length+' 脚',n.name)));
    }
    if(!dom.childElementCount)dom.textContent='没有匹配项';
    this.markItem(false);
  }
  private markItem(scroll:boolean){
    const {part,net,start}=this.selection;
    for(const b of el('items').querySelectorAll('button')){
      const hit=b.dataset.id?b.dataset.id===(part||start?.part)?.id:b.dataset.net===net?.name;
      b.toggleAttribute('data-current',hit);
      if(hit&&scroll&&b.offsetHeight)b.scrollIntoView({block:'nearest'});
    }
  }
  mark(m:Mark){
    this.selection=m;this.markItem(true);
    const {part,net,start,peer}=m;
    el('selected').textContent=start?padLabel(start)+'  ·  '+(net?.name||'无网络')+(peer?'  ↔  '+padLabel(peer):''):
      part?part.ref+'  ·  '+(part.model||part.footprint)+'  ·  '+side(part):net?.name||'';
    const p=start?.pad||part;
    if(p&&this.w&&this.h){
      const pt=this.screen(p);
      if(pt.x<ruler||pt.y<ruler||pt.x>this.w||pt.y>this.h)this.origin={x:p.x,y:p.y};
    }
    this.draw();
  }
  private locate(){
    const {part,net,start}=this.selection,p=part||start?.part;
    if(p)this.layers.add(layerKey(p.layer));
    if(net){this.layers.add('nets');for(const t of net.tracks)this.layers.add(layerKey(t.layer));}
    this.updateLayers();
    if(start)this.fit(expand(padBox(start.pad),96));
    else if(part)this.fit(expand(bounds([part,...part.pads]),72));
    else if(net){
      const pts=[...net.ends.map(e=>e.pad),...net.tracks.flatMap(t=>[t.a,t.b]),...net.vias];
      if(pts.length)this.fit(expand(bounds(pts),86));
    }
  }
  private fit(box=this.all){
    this.origin=mid(box);
    const scale=(b:Box)=>Math.max(.00001,Math.min((this.w-ruler-54)/dx(b),(this.h-ruler-64)/dy(b)));
    this.fitZoom=scale(this.all);
    this.zoom=scale(box);
    this.clearHover();this.draw();
  }
  private zoomAt(factor:number,q:Point){
    const p=this.world(q);
    this.zoom=Math.min(Math.max(10,this.fitZoom*12),Math.max(this.fitZoom*.32,this.zoom*factor));
    const delta=offset(p,this.world(q));
    this.origin={x:this.origin.x+delta.x,y:this.origin.y+delta.y};
    this.clearHover();this.draw();
  }
  private position(e:MouseEvent){const b=this.canvas.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top};}
  private center(){return {x:(this.w+ruler)/2,y:(this.h+ruler)/2};}
  private world(q:Point){const d=offset(q,this.center());return {x:this.origin.x+d.x/this.zoom,y:this.origin.y-d.y/this.zoom};}
  private screen(p:Point){const d=offset(p,this.origin),c=this.center();return {x:c.x+d.x*this.zoom,y:c.y-d.y*this.zoom};}
  private clearHover(){this.hover=undefined;el('hover').hidden=true;this.draw();}
  private hit(q:Point):Hit|undefined{
    if(q.x<ruler||q.y<ruler)return;
    const p=this.world(q),z=this.zoom;
    for(const item of this.labels){
      const b=item.box;
      if(q.x>=b.left&&q.x<=b.right&&q.y>=b.bottom&&q.y<=b.top)return labelTarget(item.part);
    }
    const visible=(part:Part)=>this.layers.has(layerKey(part.layer));
    let nearest:End|undefined,best=Infinity,under:Part|undefined;
    for(let i=this.footprints.length-1;i>=0;i--){
      const {part,box}=this.footprints[i],r=rotate(offset(p,part),-part.angle);
      if(r.x<box.left-4/z||r.x>box.right+4/z||r.y<box.bottom-4/z||r.y>box.top+4/z)continue;
      for(const a of part.pads){
        if(!visible(part)&&!a.drill)continue;
        const t=rotate(offset(p,a),-a.angle);
        if(Math.abs(t.x)>a.w/2+1.7/z||Math.abs(t.y)>a.h/2+1.7/z)continue;
        // A centre inside the real pad outranks the extra click margin.
        const score=dist(a,p)+(Math.abs(t.x)>a.w/2||Math.abs(t.y)>a.h/2?1e6:0);
        if(score<best){nearest={part,pad:a};best=score;}
      }
      if(!under&&visible(part)&&r.x>=box.left&&r.x<=box.right&&r.y>=box.bottom&&r.y<=box.top)under=part;
    }
    if(nearest)return padTarget(nearest);
    if(under)return labelTarget(under);
    if(!this.layers.has('nets'))return;
    for(const v of this.s.board.vias)if(v.net&&dist(p,v)<=v.diameter/2+2/z)return netTarget(v.net);
    const c=this.ctx;
    for(let i=this.wires.length-1;i>=0;i--){
      const {track:t,path}=this.wires[i];
      if(!t.net||!this.layers.has(layerKey(t.layer)))continue;
      if(!t.arc&&(Math.abs(p.x-(t.a.x+t.b.x)/2)>Math.abs(t.a.x-t.b.x)/2+t.width/2+3/z||
        Math.abs(p.y-(t.a.y+t.b.y)/2)>Math.abs(t.a.y-t.b.y)/2+t.width/2+3/z))continue;
      c.lineWidth=t.width+5/z;
      if(c.isPointInStroke(path,p.x,p.y))return netTarget(t.net);
    }
  }
  private draw(){
    if(this.raf)return;
    this.raf=requestAnimationFrame(()=>{this.raf=0;if(this.w&&this.s)this.paint();});
  }
  private grid(){
    const c=this.ctx,z=this.zoom,w=this.w,h=this.h;
    c.fillStyle='#07090e';c.fillRect(0,0,w,h);
    const step=[.001,.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,20,50,100,200,500,1000,2000,5000,10000].find(v=>v*z/.0254>=52)??1e5;
    const spacing=step/.0254*z/5;
    const base=this.screen({x:0,y:0});
    const axes=[{start:base.x,end:w},{start:base.y,end:h}].map(({start,end})=>{
      const pts:{v:number;px:number}[]=[];
      const first=Math.ceil((ruler-start)/spacing);
      for(let i=0;i<4096;i++){
        const px=Math.round(start+(first+i)*spacing);
        if(px>end)break;
        pts.push({v:first+i,px});
      }
      return pts;
    });
    for(const x of axes[0])for(const y of axes[1]){
      c.fillStyle=x.v%5===0&&y.v%5===0?'#696e7b':'#35394a';c.fillRect(x.px,y.px,1,1);
    }
    c.fillStyle='#f4f5f7';c.fillRect(0,0,w,ruler);c.fillRect(0,0,ruler,h);
    c.font='10px Arial';c.textAlign='center';
    for(let a=0;a<2;a++)for(const t of axes[a]){
      const major=t.v%5===0,len=major?6:3;
      c.fillStyle='#858a94';
      if(a)c.fillRect(ruler-len,t.px,len,1);
      else c.fillRect(t.px,ruler-len,1,len);
      if(major&&t.px>ruler+6){
        c.save();c.fillStyle='#555b66';
        if(a){c.translate(10,t.px);c.rotate(-Math.PI/2);}
        else c.translate(t.px,10);
        c.fillText(String(+((a?-1:1)*step*t.v/5).toFixed(3)),0,0);c.restore();
      }
    }
    c.fillStyle='#606d7d';c.fillText('mm',9,12);
  }
  private paint(){
    const c=this.ctx,z=this.zoom,b=this.s.board,{part,net,start,peer,route}=this.selection;
    const highlight=net?.name,hover=this.hover?.target;
    el('scale').textContent=Math.round(z/this.fitZoom*100)+'%';
    c.save();
    c.scale(this.dpr,this.dpr);this.grid();
    c.beginPath();c.rect(ruler,ruler,this.w-ruler,this.h-ruler);c.clip();
    c.save();
    const zero=this.screen({x:0,y:0});c.translate(zero.x,zero.y);c.scale(z,-z);c.lineCap='round';c.lineJoin='round';
    const o=b.outline;
    if(o){
      c.beginPath();
      if(o.openPath){for(const a of o.openPath)c.lineTo(a.x,a.y);}
      else if(o.polygon.length){for(const a of o.polygon)c.lineTo(a.x,a.y);c.closePath();}
      else c.roundRect(o.left,o.bottom,dx(o),dy(o),o.radius);
      if(!o.openPath){c.fillStyle='rgba(35,43,68,0.24)';c.fill();}
      c.strokeStyle=o.exact?'#c37be2':'#9769b0';c.lineWidth=1.5/z;c.stroke();
    }
    const hasWire=this.layers.has('nets');
    const bright=hover?.net||highlight;
    if(hasWire){
      for(const pass of bright?[false,true]:[false])for(const {track:t,path} of this.wires){
        if(!this.layers.has(layerKey(t.layer))||!!(bright&&bright===t.net)!==pass)continue;
        c.globalAlpha=bright&&!pass ? 0.23 : t.layer===2&&!pass ? 0.79 : 0.94;
        c.lineWidth=Math.max(t.width,1/z);
        if(pass){
          c.strokeStyle=route?.has(t.id)?'#f9fbff':'#fff399';c.lineWidth+=2.5/z;c.stroke(path);
          c.lineWidth-=2.5/z;
        }
        c.strokeStyle=copper(t.layer);c.stroke(path);
      }
      for(const via of b.vias){
        c.globalAlpha=bright&&bright!==via.net ? 0.4 : 1;
        c.fillStyle=bright&&bright===via.net?'#ffdd65':colors.via;
        c.beginPath();c.arc(via.x,via.y,Math.max(0,via.diameter/2),0,TAU);c.fill();
        c.fillStyle='#0b0d14';c.beginPath();c.arc(via.x,via.y,Math.max(0,via.drill/2),0,TAU);c.fill();
      }
    }
    c.globalAlpha=1;
    const active=part||start?.part;
    for(const {part:p,box} of this.footprints){
      if(!this.layers.has(layerKey(p.layer)))continue;
      const on=p===active||hover?.id===p.id;
      c.save();c.translate(p.x,p.y);c.rotate(p.angle*Math.PI/180);
      c.lineWidth=(on?2:1)/z;
      c.strokeStyle=on?'#56efff':p.layer===2?colors.back:colors.silk;
      c.fillStyle=on?'rgba(39,209,255,.12)':'rgba(10,15,24,.25)';
      c.globalAlpha=on ? 1 : bright ? 0.3 : 0.8;
      c.fillRect(box.left,box.bottom,dx(box),dy(box));c.strokeRect(box.left,box.bottom,dx(box),dy(box));c.restore();
    }
    // Keep copper contacts independently selectable even when their numbers repeat.
    for(const {part:p} of this.footprints)for(const a of p.pads){
      if(!a.drill&&!this.layers.has(layerKey(p.layer)))continue;
      const on=!!bright&&a.net===bright,chosen=a===start?.pad||a.id===hover?.pad;
      c.save();c.translate(a.x,a.y);c.rotate(a.angle*Math.PI/180);
      const w=Math.max(a.w,.5),h=Math.max(a.h,.5);
      c.globalAlpha=on||chosen||p===active||!bright ? 1 : 0.41;
      c.beginPath();c.roundRect(-w/2,-h/2,w,h,a.drill?Math.min(w,h)/2:Math.min(2,w/5,h/5));
      c.fillStyle=chosen?'#fff1a0':on?'#ffd24e':a.drill?'#4bc1c4':p.layer===1?'#ff464f':'#557eff';c.fill();
      c.lineWidth=(on?1.6:.8)/z;c.strokeStyle=on?'white':'#080d13';c.stroke();
      if(a.drill){
        c.fillStyle='#080d12';c.beginPath();c.arc(0,0,Math.min(w*.38,h*.38,a.drill/2),0,TAU);c.fill();
      }
      if(Math.min(w,h)*z>12&&a.num){
        c.rotate(-a.angle*Math.PI/180);
        c.scale(1/z,-1/z);c.fillStyle=a.drill?'white':on||chosen?'#44240a':'#fff';
        c.font='bold '+Math.min(12,Math.floor(Math.min(w,h)*z*.66))+'px Arial';
        c.textBaseline='middle';c.fillText(a.num,0,0,Math.min(w,h)*z*.86);
      }
      c.restore();
    }
    for(const a of [peer?.pad,start?.pad,this.s.pads.get(hover?.pad||'')?.pad]){
      if(!a)continue;
      const e=this.s.pads.get(a.id);
      if(!a.drill&&e&&!this.layers.has(layerKey(e.part.layer)))continue;
      c.strokeStyle=a===peer?.pad?'#ffde55':'#61f4ff';c.lineWidth=2/z;
      c.beginPath();c.arc(a.x,a.y,Math.max(a.w,a.h)/2+5/z,0,TAU);c.stroke();
    }
    c.restore();
    this.labels=[];
    if(this.layers.has('labels'))this.paintLabels(active);
    c.restore();
  }
  private paintLabels(active?:Part){
    const c=this.ctx,z=this.zoom;
    c.font='bold 12px Arial, "Microsoft YaHei"';c.textBaseline='middle';
    // Index pad bounds by horizontal strip so labels never become invisible
    // click targets over a pin, including dense packages and flipped parts.
    const strips=new Map<number,Box[]>();
    const addBlock=(box:Box)=>{
      for(let i=Math.max(0,Math.floor(box.bottom/24));i<=Math.min(this.h/24,Math.floor(box.top/24));i++){
        if(!strips.has(i))strips.set(i,[]);
        strips.get(i)!.push(box);
      }
    };
    const blocked=(box:Box)=>{
      for(let i=Math.floor(box.bottom/24);i<=Math.floor(box.top/24);i++)
        if(strips.get(i)?.some(b=>intersects(b,box)))return true;
      return false;
    };
    for(const {part:p} of this.footprints)if(this.layers.has(layerKey(p.layer))){
      for(const a of p.pads)addBlock(expand(bounds(fitBox(padBox(a)).map(v=>this.screen(v))),1));
    }
    const items=[...this.footprints].sort((a,b)=>Number(b.part===active)-Number(a.part===active)||b.part.pads.length-a.part.pads.length);
    for(const {part:p,box} of items){
      if(!this.layers.has(layerKey(p.layer)))continue;
      const on=p===active||p.id===this.hover?.target.id;
      const q=this.screen(p),w=Math.min(104,c.measureText(p.ref).width+7),h=16;
      const angle=p.angle*Math.PI/180;
      const sx=z*(Math.abs(Math.cos(angle))*dx(box)+Math.abs(Math.sin(angle))*dy(box))/2;
      const sy=z*(Math.abs(Math.cos(angle))*dy(box)+Math.abs(Math.sin(angle))*dx(box))/2;
      if(q.x+sx<0||q.x-sx>this.w||q.y+sy<0||q.y-sy>this.h)continue;
      const pos=[[q.x,q.y-sy-10],[q.x,q.y+sy+10],[q.x+sx+w/2+3,q.y],[q.x-sx-w/2-3,q.y]];
      if(p.pads.length>6&&Math.min(sx,sy)>38)pos.unshift([q.x,q.y]);
      if(on)pos.push([q.x,q.y-sy-28],[q.x,q.y+sy+28]);
      for(const [x,y] of pos){
        const rect={left:x-w/2,right:x+w/2,bottom:y-h/2,top:y+h/2};
        if(rect.left<ruler||rect.right>this.w||rect.bottom<ruler||rect.top>this.h)continue;
        if(blocked(rect))continue;
        const current=on?'#58efff':p.layer===2?colors.back:colors.silk;
        c.fillStyle=on?current:'rgba(4,6,11,.9)';
        c.fillRect(rect.left,rect.bottom,w,h);
        c.fillStyle=on?'#031528':current;c.fillText(p.ref,x,y+.6,w-5);
        this.labels.push({box:rect,part:p});addBlock(rect);break;
      }
      if(this.labels.length>=240)break;
    }
  }
}
