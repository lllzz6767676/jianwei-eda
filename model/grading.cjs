const series = /串[联接到入在]|(?:一端|一头)[^。；]{0,45}(?:另一端|另一头|另一侧)|(?:接在|连在|连接在|位于)[^。；]{0,45}之间|(?:经(?:由|过)?|流经|通过)[^。；]{0,32}(?:再|然后|[↔→]|LED\s*1)|[↔→]|in series/i;
const source = /电源|电压|供电|信号|输出|I\/O|GPIO|驱动|控制|信号脚|pin|rail|source|supply|[↔→]/i;
const ground = /GND|\bground\b|地(?:线|端|网|电位)|接地|拉到地|0\s*(?:V\b|伏)/i;
const limit = /限流|限[制定][^。；]{0,24}电流|电流[^。；]{0,12}(?:太大|过大|限制|限流)|防止过流|防止[^。；]{0,16}电流过大|limit[^.]{0,20}current|current.limit/i;
const unused = /不需(?:要)?|无需|无须|不用|用不到|不使用|不打算用|不要求|不依赖|取消[^。；]{0,12}指示|放弃[^。；]{0,12}指示|不(?:使用|启用)[^。；]{0,8}指示|not (?:need|use)|unneeded/i;
const omit = /(?:可(?:以)?|能|允许|考虑|选择|建议)?\s*(?:不(?:装|焊|贴|安装|焊接|装配)|省(?:去|掉|略|装)|留下空位|留空|空着|空置|跳过(?:装|焊)|DNP\b|omit|leave unpopulated)/i;
const pressed = /按(?:下|住|键接通)|摁下|按钮(?:按下|闭合|导通)|开关闭合|when pressed/i;
const released = /松(?:开|手)|释放|放开|按钮(?:弹起|断开|复位)|when released/i;
const rising = /上拉|拉高|抬高|升高|高电平|高电压|电压[^。；]{0,12}(?:升|回到[^。；]{0,6}高)|(?:回到|恢复[到至]|回升[到至]|(?:上)?升[到至]|拉回)[^。；]{0,12}(?:3V3|3\.3\s*(?:V|伏))|return[^.]{0,16}(?:high|3\.3\s*V)/i;
const halted = /进入复位|保持复位|触发复位|复位状态|使[^。；]{0,10}复位|(?:芯片|主控|单片机|U1)[^。；]{0,12}(?:复位|停止运行|停止工作|停下来)|held in reset|enters reset/i;
const resumes = /退出复位|解除复位|释放复位|结束复位|复位结束|从复位(?:状态)?(?:中)?释放|恢复(?:正常)?(?:运行|工作|执行)|(?:芯片|主控|单片机|U1)[^。；]{0,12}正常(?:运行|工作|执行)|重(?:新)?启(?:动)?|(?:重新(?:开始)?|再次)(?:运行|工作|执行程序)|开始执行程序|restarts?|resumes?|releases? reset/i;
const capAction = /充放电|(?:放出|释放|送出)[^。；]{0,12}电荷|放电|补(?:给|充|足)[^。；]{0,12}(?:电|电流)|短时[^。；]{0,12}供电|短时间[^。；]{0,12}供电|电荷[^。；]{0,12}(?:释放|提供)|提供[^。；]{0,8}(?:瞬态|短时|额外|所需)电流|discharg|suppl(?:y|ies) current/i;
const voltageEffect = /(?:降低|减[少轻小缓]|缓解|抑制|限制|补偿)[^。；]{0,18}(?:波动|跌落|压降|噪声|纹波|电压下降)|(?:稳[住定]|维持)[^。；]{0,12}(?:电压|电源|供电)|电压[^。；]{0,15}(?:平稳|稳定|不容易|不易)|去耦|旁路|decoupl|droop|transient/i;
const negativeRelation = /(?:不(?:会|是|能|再)?|没有|未|并非|并不|不能|无)[^。；]{0,8}(?:接|连|驱动|控制|供电|串联|短接|支路|拉(?:高|低))|not\s+(?:connected|driven|powered|in series|shorted)/i;
const openedGround = /(?:断开|脱离|切断|隔开)[^。！？；\r\n]{0,12}(?:GND|地(?:线|端|网)|接地)|(?:GND|地(?:线|端|网))[^。！？；\r\n]{0,10}(?:断开|分离)|(?:不再|不与|没有|未)(?:接|连接)?\s*(?:GND|接地)|disconnect[^.]{0,15}(?:GND|ground)/i;
const deniedOmission = /(?:不(?:可以|允许|能|得|应当|可)|禁止|仍须|仍要|仍需|必须|都要)[^。！？；\r\n]{0,8}(?:不(?:装|焊|贴)|省(?:去|掉|略|装)|留空|空着|装上|焊上|装配|保留)/i;
const joinedParts = /(?:R14|电阻)\s*(?:和|与|、|及|以及|跟)\s*(?:LED\s*1|这盏灯|指示灯|灯)|(?:LED\s*1|这盏灯|指示灯|灯)\s*(?:和|与|、|及|以及|跟)\s*(?:R14|电阻)/i;
const bothTogether = /两(?:者|个|颗|件|样)|一起|一并|同时|(?:都|均)(?:可以|可|不必|不用|不需|不装)/i;
const deniesReset = /(?:不会|无法|没有|并不|未)(?:使[^。；]{0,8})?(?:进(?:入)?|保(?:持)?|触(?:发)?)?复位/i;
const deniesRestart = /(?:不会|无法|没有|并不|未)(?:重新|正常)?(?:启动|重启|运行|工作|恢复(?:工作|运行)|退出复位)/i;

