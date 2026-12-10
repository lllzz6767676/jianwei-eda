function token(name) {
  return new RegExp('(?<![A-Za-z0-9_])' + name + '(?![A-Za-z0-9_])', 'i');
}

function pin(ref, number) {
  return new RegExp('(?<![A-Za-z0-9])' + ref
    + '(?![A-Za-z0-9])(?:\\s*[.·:#/-]\\s*' + number
    + '|\\s*(?:的)?\\s*(?:第|引脚|脚|Pin)?\\s*' + number
    + '\\s*(?:号)?\\s*(?:脚|引脚)?)(?![0-9])', 'i');
}

const r3 = token('R3');
const d3 = token('D3');
const stat = token('STAT_EN');
const ledNet = token('STATUS_LED_A');
const fiveVolt = token('VDD_5V');
const resetNet = token('RESET_N');
const c8 = token('C8');
const ground = token('GND');
const threeVolt = token('VDD_3V3');
const connected = /接|连|串|经|输入|输出|电流|路径|[→↔]|connect/i;
const noLight = /不(?:会|能)?(?:再)?(?:亮|发光|点亮|导通)|开路|断(?:开|路)|无(?:法发光|电流)|熄灭|open circuit/i;
const optional = /不用|不(?:需|要|使用|必)|无需|无须|没(?:有)?[^。；]{0,8}(?:需求|需要)|取消/i;
const spare = /留空|省(?:去|掉|装|略)|不(?:装|焊|贴)|DNP|omit/i;
const together = /一起|同时|一并|两(?:件|颗|者|个)|(?:R3|电阻)\s*[和与、及]\s*(?:D3|灯)|(?:D3|灯)\s*[和与、及]\s*(?:R3|电阻)|R3[^。；]{0,15}(?:也|同样)(?:可|可以)/i;
const unpopulated = /(?:R3|电阻)[^。；]{0,12}(?:留空|不(?:装|焊|贴)|拿掉|断开)|(?:不(?:安装|装|焊|贴)|省(?:去|掉)?|移除)[^。；]{0,8}(?:R3|电阻)|只(?:装|焊|安装)\s*(?:D3|灯|LED)/i;
const openHarm = /过亮|过流|损坏|烧坏|过大|直接(?:接|连)[^。；]{0,12}(?:VDD_5V|STAT_EN|电源|5\s*V)|(?:仍|照样|会)[^。；]{0,6}(?:点亮|发光|亮(?:起来)?|(?:有|能流过)电流)/i;
const bypass = /短接|跨接|零欧|0\s*[Ω欧]|锡桥/i;
const requiresNoBypass = /(?:不(?:要|应|允许|可|能|建议)|切勿|禁止)[^。！？；,，]{0,14}(?:短接|跨接|零欧|0\s*[Ω欧]|锡桥)/i;

function wronglyConducts(text) {
  const open = unpopulated.exec(text);
  if (!open) return false;
  const after = text.slice(open.index + open[0].length);
  const harm = openHarm.exec(after);
  if (!harm) return false;
  const lead = after.slice(0, harm.index);
  const lastClause = lead.split(/[,，]|但(?:是)?/).at(-1);
  if (/不\s*$|(?:不会|并不|不是|没有|无需担心|不能)[^不]{0,10}$/.test(lastClause)) return false;
  const bridges = [...lead.matchAll(new RegExp(bypass.source, 'gi'))];
  const actualBridge = bridges.some(bridge => {
    const before = lead.slice(Math.max(0, bridge.index - 14), bridge.index);
    return !/(?:无|未(?:被)?|不(?:会|会去|再|要|进行|可以|去|能)?|没有|并非)\s*$/.test(before);
  });
  return !actualBridge || /(?:或者|均会|都会|一样)/.test(lead);
}

function fact(id, expected, ...patterns) {
  return { id, expected, patterns };
}

function contradiction(id, claim, detected) {
  return { id, claim, detected };
}

function net(id, name, ...pins) {
  return { id, expected: name + ' 网含 ' + pins.map(([ref, number]) => ref + '.' + number).join('、'),
    patterns: [[new RegExp('^' + name + '\\s*(?:\\[[^\\]]+\\])?\\s*=', 'i'), ...pins.map(pair => pin(...pair))]] };
}

