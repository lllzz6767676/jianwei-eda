import type {CircuitIndex} from './circuit';
import {netLabel} from './rewire-graph';
import type {Point,Reading,Step,Trace} from './pin-reading';

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
// Render witnessed paths as separate rows. Repeating the same part along two
// paths does not imply two fitted components, nor a direction of current.
export function pinMap(ix:CircuitIndex,r:Reading,visit:(x:Point)=>void,highlight:(p:Trace)=>void){
  const box=el('div','','jp-map');
  const header=el('div','','jp-map-top');
  header.append(el('strong','局部接线'),el('span','点脚号继续追读 · 每行一条路径'));
  box.append(header);
  const paths=r.paths.filter((p,i,all)=>!all.some((other,j)=>j!==i&&
    other.via.length>=p.via.length&&other.nets.length>=p.nets.length&&
    p.nets.every((n,k)=>n===other.nets[k])&&p.via.every((v,k)=>v.id===other.via[k].id&&v.pin===other.via[k].pin)&&
    other.via.some(v=>v.id===p.end.id&&v.pin===p.end.pin)&&
    (other.via.length>p.via.length||other.end.id!==p.end.id||other.end.pin!==p.end.pin)));
  const order={bias:0,switch:1,ac:2,link:3,series:4,wire:5};
  paths.sort((a,b)=>order[a.mode]-order[b.mode]);
  const frame=el('div','','jp-tree');
  const origin=el('div','','jp-root');
  origin.append(el('small','当前脚'),el('b',r.at.label),el('span',r.net));
  const stem=el('div','','jp-stem');
  const pin=(s:Step,text=s.label)=>{
    const b=el('button',text);
    b.type='button';b.onclick=()=>visit(s);b.title='追读 '+s.label;return b;
  };
  function row(p:Trace){
    const line=el('div','','jp-row');
    line.dataset.kind=p.mode;
    const parts=el('div','','jp-parts');
    const tag=el('button',p.caption,'jp-kind');
    tag.type='button';tag.title='在网表中标出这条路径';tag.onclick=()=>highlight(p);
    parts.append(tag);
    for(let i=0;i<p.via.length;i+=2){
      const a=p.via[i],b=p.via[i+1];
      const pair=el('div','','jp-pair');
      pair.append(pin(a),el('span',p.values[i/2]),pin(b));
      parts.append(pair,el('b',netLabel(ix,ix.nets.get(b.net)!),'jp-link'));
    }
    if(!p.via.length||p.end.id!==p.via.at(-1)!.id||p.end.pin!==p.via.at(-1)!.pin)parts.append(pin(p.end));
    line.append(parts);return line;
  }
  if(!paths.length)return;
  for(const p of paths.slice(0,6))stem.append(row(p));
  if(paths.length>6){
    const more=el('button','再看 '+(paths.length-6)+' 条');
    more.type='button';more.onclick=()=>{
      more.remove();for(const p of paths.slice(6))stem.append(row(p));
    };
    header.append(more);
  }
  frame.append(origin,stem);box.append(frame);
  return box;
}