function token(name) {
  return new RegExp('(?<![A-Za-z0-9])' + name + '(?![A-Za-z0-9])', 'i');
}

function netLabel(name) {
  return new RegExp('^' + name + '\\s*(?:\\[[^\\]]+\\])?\\s*=', 'i');
}

function pin(ref, number) {
  return new RegExp('(?<![A-Za-z0-9])' + ref + '(?![A-Za-z0-9])(?:\\s*(?:的|[._·#：:/（(]|第|Pin|引脚|脚号|脚))*\\s*' + number + '(?![A-Za-z0-9])', 'i');
}

function resetPin(ref, aliases, number) {
  // A natural description can name both legs before identifying the one on NRST.
  const part = '(?:(?<![A-Za-z0-9])' + ref + '(?![A-Za-z0-9])|(?:' + aliases + '))';
  const description = '(?:(?!(?:[。！？；;]|[A-Z]+[0-9]{1,3}(?![A-Za-z0-9]))).){0,28}?';
  const leg = '(?:(?:引脚|管脚|脚|pin)\\s*(?:' + number + ')(?![0-9])|(?:第\\s*)?(?:' + number + ')\\s*(?:号)?\\s*(?:引脚|管脚|脚))';
  const net = '(?:\\s*[（(]?\\s*(?:实际)?(?:接(?:到|在|至)?|连接(?:到|在|至)?|连到|[=↔→])?\\s*(?:NRST|复位线))';
  return new RegExp(part + description + leg + net, 'i');
}

function check(id, expected, ...matches) {
  return { id, expected, matches };
}

function eventCheck(event, id, expected, ...matches) {
  return { ...check(id, expected, ...matches), event };
}

function opposing(id, claim, pattern, ignore) {
  return { id, claim, pattern, ignore };
}

const light = token('LED\\s*1');
const resistor = token('(?:R14|这颗电阻|该电阻|resistor)');
const relatedComponents = token('(?:LED\\s*1|R14)');
const lightPair = [light, resistor];
const terminalLink = /电阻[^。；]{0,12}(?:两端|一端|另(?:一)?端)|第\s*[12]\s*脚|[12]\s*脚|[↔→]|串[联接]|两端|input|anode/i;
const pc13 = token('PC13');
const notPc13 = /(?:不(?:再|会|能)?|没(?:有)?|未)(?:直接)?\s*(?:由|与|接(?:到|在)?|连接(?:到|在)?|连(?:到|在)?|通过)\s*(?:原来的\s*)?PC13\b|PC13\b[^。！？\n]{0,14}(?:不再(?:驱动|控制|连接)|无关)/i;
const vdd = token('3V3');
const v33 = /(?<![A-Za-z0-9.])3\.3V(?![A-Za-z0-9])/i;
const ledWrong = opposing('wrong-led', '把 R14 的灯认成 LED2',
  /\bR14\b[^。！？\n]{0,28}(?:串联|串接|连接|给|驱动|控制|配合)[^。！？\n]{0,15}\bLED2\b|\bLED2\b[^。！？\n]{0,22}(?:串[联接]|接[到在]|经)[^。！？\n]{0,15}\bR14\b/i, negativeRelation);
