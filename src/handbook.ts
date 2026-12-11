import type { CircuitIndex, Component, Net } from './circuit';
import { kind, ledPath, outputPin, resetInput } from './explanations';
import { sameProduct } from './catalog';
import { translatorReference } from './translator-reference';
import { packageDiagram } from './package-diagram';
import type { ProductIdentity } from './pricing';

export type Topic = 'led' | 'driver' | 'reset' | 'resistor' | 'capacitor' | 'device';
export interface ManualPart extends ProductIdentity {
  ref: string;
  topic: Topic;
  pin?: string;
}
export interface ManualNote {
  ref: string;
  text: string;
  url: string;
  page: number;
  section: string;
  conflict?: boolean;
}
export const ledPdf =
  'https://atta.szlcsc.com/upload/public/pdf/source/20260421/138E9BB83AF96951B666A4DAAECE0173.pdf';
export const mcuPdf =
  'https://atta.szlcsc.com/upload/public/pdf/source/20220812/8363ACEC51AD55ECEB84799464F7CB85.pdf';
const resistorPdf =
  'https://atta.szlcsc.com/upload/public/pdf/source/20200306/C422600_1E6D84923E4A46A82E41ADD87F860B5C.pdf';
export const isF103 = (p: Component) =>
  sameProduct({ code: p.partNumber, model: p.model }, { code: 'C8734', model: 'STM32F103C8T6' });
export const isNcdLed = (p: Component) =>
  sameProduct({ code: p.partNumber, model: p.model }, { code: 'C84263', model: 'NCD0603R1' });

export function handbookFor(index: CircuitIndex, target: { part: Component } | { net: Net }) {
  const materials = new Map<string, ManualPart>(),
    notes: ManualNote[] = [];
  const add = (part: Component, topic: Topic, pin?: string) => {
    if (part.partNumber && part.model)
      materials.set(part.id, {
        ref: part.ref,
        code: part.partNumber,
        model: part.model,
        url: part.productUrl,
        topic,
        pin,
      });
  };
  const part = 'part' in target ? target.part : undefined;
  if (part) {
    const k = kind(part);
    add(part, k === 'resistor' || k === 'capacitor' || k === 'led' ? k : 'device');
    const reference = translatorReference(part.model);
    if (reference) notes.push({ref:part.ref,url:reference.pdf,page:reference.page,section:reference.section,text:reference.text});
    const diagram = packageDiagram({code:part.partNumber,model:part.model});
    if (diagram) notes.push({ref:part.ref,url:diagram.url,page:diagram.page,section:diagram.section,text:diagram.text});
  }
  const nets = 'net' in target ? [target.net] : index.netsFor(target.part.id);
  if ('net' in target)
    for (const e of target.net.endpoints) {
      const c = index.components.get(e.componentId);
      if (c && materials.size < 6) {
        const k = kind(c);
        add(c, k === 'resistor' || k === 'capacitor' || k === 'led' ? k : 'device', e.pinName);
      }
    }
  const pair = part ? ledPath(index, part) : undefined;
  if (pair) {
    add(pair.resistor, 'resistor');
    add(pair.led, 'led');
    const driver = pair.gpio && outputPin(index, pair.gpio.net);
    const chip = driver && index.components.get(driver.componentId);
    if (chip && driver) {
      add(chip, 'driver', driver.pinName);
      if (isF103(chip) && /^PC1[345](?:\b|_)/i.test(driver.pinName || '')) {
        notes.push({
          ref: chip.ref,
          page: 33,
          section: 'DS5319 Rev 18 · 引脚表注释',
          url: mcuPdf,
          conflict: !!pair.ground,
          text: pair.ground
            ? driver.pinName +
              ' 在图中向灯供电。手册要求这个脚不能作为电流源驱动 LED。要保留状态灯，需调整驱动接法。'
            : driver.pinName + ' 用于吸收电流时，需核对 3 mA、2 MHz 和 30 pF 的限制。',
        });
      }
    }
    if (isNcdLed(pair.led))
      notes.push({
        ref: pair.led.ref,
        page: 1,
        section: 'FGH/BD-0053.01-21B · 光电参数',
        url: ledPdf,
        text: '25 ℃、20 mA 时，正向压降为 1.5～2.6 V，典型值 2.0 V。25 mA 属于绝对最大额定值。其他工作电流下需用相应压降。',
      });
  }
  for (const net of nets) {
    const pin = net.endpoints.find((p) => {
      const c = index.components.get(p.componentId);
      return c && resetInput(c, p);
    });
    const chip = pin && index.components.get(pin.componentId);
    if (!chip || !pin) continue;
    add(chip, 'reset', pin.pinName);
    if (isF103(chip))
      notes.push({
        ref: chip.ref,
        page: 66,
        section: 'DS5319 Rev 18 · 表 38',
        url: mcuPdf,
        text: 'NRST 达到 2.0 V 时保证识别为高电平。它还自带弱上拉，表中在输入接地时给出 30～50 kΩ，典型 40 kΩ。外接上拉与其并联，实际回升时间会受两者影响。',
      });
  }
  for (const p of materials.values())
    if (sameProduct(p, { code: 'C11702', model: '0402WGF1001TCE' })) {
      notes.push({
        ref: p.ref,
        page: 5,
        section: 'UNI-ROYAL V.3 · Ratings',
        url: resistorPdf,
        text: '0402 规格的最高工作电压为 50 V。设计还要满足额定功率限制。',
      });
    }
  return { materials: [...materials.values()], notes };
}

export function boardHandbooks(index: CircuitIndex) {
  const unique = new Map<string, ManualPart>();
  for (const c of index.components.values()) {
    for (const p of handbookFor(index, { part: c }).materials) {
      const key = p.code + '|' + p.topic + '|' + (p.pin ?? '');
      if (!unique.has(key)) unique.set(key, p);
    }
  }
  const priority = (p: ManualPart) =>
    ['driver', 'reset', 'led', 'device', 'resistor', 'capacitor'].indexOf(p.topic);
  return [...unique.values()].sort((a, b) => priority(a) - priority(b));
}