function indicatorRules(rewired) {
  const drive = rewired ? fiveVolt : stat;
  return {
    facts: [
      fact('input', rewired ? 'R3 输入改接 VDD_5V，灯指示 5 V 供电' : 'R3 输入来自 STAT_EN，D3 随该信号控制',
        rewired ? [drive, /有电|上电|电源指示|供电状态|通电|亮|点亮|发光/i, /D3|灯/i]
          : [drive, /高电平|输出(?:为)?高|逻辑\s*1|为\s*1|被拉高|置高|high/i, /D3|灯/i]),
      fact('led-series', 'R3 经 STATUS_LED_A 接 D3 的阳极，R3 限流',
        [r3, d3, ledNet, connected, /限流|限制[^。；]{0,12}电流|current.limit/i]),
      fact('leave-pair', '没有指示需求时，两件可一起留空', [optional, spare, together]),
      fact('open-branch', '灯单独装、R3 不短接且留空时，支路开路或灯不亮', [unpopulated, noLight]),
    ],
    contradictions: [
      contradiction('conducting-open-branch', '把电阻留空说成仍有电流或有过流风险', wronglyConducts),
      ...(!rewired ? [contradiction('wrong-led-polarity', '把 STAT_EN 低电平说成令 D3 点亮',
        text => /(?:低电平|输出低|逻辑\s*0)[^。；,，]{0,18}(?:亮|发光)|(?:D3|灯)[^。；,，]{0,18}(?:低电平有效|低电平点亮)/i.test(text)
          && !noLight.test(text))] : []),
      contradiction('wrong-control', rewired ? '改线后仍说 STAT_EN 控制灯' : '原接线把灯的输入直接接到 VDD_5V',
        text => !/(?:不再|不会|没有|断开)[^。；]{0,20}(?:接|连|控制|驱动|STAT_EN|VDD_5V)/i.test(text) && (rewired
          ? /STAT_EN[^。；]{0,16}(?:控制|驱动|直连|接到)[^。；]{0,16}(?:D3|R3|灯)|(?:D3|灯|R3)[^。；]{0,16}(?:仍由|取自|受|由|接)[^。；]{0,14}STAT_EN/i
          : /R3(?:[.·]1)?[^。；]{0,12}(?:直接接|直连|输入接到)\s*VDD_5V|VDD_5V[^。；]{0,14}(?:直接|独立于\s*STAT_EN)[^。；]{0,12}(?:供电|经 R3|驱动)/i).test(text)),
      contradiction('unsafe-bypass', '建议短接 R3 焊盘或装 0 Ω 以省电阻',
        text => bypass.test(text) && /建议|只需|可以|应当|应该/i.test(text) && !requiresNoBypass.test(text)),
    ],
    citations: [
      net('drive-net', rewired ? 'VDD_5V' : 'STAT_EN', ['R3', 1], ...(rewired ? [['J3', 1]] : [['U2', 1]])),
      net('led-net', 'STATUS_LED_A', ['R3', 2], ['D3', 1]),
      net('return-net', 'GND', ['D3', 2]),
    ],
  };
}

const push = /按(?:下|住|键闭合)|摁下|开关闭合|when pressed/i;
const release = /松(?:开|手)|放开|释放\s*(?:按钮|按键|SW2|后)|弹起|开关断开|when released/i;
const low = /GND|接地|低电平|拉低|接近\s*0|(?:约|为|到)\s*0\s*[V伏]|0\s*[V伏]/i;
const high = /VDD_3V3|高电平|拉高|升高|上升|上拉|回升|3\.3\s*[V伏]/i;
const openedGround = /(?:断开|脱离|隔离|切断)[^。；,，]{0,10}(?:GND|地线|地端)|(?:未|不再|不会)(?:接|拉到)[^。；,，]{0,10}(?:GND|地)/i;
const wrongPressDirection = /(?:RESET_N|复位线|电压)[^。；,，]{0,14}(?:升高|拉高|高电平)|拉(?:到|向)\s*VDD_3V3/i;
const inReset = /进入复位|保持复位|触发复位|被复位|U3\s*复位|处于复位|停止(?:运行|工作)|复位状态/i;
const outReset = /退出复位|解除复位|释放复位|结束复位|恢复(?:正常)?(?:运行|工作)|重新(?:开始|启动|运行)|重启|(?:U3|芯片)[^。；]{0,12}正常(?:运行|工作)/i;
const throughPress = /(?:经(?:由|过)?|由|通过)\s*SW2|SW2[^。；]{0,16}(?:放电路径|接地放电|为[^。；]{0,6}放电)|(?:沿|经由)[^。；]{0,14}SW2/i;
const throughPullup = /(?:经(?:由|过)?|由|通过)\s*R9|R9[^。；]{0,18}(?:充电|给[^。；]{0,10}补电)/i;