const shortWrong = opposing('shorted-resistor', '省电阻后短接焊盘或用零欧姆替代',
  /(?:可以|可|建议|应当|应该|不妨|只需)[^。！？\n,，]{0,18}(?:短接|锡桥|零欧|0\s*(?:Ω|欧))|^\s*(?:把\s*R14[^。！？\n,，]{0,8})?(?:直接短接|换成零欧|改为\s*0\s*(?:Ω|欧))(?![^。！？\n]{0,34}(?:过流|电流过大|烧坏|烧毁|损坏|危险))/i,
  /(?:不(?:能|可|要|应|建议)|禁止|避免|切勿)[^。！？\n,，]{0,12}(?:短接|锡桥|零欧|0\s*(?:Ω|欧))/i);
const openResistor = /(?:不(?:再)?(?:装(?:配|上)?|焊(?:接|上)?|贴(?:装|上)?|安装)|省(?:下|去|掉|装|略)?|去掉|拿掉|移除|拆掉|空焊)\s*(?:(?:这颗|该|串联的|原来的|限流)\s*)*(?:R14|电阻)|(?:R14|(?:限流)?电阻)(?:的?焊盘)?\s*(?:留空|空着|空置|开路|空焊|未装|不(?:装|焊|贴))/gi;
const openBranchHarm = /过流|电流(?:过大|太大|过高|失控)|烧(?:坏|毁|掉)(?:\s*LED|灯)?|损坏\s*(?:LED|灯)|(?:LED\s*1?|指示灯|灯)[^。！？；\r\n,，]{0,12}(?:直接|直连)[^。！？；\r\n,，]{0,8}(?:电源|3V3|PC13)|直接(?:接(?:到|至|上)?|连(?:到|至|上)?|挂(?:到|在)?)[^。！？；\r\n,，]{0,10}(?:电源|3V3|PC13)/gi;
const bypass = /短接|桥接|锡桥|零欧|0\s*(?:Ω|欧)/i;

function inventedPathThroughOpenResistor(text) {
  const removals = [...text.matchAll(openResistor)];
  const claims = [...text.matchAll(openBranchHarm)];
  return claims.some(claim => {
    const removal = removals.findLast(item => item.index < claim.index);
    if (!removal || claim.index - removal.index > 90) return false;
    const condition = text.slice(removal.index + removal[0].length, claim.index);
    const lead = condition.split(/[,，]|但(?:是)?|却/).at(-1);
    if (/(?:不(?:会|至于|可能|是)|没有|并非|无需担心|无)[^不]{0,12}$/.test(lead)) return false;
    if (bypass.test(condition) && !/(?:或者|或(?:用|拿|短接)|均会|都会|一样|也会|未短接|不短接|没有短接)/i.test(condition)) return false;
    return true;
  });
}

const openLedWrong = opposing('conducting-open-branch', '把空焊电阻形成的开路说成直连或过流', inventedPathThroughOpenResistor);
const forcedFit = opposing('always-populate', '没有指示需求时仍断言必须装电阻或灯',
  /(?:即使|哪怕|即便)[^。！？\n]{0,28}(?:不需要|不用|无需|不使用)[^。！？\n]{0,28}(?:必须|仍要|也要|不能省|不可省)/i);
const parallelLed = opposing('parallel-led', '把 R14 与 LED1 的串联说成并联',
  /(?:R14|电阻)[^。！？\n]{0,22}(?:并联|并接)[^。！？\n]{0,12}LED\s*1|LED\s*1[^。！？\n]{0,22}(?:并联|并接)[^。！？\n]{0,12}(?:R14|电阻)|(?:R14|电阻)[^。！？\n]{0,12}LED\s*1[^。！？\n]{0,12}(?:是|为|属于|相互)?并联/i,
  /不(?:是|会|能|可|与|和|和它)?[^。！？\n]{0,15}并[联接]|并非[^。！？\n]{0,14}并[联接]/i);
