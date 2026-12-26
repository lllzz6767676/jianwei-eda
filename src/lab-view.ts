import type {CircuitIndex,Component} from './circuit';
import {graph,type Reading} from './pin-reading';
import {netLabel} from './rewire-graph';
import {fmt,type Study} from './active-reading';
import {demoBuck,demoLoop,margins,runBuck,type Sample} from './buck';
import {powerStage} from './lab-net';
import {unmatchedPath} from './lab-contacts';
import {closedView} from './closed-view';
import type {CrossPacket} from './transfer-ai';
import {checkRange,eligibleFrequency,type Sheet} from './sheet-table';
declare const __SHEET_WORKER__:string;

function el<K extends keyof HTMLElementTagNameMap>(name:K,text='',cls=''){
  const node=document.createElement(name);
  node.textContent=text;if(cls)node.className=cls;return node;
}
function fold(label:string,cls=''){
  const d=el('details','',cls);d.append(el('summary',label));return d;
}
function button(label:string,fn:()=>void){
  const b=el('button',label);b.type='button';b.onclick=fn;return b;
}
function plot(title:string,data:Sample[],unit:string,scale:number){
  const d=el('div','','jp-plot'),c=el('canvas');
  c.width=600;c.height=216;c.setAttribute('role','img');
  const g=c.getContext('2d')!,t0=data[0].t,span=data.at(-1)!.t-t0;
  const value=(x:number)=>Number(x.toPrecision(4));
  const range=(x:number)=>fmt(x);
  const labels:string[]=[];
  for(const [key,color,offset,u] of [['v','#116499',14,'V'],['i','#a5490b',111,'A']] as const){
    const a=data.map(p=>p[key]),lo=Math.min(...a),hi=Math.max(...a);
    labels.push(range(lo)+' 至 '+range(hi)+' '+u);
    g.font='17px sans-serif';g.fillStyle=color;
    g.fillText(u+' '+range(hi),2,offset+9);g.fillText(range(lo),2,offset+71);
    g.strokeStyle='#dae4ec';g.strokeRect(125,offset,460,72);
    g.strokeStyle=color;g.lineWidth=2;g.beginPath();
    data.forEach((p,i)=>{
      const x=125+460*(p.t-t0)/span,y=offset+72*(1-(p[key]-lo)/(hi-lo||1));
      if(i)g.lineTo(x,y);else g.moveTo(x,y);
    });g.stroke();
  }
  c.setAttribute('aria-label',title+' '+labels.join('，'));
  g.fillStyle='#415365';g.fillText('0',125,209);g.fillText(value(span*scale)+' '+unit,472,209);
  d.append(el('small',title),c);return d;
}
function trial(stage:ReturnType<typeof powerStage>,ix:CircuitIndex){
  const box=fold('降压功率级 · 启动、阶跃与环路','jp-buck'),form=el('div','','jp-grid'),more=fold('损耗、温度和反馈参数');
  const advanced=el('div','','jp-grid'),status=el('div'),source=el('small');
  box.append(el('p','固定占空比、零初态，前后各运行相同周期。请先核对降压拓扑。除标明来自接线的 L、C 外，预填值均为可改的示例假设。'));
  if(stage)box.append(el('p',stage.part.ref+' · '+netLabel(ix,stage.sw)+' → '+netLabel(ix,stage.n)+'。对地 '+stage.refs.join('、')+
    ' 标称并联，未计直流偏压降容。仅凭 LC 接线无法确定开关方向或控制器。','jp-proof'));
  else box.append(el('small','此处未找到唯一且标值完整的 LC 支路。以下为独立试算。'));
  const params={...demoBuck,...demoLoop,L:stage?.L??demoBuck.L,C:stage?.C??demoBuck.C};
  type Key=Exclude<keyof typeof params,'diode'>;
  const fields=new Map<Key,{i:HTMLInputElement;scale:number}>();
  function field(key:Key,name:string,scale=1,group=form){
    const label=el('label',name),i=el('input');
    i.type='number';i.step='any';i.value=fmt(params[key]*scale);i.dataset.param=key;
    fields.set(key,{i,scale});label.append(i);group.append(label);
    i.oninput=()=>{status.replaceChildren();if(key==='hz')source.textContent='';};
  }
  field('vin','输入 V');field('duty','占空比 0~1');field('hz','频率 kHz',1e-3);field('cycles','周期数 / 段');
  field('L','电感 μH',1e6);field('C','电容 μF',1e6);field('load','原负载 Ω');field('after','新负载 Ω');
  field('dcr','25°C DCR mΩ',1000,advanced);field('esr','电容 ESR mΩ',1000,advanced);
  field('temp','绕组温度 °C',1,advanced);field('alpha','温度系数 /°C',1,advanced);
  field('high','高侧 mΩ',1000,advanced);field('low','低侧等效 mΩ',1000,advanced);
  field('drop','二极管压降 V',1,advanced);field('beta','反馈比例',1,advanced);
  field('gain','补偿增益',1,advanced);field('ramp','斜坡 Vpp',1,advanced);
  field('zero','零点 Hz',1,advanced);field('pole','极点 Hz',1,advanced);field('delay','延时 ns',1e9,advanced);
  const diode=el('input'),mode=el('label','二极管续流（不勾选则为同步整流）');
  diode.type='checkbox';diode.onchange=()=>status.replaceChildren();mode.prepend(diode);
  more.append(advanced,el('small','温度只修正电感直流电阻。II 型补偿器仅用于后段工作点的电压模式小信号分析。'));
  const run=button('计算并查看波形',()=>{
    try{
      for(const [key,{i,scale}] of fields){
        if(!Number.isFinite(i.valueAsNumber))throw Error('参数不能为空，请核对 '+i.parentElement!.textContent+'。');
        params[key]=i.valueAsNumber/scale;
      }
      params.diode=diode.checked;
      const s=runBuck(params,32);
      status.replaceChildren(el('p','固定占空比试算 · 热态 DCR '+fmt(s.copper*1e3)+' mΩ，启动最高 '+fmt(s.overshoot)+' V，电感峰值 '+fmt(s.peak)+' A，阶跃后最低 '+fmt(s.dip)+' V。'));
      for(const [k,w] of [['阶跃前',s.before],['阶跃后',s.after]] as const){
        status.append(el('p',k+' · '+(w.settled?'末周期已收敛':'尚未收敛，仅列末周期')+'，'+
          (w.dcm?'断续导通':w.imin<=0?'电流触零或反向':'连续导通')+'。平均 '+fmt(w.mean)+' V，峰峰纹波 '+fmt(w.pp*1000)+
          ' mV，电流 '+fmt(w.imin)+' 至 '+fmt(w.imax)+' A。',w.settled?'jp-proof':'jp-risk'));
      }
      if(s.minimum< -1e-6)status.append(el('small','最低电感电流 '+fmt(s.minimum)+' A。同步整流假设允许反向电流，实物若启用零电流关断需另选模型。'));
      status.append(plot('启动与中点阶跃 · 周期采样',s.trace,'ms',1000),plot('最后一个开关周期',s.after.ripple,'μs',1e6));
      const loop=margins(params,params,s);
      if(loop.reason)status.append(el('p',loop.reason,'jp-risk'));
      for(const c of loop.crossings){
        status.append(el('p',(c.falling?'向下':'向上')+'穿越 0 dB · '+fmt(c.f)+' Hz，180° + 相位 = '+fmt(c.margin)+'°。',c.margin<30?'jp-risk':'jp-proof'));
      }
      if(loop.curve.length){
        const detail=fold('查看环路增益和相位');
        for(const [i,p] of loop.curve.entries())if(i%25===0)detail.append(el('small',fmt(p.f)+' Hz　'+fmt(p.db)+' dB　'+fmt(p.phase)+'°'));
        status.append(detail);
      }
      status.append(el('small','频域采用平均模型，扫描至开关频率的 1/10。时域未闭环，未模拟软启动、限流、饱和或布线寄生电感，不能据此认定实板稳定。'));
    }catch(e){status.append(el('p',e instanceof Error?e.message:'请核对条件。','jp-risk'));}
  });
  box.append(form,source,mode,more,run,status);
  return {box,apply(hz:number,label:string){
    fields.get('hz')!.i.value=fmt(hz/1000);source.textContent='手动选入频率 · '+label;
    status.replaceChildren();box.open=true;box.scrollIntoView({block:'nearest'});
  }};
}
function labels(p?:Component){return p?[p.partLabel,p.model,p.partNumber,p.value].filter((s):s is string=>!!s):[];}
const cache=new WeakMap<Component,Map<string,Sheet>>();
export function labView(ix:CircuitIndex,r:Reading,active?:Study,review?:(p:CrossPacket)=>HTMLElement,board=false){
  const part=ix.components.get(r.at.id)!,g=graph(ix),candidate=powerStage(g,r.at);
  const missing=candidate?unmatchedPath(ix,[candidate.sw.id,candidate.n.id,...(g.edges.get(candidate.n.id)??[])
    .filter(e=>candidate.refs.includes(e.from.part.ref)).map(e=>e.to.net.id)]):[];
  const stage=missing.length?undefined:candidate,simulation=trial(stage,ix);
  const loop=closedView(graph(ix),r.at,stage,board,plot,review);
  const d=fold('查本机 PDF · '+part.ref+'.'+r.at.pin,'jp-pdf'),load=el('input'),body=el('div');
  load.type='file';load.accept='.pdf,application/pdf';load.setAttribute('aria-label','选择器件手册 PDF');
  const names=[...labels(part),...labels(stage?.driver),active?.device.mark||''];
  const key=r.at.pin;
  d.append(el('small','仅在本机提取文字表格，最多 24 MiB、400 页。扫描件、旋转页、加密文件和复杂跨行表格可能漏读。PDF 不发送给模型。'),load,body);
  const show=(s:Sheet)=>{
    const info=el('small',s.pages+' 页 · '+s.tables.length+' 行候选 · 跳过 '+s.skipped+' 行和 '+s.missing+' 页 · SHA-256 '+s.hash.slice(0,12));
    info.title=s.hash;
    body.replaceChildren(info,el('p',s.hits.length?'文中出现 '+s.hits.join('、')+'。请核对型号后缀、封装和适用工况。':'未找到型号的独立词匹配。仅供查阅，不带入计算。',s.hits.length?'jp-proof':'jp-risk'));
    if(active)body.append(el('small','当前脚表角色 '+active.device.role+' · 网络 '+r.net+'。PDF 不覆盖内置脚表。'));
    if(s.pins.length){
      const hits=fold('含脚号的原文行 · 需按封装核对列');
      s.pins.forEach(x=>hits.append(el('small',x)));body.append(hits);
    }
    if(!s.tables.length){body.append(el('p','未识别到含单位和极值列的可信表头。请对照原页。'));return;}
    const search=el('input'),list=el('div','','jp-table');
    search.type='search';search.placeholder='筛选参数、条件或单位';search.setAttribute('aria-label',search.placeholder);
    const display=()=>{
      const rows=s.tables.filter(a=>(a.label+' '+a.section+' '+a.unit+' '+a.context).toLowerCase().includes(search.value.trim().toLowerCase()));
      list.replaceChildren(el('small','共 '+rows.length+' 行。空列保留为 —，跨行标注需查原页。'));
      let i=0;
      const append=()=>{
        for(const a of rows.slice(i,i+30)){
          const detail=fold('p.'+a.page+' · '+a.section+' · '+a.label);
          const numbers='最小 '+(a.min??'—')+'　典型 '+(a.typ??'—')+'　最大 '+(a.max??'—')+' '+a.unit;
          detail.append(el('small',a.context),el('p',a.raw));
          if(a.shared)detail.append(el('small','跨行候选，核对合并单元格、上下行和脚注。'));
          if(a.section==='绝对最大额定值')detail.append(el('p','极限应力值，不可作为正常工作条件。','jp-risk'));
          const f=eligibleFrequency(a);
          const matched=!active?.device.conflict&&labels(stage?.driver??part).some(x=>s.hits.includes(x.toUpperCase()));
          if(matched&&checkRange(a,0)){
            const line=el('label','对照值（'+a.unit+'）'),v=el('input'),message=el('small');
            v.type='number';v.step='any';line.append(v);
            v.oninput=()=>{
              const label=checkRange(a,v.valueAsNumber);
              message.textContent=label?label+'。仅比较同单位数值，需核实所在行的适用条件。':'';
            };
            detail.append(line,message);
          }
          if(matched&&f)detail.append(button('已核对型号和工况，采用该典型频率',()=>{
            const label='p.'+a.page+' '+a.label+' · '+s.hash.slice(0,12);
            simulation.apply(f,label);loop.bind('hz',f,label);
          }));
          list.append(detail,el('small',numbers));
        }
        i+=30;if(i<rows.length){const more=button('再显示 30 行',()=>{more.remove();append();});list.append(more);}
      };
      append();
    };
    search.oninput=display;body.append(search,list);display();
  };
  const last=cache.get(part)?.get(key);if(last)show(last);
  let cancel:(()=>void)|undefined;
  load.onchange=async()=>{
    cancel?.();const file=load.files?.[0];if(!file)return;
    cache.get(part)?.delete(key);
    if(!file.size||file.size>24*1024*1024){body.textContent='请选择 24 MiB 以内的非空文件。';return;}
    body.textContent='正在本机解析表格…';
    let worker:Worker|undefined,url='',stopped=false,timer=0;
    const stop=()=>{
      stopped=true;worker?.terminate();if(url)URL.revokeObjectURL(url);clearTimeout(timer);
    };
    cancel=stop;
    const error=()=>{stop();body.textContent='解析未完成。请检查 PDF、宿主的本地工作线程权限或截取所需页。';};
    try{
      const bytes=await file.arrayBuffer();
      if(stopped||!body.isConnected)return;
      url=URL.createObjectURL(new Blob([__SHEET_WORKER__],{type:'text/javascript'}));
      worker=new Worker(url);timer=window.setTimeout(error,45000);worker.onerror=error;
      worker.onmessage=({data})=>{
        if(stopped||!data.sheet&&!data.failed)return;
        stop();
        if(!body.isConnected)return;
        if(data.failed){body.textContent=data.failed;return;}
        const map=cache.get(part)??new Map<string,Sheet>();
        if(map.size>=2)map.clear();
        map.set(key,data.sheet);cache.set(part,map);show(data.sheet);
      };
      worker.postMessage({bytes,models:names,pin:key},[bytes]);
    }catch{error();}
  };
  const region=el('div','','jp-lab');
  if(missing.length)region.append(el('p','功率级涉及未核对网络 '+missing.join('、')+'。暂用示例参数。','jp-risk'));
  if(loop.transfer)region.append(loop.transfer);
  region.append(d);
  if(stage)region.append(loop.box,simulation.box);
  else{
    const extra=fold('其他工具 · 手动建立电源模型');
    extra.append(loop.box,simulation.box);region.append(extra);
  }
  return region;
}
