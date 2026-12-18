import {toMM,type Pad,type Board,type Point} from '../pcb/src/model';
const NS='http://www.w3.org/2000/svg';
// Geometry only. Never infer a connection from pixels or from a shared color.
export function padView(board:Board,focus:Pad,route:Set<string>,whole:boolean,follow:(id:string)=>void){
  const svg=document.createElementNS(NS,'svg');
  const make=(tag:string,attrs:Record<string,string|number>)=>{
    const node=document.createElementNS(NS,tag);
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));
    svg.append(node);return node;
  };
  const points:Point[]=[focus];
  for(const p of board.parts)for(const a of p.pads)if(whole||a.net===focus.net)points.push(a);
  for(const s of board.tracks)if(whole||route.has(s.id))points.push(s.a,s.b);
  const local=!whole&&points.length>40;
  const bounds=(axis:'x'|'y')=>{
    let lo=focus[axis],hi=lo;
    for(const p of points){hi=Math.max(hi,p[axis]);lo=Math.min(lo,p[axis]);}
    return local?[focus[axis]-175,focus[axis]+175]:[lo-70,hi+70];
  };
  const [left,right]=bounds('x'),[bottom,top]=bounds('y');
  const unit=Math.max((right-left)/460,(top-bottom)/255);
  svg.setAttribute('viewBox',[left,-top,right-left,top-bottom].join(' '));
  svg.setAttribute('aria-label','PCB 顶视接线示意，圆点为焊盘，白圈标出当前脚');
  for(const pass of [0,1,2])for(const s of board.tracks){
    const rank=route.has(s.id)?2:s.net===focus.net?1:0;
    if(rank!==pass)continue;
    make('line',{x1:s.a.x,y1:-s.a.y,x2:s.b.x,y2:-s.b.y,'stroke-width':Math.max(s.width,unit*(rank?3:1)),
      'stroke-linecap':'round',stroke:['#274454','#dc9b45','#35e1c0'][rank]});
  }
  for(const via of board.vias.filter(v=>v.net===focus.net))make('circle',{cx:via.x,cy:-via.y,r:Math.max(3*unit,via.diameter/2),fill:'#0d2030',stroke:'#ffd188','stroke-width':unit});
  for(const p of board.parts)for(const a of p.pads){
    const hit=a.id===focus.id;
    const radius=Math.max(2*unit,Math.min(a.w,a.h)/2);
    const dot=make('circle',{cx:a.x,cy:-a.y,r:radius,fill:hit?'#fff':a.net===focus.net?'#ffc06c':'#627e8e'});
    const title=document.createElementNS(NS,'title');
    title.textContent=p.ref+'.'+a.num+' · '+(a.net||'无网络')+' · '+toMM(a.x).toFixed(2)+', '+toMM(a.y).toFixed(2)+' mm';
    dot.append(title);dot.setAttribute('data-pad',a.id);
    dot.addEventListener('click',()=>follow(a.id));
    if(hit)make('circle',{cx:a.x,cy:-a.y,r:radius+6*unit,fill:'none',stroke:'#fff','stroke-width':2*unit,'pointer-events':'none'});
  }
  return svg;
}
