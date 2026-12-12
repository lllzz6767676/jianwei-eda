import JSZip from 'jszip';
import { parseBom, parseBomRows, type BomLine } from './bom-review';

const invalid='无法读取该工作簿。请选未加密的单表 XLSX，或另存为 UTF-8 CSV。';
const excessive='工作簿过大，请仅保留需要核对的单板明细，另存为 UTF-8 CSV。';
const decode=(bytes:Uint8Array)=>{
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
  catch{throw Error('表格编码无法识别，请另存为 UTF-8 CSV。');}
};

// Read only four specific XML entries. Do not unpack attachments, follow
// external relationships, evaluate formulas or insert document nodes in the UI.
async function workbook(bytes:Uint8Array){
  const zip=await JSZip.loadAsync(bytes).catch(()=>{throw Error(invalid);});
  if(Object.keys(zip.files).length>200)throw Error(excessive);
  let budget=8*1024*1024;
  async function xml(name:string){
    const entry=zip.file(name);
    if(!entry||entry.unsafeOriginalName!==name)throw Error(invalid);
    // JSZip's documented streaming API is absent in its 3.10.1 TS definitions.
    const stream=(entry as JSZip.JSZipObject&{
      internalStream:(type:'uint8array')=>JSZip.JSZipStreamHelper<Uint8Array>
    }).internalStream('uint8array');
    const chunks:Uint8Array[]=[];
    await new Promise<void>((resolve,reject)=>{
      stream.on('data',part=>{
        budget-=part.length;
        if(budget<0){stream.pause();reject(Error(excessive));return;}
        chunks.push(part);
      }).on('end',()=>resolve()).on('error',()=>reject(Error(invalid))).resume();
    });
    const text=decode(new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer()));
    if(/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text))throw Error(invalid);
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(doc.querySelector('parsererror'))throw Error(invalid);
    return doc;
  }
  const all=(el:Document|Element,name:string)=>Array.from(el.getElementsByTagNameNS('*',name));
  const sheets=all(await xml('xl/workbook.xml'),'sheet');
  if(sheets.length!==1||!['visible',null].includes(sheets[0].getAttribute('state')))
    throw Error('请单独保存要核对的那一张工作表，或将其另存为 UTF-8 CSV。');
  const id=Array.from(sheets[0].attributes).find(a=>a.localName==='id')?.value;
  const rels=all(await xml('xl/_rels/workbook.xml.rels'),'Relationship');
  const targets=rels.filter(r=>r.getAttribute('Id')===id&&r.getAttribute('Type')?.endsWith('/worksheet')&&!r.hasAttribute('TargetMode'));
  const target=targets[0]?.getAttribute('Target')?.replace(/^\/xl\//,'');
  if(!id||targets.length!==1||!target||!/^worksheets\/sheet\d+\.xml$/.test(target))throw Error(invalid);
  const text=(el:Element)=>all(el,'t').map(t=>t.textContent||'').join('');
  const strings=zip.file('xl/sharedStrings.xml')?all(await xml('xl/sharedStrings.xml'),'si').map(text):[];
  const sheet=await xml('xl/'+target);
  if(all(sheet,'f').length)throw Error('工作表含公式。请核对计算结果，粘贴为值后再导入。');
  const rows:string[][]=[];
  let end=0,chars=0;
  for(const row of all(sheet,'row')){
    const n=Number(row.getAttribute('r'));
    if(!Number.isInteger(n)||n<=end||n>20000)throw Error('工作表行号异常或超过 20000 行，请另存为单板 CSV。');
    if(['1','true'].includes(row.getAttribute('hidden')||''))throw Error('表中有隐藏行，请取消隐藏并核对明细后导入。');
    while(rows.length<n)rows.push([]);
    end=n;
    const fields=rows[n-1];
    for(const cell of all(row,'c')){
      const addr=cell.getAttribute('r')?.match(/^([A-Z]{1,2})(\d+)$/);
      if(!addr||Number(addr[2])!==n)throw Error(invalid);
      const col=Array.from(addr[1]).reduce((v,c)=>v*26+c.charCodeAt(0)-64,0)-1;
      if(col>=128||fields[col]!==undefined)throw Error('工作表有重复列或超过 128 列，请检查表格。');
      const value=all(cell,'v')[0]?.textContent??'',kind=cell.getAttribute('t')||'n';
      if(!['s','str','inlineStr','n','b'].includes(kind))throw Error('第 '+n+' 行含不支持的单元格，请检查错误值。');
      const v=kind==='s'?(/^\d+$/.test(value)?strings[Number(value)]:undefined):kind==='inlineStr'?text(cell):value;
      if(v===undefined)throw Error(invalid);
      chars+=v.length;
      if(chars>2*1024*1024)throw Error(excessive);
      fields[col]=v;
    }
  }
  return parseBomRows(rows);
}
export async function readBomFile(file:File):Promise<BomLine[]>{
  if(!file.size)throw Error('文件为空，请重新选择。');
  if(file.size>2*1024*1024)throw Error('文件超过 2 MB，请仅保留单板明细。');
  if(!/\.(xlsx|csv|tsv|txt)$/i.test(file.name))throw Error('请选 XLSX、UTF-8 CSV 或制表符文本。');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(/\.xlsx$/i.test(file.name))return workbook(bytes);
  if(bytes[0]===0x50&&bytes[1]===0x4b)throw Error(invalid);
  return parseBom(decode(bytes));
}
