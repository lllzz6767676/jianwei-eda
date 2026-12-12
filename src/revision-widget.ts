import { compareRevisions, exportRevision, revisionSources, revisionLimit, type Revision, type RevisionReview } from './revision';
import { reviewContent, reviewHtml, reviewStyle } from './revision-report';

const element=<T extends keyof HTMLElementTagNameMap>(tag:T,text='',cls='')=>{
  const item=document.createElement(tag);item.textContent=text;item.className=cls;return item;
};
function button(label:string,click:()=>void,cls=''){
  const b=element('button',label,cls);b.type='button';b.onclick=click;return b;
}
async function save(name:string,content:string,mime:string){
  const blob=new Blob([content],{type:mime+';charset=utf-8'});
  if(typeof eda!=='undefined'&&eda.sys_FileSystem?.saveFile){
    await eda.sys_FileSystem.saveFile(blob,name);
    return;
  }
  const link=element('a');
  link.download=name;link.href=URL.createObjectURL(blob);
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),20000);
}

export interface RevisionPair {
  before:Revision;
  after:Revision;
  focus:(side:'before'|'after',ref:string)=>void;
}

function content(panel:HTMLElement,review:RevisionReview,kind:'pair'|'group',focus?:RevisionPair['focus']){
  // Both the static HTML and the embedded panel use the same escaped markup.
  panel.innerHTML=reviewContent(review,focus?kind:false);
  if(focus)for(const b of panel.querySelectorAll<HTMLButtonElement>('.rv-jump button')){
    const side=b.dataset.focusBefore!==undefined?'before':'after';
    const item=review.opportunities[Number(b.dataset.focusBefore??b.dataset.focusAfter)];
    b.onclick=()=>focus(side,item.refs[0]);
  }
}

function setup(panel:HTMLElement,kind:'pair'|'group'){
  const style=element('style',reviewStyle),tools=element('div','','jw-tools rv-tools'),output=element('div','','rv-output');
  const note=element('p','','rv-notice');
  note.setAttribute('role','status');
  const error=(e:unknown)=>{note.textContent=e instanceof Error?e.message:'复核失败，请检查文件。';note.setAttribute('role','alert');};
  const share=button('导出复核单 HTML',()=>{
    if(result)void save('见微-改版复核.html',reviewHtml(result),'text/html').catch(error);
  },'rv-export');
  let result:RevisionReview|undefined;
  function clear(){result=undefined;share.disabled=true;output.replaceChildren();note.textContent='';note.setAttribute('role','status');}
  function render(old:Revision,next:Revision,focus?:RevisionPair['focus']){
    clear();
    try {
      result=compareRevisions(old,next);
      content(output,result,kind,focus);
      share.disabled=false;
    }catch(e){error(e);}
  }
  clear();tools.append(share);panel.append(style,tools,note,output);
  return {tools,note,render,clear,error};
}

export function revisionTab(current:()=>Revision,locate:(ref:string)=>void){
  const section=element('section','','rv-tab');
  const {tools,note,render,clear,error}=setup(section,'group');
  const show=(source:Revision)=>render(source,current(),(_side,ref)=>locate(ref));
  const file=element('input');
  file.type='file';file.accept='.json,.html,.htm,application/json,text/html';file.hidden=true;
  file.setAttribute('aria-label','导入基准、旧版点读 HTML 或上版网表');
  const diagrams=element('select','','rv-sheets');
  diagrams.setAttribute('aria-label','上版原理图');diagrams.hidden=true;
  const choose=button('导入上版对比',()=>file.click(),'rv-import');
  const download=button('导出本版基准',()=>{
    try{void save('见微-改版基准.json',exportRevision(current()),'application/json').catch(error);}
    catch(e){error(e);}
  },'rv-baseline');
  tools.prepend(download,choose);
  const help=element('details','','rv-help');help.open=true;
  help.append(element('summary','如何比较自己的两版图纸'),
    element('p','先在旧图中导出基准。改完图后重新打开整板取舍，导入这份基准，就能看到哪个脚改接、哪些功能要重新确认。也可直接导入以前转发的点读 HTML 或上版 JLCEDA 网表 JSON。'),
    element('small','仅在本机比较。基准含器件、接线及已选候选位号，复核单含差异与相关支路。分享前请确认这些信息可以公开。'));
  section.append(file);tools.after(diagrams);
  tools.after(help);
  let generation=0;
  file.onchange=async()=>{
    const f=file.files?.[0];file.value='';
    if(!f)return;
    const ticket=++generation;
    clear();
    diagrams.replaceChildren();diagrams.hidden=true;diagrams.onchange=null;
    note.textContent='正在读取上版…';
    try{
      if(!f.size||f.size>revisionLimit)throw Error('请选择 12 MB 以内的非空基准、点读 HTML 或网表。');
      const data=await f.arrayBuffer();
      if(ticket!==generation||!section.isConnected)return;
      const text=new TextDecoder('utf-8',{fatal:true}).decode(data);
      const sources=revisionSources(text,'上版网表');
      help.open=false;
      if(sources.length===1){show(sources[0]);return;}
      note.textContent='旧文件包含多张原理图，请先选择上版。';
      diagrams.hidden=false;
      diagrams.append(new Option('选择上版原理图',''),...sources.map((s,i)=>new Option((i+1)+' · '+s.label,String(i))));
      diagrams.onchange=()=>{
        clear();
        if(diagrams.value!=='')show(sources[Number(diagrams.value)]);
      };
    }catch(e){if(ticket===generation)error(e instanceof TypeError?Error('文件编码无效，请保存为 UTF-8。'):e);}
  };
  return section;
}

export function openRevisionPair(pair:RevisionPair){
  if(document.querySelector('.jw-board'))return;
  const dialog=element('dialog','','jw-board rv-pair'),top=element('div','','jw-top'),line=element('div','','jw-line');
  const body=element('div','','jw-scroll');
  dialog.setAttribute('aria-label','两版接线与装配复核');
  line.append(element('h2','改版复核'),button('关闭',()=>dialog.close(),'jw-close'));
  top.append(line);
  dialog.append(top,body);
  const {tools,render}=setup(body,'pair');
  top.append(tools);
  render(pair.before,pair.after,(side,ref)=>{dialog.close();pair.focus(side,ref);});
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
}
