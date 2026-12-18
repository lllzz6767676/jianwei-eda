import { firstText, parseJlcNetlist, record } from './circuit';
import { passiveValue } from './calculations';

type Row = Record<string, unknown>;
const nativeLibrary = {
  array: 'resistor-dil_4R-N_CAY16',
  dual: 'linear_LMV358?*_MM',
  led: 'led_LED_CHIP-LED0805',
  testpoint: 'SmartPrj_TP_SP_',
  atmega328: 'SmartPrj_ATMEGA328P-_PU',
  atmega16u2: 'SmartPrj_ATMEGA16U2-_MU',
} as const;

// The original resistor-dil / 4R-N / CAY16 device pairs in Arduino's A000066 EAGLE source.
// The editor's EAGLE import keeps this exact DeviceName and footprint but drops its gate map.
const cay16 = [
  ['A', '1', '8'],
  ['B', '2', '7'],
  ['C', '3', '6'],
  ['D', '4', '5'],
] as const;

function exactPins(part: Row) {
  const original = Object.values(record(part.pinInfoMap)).map(record);
  const map = new Map(original.map(pin => [firstText(pin.number), pin]));
  return !map.has(undefined) && map.size === original.length ? map as Map<string, Row> : undefined;
}

function enableArray(props: Row, pins: Map<string, Row>) {
  if (props['Origin Footprint'] !== 'CAY16' || pins.size !== 8) return;
  const terminals = cay16.flatMap(([gate, one, two]) => [
    { gate, pin: pins.get(one), name: '1' },
    { gate, pin: pins.get(two), name: '2' },
  ]);
  if (!terminals.every(({ pin, name }) => pin && pin.name === name && !firstText(pin.eagleGate, pin.eaglePin))) return;
  for (const { gate, pin, name } of terminals) Object.assign(pin!, { eagleGate: gate, eaglePin: name });
  describe(props, '四路独立排阻');
  const name = firstText(props.Name);
  const ohms = passiveValue(name, 'R');
  if (!firstText(props.Value) && name && ohms !== undefined && ohms > 0) props.Value = name;
}

function describe(props: Row, description: string) {
  const given = firstText(props.Description);
  props.Description = given ? given + '。' + description : description;
}

function enrich(part: Row) {
  const props = record(part.props);
  const names = Object.values(nativeLibrary) as readonly unknown[];
  if (!names.includes(props.DeviceName)) return;
  const pins = exactPins(part);
  if (!pins) return;
  const identity = props['Origin Footprint'];
  const symbolName = props.Name;
  switch (props.DeviceName) {
    case nativeLibrary.dual: {
      // Some imports keep the exact part number in Name only. Do not
      // promote a library alias or a conflicting value to a physical model.
      const labels=['OUT','-IN','+IN','V-','+IN','-IN','OUT','V+'];
      const name=firstText(symbolName);
      if(identity==='MSOP08'&&pins.size===8&&name&&/^LMV358IDGK[RT]?$/i.test(name)&&
         !firstText(props.Value,props['Manufacturer Part'],props.MPN)&&
         labels.every((n,i)=>pins.get(String(i+1))?.name===n))props.Value=name;
      break;
    }
    case nativeLibrary.array:
      enableArray(props, pins);
      break;
    case nativeLibrary.led:
      if (identity === 'CHIP-LED0805' && pins.size === 2 && pins.get('A')?.name === 'A' && pins.get('C')?.name === 'C') {
        describe(props, '发光二极管');
      }
      break;
    case nativeLibrary.testpoint:
      if (identity === 'TP-SP' && symbolName === 'TP_SP' && pins.size === 1 && pins.get('X')?.name === 'TESTP') describe(props, '测试点');
      break;
    case nativeLibrary.atmega328:
      if (identity === 'DIL28-3' && symbolName === 'ATMEGA328P-PU' &&
          pins.get('2')?.name === '(RXD)PD0' && pins.get('3')?.name === '(TXD)PD1') describe(props, 'ATmega328P 微控制器');
      break;
    case nativeLibrary.atmega16u2:
      if (identity === 'MLF32' && symbolName === 'ATMEGA16U2-MU(R)' &&
          pins.get('8')?.name === '(RXD1/AIN1/INT2)PD2' && pins.get('9')?.name === '(TXD1/INT3)PD3') describe(props, 'ATmega16U2 微控制器');
      break;
  }
}

/** Restore metadata removed by the native editor's import of these audited EAGLE library devices. */
export function parseNativeJlcNetlist(text: string) {
  if (!Object.values(nativeLibrary).some(device => text.includes(device))) return parseJlcNetlist(text);
  const native = record(JSON.parse(text.replace(/^\uFEFF/, '')));
  for (const part of Object.values(record(native.components))) enrich(record(part));
  return parseJlcNetlist(JSON.stringify(native));
}
