import type { AnalysisContext } from './analysis';
import { groundName, supplyName } from './explanations';

function seriesRails(ctx: AnalysisContext) {
  if (!ctx.series) return;
  const { outer, ledOuter, shared, led, ledPin } = ctx.series;
  const high = supplyName.test(outer) ? outer : supplyName.test(ledOuter) ? ledOuter : undefined;
  const low = groundName.test(outer) ? outer : groundName.test(ledOuter) ? ledOuter : undefined;
  if (!high || !low || high === low) return;
  const names = (line: string) => line.slice(0, line.indexOf(' = ')).replace(/ \[[^\]]+\]$/, '');
  const lookup = (name: string) => ctx.nets.filter(n => names(n.line) === name);
  const middle = lookup(shared), end = lookup(ledOuter);
  if (middle.length !== 1 || end.length !== 1) return;
  const sharedPins = middle[0].line.split(' = ')[1].split(', ');
  const outwardPins = end[0].line.split(' = ')[1].split(', ');
  const inside = sharedPins.find(p => p.startsWith(led + '.' + ledPin + '('));
  const outside = outwardPins.filter(p => p.startsWith(led + '.'));
  if (!inside || outside.length !== 1) return;
  const anodeInside = inside.endsWith('(A)') && outside[0].endsWith('(K)');
  const anodeOutside = inside.endsWith('(K)') && outside[0].endsWith('(A)');
  if (!((anodeInside && outer === high) || (anodeOutside && ledOuter === high))) return;
  const signals = ctx.nets.map(n => names(n.line)).filter(n => n && n !== shared && n !== outer && n !== ledOuter &&
    !supplyName.test(n) && !groundName.test(n));
  return { high, low, signals, groundedCathode: anodeInside && groundName.test(ledOuter), shared, sharedId: middle[0].id };
}

/** Flag a direct power-branch/control contradiction, preserving the independent reply verbatim. */
export function branchConflicts(ctx: AnalysisContext, answer: string): string[] {
  const branch = seriesRails(ctx);
  if (!branch) return [];
  const sentences = answer.split(/[。！？!?\n；;]/);
  const warnings = branch.signals.filter(net => sentences.some(sentence => {
    const mentions = sentence.includes(net) && /高电平|低电平|拉高|拉低|置高|置低|控制.{0,8}(?:灯|亮|灭)/.test(sentence);
    return mentions && /(?:亮|灭|发光|熄|导通)/.test(sentence) &&
      !/无关|没有关系|并未|未接|无论|不论|不影响|不决定|不控制|不参与|不依赖|不取决|不受|不在|无需|均亮|都亮/.test(sentence);
  })).map(net => '回答把 ' + net + ' 的电平列为亮灭条件。网表中，这条串联支路的两端是 ' + branch.high + ' 和 ' + branch.low +
    '。该电源已建立时，' + net + ' 没有直接接入这条支路。');
  if (branch.groundedCathode && sentences.some(sentence =>
    (sentence.includes(branch.shared) || sentence.split(/[^\w]+/).includes(branch.sharedId)) &&
    /(?:被拉低|拉低至|拉低到|拉到地|接地电位).{0,75}(?:才亮|才能点亮|就会点亮)/.test(sentence))) {
    warnings.push('此处把降低阳极电压作为点亮条件。阴极已接 ' + branch.low + '，降低阳极 ' + branch.shared +
      ' 的电压会减小正向压差。请按二极管 A 到 K 的方向复核。');
  }
  return warnings;
}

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
    const rails = seriesRails(ctx);
    return [
      '网表接线为「' + outer + '」— ' + resistor + ' —「' + shared + '」— ' + led + ' —「' + ledOuter + '」。中间网只有 ' +
        resistor + '.' + resistorPin + ' 和 ' + led + '.' + ledPin + ' 两个引脚，所以这两只元件串联。',
      '任一元件不焊且焊盘留空，这条支路就断开。短接 ' + resistor + ' 的两只焊盘会绕过原电阻。',
      ...(rails ? ['沿 A、K 和实际接线，此支路由 ' + rails.high + ' 接到 ' + rails.low + '。若电源电压足够且按图装配，' + led +
        ' 显示这路供电。' + (rails.signals.length ? '图上另列的 ' + rails.signals.slice(0, 3).join('、') + ' 并未直接串入灯支路。' : '')] : []),
    ];
  }
  return capacitorFinding(ctx);
}

/** The same verified graph observations can be supplied independently to either model on request. */
export function withCircuitEvidence(ctx: AnalysisContext): AnalysisContext {
  const findings = circuitFindings(ctx);
  if (!findings.length) return ctx;
  const extra = findings.map(finding => ('本机根据当前网表复核 · ' + finding).slice(0, 900));
  return { ...ctx, anchors: [...ctx.anchors.slice(0, Math.max(0, 16 - extra.length)), ...extra].slice(-16) };
}