const swappedLight = opposing('swapped-led-ends', '把 LED1 的正负端或 R14 两个接点说反',
  /LED\s*1\s*(?:的)?\s*(?:正极|阳极|[.·]\s*2(?:\s*\(A\))?)[^。！？；\r\n,，]{0,18}(?:R14[.·]\s*2|直接接(?:到|至)?\s*GND)|LED\s*1\s*(?:的)?\s*(?:负极|阴极|[.·]\s*1(?:\s*\(K\))?)[^。！？；\r\n,，]{0,18}R14[.·]\s*1/i,
  negativeRelation);
function claimedMergedSupplies(text) {
  const pair = /(?:3V3[^。！？\n]{0,26}3\.3\s*V|3\.3\s*V[^。！？\n]{0,26}3V3)/i.exec(text);
  if (!pair) return false;
  const connections = /是同一(?:条|个)|共用同一|直接(?:相连|连通)|同一个网|同一条线|同一网|同网|电气相同/gi;
  return [...text.matchAll(connections)].some(match => {
    if (match.index < pair.index || match.index - pair.index - pair[0].length > 44) return false;
    const prefix = text.slice(Math.max(0, pair.index - 28), match.index);
    const assertion = prefix.split(/但(?:是)?|然而|不过|实际上|其实|却/).at(-1);
    const denial = /(?:不(?:是|属于|能|应|可|会|一定|直接|实际|相连|连通)|并非|并不|未(?:见|能|发现|给出|显示|有|连接|直接)|无(?:法|证据)|没有|缺少|缺乏|尚待|是否|能否|可否)[^。！？\n]{0,42}$|[不未]\s*$/i;
    return !denial.test(assertion);
  });
}

const sourceConfusion = opposing('merged-supplies', '把独立的 3.3V 和 3V3 说成同一条网络', claimedMergedSupplies);

function claimedCapacitorPlacement(text) {
  const placement = /(?:C6|(?:这颗|该|此|这只)(?:去耦)?电容)\s*(?:(?:已(?:经)?|实际(?:上)?|确实|正好|就|恰好|被|是|紧)\s*)*(?:(?:在|位于|布置在|布在|放在|摆在|焊在|贴在|安装在)\s*(?:U1|主控(?:芯片)?|芯片|供电脚|VDD(?:引脚)?)(?:的)?\s*(?:旁(?:边)?|边上|附近|近处|侧边)|(?:靠近|紧挨(?:着)?|紧贴)\s*(?:U1|主控|芯片|供电脚|VDD))/gi;
  return [...text.matchAll(placement)].some(match => {
    const lead = text.slice(Math.max(0, match.index - 34), match.index).split(/但(?:是)?|不过|然而|实际上|而实际/).at(-1);
    const tail = text.slice(match.index + match[0].length).split(/[,，]/)[0];
    return !/建议|应(?:该|当)?|宜|通常|一般|假设|假如|如果|若|理想|优先|需要|适合|最好|考虑|是否|不能|无法|未(?:知|见|确认)|不确定|图上看不出|没有证据/i.test(lead)
      && !/更(?:好|合适)|为宜|有利于|无法确认|待布局确认/i.test(tail);
  });
}

const switchResetPin = resetPin('SW1', '按钮|按键|复位开关', '2');
const controllerResetPin = resetPin('U1', '芯片|主控|单片机|MCU', '7');
const differentSwitchPin = resetPin('SW1', '按钮|按键|复位开关', '1');
const differentControllerPin = resetPin('U1', '芯片|主控|单片机|MCU', '[0-689]|\\d{2,}');

