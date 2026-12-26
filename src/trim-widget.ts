import type {CircuitIndex} from './circuit';
import type {BoardPlan} from './board-plan';
import {previewTrim} from './trim-preview';
import {pathWidget} from './path-widget';

export function trimWidget(index:CircuitIndex,plan:BoardPlan,focus:(ref:string)=>void){
  const node=<K extends keyof HTMLElementTagNameMap>(kind:K,text='',cls='')=>{
    const e=document.createElement(kind);e.textContent=text;if(cls)e.className=cls;return e;
  };
  const box=node('details','','jw-trim');
  const form=node('form'),out=node('div','','tw-output');
  out.setAttribute('aria-live','polite');
  const clear=()=>out.replaceChildren();
  function field(title:string,placeholder:string,name:string){
    const label=node('label',title),input=node('input');
    input.type='text';input.name=name;input.maxLength=240;input.placeholder=placeholder;
    label.append(input);form.append(label);input.addEventListener('input',clear);return input;
  }
  const omit=field('想去掉','电源灯、第二个接口或位号','omit');
  const keep=field('要保留（可选）','串口、主控或位号','keep');
  const run=node('button','预演影响','tw-run');
  run.type='submit';form.append(run);
  const use=node('button','代入已选候选');
  use.type='button';use.onclick=()=>{
    const names=plan.selected().map(f=>f.plan.parts[0].ref);
    clear();
    if(!names.length||names.length>32||names.join('、').length>240){
      out.append(node('p',names.length?'候选较多，请分组填写。':'尚无候选。可直接填写图上位号进行预演。'));return;
    }
    omit.value=names.join('、');form.requestSubmit();
  };
  form.append(use);
  form.onsubmit=event=>{
    event.preventDefault();clear();
    try{
      const report=previewTrim(index,plan,omit.value,keep.value);
      const conflicts=report.items.filter(item=>item.status==='keep');
      if(conflicts.length)out.append(node('p','保留冲突 · '+conflicts.map(item=>item.refs).join('、')+' 已要求保留。以下仅演示强行去掉的后果。','jw-caution'));
      if(report.missing.length)out.append(node('p','未匹配到可核对的功能或位号 · '+report.missing.join('、')+'。请改用图上位号。','jw-caution'));
      if(report.ambiguous.length)out.append(node('p','位号重复 · '+report.ambiguous.join('、')+'。请先区分图页。','jw-caution'));
      if(!report.items.length)return;
      out.append(node('strong','假设留空 '+report.totalParts+' 个位置，涉及 '+report.changedNets+' 条网络'));
      if(report.required.length)out.append(node('p','保留范围 · '+report.required.join('，')));
      if(report.remainingSingle.length)out.append(node('p','排除已标不装的元件后，这些线各剩一个端点 · '+report.remainingSingle.map(n=>n.name).join('、')+'。请检查是否仍有用途。','jw-caution'));
      out.append(node('small',report.warning));
      const paths=pathWidget(report.impact);
      paths.id='trim-path-impact';
      paths.open=report.impact.changes.some(c=>c.protected);
      out.append(paths);
      for(const item of report.items.slice(0,32)){
        const row=node('article','','tw-card'),heading=node('div','','jw-line');
        heading.append(node('strong',item.refs+' · '+item.feature),
          node('span',item.status==='keep'?'保留冲突':item.status==='possible'?'可逐项评估':'待核对',item.status==='possible'?'jw-status':'jw-caution'));
        row.append(heading,node('p',item.loss));
        if(item.check!==item.loss)row.append(node('p',item.check));
        for(const part of item.shared.slice(0,6)){
          row.append(node('p',(part.kept?'保留 ':'同网器件 ')+part.ref+' · 经 '+part.net+' 相连'+
            (part.other.length?'，还接到 '+part.other.join('、'):'')+'。','tw-peer'));
        }
        if(item.shared.length>6)row.append(node('small','另有 '+(item.shared.length-6)+' 个同网器件，见原图。'));
        const trace=node('details');trace.append(node('summary','查看变化的引脚和剩余接线'));
        for(const e of item.edges){
          trace.append(node('p',e.name+'　移除 '+e.removed.join('、')+'　剩余 '+e.count+' 个端点'+
            (e.count?' · '+e.remaining.join('、')+(e.count>e.remaining.length?' 等':''):'')+(e.remote?'（还需核对其他图页）':'')));
        }
        const locate=node('button','查看取舍条件');
        locate.type='button';locate.onclick=()=>{box.open=false;focus(item.anchor);};
        row.append(trace,locate);out.append(row);
      }
      if(report.items.length>32)out.append(node('p','仅显示前 32 组。请缩小范围后再核对。'));
    }catch(e){out.append(node('p',e instanceof Error?e.message:'请核对输入。','jw-caution'));}
  };
  box.append(node('summary','按功能预演 · 少装会影响什么'),node('p','用顿号分隔多项。填入位号时，同组元件也会一起预演。'),form,out);
  return {box,clear};
}
