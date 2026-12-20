import type {Point} from './model';

// Layer 11 alone. Never use graphic endpoint tolerances on electrical tracks.
export type BorderPiece={points:Point[];tol:number;curved:boolean};
const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
export function borderPiece(path:unknown,width:unknown):BorderPiece|undefined{
  if(!Array.isArray(path)||path.length<4||path.length>80000)return;
  const tol=typeof width==='number'&&Number.isFinite(width)?Math.max(.02,Math.min(1.25,width/5)):.02;
  const points:Point[]=[];
  let curved=false;
  for(let i=0;i<path.length;){
    let token=path[i++],sweep=0;
    if(token==='L')continue;
    if(token==='Z'&&i===path.length&&points.length>2){points.push(points[0]);break;}
    if(token==='ARC'){
      const angle=path[i++];
      if(!points.length||!Number.isFinite(angle)||Math.abs(angle)>=360)return;
      sweep=angle*Math.PI/180;token=path[i++];
    }
    const x=token,y=path[i++];
    if(!Number.isFinite(x)||!Number.isFinite(y))return;
    if(Math.abs(sweep)>1e-5){
      const a=points.at(-1)!,h=.5/Math.tan(sweep/2);
      const cx=(a.x+x)/2-(y-a.y)*h,cy=(a.y+y)/2+(x-a.x)*h;
      const r=Math.hypot(a.x-cx,a.y-cy),start=Math.atan2(a.y-cy,a.x-cx);
      if(!Number.isFinite(r)||!r)return;
      // Use a sampled arc for containment and display. This is not a DRC outline.
      const count=Math.min(256,Math.ceil(Math.abs(sweep)*Math.max(9,Math.sqrt(r))));
      for(let j=1;j<count;j++){
        const t=start+sweep*j/count;
        points.push({x:cx+r*Math.cos(t),y:cy+r*Math.sin(t)});
      }
      curved=true;
    }
    points.push({x,y});
    if(points.length>40000)return;
  }
  if(points.length>1)return {points,tol,curved};
}

export function joinBorders(parts:BorderPiece[]){
  const loops:{polygon:Point[];exact:boolean}[]=[],open:Point[][]=[];
  if(parts.length>4000)return {loops,open,incomplete:true};
  const remaining=new Set<BorderPiece>();
  for(const p of parts){
    const d=gap(p.points[0],p.points.at(-1)!);
    if(p.points.length>3&&d<.01)loops.push({polygon:p.points,exact:!p.curved});
    else remaining.add(p);
  }
  // Endpoints must be mutual unique neighbours. A T or a second nearby contour
  // is an ambiguity, so keep the source strokes open in the preview.
  const ends=[...remaining].flatMap(p=>[p.points[0],p.points.at(-1)!].map((a,i)=>({p,a,i})));
  const links=new Map<number,number>();
  const match=(a:number,b:number)=>links.set(a,links.has(a)?-1:b);
  const order=ends.map((_,i)=>i).sort((a,b)=>ends[a].a.x-ends[b].a.x);
  for(let i=0;i<order.length;i++){
    const u=order[i],a=ends[u];
    for(let j=i+1;j<order.length;j++){
      const v=order[j],b=ends[v];
      if(b.a.x-a.a.x>a.p.tol)break;
      if(a.p===b.p&&a.p.points.length===2)continue;
      if(gap(a.a,b.a)<=Math.min(a.p.tol,b.p.tol)){match(u,v);match(v,u);}
    }
  }
  const peer=(i:number)=>{const j=links.get(i);return j!==undefined&&j>=0&&links.get(j)===i?j:-1;};
  const starts=ends.map((_,i)=>i).sort((a,b)=>Number(peer(a)>=0)-Number(peer(b)>=0));
  for(const start of starts){
    let u=start,exact=true;
    const polygon:Point[]=[];
    while(u>=0&&remaining.delete(ends[u].p)){
      const {i,p}=ends[u];
      if(p.curved)exact=false;
      const a=i?[...p.points].reverse():p.points;
      for(const point of a)if(!polygon.length||gap(polygon.at(-1)!,point)>.00001)polygon.push(point);
      const v=peer(u^1);
      if(v>=0&&gap(ends[u^1].a,ends[v].a)>.01)exact=false;
      u=v;
    }
    if(u===start&&polygon.length>3)loops.push({polygon,exact});
    else if(polygon.length)open.push(polygon);
  }
  return {loops,open,incomplete:!!open.length};
}