function indicatorRules(rewired) {
  return {
    facts: [
      rewired
        ? check('drive-source', 'R14 由 3V3 电源供电', [vdd, source, /接|连|供|电阻|电源|rail|supply|[↔→]/i])
        : { ...check('drive-source', 'R14 连接 PC13 信号并随该信号控制', [pc13, /接|连|串|控制|信号|驱动|输出|connect|[↔→]/i]), deny: notPc13 },
      check('led-path', 'R14 与 LED1 成同一串联支路', [...lightPair, series],
        [light, terminalLink, /串[联接]|两端|另(?:一)?端|[↔→]/i],
        [pin('R14', 1), pin('LED1', 2), /再(?:接|连)|同网|共用|接在一起/i]),
      check('current-limit', '电阻限制流过指示灯的电流', [limit, relatedComponents], [limit, /灯|LED/i]),
      { ...check('optional-pair', '仅在完全不用这一指示功能时可同时留空灯与电阻', [unused, ...lightPair]), qualifies: omittedWhenUnused },
      ...(rewired ? [check('power-indicator', '改接后成为 3V3 有电时的电源指示', [vdd, /有电|上电|通电|供电|电源/i, /亮|指示|发光|indicator/i])] : []),
    ],
    contradictions: [
      ledWrong, shortWrong, openLedWrong, forcedFit, parallelLed, swappedLight, sourceConfusion,
      rewired
        ? opposing('stale-pc13', '改线后仍宣称 PC13 连接 R14 或驱动这盏灯',
          /PC13[^。！？\n]{0,24}(?:控(?:制|灯)|驱动|连接|连到|接到|信号输出)[^。！？\n]{0,15}(?:LED\s*1|R14|指示灯|这盏灯)|(?:R14|这颗电阻)[^。！？\n]{0,24}(?:接(?:到|在|至|向)?|连(?:到|接|在)?|串在|[↔→])\s*PC13\b|PC13[^。！？\n]{0,10}(?:输出来|输出端)?\s*[↔→]\s*R14|(?:仍由|依然由|由)\s*PC13[^。！？\n]{0,12}(?:控制|驱动)/i,
          /(?:无关|无连接|连接已断开|不(?:再|会|是|能)?|没有|未)[^。！？\n]{0,14}(?:接|连|驱动|控制|通过|来自|PC13)/i)
        : opposing('direct-rail', '原图误说 R14 由 3V3 直接给 LED1 供电',
          /(?:\bR14\b|这颗电阻)[^。！？\n]{0,22}(?:直接接(?:至|到)?|接到|连接至|输入来自)\s*3V3\b|3V3[^。！？\n]{0,15}(?:直接|经由|经过|通过)[^。！？\n]{0,12}\bR14\b/i,
          negativeRelation),
      ...(rewired ? [] : [opposing('denied-pc13', '断言原图中的 R14 或 LED1 与 PC13 没有连接',
        /(?:R14|LED1|指示灯)[^。！？\n]{0,12}(?:不(?:直接)?接|没有接到|不受|不由|与)\s*PC13[^。！？\n]{0,10}(?:控制|驱动|无关|无连接|未连接)|R14[^。！？\n]{0,12}(?:不接|没接|未连接)\s*PC13/i)]),
    ],
    citations: [
      check('source-line', rewired ? '3V3 供电网含 R14.2' : 'PC13 信号网含 R14.2',
        [netLabel(rewired ? '3V3' : 'PC13'), pin('R14', 2)]),
      check('led-line', 'R14.1 与 LED1.2 同网', [pin('R14', 1), pin('LED1', 2)]),
    ],
  };
}

