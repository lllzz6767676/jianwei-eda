import type { NetLabel } from './circuit';

export type Selection = { kind: 'component'; id: string; ref?: string; sheetId?: string; pin?:string }
  | { kind: 'net'; label: NetLabel; primitiveId: string };

interface SelectSource {
  selected(): Promise<ISCH_Primitive[]>;
  get(id: string): Promise<ISCH_Primitive | undefined>;
  attribute(id: string): Promise<ISCH_PrimitiveAttribute | undefined>;
  component(id: string): Promise<ISCH_PrimitiveComponent | undefined>;
  parts?():Promise<ISCH_PrimitiveComponent[]>;
  current?():boolean;
}

const attributeScopes = new Map<string, string>([
  ['GLOBAL NET NAME', 'global'],
  ['OFF-PAGE CONNECTOR NAME', 'cross-page'],
]);

async function fromPrimitive(source: SelectSource, primitive: ISCH_Primitive, sheetId: string): Promise<Selection | undefined> {
  const id = primitive.getState_PrimitiveId();
  const type = primitive.getState_PrimitiveType();
  if (type === 'Attribute' || type === 'Text') {
    const attribute = type === 'Attribute' ? primitive as ISCH_PrimitiveAttribute : await source.attribute(id);
    if (!attribute) return undefined;
    const key = attribute.getState_Key()?.trim().toUpperCase();
    const name = attribute.getState_Value()?.trim();
    const parent = attribute.getState_ParentPrimitiveId();
    if (!parent) return undefined;
    if (name && (key === 'NET' || key === 'NAME' || attributeScopes.has(key))) {
      const kind = (await source.get(parent))?.getState_PrimitiveType();
      if (kind === 'Wire' || (kind === 'Component' && attributeScopes.has(key))) {
        return { kind: 'net', label: { name, sheetId, scope: attributeScopes.get(key) }, primitiveId: parent };
      }
    }
    if (key === 'DESIGNATOR') {
      const owner = await source.get(parent);
      if (owner?.getState_PrimitiveType() === 'Component') return fromPrimitive(source, owner, sheetId);
    }
    return undefined;
  }
  if (type === 'Wire') {
    const name = (primitive as ISCH_PrimitiveWire).getState_Net()?.trim();
    return name ? { kind: 'net', label: { name, sheetId }, primitiveId: id } : undefined;
  }
  if (type !== 'Component') return undefined;
  const part = primitive as ISCH_PrimitiveComponent;
  const category = part.getState_ComponentType();
  if (category === 'netflag' || category === 'netport' || category === 'offPageConnector') {
    const name = part.getState_Net()?.trim() || (await source.component(id))?.getState_Net()?.trim();
    const scope = category === 'offPageConnector' ? 'cross-page' : 'global';
    return name ? { kind: 'net', label: { name, sheetId, scope }, primitiveId: id } : undefined;
  }
  if (category !== 'part' && category !== 'block_symbol') return undefined;
  return { kind: 'component', id: part.getState_UniqueId() || id, ref: part.getState_Designator(), sheetId };
}

export async function readSelection(source: SelectSource, sheetId: string): Promise<Selection | undefined> {
  const primitives = await source.selected();
  // 4.1.128 returns "Pin" in the selection but "ComponentPin" in the
  // owning part's getAllPins(). A standalone symbol pin has no such owner.
  const isPin=(p:ISCH_Primitive)=>['Pin','ComponentPin'].includes(p.getState_PrimitiveType());
  const pins=primitives.filter(isPin);
  if(pins.length){
    if(pins.length!==1||primitives.some(p=>!isPin(p)&&p.getState_PrimitiveType()!=='Component'))return;
    const pin=pins[0] as ISCH_PrimitiveComponentPin;
    const id=pin.getState_PrimitiveId(),num=pin.getState_PinNumber?.()?.trim();
    if(!id||!num||pin.getState_NoConnected?.())return;
    // This API exposes no parent property on a component pin. Find its
    // actual owner by membership, never by splitting an opaque primitive ID.
    const parts=primitives.filter(p=>p.getState_PrimitiveType()==='Component') as ISCH_PrimitiveComponent[];
    if(parts.length>1)return;
    try{
      const components=await source.parts?.()??parts;
      const pool=components.filter(c=>['part','block_symbol'].includes(c.getState_ComponentType()));
      const hits:ISCH_PrimitiveComponent[]=[];
      for(let i=0;i<pool.length;i+=8){
        if(source.current&&!source.current())return;
        await Promise.all(pool.slice(i,i+8).map(async c=>{
          const owned=await c.getAllPins();
          if(!owned)throw Error('无法核对器件所属的引脚。');
          for(const p of owned)if(p.getState_PrimitiveId()===id){
            if(p.getState_PinNumber().trim()!==num||p.getState_NoConnected?.())throw Error('脚号或未连接状态冲突。');
            hits.push(c);
          }
        }));
        if(hits.length>1)return;
      }
      if(hits.length!==1||parts.length&&parts[0].getState_PrimitiveId()!==hits[0].getState_PrimitiveId()||
         source.current&&!source.current())return;
      const owner=await fromPrimitive(source,hits[0],sheetId);
      return owner?.kind==='component'?{...owner,pin:num}:undefined;
    }catch{return;}
  }
  const explicit = primitives.filter(primitive => primitive.getState_PrimitiveType() === 'Attribute');
  if (explicit.length === 1 && primitives.every(primitive => ['Wire', 'Attribute'].includes(primitive.getState_PrimitiveType()))) {
    const target = await fromPrimitive(source, explicit[0], sheetId);
    if (target?.kind === 'net') return target;
  }
  const resolved = await Promise.all(primitives.map(primitive => fromPrimitive(source, primitive, sheetId)));
  const targets = new Map<string, Selection>();
  for (const target of resolved) {
    if (!target) continue;
    const key = target.kind === 'component' ? `part:${target.id}` : `net:${target.primitiveId}:${target.label.name}`;
    targets.set(key, target);
  }
  return targets.size === 1 ? targets.values().next().value : undefined;
}