const rubric = {
  'status-original': indicatorRules(false),
  'status-rewired': indicatorRules(true),
  'reset-button': {
    facts: [
      fact('pin-pair', 'SW2.1 和 U3.1 同接 RESET_N', [pin('SW2', 1), pin('U3', 1), resetNet]),
      { ...fact('pressed-low-reset', '按下把 RESET_N 拉低，U3 进入复位', [low, inReset]), event: 'pressed' },
      { ...fact('released-high-run', '松开恢复高电平，U3 退出复位', [high, outReset]), event: 'released' },
    ],
    contradictions: [
      contradiction('wrong-pin', '把 SW2.2 或非 U3.1 引脚接到 RESET_N',
        text => /(?:SW2[.·]2|SW2\s*(?:的)?\s*(?:第|脚)?\s*2\s*(?:号)?脚?|U3[.·](?:[2-9]|\d{2,}))(?![0-9])\s*(?:接|连接|连到|=|→)\s*RESET_N/i.test(text)),
    ],
    citations: [
      net('reset-line', 'RESET_N', ['SW2', 1], ['U3', 1]),
      net('switch-return', 'GND', ['SW2', 2]),
      net('pullup', 'VDD_3V3', ['R9', 1]),
    ],
  },
  'reset-timing': {
    facts: [
      fact('parallel-capacitor', 'C8 接 RESET_N 和 GND', [c8, resetNet, ground, connected]),
      { ...fact('discharge-route', '按下时 C8 经 SW2 到地放电', [/放电|释放[^。；]{0,10}电荷/i, throughPress]), event: 'pressed' },
      { ...fact('charge-route', '松开时 C8 经 R9 充电', [/充电|储[^。；]{0,6}电荷/i, throughPullup]), event: 'released' },
      { ...fact('delayed-rise', '松开后 RESET_N 缓慢上升', [/缓慢|缓升|逐渐|延迟|延[长缓]|RC|时间常数/i, /升|拉高|恢复|电压/i]), event: 'released' },
    ],
    contradictions: [
      contradiction('discharge-through-r9', '把 R9 当作电容通过接地开关的放电路径',
        text => /(?:经(?:由|过)?|通过)\s*R9[^。；,，]{0,14}(?:和|与|及|再经)?[^。；,，]{0,8}放电|(?:放电路径|沿)[^。；,，]{0,18}C8[^。；,，]{0,12}R9/i.test(text)
          && !/不(?:是|经|通过|会)|而非|无需/i.test(text)),
    ],
    citations: [
      net('capacitor-line', 'RESET_N', ['C8', 1], ['R9', 2], ['SW2', 1]),
      net('capacitor-return', 'GND', ['C8', 2], ['SW2', 2]),
      net('charge-supply', 'VDD_3V3', ['R9', 1]),
    ],
  },
  'reset-connections': {
    facts: [
      fact('header-supply', 'J4.1 与 U3 的供电脚同接 VDD_3V3', [pin('J4', 1), pin('U3', 3), threeVolt]),
      fact('header-ground', 'J4.2 接 GND', [pin('J4', 2), ground]),
      fact('probe-line', 'TP3 与 U3.1 同网，测量 RESET_N', [token('TP3'), pin('U3', 1), resetNet]),
    ],
    contradictions: [
      contradiction('swapped-header', '接反 J4 的供电和地',
        text => /J4[.·]1(?![0-9])\s*(?:接|连接|=|→)\s*GND|J4[.·]2(?![0-9])\s*(?:接|连接|=|→)\s*VDD_3V3/i.test(text)),
    ],
    citations: [
      net('header-supply', 'VDD_3V3', ['J4', 1], ['U3', 3]),
      net('header-ground', 'GND', ['J4', 2]),
      net('probe-line', 'RESET_N', ['TP3', 1], ['U3', 1]),
    ],
  },
};

function gradeAnswer(id, answer) {
  const { facts, contradictions } = rubric[id];
  const clean = text => text.normalize('NFKC').replace(/[`*]/g, '');
  const clauses = [...answer.matchAll(/[^。！？；;\r\n]+[。！？；;\r\n]*/g)].map(match => match[0]);
  const windows = clauses.flatMap((clause, index) => clauses[index + 1] && clause.length + clauses[index + 1].length <= 260
    ? [clause, clause + clauses[index + 1]] : [clause]);
  const transitions = [...answer.matchAll(new RegExp(push.source + '|' + release.source, 'gi'))];
  const events = transitions.map((match, index) => ({
    event: push.test(match[0]) ? 'pressed' : 'released',
    raw: answer.slice(match.index, Math.min(match.index + 230, transitions[index + 1]?.index ?? answer.length)),
  }));
  const checked = facts.map(f => {
    const eligible = f.event ? events.filter(item => item.event === f.event
      && (f.id !== 'pressed-low-reset' || !openedGround.test(item.raw) && !wrongPressDirection.test(item.raw))).map(item => item.raw) : windows;
    const evidence = eligible.find(text => f.patterns.some(group => group.every(pattern => pattern.test(clean(text)))))?.trim() ?? null;
    return { id: f.id, expected: f.expected, pass: evidence !== null, evidence };
  });
  const conflicts = contradictions.map(c => {
    const evidence = clauses.find(text => c.detected(clean(text)))?.trim() ?? null;
    return { id: c.id, claim: c.claim, detected: evidence !== null, evidence };
  });
  return { pass: checked.every(f => f.pass) && conflicts.every(c => !c.detected), facts: checked, contradictions: conflicts };
}

function gradeCitations(id, citations, nets) {
  const lookup = new Map(nets.map(net => [net.id, net.line]));
  const values = [...new Set(citations)];
  const invalid = values.filter(value => !lookup.has(value));
  const coverage = rubric[id].citations.map(source => {
    const evidence = values.find(value => lookup.has(value) && source.patterns[0].every(pattern => pattern.test(lookup.get(value))));
    return { id: source.id, expected: source.expected, pass: Boolean(evidence), evidence: evidence ? [evidence] : [] };
  });
  return { pass: invalid.length === 0 && coverage.every(row => row.pass), invalid, coverage };
}

module.exports = { gradeAnswer, gradeCitations };