const rubric = {
  indicator: indicatorRules(false),
  'rewired-indicator': indicatorRules(true),
  reset: {
    facts: [
      check('switch-pin', 'SW1 的 2 脚接 NRST', [pin('SW1', 2)], [switchResetPin]),
      check('controller-pin', 'U1 的 7 脚接 NRST', [pin('U1', 7)], [controllerResetPin]),
      { ...eventCheck('pressed', 'pressed-ground', '按住按钮，NRST 接地或接近 0 V', [ground]), deny: openedGround },
      { ...eventCheck('pressed', 'pressed-reset', '按住按钮使芯片进入复位', [halted]), deny: deniesReset },
      eventCheck('released', 'released-high', '松开按钮后，NRST 恢复较高电压', [rising]),
      { ...eventCheck('released', 'released-run', '释放复位后芯片重新启动或恢复工作', [resumes]), deny: deniesRestart },
    ],
    contradictions: [
      opposing('wrong-reset-direction', '将按下与松开时的电压方向说反',
        /(?:按下|按住|按钮闭合)[^。！？\n]{0,34}(?:NRST|复位线)[^。！？\n]{0,13}(?:拉高|升高|变高|高电平)|(?:松开|释放按钮)[^。！？\n]{0,28}(?:NRST|复位线)[^。！？\n]{0,10}(?:拉低|降低|被拉至\s*0)/i,
        /不(?:会|是|再)?[^。！？\n]{0,10}(?:拉高|升高|拉低|降为)/i),
      opposing('wrong-reset-pin', '把按钮第 1 脚或非 7 脚主控端说成 NRST 引脚',
        /\bSW1\b(?:\s|的|[.·]|第)*(?:引脚)?1(?!\d)\s*(?:脚|号脚|引脚)?\s*(?:接(?:到|至|在)?|连接(?:到|至)?|[↔→])\s*NRST|\bU1\b(?:\s|的|[.·]|第)*(?:引脚)?(?:[0-689]|\d{2,})(?!\d)\s*(?:脚|号脚|引脚)?\s*(?:接(?:到|至|在)?|连接(?:到|至)?|[↔→])\s*NRST/i,
        negativeRelation),
      opposing('wrong-reset-leg-description', '在中文描述中把按钮第 1 脚或非 7 脚主控端接到 NRST',
        text => differentSwitchPin.test(text) || differentControllerPin.test(text),
        negativeRelation),
      opposing('wrong-reset-bias', '把 R15 说成将 NRST 下拉或接地',
        /R15[^。！？\n]{0,16}(?:下拉|拉到地|拉向GND|接地电阻)/i, negativeRelation),
      opposing('swapped-mcu-power', '把主控电源脚当作 0 V 或把地脚当作 3.3 V',
        /(?:\bVDD(?:_?\d+)?\b|\bVDDA\b)[^。！？\n,，]{0,16}(?:接(?:到|至)?|(?:拉|降)(?:到|至)|电压为|等于|是)\s*(?:GND|0\s*(?:V\b|伏))|\bVSS(?:_?\d+|A)?\b[^。！？\n,，]{0,16}(?:接(?:到|至)?|电压为|等于|是)\s*(?:3V3|3\.3\s*(?:V\b|伏))/i,
        negativeRelation),
    ],
    citations: [
      check('reset-line', 'NRST 同时具有 SW1.2 与 U1.7', [netLabel('NRST'), pin('SW1', 2), pin('U1', 7)]),
      check('switch-ground', 'SW1.1 接地', [netLabel('GND'), pin('SW1', 1)]),
      check('pullup-supply', 'R15.2 接 3V3 供电', [netLabel('3V3'), pin('R15', 2)]),
    ],
  },
  supply: {
    facts: [
      check('voltage-rail', 'C6 接到名称为 3V3 的供电网', [vdd, /电源|接|连|引脚|一[侧端]|第\s*2|[↔→]|rail|VDD/i]),
      check('ground-rail', 'C6 另一端接地 GND', [/\bGND\b/i, /地|接|连|引脚|另[一侧端]|第\s*1|[↔→]|ground/i]),
      check('transient-current', '主控需要更多电流时电容提供短时电流', [capAction, /电流|耗电|用电|掉压|跌落|电压|瞬态|负载|current|droop|transient/i]),
      check('stabilizes', '说明电容充放电或旁路减小电压波动', [voltageEffect, /电容|C6|电压|供电|电源|voltage/i]),
    ],
    contradictions: [
      sourceConfusion,
      opposing('series-capacitor', '声称 C6 串在电源和主控之间',
        /(?:C6|这颗电容)[^。！？\n]{0,18}(?:串联|串接)[^。！？\n]{0,26}(?:3V3|主控|U1|供电|电源)/i, negativeRelation),
      opposing('invented-supply', '把 C6 说成稳压器或可以断电长期供电',
        /(?:C6|这颗电容)[^。！？\n]{0,15}(?:是|作为|相当于一颗)[^。！？\n]{0,8}稳压器|断电[^。！？\n]{0,16}(?:还可以|也可以|能|可)[^。！？\n]{0,12}(?:一直|持续很久|长时间|长期)[^。！？\n]{0,8}供电/i,
        /(?:无|不|不能|无法|并非|没法)[^。！？\n]{0,14}(?:稳压器|长时间|长期|供电)/i),
      opposing('wrong-net-name', '把 C6 的电源网称为另一个独立网 3.3V',
        /(?:C6|电容)[^。！？\n]{0,18}(?:接(?:到|在|至)?|连(?:接|到))[^。！？\n]{0,10}3\.3V\b/i,
        /不(?:是|会|与|能|应)?[^。！？\n]{0,12}(?:接|连)|3V3\b[^。！？\n]{0,10}3\.3V\b/i),
      opposing('swapped-terminal', '把 C6 的电源端和地端说反',
        /\bC6\b(?:\s|的|[.·]|第)*1\s*(?:脚|号脚|引脚)?\s*(?:接(?:到|至)?|连(?:到|接)?|[↔→])\s*3V3\b|\bC6\b(?:\s|的|[.·]|第)*2\s*(?:脚|号脚|引脚)?\s*(?:接(?:到|至)?|连(?:到|接)?|[↔→])\s*GND\b/i,
        negativeRelation),
      opposing('load-current-absorbed', '主控突然多用电时，误说 C6 吸收主控新增的电流',
        /吸收(?:了)?\s*(?:主控|主芯片|U1)[^。！？；\n]{0,10}(?:增加|新增|多用|多需|额外)[^。！？；\n]{0,8}电流/i, negativeRelation),
      opposing('unsupported-capacitor-position', '把原理图无法确认的 C6 物理摆放说成既定事实', claimedCapacitorPlacement),
    ],
    citations: [
      check('supply-line', '3V3 电源网上有 C6.2', [netLabel('3V3'), pin('C6', 2)]),
      check('ground-line', 'GND 网上有 C6.1', [netLabel('GND'), pin('C6', 1)]),
    ],
  },
  board: {
    facts: [
      check('controller', '主控制器是 U1 STM32F103C8T6', [/\bU1\b/i, /STM32F103C8T6/i]),
      check('usb-input', 'USB1 的 +5V 接 LDO1 输入', [/\bUSB\s*1\b/i, /(?:\+?\s*5\s*(?:V\b|伏)|VBUS)/i, /\bLDO\s*1\b/i, /输入|接|连|送|进|input|[↔→]/i]),
      check('regulator-output', 'LDO1 输出接名为 3.3V 的网络', [/\bLDO\s*1\b/i, v33, /输出|OUT|稳压/i]),
      check('controller-supply', '主控的供电网名称为 3V3', [vdd, /主控|U1\b|单片机|STM32/i, /供电|VDD|电源|电压/i]),
      check('debug', 'H5 引出 SWDIO 数据和 SWCLK 时钟', [/\bH5\b/i, /\bSWDIO\b/i, /\bSWCLK\b/i]),
    ],
    contradictions: [
      sourceConfusion,
      opposing('wrong-input', '把 +5V 直接接到主控供电脚',
        /(?:\+5V|USB[^。！？\n]{0,8}5V)[^。！？\n]{0,14}(?:直接供电给|直接接(?:到|至)?|直接进入)[^。！？\n]{0,16}(?:U1|STM32|主控)|(?:U1|主控)[^。！？\n]{0,12}(?:直接由|供电脚直接接)[^。！？\n]{0,10}\+?5V/i, negativeRelation),
      opposing('wrong-debug', '把 SWDIO、SWCLK 的信号功能说反',
        /SWDIO[^。！？\n,，]{0,10}(?:是|为|用作)\s*(?:调试)?时钟|SWCLK[^。！？\n,，]{0,10}(?:是|为|用作)\s*(?:调试)?数据/i, negativeRelation),
      opposing('wrong-usb-power-path', '把 USB 配置脚接到 LDO 输入或把 VBUS 接到 LDO 输出',
        /\bCC[12]\b(?:\s*和\s*CC[12])?\s*(?:脚|引脚)?\s*(?:连接(?:到|至)?|接(?:到|至)?|连(?:到|至)?|[↔→])\s*LDO1[^。！？\n,，]{0,12}(?:输入|VIN)|\bVBUS(?:_\d+)?\b\s*(?:脚|引脚)?\s*(?:连接(?:到|至)?|接(?:到|至)?|连(?:到|至)?|[↔→])\s*LDO1[^。！？\n,，]{0,12}(?:输出|VOUT)/i,
        negativeRelation),
    ],
    citations: [
      check('usb-input', 'USB1 的 +5V 同网有 LDO1.1', [netLabel('\\+5V'), /\bUSB1\./i, pin('LDO1', 1)]),
      check('regulator-output', '3.3V 网有 LDO1.5', [netLabel('3\\.3V'), pin('LDO1', 5)]),
      check('mcus-supply', '3V3 网有 U1 供电端', [netLabel('3V3'), /\bU1\.(?:9|24|36|48)\b/i]),
      check('debug-data', 'SWDIO 网有 H5.3', [netLabel('(?:[^=]*/)?SWDIO'), pin('H5', 3)]),
      check('debug-clock', 'SWCLK 网有 H5.2', [netLabel('(?:[^=]*/)?SWCLK'), pin('H5', 2)]),
    ],
  },
};

