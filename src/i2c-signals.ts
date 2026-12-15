import type {CircuitIndex, Net} from './circuit';
// Net labels help disambiguate numbered buses, but never prove a connection.
// Only an entry in the chip symbol can identify an I²C endpoint.
export function busLabel(value:string) {
  const s=value.trim().toUpperCase();
  if(s.length>128)return;
  const m=/^(?:(.*)[._/\s-])?(?:I2C(\d*)[._/\s-]?)?(SDA|SCL)(?:[._/\s-]?(\d+|[A-Z]))?$/.exec(s);
  if(!m)return;
  return {line:m[3],bus:[m[1]??'',m[2]??'',m[4]??''].join('/')};
}

export function paired(data:string,clock:string) {
  const d=busLabel(data),c=busLabel(clock);
  return !!d&&!!c&&d.line==='SDA'&&c.line==='SCL'&&d.bus===c.bus;
}

export function busPin(raw?:string) {
  if(!raw||raw.length>180)return;
  const tokens=raw.toUpperCase().split(/[()/,\s|]+/).filter(Boolean);
  const hits=tokens.filter(t=>/^(?:I2C\d*[_-]?)?(?:SDA|SCL)(?:[_-]?(?:[AB]|\d+))?$/.test(t));
  if(hits.length!==1)return;
  const pin=busLabel(hits[0]);
  if(pin)return {...pin,mux:tokens.length>1};
}

export const anonymousBus=(s:string)=>/^(?:\$\d+N\d+|N\$\d+|N\d+|NET[-_]?\d+|NET-\([^()]+\))$/i.test(s.trim());

export function matchedPin(pin:string|undefined,net:string){
  const p=busPin(pin);
  if(!p)return;
  const n=busLabel(net);
  if(n&&n.line!==p.line||p.mux&&!n)return;
  return p;
}

// Some symbols name a pin SDA even though the paired nets also carry
// SPI labels. The mode must be confirmed on both wires of that same bus.
export const alternateBus=(name:string)=>/(?:^|[/_\s-])(?:PICO|POCI|MOSI|MISO|SDI|SDO|SCK|SCLK|SPI\d*)(?:$|[/_\s-])/i.test(name);
export function multiplexedBus(index:CircuitIndex,net:Net){
  if(alternateBus(net.name))return true;
  return net.endpoints.some(e=>{
    const chip=index.components.get(e.componentId),pin=busPin(e.pinName);
    if(!chip||chip.excluded||!pin)return false;
    if(pin.mux)return true;
    return index.netsFor(chip.id).some(n=>n!==net&&n.endpoints.some(p=>{
      if(p.componentId!==chip.id)return false;
      const other=busPin(p.pinName);
      return other&&other.line!==pin.line&&other.bus===pin.bus&&(other.mux||alternateBus(n.name));
    }));
  });
}
