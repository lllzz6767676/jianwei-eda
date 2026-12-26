// In imported projects the visible value can survive only as the instance
// Name. Never promote a footprint size, a reference or a template to a value.
export function importedPassive(ref:string,name:unknown,footprint:unknown){
  if(!footprint||typeof name!=='string'||!/^[RC]\d+[A-Z]?$/i.test(ref))return;
  const s=name.trim();
  if(!s||s.length>48||s===footprint||/^(?:0\d+|01005|2010|2512|1206|1210|1812|2220|[1-9]\d{3,})$/.test(s))return;
  if(/^(?:DNP|DNI|DNF|NF|NC|NM|不装|不贴装)$/i.test(s))return s;
  if(/^R/i.test(ref)){
    const tol=/^(.*?\S)(?:\s*±\s*|\s+)(\d+(?:\.\d+)?)\s*%$/.exec(s);
    if(tol&&!(Number(tol[2])>0&&Number(tol[2])<=100))return;
    const value=tol?tol[1]:s;
    if(value===footprint||/^(?:0\d+|\d{4,})$/.test(value))return;
    if(/^(?:\d+(?:\.\d+)?\s*[kKMRrm]?|\d+[kKMRrm]\d+)\s*(?:[ΩΩ]|[Oo][Hh][Mm][Ss]?)?$/.test(value))return s;
  }else if(/^(?:\d+(?:\.\d+)?\s*(?:[pnuμµmN]F?|F)|\d+[pnuμµm]\d+)$/.test(s))return s;
}
