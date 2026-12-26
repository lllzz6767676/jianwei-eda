import type {DcModel} from './dc-network';
import {sweepDc} from './dc-sweep';

const fmt=(n:number)=>String(Number(n.toPrecision(6)));
export function plotSweep(models:DcModel[],source:string,start:number,stop:number,
    threshold:number|undefined,parent:HTMLElement,report:string[]){
  const curves:Extract<ReturnType<typeof sweepDc>,{ok:true}>[]=[];
  for(const m of models){
    const result=sweepDc(m,source,start,stop,threshold);
    if(!result.ok)return result.message;
    curves.push(result);
  }
  const section=document.createElement('div');
  section.className='jw-dc-plot';
  const heading=document.createElement('h3');
  const from=models[0].names.get(source)!;
  heading.textContent=from+' · 21 点直流扫描'+(threshold===undefined?'':' · 门限 '+fmt(threshold)+' V');
  section.append(heading);report.push(heading.textContent);
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 416 184');
  svg.setAttribute('role','img');svg.setAttribute('aria-label',from+' 与测点电压，向下展开逐点数值');
  function add(tag:string,at:Record<string,string|number>,text=''){
    const node=document.createElementNS(svg.namespaceURI,tag);
    for(const [k,v] of Object.entries(at))node.setAttribute(k,String(v));
    node.textContent=text;svg.append(node);return node;
  }
  const voltages=curves.flatMap(c=>c.samples.map(p=>p.volts));
  const min=Math.min(...voltages),max=Math.max(...voltages);
  const pad=Math.max(.0001,(max-min)*.08);
  const x=(i:number)=>76+15.6*i,y=(v:number)=>148-128*(v-min+pad)/(max-min+2*pad);
  for(let i=0;i<=4;i++){
    const v=max+pad-(max-min+2*pad)*i/4;
    add('line',{x1:x(0),y1:y(v),x2:x(20),y2:y(v),stroke:'#d8e1eb'});
    add('text',{x:68,y:y(v)+4,'text-anchor':'end'},Number(v.toPrecision(4))+' V');
    const label=curves[0].samples[i*5].input;
    add('text',{x:x(i*5),y:171,'text-anchor':'middle'},Number(label.toPrecision(4))+' V');
  }
  if(threshold!==undefined&&y(threshold)>=18&&y(threshold)<=150)
    add('line',{x1:x(0),x2:x(20),y1:y(threshold),y2:y(threshold),stroke:'#ab4545','stroke-dasharray':'3 4'});
  const texts:string[][]=[];
  for(const [i,c] of curves.entries()){
    const title=i?'改后':'原图',color=i?'#b85c12':'#1165b4';
    add('polyline',{fill:'none',stroke:color,'stroke-width':2.5,'stroke-dasharray':i?'7 3':'none',
      points:c.samples.map((p,j)=>x(j)+','+y(p.volts)).join(' ')});
    const caption=document.createElement('p');caption.style.color=color;
    caption.textContent=title+(i?' · 虚线':' · 实线')+(threshold===undefined?'':c.crossing===undefined?
      ' · 采样未见跨越门限':' · 首次达到门限时输入约 '+fmt(c.crossing)+' V');
    section.append(caption);
    const items=c.samples.map(s=>title+' · 输入 '+fmt(s.input)+' V，测点 '+fmt(s.volts)+' V，电源输出 '+fmt(s.amps*1000)+' mA'+
      s.diodes.map((v,j)=>'，'+models[i].names.get(c.diodes[j])+' '+fmt(v*1000)+' mA').join(''));
    texts.push(items);report.push(caption.textContent,...items);
  }
  const cursor=add('line',{x1:x(10),x2:x(10),y1:16,y2:150,stroke:'#536575','stroke-width':1});
  const slider=document.createElement('input'),readout=document.createElement('output');
  slider.type='range';slider.min='0';slider.max='20';slider.value='10';slider.setAttribute('aria-label','查看扫描采样点');
  const show=()=>{
    const j=Number(slider.value);
    for(const key of ['x1','x2'])cursor.setAttribute(key,String(x(j)));
    readout.textContent=texts.map(t=>t[j]).join('\n');
  };
  slider.oninput=show;show();
  const detail=document.createElement('details'),title=document.createElement('summary');
  title.textContent='查看各点电压与电流';detail.append(title);
  for(let i=0;i<=20;i++)for(const row of texts){
    const item=document.createElement('p');item.textContent=row[i];detail.append(item);
  }
  const frame=document.createElement('div');frame.className='jw-dc-curve';frame.append(svg,slider);
  section.append(frame,readout,detail);
  parent.append(section);
}
