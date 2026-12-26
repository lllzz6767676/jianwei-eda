// Both readers interpret the same JLC schematic properties. A missing BOM
// entry alone does not certify that the part is intentionally unpopulated.
export function assemblyExclusion(props:Record<string,unknown>):'dnp'|'no-bom'|undefined{
  const flag=(v:unknown)=>String(v??'').trim().toLowerCase();
  const no=(v:unknown)=>['no','false','0','否'].includes(flag(v));
  if([props.Value,props.Assembly].some(v=>['dnp','dni','不贴装','不装配'].includes(flag(v)))||
    [props.DNP,props.DNI,props['Do Not Populate'],props['不贴装']].some(v=>['yes','1','true','是','dnp','dni'].includes(flag(v)))||
    no(props.Populate))return 'dnp';
  if([props['Add into BOM'],props['Add to BOM'],props.BOM,props['加入BOM']].some(no))return 'no-bom';
}