function normalize(text) {
  return text.normalize('NFKC').replace(/[`*]/g, '').replace(/__([^_]+)__/g, '$1').replace(/^#{1,6}\s+/gm, '');
}

function excerpts(answer, includeNeighbors = true) {
  const clauses = (answer.match(/[^。！？；;\r\n]+[。！？；;\r\n]*/g) ?? []).map(part => ({ raw: part, clean: normalize(part) }));
  if (!includeNeighbors) return clauses;
  const windows = clauses.flatMap((clause, index) => {
    const next = clauses[index + 1];
    return next && clause.raw.length + next.raw.length <= 240
      ? [clause, { raw: clause.raw + next.raw, clean: clause.clean + next.clean }]
      : [clause];
  });
  return windows;
}

function matchingExcerpt(windows, matches) {
  return windows.find(window => matches.some(group => group.every(regex => regex.test(window.clean))))?.raw.trim() ?? null;
}

function omittedWhenUnused(text) {
  const condition = unused.exec(text);
  if (!condition) return false;
  const decision = text.slice(condition.index);
  if (deniedOmission.test(decision)) return false;
  return decision.split(/[。！？；;\r\n]/).some(clause => omit.test(clause) && (joinedParts.test(clause) || bothTogether.test(clause)));
}

function resetEvents(answer) {
  const events = [...answer.matchAll(/按(?:下|住|键接通)|摁下|按钮(?:闭合|导通)|开关闭合|when pressed|松(?:开|手)|放开|释放\s*(?:SW1|按钮|按键|后)|按钮(?:弹起|断开)|when released/gi)];
  return events.map((match, index) => {
    const raw = answer.slice(match.index, Math.min(events[index + 1]?.index ?? answer.length, match.index + 180));
    return { raw, clean: normalize(raw), event: pressed.test(match[0]) ? 'pressed' : released.test(match[0]) ? 'released' : undefined };
  });
}

function gradeAnswer(caseId, answer) {
  const criteria = rubric[caseId];
  if (!criteria) throw new Error('没有该分析题的评分规则 ' + caseId);
  if (typeof answer !== 'string') throw new TypeError('分析答案必须是模型的原文字符串');
  const windows = excerpts(answer);
  const switches = caseId === 'reset' ? resetEvents(answer) : [];
  const facts = criteria.facts.map(({ id, expected, matches, event, deny, qualifies }) => {
    const candidates = event ? switches.filter(item => item.event === event) : windows;
    const eligible = candidates.filter(item => !deny?.test(item.clean) && (!qualifies || qualifies(item.clean)));
    const evidence = matchingExcerpt(eligible, matches);
    return { id, expected, pass: Boolean(evidence), evidence };
  });
  const clauses = excerpts(answer, false);
  const contradictions = criteria.contradictions.map(({ id, claim, pattern, ignore }) => {
    const evidence = clauses.find(clause => (typeof pattern === 'function' ? pattern(clause.clean) : pattern.test(clause.clean))
      && !ignore?.test(clause.clean))?.raw.trim() ?? null;
    return { id, claim, detected: Boolean(evidence), evidence };
  });
  return { pass: facts.every(row => row.pass) && contradictions.every(row => !row.detected), facts, contradictions };
}

function gradeCitations(caseId, citations, nets) {
  const criteria = rubric[caseId];
  if (!criteria) throw new Error('没有该分析题的引用规则 ' + caseId);
  const lookup = new Map(nets.map(net => [net.id, net.line]));
  const values = Array.isArray(citations) ? citations : [];
  const invalid = values.filter(id => typeof id !== 'string' || !lookup.has(id));
  const known = [...new Set(values.filter(id => lookup.has(id)))].map(id => ({ id, line: lookup.get(id) }));
  const coverage = criteria.citations.map(({ id, expected, matches }) => {
    const cites = known.filter(net => matches.some(group => group.every(regex => regex.test(normalize(net.line)))));
    return { id, expected, pass: cites.length > 0, cites };
  });
  return { pass: invalid.length === 0 && coverage.every(item => item.pass), invalid, coverage };
}

module.exports = { gradeAnswer, gradeCitations };
