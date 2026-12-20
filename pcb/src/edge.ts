import { Box, Outline, Part, Point, Pose, angle, dx, dy, envelope, expand, fits, intersects, rotate, padBox } from './model';

// All coordinates are in mil. The normal points out of the mating face.
// Infer the local direction from the row of rear SMD contacts, not the
// designator, rotation alone, or nets on the symmetric shield tabs.
export type Port={kind:'usb'|'bent';normal:number;front:number;target:number;known:boolean};
export type Face={x:number;y:number;side:string;gap:number;over:number};
export function portOf(p:Part):Port|undefined {
  const label=[p.model,p.footprint,p.value].join(' ');
  if(/DZ254W-11-04-65/i.test(label)&&p.pads.length===4&&p.pads.every(a=>a.drill)){
    // Horizontal SWD header in the example. The plastic base occupies local
    // y=50..150, the metal tails continue out to y=386.
    return {kind:'bent',normal:p.layer===2?270:90,front:150,target:158,known:true};
  }
  if(!/USB|TYPE[\s_-]?C/i.test(p.ref+' '+label)||/立贴|立式|垂直|vertical|top.entry/i.test(label))return;
  const contacts=p.pads.filter(a=>!a.drill),feet=p.pads.filter(a=>a.drill);
  if(contacts.length<4||feet.length<2)return;
  const local=contacts.map(a=>rotate({x:a.x-p.x,y:a.y-p.y},-p.angle));
  const center=local.reduce((v,a)=>({x:v.x+a.x/local.length,y:v.y+a.y/local.length}),{x:0,y:0});
  const ax=Math.abs(center.x)>Math.abs(center.y)?'x':'y';
  const depth=Math.abs(center[ax]);
  if(depth<10||local.some(v=>Math.abs(v[ax]-center[ax])>6))return;
  const normal=ax==='x'?center.x>0?180:0:center.y>0?270:90;
  // C2765186, drawing p.1 and footprint layer 48: front at -196.884
  // relative to the origin. The example's 180 mil inset is a starting
  // position (0.43 mm projection), not a manufacturer-specified board edge.
  const known=/2MD[\s_(-]*073/i.test(label)&&contacts.length===12&&feet.length===4&&
    Math.abs(depth-93.505)<1&&Math.max(...local.map(v=>Math.abs(v[ax==='x'?'y':'x'])))<128;
  if(known)return {kind:'usb',normal,front:196.884,target:180,known:true};
  // Other horizontal sockets have no calibrated shell. Show only an edge
  // suggestion derived from the pad envelope. No direct write.
  const face=faceAt(p,{normal},envelope(p));
  const target=face.gap+10;
  return {kind:'usb',normal,front:target,target,known:false};
}

export function faceAt(pos:Pose,port:Pick<Port,'normal'> & Partial<Pick<Port,'front'>>,o:Box):Face{
  const quadrant=Math.round(angle(pos.angle+port.normal)/90)%4;
  const [x,y]=[[1,0],[0,1],[-1,0],[0,-1]][quadrant];
  const gap=[o.right-pos.x,o.top-pos.y,pos.x-o.left,pos.y-o.bottom][quadrant];
  return {x,y,side:['右','上','左','下'][quadrant],gap,over:(port.front??0)-gap};
}
export function extendFace(b:Box,v:Point,f:Face,d:number){
  const r={...b};
  if(f.x>0)r.right=Math.max(b.right,v.x+d);
  if(f.x<0)r.left=Math.min(b.left,v.x-d);
  if(f.y>0)r.top=Math.max(b.top,v.y+d);
  if(f.y<0)r.bottom=Math.min(b.bottom,v.y-d);
  return r;
}
// Include the connector body and a half-pitch end allowance for header
// housings. Do not let later components consume an earlier port's opening.
export function occupied(p:Part){
  let b=envelope(p);
  if(p.pads.length>=2&&p.pads.every(a=>a.drill)&&Math.min(dx(b),dy(b))<95){
    const span=Math.max(dx(b),dy(b)),pitch=(span-Math.min(dx(b),dy(b)))/(p.pads.length-1);
    if(pitch>=68&&pitch<=110)b=expand(b,Math.max(0,(pitch-Math.min(dx(b),dy(b)))/2));
  }
  const port=portOf(p);
  return port?extendFace(b,p,faceAt(p,port,b),port.front):b;
}
export type Block={ref:string;box:Box;part?:Part};
export function portCheck(p:Part,port:Port,o:Outline,blocks:Block[]){
  const f=faceAt(p,port,o),box=occupied(p);
  const corridor=expand(extendFace(box,p,f,f.gap),6);
  const holes=p.pads.filter(a=>a.drill).map(padBox);
  const hits=blocks.filter(t=>intersects(corridor,t.box)&&(!t.part||t.part.layer===p.layer||
    t.part.pads.some(a=>a.drill)||holes.some(b=>intersects(expand(b,6),t.box))));
  const diagonal=Math.abs(Math.sin((p.angle+port.normal)*Math.PI/90))>.001;
  let issue='';
  if(!o.exact||o.polygon.length)issue='需在编辑器核对实际板边与开口';
  else if(diagonal)issue='插口需垂直朝向板外';
  else if(!fits(o,expand(envelope(p),3)))issue='焊盘超出板框或过于靠边';
  else if(hits.length){
    const names=[...new Set(hits.map(t=>t.ref))].slice(0,3).join('、');
    issue=names+' 与'+f.side+'侧插拔预留区重叠，核对外壳和安装间隙';
  }
  else if(port.kind==='usb'&&port.known&&f.over<-.5)issue='插口缩在板内，核对'+f.side+'侧能否插线';
  else if(port.kind==='usb'&&port.known&&f.over>40)issue='插口伸出较多，核对面板开口';
  else if(!port.known&&Math.abs(f.gap-port.target)>10)issue='请将插口朝向板外并靠近板边';
  else if(port.kind==='bent'&&f.gap>210)issue='弯排针应朝向板外并靠近板边';
  return {f,issue,hits,box};
}
