import type { BoardPlan } from './board-plan';
import type { SchematicData } from './project-data';
import { bomCsv, checkBom, parseBom, type BomLine, type BomReport } from './bom-review';
import { readBomFile } from './bom-file';

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const node=document.createElement(tag);
  node.textContent=text;node.className=cls;
  return node;
}
function button(text:string,run:()=>void,cls=''){
  const b=el('button',text,cls);
  b.type='button';b.onclick=run;
  return b;
}

export function bomTab(plan:BoardPlan,focus:(ref:string)=>void,save:(name:string,data:string)=>void,examples?:SchematicData['bomExamples']){
  const panel=el('section','','bom-tab'),source=el('div','','jw-feature bom-source');
  const input=el('input'),note=el('p'),intro=el('div'),out=el('div','','bom-output'),tools=el('div','','jw-tools');
  const help=el('details'),caption=el('small','仅读取本机文件。换图或改线后，请重新打开整板取舍。');
  input.type='file';input.hidden=true;input.accept='.xlsx,.csv,.tsv,.txt';
  note.setAttribute('role','status');
  help.append(el('summary','怎样准备单板 BOM？'),
    el('p','导入嘉立创单张工作表 XLSX 或 UTF-8 CSV / TSV，最大 2 MB。每行写单块板上的数量和位号，同款可合并。不能使用整批采购数量或报价单。'),
    el('p','推荐列名为位号、数量、制造商型号、立创编号。位号可用逗号或顿号分隔。缺料号或型号时仅核对位置。'),
    el('p','只列要装的位号，或者增加「是否装配」列填是或否。使用 DNP 列时，1 表示不装，0 表示装。请先核对板号、版本及手焊件。'));
  let generation=0,loaded:{name:string;lines:BomLine[]}|undefined,report:BomReport|undefined;
  const upload=button('导入单板 BOM',()=>input.click(),'bom-import');
  const download=button('导出核对单',()=>{if(report)save('见微-单板装配核对',bomCsv(report));},'bom-export');
  const clear=button('清除',()=>{generation++;loaded=undefined;note.textContent='';render();},'bom-clear');
  tools.append(upload,download,clear,input);
  source.append(intro,tools,caption,help);
  if(examples){
    const demo=el('div','','jw-tools bom-examples');
    demo.append(el('small','试用样表'));
    for(const [key,label] of [['original','原始清单'],['swapped','位号放错'],['planned','修正位号']] as const){
      const data=examples[key];
      if(typeof data!=='string')continue;
      demo.append(button(label,()=>load('示例 · '+label,()=>parseBom(data)),'bom-'+key));
    }
    source.append(demo,el('small','在「功能清单」选 R13、LED2，点「接受失去」并勾选两项条件。再对比后两张表，它们用料完全相同。'));
  }
  panel.append(source,note,out);

  async function load(name:string,read:()=>BomLine[]|Promise<BomLine[]>){
    const id=++generation;
    loaded=undefined;render();clear.hidden=false;note.textContent='正在读取 '+name+'…';
    try{
      const lines=await read();
      if(generation!==id||!panel.isConnected)return;
      loaded={name,lines};
      render();
    }catch(e){
      if(generation!==id)return;
      loaded=undefined;render();note.className='jw-caution';
      note.textContent='未完成核对。'+(e instanceof Error?e.message:'请检查文件格式后重试。');
    }
  }
  input.onchange=()=>{
    const file=input.files?.[0];input.value='';
    if(file)void load(file.name,()=>readBomFile(file));
  };
  function render(){
    intro.replaceChildren();
    const refs=plan.selected().flatMap(f=>f.plan.parts.map(p=>p.ref));
    intro.append(el('strong','每板保留 '+(plan.parts.length-refs.length)+' 个位置'+(refs.length?'，拟省 '+refs.length+' 个':'')),
      el('p',refs.length?'本次拟省 '+refs.join('、')+'。其余装配位按保留核对。':'尚无已确认的省装项，按原图核对。要调整方案，请回「功能清单」。'));
    report=undefined;out.replaceChildren();download.disabled=true;clear.hidden=!loaded;
    if(!loaded)return;
    const r=checkBom(plan,loaded.lines);
    report=r;download.disabled=false;
    note.className='';
    note.textContent=loaded.name+' · '+loaded.lines.length+' 行物料 · 已按当前选择核对';
    const flagged=r.differences+r.uncertain;
    const title=r.differences?'发现 '+r.differences+' 个差异':r.uncertain?'仍有位置需要确认':'已核对的位号和物料相符';
    const summary=el('div','','bom-result'+(flagged?' bom-attention':''));
    summary.append(el('strong',title),el('span',r.matched+' 个相符 · '+r.uncertain+' 个待核'+(r.separate?' · '+r.separate+' 个单列':'')));
    for(const message of r.swaps.slice(0,5))summary.append(el('p',message));
    const list=el('div','','jw-list'),bar=el('div','','jw-tools');
    const only=el('input'),label=el('label');
    only.type='checkbox';only.checked=!!flagged;
    label.append(only,'只看差异和待核');bar.append(label);bar.hidden=!flagged;
    out.append(summary,bar,list,el('small','仅核对本次单板清单与打开时的图纸及当前选择。封装、替代料和实板功能仍需确认。'));
    function draw(){
      list.replaceChildren();
      const rows=only.checked?r.checks.filter(c=>c.level==='差异'||c.level==='待核'):r.checks;
      let n=0;
      function more(){
        for(const c of rows.slice(n,n+30)){
          const card=el('div','','jw-feature bom-row'),head=el('div','','jw-line');
          card.dataset.level=c.level;card.dataset.ref=c.ref;
          head.append(el('strong',(c.ref||'未编号')+' · '+c.title));
          if(c.feature)head.append(button('查接线',()=>focus(c.ref),'bom-jump'));
          const loc=c.lines.length?'第 '+c.lines.map(l=>l.line).slice(0,8).join('、')+(c.lines.length>8?' 等':'')+' 行':'';
          card.append(head,el('div','方案 '+c.expected+'  /  BOM '+c.actual+(loc?'（'+loc+'）':''),'jw-path'));
          if(c.feature)card.append(el('p',c.feature));
          if(c.level!=='一致')card.append(el('p',c.detail));
          const part=(code?:string,model?:string)=>[code||'缺编号',model||'缺型号'].join(' · ');
          const model=c.component&&part(c.component.partNumber,c.component.model);
          if(model&&c.lines.length===1&&part(c.lines[0].code,c.lines[0].model)===model)card.append(el('small','同款物料　'+model));
          else{
            if(model)card.append(el('small','图纸　'+model));
            for(const line of c.lines.slice(0,4))card.append(el('small','清单　'+part(line.code,line.model)));
          }
          list.append(card);
        }
        n+=30;
        if(n<rows.length){
          const next=button('继续显示，剩余 '+(rows.length-n)+' 项',()=>{next.remove();more();});
          list.append(next);
        }
      }
      more();
    }
    only.onchange=draw;draw();
  }
  return {panel,render};
}
