import type {CircuitIndex} from './circuit';
import {netLabel,rail,nominalOhms,resistText} from './rewire-graph';
import {extractDc,evaluateDc,type DcConditions,type DiodeChoice} from './dc-network';
import {fitDiode} from './dc-junction';
import {plotSweep} from './dc-plot';

const fmt=(x:number)=>String(Number(x.toPrecision(6)));
function quantity(x:number,unit:string){
  const a=Math.abs(x);
  const [factor,prefix]=a===0||a>=1?[1,'']:a>=1e-3?[1e3,'m']:a>=1e-6?[1e6,'µ']:[1e9,'n'];
  return fmt(x*Number(factor))+' '+prefix+unit;
}
function tag<K extends keyof HTMLElementTagNameMap>(name:K,text='',style=''){
  const n=document.createElement(name);n.textContent=text;
  if(style)n.className=style;
  return n;
}
function number(raw:string){
  return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(raw)&&Number.isFinite(Number(raw))?Number(raw):NaN;
}
export function dcPanel(ix:CircuitIndex,next:CircuitIndex|undefined,target:string,origin:string,
    omitted:Set<string>,stale:()=>boolean,standalone=false){
  const box=tag('details');box.id='trial-dc';
  box.append(tag('summary','直流求解 · 电压、电流与功耗'+(next?'对比':'')));
  let report:string[]|undefined,built=false;
  const panel=tag('div'),results=tag('div'),fields=tag('div','','jw-dc-fields');
  results.id='dc-result';results.setAttribute('aria-live','polite');
  type State={mode:string;anode:string;values:Record<string,string>};
  const settings=new Map<string,State>();
  const conditions=new Map<string,string>(),states=new Map<string,string>(),ohms=new Map<string,string>();
  const button=tag('button',next?'计算改前与改后':'计算直流工作点');button.id='dc-run';button.type='button';
  const select=tag('select');select.id='dc-probe';select.setAttribute('aria-label','测量网络');
  const invalidate=()=>{report=undefined;results.replaceChildren();};
  function field(parent:HTMLElement,label:string,control:HTMLElement){
    const wrap=tag('label',label);wrap.append(control);parent.append(wrap);return control;
  }
  function input(parent:HTMLElement,id:string,label:string,hint:string,initial='',edit?:(s:string)=>void){
    const x=tag('input');x.id='dc-'+id;x.type='text';x.autocomplete='off';x.value=initial;x.placeholder=hint;
    x.oninput=()=>{invalidate();edit?.(x.value.trim());};
    field(parent,label,x);
    return x;
  }
  function build(){
    const prefer=[...ix.netsFor(target)].find(n=>!rail(n))?.id;
    for(const n of [...ix.nets.values()].filter(n=>n.endpoints.length)
        .sort((a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true})))
      select.add(new Option(netLabel(ix,n),n.id));
    select.value=rail(ix.nets.get(origin)!)&&prefer?prefer:origin;
    const heading=tag('div','','jw-dc-fields');
    field(heading,'测量网络',select);
    const threshold=input(heading,'threshold','高电平下限 VIH（V）','选填');
    const extra=tag('div','','jw-dc-fields');
    const pull=input(extra,'pull','外接电阻（Ω）','例如 4k7');
    const supply=input(extra,'source','电阻另一端电压（V）','接地填 0');
    const load=input(extra,'inject','注入电流（mA）','负值表示吸收');
    const tolerance=input(extra,'tolerance','板上电阻容差（±%）','线性 8 只，非线性 5 只');
    const scan=tag('div','','jw-dc-fields'),axis=tag('select');
    axis.id='dc-axis';
    field(scan,'扫描电源',axis);
    const start=input(scan,'start','起始电压（V）','例 0');
    const stop=input(scan,'stop','结束电压（V）','例 5');
    let source='';
    axis.onchange=()=>{source=axis.value;invalidate();};
    const scanBox=tag('details');
    scanBox.id='dc-scan';
    scanBox.append(tag('summary','扫描电压 · 可选'),scan,tag('small','按标称阻值取 21 点。选择外接电源时，先填写外接电阻和另一端电压。选择“不扫描”可关闭。'));
    const premise='假设所列未建模引脚均高阻，电容直流开路，零欧和接通的焊桥理想导通。电源为理想边界，外接电阻作用于测点。';
    panel.append(tag('p',premise,'jw-assume'),heading,tag('h3','网络边界与装配'),
      tag('small','电压单位 V。留空使用网名提示，输入 * 按内部接线求解。请核实地、电源和跳线状态。'),
      fields,tag('h3','外部条件 · 可选'),extra,scanBox,button,results);
    box.append(panel);
    const variants=next?[ix,next]:[ix];
    function refresh(run:boolean){
      if(stale()||!box.isConnected)return;
      invalidate();
      const volts=new Map<string,number|null>(),resistors=new Map<string,number>();
      for(const [id,v] of conditions)if(v)volts.set(id,v==='*'?null:number(v));
      for(const [id,v] of ohms)if(v)resistors.set(id,nominalOhms(v)??NaN);
      const diodes=new Map<string,DiodeChoice>();
      for(const [id,s] of settings)if(s.mode){
        const v=(k:string)=>number(s.values[k]??'');
        const rs=v('rs');
        const model=s.mode==='fit'?fitDiode(v('v1'),v('i1')*.001,v('v2'),v('i2')*.001,rs):{is:v('is'),n:v('n'),rs};
        diodes.set(id,{anode:s.anode,model});
      }
      const options:DcConditions={volts,switches:states,resistors,omitted,diodes};
      const test=threshold.value.trim(),dev=tolerance.value.trim();
      const vi=test?number(test):undefined,tol=dev?number(dev)/100:0;
      const current=load.value.trim();
      if(current)options.inject=number(current)/1000;
      if(pull.value.trim()||supply.value.trim()){
        options.external={volts:number(supply.value.trim()),ohms:nominalOhms(pull.value)??NaN};
      }
      const models=variants.map(v=>extractDc(v,select.value,options));
      const labels=new Map(models.flatMap(m=>[...m.labels]));
      const switches=new Map(models.flatMap(m=>[...m.jumpers]));
      const unknown=new Set(models.flatMap(m=>[...m.unknown]));
      const available=new Map(models.flatMap(m=>m.branches.filter(p=>p.type==='V').map(p=>[p.id,m.names.get(p.id)!] as const)));
      available.set('external:V','外接电源');
      axis.replaceChildren(new Option('不扫描',''));
      for(const [id,label] of available)axis.add(new Option(label,id));
      if(source&&!available.has(source))axis.add(new Option('边界已改变，请重选',source));
      axis.value=source;
      fields.replaceChildren();
      for(const [id,v] of new Map(models.flatMap(m=>[...m.boundaries]))){
        const auto=labels.get(id)!;
        const x=input(fields,'node-'+fields.childElementCount,auto,
          v===undefined?'待填电压或 *':v===null?'按接线求解':fmt(v)+' V · 默认',
          conditions.get(id)??'',s=>conditions.set(id,s));
        x.dataset.net=auto;
      }
      for(const [id,list] of switches){
        const name=ix.components.get(id)!.ref;
        const x=tag('select');x.dataset.jumper=name;
        x.add(new Option('待确认',''));x.add(new Option('断开','off'));
        for(const [k,label] of list)x.add(new Option(label,k));
        x.value=states.get(id)??'';
        x.onchange=()=>{states.set(id,x.value);refresh(false);};
        field(fields,name+' · 接通路径',x);
      }
      for(const id of unknown){
        const label=ix.components.get(id)!.ref;
        const x=input(fields,'res-'+fields.childElementCount,label+' 阻值（Ω）','待确认',ohms.get(id)??'',s=>ohms.set(id,s));
        x.dataset.resistor=label;
      }
      const candidates=new Map(models.flatMap(m=>[...m.diodes]));
      if(candidates.size)fields.append(tag('small','二极管与 LED · 按 27 °C 正向模型计算，不含击穿和自热。选用示例参数前请确认极性。','jw-dc-wide'));
      for(const [id,p] of candidates){
        const card=tag('div','','jw-dc-wide jw-junction');
        const s=settings.get(id)??{mode:'',anode:p.anode??'',values:{} as Record<string,string>};
        settings.set(id,s);
        const mode=tag('select');mode.dataset.diode=p.ref;
        mode.add(new Option('未建模 · 高阻',''));mode.add(new Option('输入 IS、N、RS','direct'));
        mode.add(new Option('按两组正向数据拟合','fit'));mode.add(new Option('示例参数 · 仅试算','sample'));
        mode.value=s.mode;
        mode.onchange=()=>{
          s.mode=mode.value;
          s.values=mode.value==='sample'?{is:'1e-18',n:'2',rs:'4'}:{};
          refresh(false);
        };
        const grid=tag('div','','jw-dc-fields');
        field(grid,p.ref+' · 二极管模型',mode);
        if(s.mode){
          if(p.anode)grid.append(tag('span','图中阳极 '+p.ref+'.'+p.anode+'，阴极 '+p.ref+'.'+p.pins.find(n=>n!==p.anode)));
          else{
            const choose=tag('select');choose.dataset.anode=p.ref;
            choose.add(new Option('待确认',''));
            for(const num of p.pins)choose.add(new Option(p.ref+'.'+num,num));
            choose.value=s.anode;
            choose.onchange=()=>{s.anode=choose.value;refresh(false);};
            field(grid,'指定阳极引脚',choose);
          }
          const parameter=(k:string,label:string,hint:string)=>{
            const x=input(grid,'d'+fields.childElementCount+'-'+k,label,hint,s.values[k]??'',v=>s.values[k]=v);
            x.dataset.param=k;x.dataset.ref=p.ref;
          };
          if(s.mode==='fit'){
            parameter('v1','正向电压 1（V）','低电流点');parameter('i1','正向电流 1（mA）','正值');
            parameter('v2','正向电压 2（V）','高电流点');parameter('i2','正向电流 2（mA）','大于电流 1');
          }else{
            parameter('is','饱和电流 IS（A）','如 1e-18');parameter('n','理想因子 N','如 2');
          }
          parameter('rs','串联电阻 RS（Ω）','忽略填 0');
        }
        card.append(grid);
        if(s.mode)card.append(tag('small',(s.mode==='sample'?'示例值与实物可能不同。':'')+'IS 范围 1e−40 至 1e−3 A，N 范围 0.5 至 8，RS 范围 0 至 1 MΩ。参数须与器件和温度相符。'));
        fields.append(card);
      }
      const loads=new Set(models.flatMap(m=>[...m.loads]));
      if(loads.size)fields.append(tag('small','高阻假设涉及 '+[...loads].join('、'),'jw-dc-wide'));
      if(!run)return;
      if(vi!==undefined&&!Number.isFinite(vi)||current&&!Number.isFinite(options.inject)){
        results.append(tag('p','请检查门限和注入电流。','jw-issue'));return;
      }
      const lines=[labels.get(select.value)+' · '+premise];
      if(vi!==undefined)lines.push('高电平下限 '+fmt(vi)+' V');
      if(options.external)lines.push('外接 '+resistText(options.external.ohms)+' 至 '+fmt(options.external.volts)+' V');
      if(options.inject)lines.push('注入电流 '+quantity(options.inject,'A'));
      if(tol)lines.push('板上电阻容差 ±'+fmt(tol*100)+'%');
      const answers=models.map(m=>evaluateDc(m,tol));
      const grid=tag('div','','jw-impact-grid');
      let complete=true;
      answers.forEach((res,i)=>{
        const m=models[i],tile=tag('article','','jw-impact-net');
        const title=i?'改后':'原图';grid.append(tile);
        tile.append(tag('h3',title+' · '+(labels.get(select.value)||'测点')));
        if(!res.ok){
          complete=false;tile.append(tag('p',res.message,'jw-issue'));
          for(const note of m.notes)tile.append(tag('small',note));
          return;
        }
        const facts=['测点 '+fmt(res.volts)+' V'];
        if(vi!==undefined)facts.push('标称高电平裕量 '+fmt(res.volts-vi)+' V · '+(res.volts>=vi?'达到下限':'不能保证为高电平'));
        if(res.resistance!==undefined)facts.push((res.iterations?'工作点小信号电阻 ':'等效输出电阻 ')+resistText(res.resistance));
        else facts.push('测点等效电阻无法可靠计算。');
        const parameters:string[]=[];
        if(res.iterations){
          parameters.push('二极管结模型 · 27 °C，不含反向击穿与自热。牛顿迭代 '+res.iterations+' 次，最大器件电流误差 '+res.mismatch.toExponential(2)+' A');
          for(const p of m.branches)if(p.type==='D'){
            const id=p.id.slice(2),s=settings.get(id)!,b=res.branches.get(p.id)!;
            const raw=s.mode==='fit'?'两点拟合 '+s.values.v1+' V / '+s.values.i1+' mA、'+s.values.v2+' V / '+s.values.i2+' mA':
              s.mode==='sample'?'示例试算':'手动输入';
            facts.push(ix.components.get(id)!.ref+' · '+fmt(b.volts)+' V · '+quantity(b.amps,'A')+' · '+quantity(b.watts,'W'));
            parameters.push(m.names.get(p.id)+'，'+raw+'，IS '+p.is+' A，N '+p.n+'，RS '+p.rs+' Ω');
          }
        }
        if(res.corners)facts.push(res.corners+' 组容差组合 · '+fmt(res.lo)+' 至 '+fmt(res.hi)+' V'+
          (vi!==undefined?'，最小裕量 '+fmt(res.lo-vi)+' V'+(res.lo<vi?'，不能保证为高电平':''):''));
        if(res.limit)facts.push(res.limit);
        const evidence=[
          ...[...m.boundaries].filter(([,v])=>v!=null).map(([id,v])=>labels.get(id)+' 固定 '+fmt(v!)+' V'),
          ...[...m.jumpers].map(([id,list])=>list.get(states.get(id)!)||ix.components.get(id)!.ref+' 断开'),
          ...[...m.unknown].map(id=>ix.components.get(id)!.ref+' 采用输入值 '+resistText(resistors.get(id)!)),
          ...parameters,...m.notes,...(m.loads.size?['假设高阻 '+[...m.loads].join('、')]:[]),
          ...[...res.nodes].map(([id,v])=>labels.get(id)+' · '+fmt(v)+' V'),
          '沿标注方向为正，负功率表示供能。',
          ...m.branches.map(p=>{
            const b=res.branches.get(p.id)!;
            return m.names.get(p.id)+(p.type==='R'?'（'+resistText(p.value)+'）':'')+' · '+quantity(b.amps,'A')+' · '+quantity(b.watts,'W');
          }),
          '最大节点电流残差 '+res.maxKcl.toExponential(2)+' A · 功率差 '+res.powerError.toExponential(2)+' W'];
        for(const f of facts)tile.append(tag('p',f,f.includes('不能保证')?'jw-issue':''));
        const proof=tag('details');proof.append(tag('summary','查看边界、节点和支路'));
        for(const s of evidence)proof.append(tag('p',s));
        tile.append(proof);lines.push(title,...facts,...evidence);
      });
      const [a,b]=answers;
      if(a.ok&&b?.ok){
        const change='测点变化 '+fmt(b.volts-a.volts)+' V';
        results.append(tag('h3',change));lines.push(change);
      }
      results.append(grid);
      if(complete&&source){
        const problem=plotSweep(models,source,number(start.value.trim()),number(stop.value.trim()),vi,results,lines);
        if(problem){complete=false;results.append(tag('p',problem,'jw-issue'));}
      }
      if(complete){report=lines;results.append(tag('small',standalone?'只计算所列模型。改动输入后需重新计算。':'本次直流条件和结果将写入复核报告。改动输入后需重新计算。'));}
      else results.append(tag('small','未完成求解。核对新增的边界条件后重算，本次不导出直流结果。'));
    }
    select.onchange=()=>{conditions.clear();states.clear();ohms.clear();settings.clear();source='';refresh(false);};
    button.onclick=()=>refresh(true);
    refresh(false);
  }
  box.ontoggle=()=>{if(box.open&&!built){built=true;build();}};
  return {box,report:()=>report,invalidate};
}
