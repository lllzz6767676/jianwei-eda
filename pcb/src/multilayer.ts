import type {Study,Net} from './study';

export const lineLayers=(n:Net)=>[...new Set(n.tracks.map(t=>t.layer))];
const label=(id:number)=>id===1?'顶层':id===2?'底层':'内层'+(id-14);
export function layerAdvice(s:Study,n:Net){
  if(s.board.layers.length<=2)return '';
  const layers=lineLayers(n).sort((a,b)=>(a===2?99:a)-(b===2?99:b)),inner=layers.filter(id=>id>2);
  const high=['差分','时钟','晶振','射频'].includes(n.kind);
  const pours=s.board.copperAreas||[];
  const same=[...new Set(pours.filter(v=>v.net===n.name&&v.layer>2&&s.board.layers.includes(v.layer)).map(v=>label(v.layer)))];
  if(!inner.length&&layers.length<2&&!same.length)return '';
  const mixed=inner.some(id=>new Set(pours.filter(v=>v.layer===id).map(v=>v.net)).size>1);
  const layerText=layers.length?'线段见于'+layers.map(label).join('、'):'';
  const copper=same.length?'同网铜区见于'+same.join('、'):'';
  const summary=[layerText,copper,n.vias.length?'全网 '+n.vias.length+' 个过孔':''].filter(Boolean).join('，');
  const review=high?(n.kind==='差分'?'核对两线换层位置及回流。':'核对换层回流与参考面连续性。'):
    n.kind==='供电'?'核对铜区连通、过孔载流和瓶颈。':'核对实际换层和返回路径。';
  return summary+'。'+(mixed?'该内层有多网铜区，检查分割边界。':'')+review;
}
