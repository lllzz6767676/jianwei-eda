import type { AnalysisContext } from './analysis';

function namedVoltage(name: string): number | undefined {
  const parts = /^([+-]?\d+)(?:v(\d+)|(?:\.(\d+))?v)$/i.exec(name);
  if (parts) return Number(parts[1] + '.' + (parts[2] ?? parts[3] ?? '0'));
}

function equalVoltageNets(ctx: AnalysisContext): string[] {
  const rails = new Map<number, { name: string; description: string }[]>();
  for (const { id, line } of ctx.nets) {
    const separator = line.indexOf(' = ');
    if (separator < 0) continue;
    const label = line.slice(0, separator);
    const name = label.replace(/ \[[^\]]+\]$/, '');
    const voltage = namedVoltage(name);
    if (voltage === undefined) continue;
    const pins = line.slice(separator + 3).split(' …')[0].split(/, (?![^(]*\))/).filter(Boolean);
    const electrical = pins.filter(pin => /\((?:VOUT|VIN|VBUS|VDDA?|VCC)\w*\)/i.test(pin));
    const examples = (electrical.length ? electrical : pins).slice(0, 2);
    const description = id + '「' + label + '」' + (examples.length ? '含 ' + examples.join('、') : '');
    if (!rails.has(voltage)) rails.set(voltage, []);
    rails.get(voltage)!.push({ name, description });
  }
  return [...rails.values()].filter(group => new Set(group.map(rail => rail.name)).size > 1).map(group =>
    group.map(rail => rail.description).join('，') + '。这些网名表示同一标称电压，网表分别列出了各自的端点。判断它们之间是否有供电路径，还需要看到实际连接。');
}

function capacitorFinding(ctx: AnalysisContext): string[] {
  const { target } = ctx;
  const component = ctx.components.find(line => line.startsWith(target + ' '));
  if (!/^C\d/i.test(target) || !component) return [];
  const capacitance = /^(?:\d+(?:\.\d+)?|\.\d+)\s*[fpnμµum]?f(?=\s|$)/i.exec(component.slice(target.length + 1))?.[0];
  if (!capacitance) return [];

  const ground = /^(?:[ADPSC]?GND|[AD]?VSS|0V)$/i;
  const isSupply = (name: string) => /^(?:[AD]?VDD|VCC|VBUS|VBAT)$/i.test(name) || Boolean(namedVoltage(name));
  for (const trace of ctx.traces) {
    const sections = trace.split(' — ');
    if (sections.length !== 3) continue;
    const [left, path, right] = sections;
    const pins = path.split(' / ');
    if (pins.length !== 2 || !pins.every(pin => pin.startsWith(target + '.'))) continue;
    const [zero, supply] = ground.test(left) ? [left, right] : [right, left];
    if (!ground.test(zero) || ground.test(supply) || !isSupply(supply)) continue;
    return ['网表接线为 ' + trace + '。' + target + '（' + capacitance + '）并联在供电网和地之间。电源电压短时下跌时，已充电的电容可以向同一供电网提供短时电流。'];
  }
  return [];
}

export function circuitFindings(ctx: AnalysisContext): string[] {
  if (ctx.scope === 'board') return equalVoltageNets(ctx);
  if (ctx.scope !== 'component') return [];
  if (ctx.series) {
    const { resistor, led, shared, outer, ledOuter, resistorPin, ledPin } = ctx.series;
    return [
      '网表接线为「' + outer + '」— ' + resistor + ' —「' + shared + '」— ' + led + ' —「' + ledOuter + '」。中间网只有 ' +
        resistor + '.' + resistorPin + ' 和 ' + led + '.' + ledPin + ' 两个引脚，所以这两只元件串联。',
      '任一元件不焊且焊盘留空，这条支路就断开。短接 ' + resistor + ' 的两只焊盘会绕过原电阻。',
    ];
  }
  return capacitorFinding(ctx);
}
