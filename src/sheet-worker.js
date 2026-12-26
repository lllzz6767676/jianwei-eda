// Isolated, short-lived worker. PDF.js gets bytes, never a URL or credentials.
// Its worker-side handler is bundled in this same thread for offline use.
import 'pdfjs-dist/build/pdf.worker.mjs';
import {getDocument} from 'pdfjs-dist/build/pdf.mjs';
import {extractPage,marks} from './sheet-table';
self.addEventListener('message',async({data})=>{
  if(!data?.bytes)return;
  let task;
  try{
    const {bytes,pin,models}=data;
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hash=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
    task=getDocument({data:new Uint8Array(bytes),useWorkerFetch:false,isEvalSupported:false,disableFontFace:true,
      useSystemFonts:false,isOffscreenCanvasSupported:false,isImageDecoderSupported:false,useWasm:false,verbosity:0});
    const doc=await task.promise;
    if(doc.numPages>400)throw Error('length');
    const hits=new Set(),tables=[],pins=[];
    let missing=0,skipped=0,count=0;
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i);
      const {items}=await page.getTextContent();
      count+=items.length;
      if(items.length>30000||count>800000)throw Error('length');
      const words=items.filter(a=>a.str?.trim()&&a.transform[0]>0&&Math.abs(a.transform[1])<.01)
        .map(a=>({s:a.str.trim(),x:a.transform[4],y:a.transform[5],w:a.width,h:a.height}));
      if(!words.length||page.rotate){missing++;page.cleanup();continue;}
      const p=extractPage(words,i,pin);
      for(const m of marks(p.text,models))hits.add(m);
      tables.push(...p.tables);skipped+=p.skipped;
      if(pins.length<60)pins.push(...p.pins.slice(0,60-pins.length));
      if(tables.length>6000)throw Error('length');
      page.cleanup();
    }
    self.postMessage({sheet:{hash,pages:doc.numPages,tables,hits:[...hits],pins,missing,skipped}});
  }catch(e){
    self.postMessage({failed:e.name==='PasswordException'?'文件受密码保护，请使用已解锁副本。':e.message==='length'?'文件过长或表格过密，请分册导入。':'无法读取 PDF，请检查文件、文字层和浏览器版本。'});
  }finally{await task?.destroy();}
});
