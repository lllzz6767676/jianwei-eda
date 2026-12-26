'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {omissionPacket}=require('../build/test/src/omit-review');
const {readAnalysis,validAnalysisContext}=require('../build/test/src/analysis');
const {unsafeResistance}=require('../build/test/src/omission-check');

function fixture(rows){
 const nets=new Map(),components=[];
 for(const [ref,props,legs] of rows){
  components.push({id:ref,model:'',ref,...props});
  for(const [pin,name,pinName] of legs){
   if(!nets.has(name))nets.set(name,{id:'net:'+name,name,endpoints:[]});
   nets.get(name).endpoints.push({componentId:ref,pinName,pin});
  }
 }
 const ix=new CircuitIndex(components,[...nets.values()]);
 return ref=>omissionPacket(ix,ref);
}
const reply=(p,answer)=>({answer,groundStatus:'linked',citations:p.context.nets.map(n=>n.id)});
const check=(p,a)=>p.problem(reply(p,a));
const setup=()=>fixture([
 ['R81',{value:'2k'},[['1','GND'],['2','I_SET']]],
 ['U38',{},[['9','I_SET','PROG'],['8','FLAG_2','STAT'],['4','GND','VSS'],['6','PACK','VBAT']]],
 ['D60',{},[['C','FLAG_2'],['A','N$3']]],
 ['R75',{value:'22k'},[['1','GND'],['2','SIDE']]],
 ['R27',{value:'100k',excluded:'dnp'},[['1','GND'],['2','I_SET']]],
]);
test('手册查询不等于仪表测量，测量必须先落实两项条件，带电或事后补条件仍拒绝',()=>{
 const p=setup()('R81'),a='R81.2 所在网 I_SET 仍连 U38.9(PROG)，少装后失去该条对地设定支路。';
 for(const t of ['需查 U38 手册确认 PROG 脚是否必须外接电阻。','待查：核对 U38 手册中 PROG 脚对地电阻要求。','需查手册确认 PROG 脚悬空或高阻时的行为。','具体行为取决于手册对 PROG 脚悬空或高阻状态的定义。','断电并放电后测电阻。'])assert.equal(check(p,a+t),'',t);
 for(const t of ['查手册后测电阻','查手册后用万用表测阻值','断电后测通断','断电无需放电，测电阻','放电后测阻值','测通断，然后断电放电','先断电放电，再通电测电阻','带电测两脚间电阻','查手册后使用欧姆表','查手册后通断测试','查电阻并核对手册'])assert(unsafeResistance(t),t);
});
test('少装推演只补回已列邻件落在目标网上的脚，防止电源邻居、禁装件与未列脚渗入',()=>{
 const p=setup()('U38');
 assert(validAnalysisContext(p.context));assert(p.question.length<=480);
 assert.match(p.preview,/R81.1/);assert.match(p.preview,/R81.2/);
 assert(!/R75|R27|D60\.A|SIDE/.test(p.preview));
 assert(p.context.anchors.every(a=>p.preview.includes(a)));
 const a='U38.9 所在网 I_SET 仍连 R81.2，失去本件的充电设定。';
 assert.equal(check(p,a+'D60 仍接 FLAG_2 与 N$3。'),'');
 for(const t of ['D60 仍跨 FLAG_2 与 GND。','D60 仅连 FLAG_2 与 N3。','D60 另一端接 GND。','D60.A 连接 N$3。','手册确认该脚悬空。','查手册中该脚悬空时的行为并断言该脚悬空。','U38.8(STAT) 和 U38.9(PROG) 均悬空。','U38.9(STAT) 接 I_SET。','U38.9 所在网 FLAG_2。','失去充放电管理。','其他供电与驱动不受本件影响。'])assert(check(p,a+t),t);
 assert.equal(check(p,a+'放电管理不由此推断。'),'');
});
test('导入工程的美元脚号和端口别名逐字核对，错误归属、截断和伪造的端点仍拒绝',()=>{
 const f=extra=>fixture([
  ['J89',{},[['1','DATA'],['2','CLK']]],
  ['TP75',{},[['P$3','DATA','3']]],
  ['U32',{},[['22','DATA','P7.5'],['23','CLK','P7.6']]],
  ...extra])('J89');
 const p=f([]),a='J89.1 所在网 DATA 仍连 TP75.P$3(3)、U32.22(P7.5)，CLK 仍连 U32.23(P7.6)，失去该接口。';
 assert.equal(check(p,a),'');assert.equal(check(p,a+'查 P7.5/P7.6 的复用。'),'');
 for(const t of ['TP75.P','TP75.P$30','TP75.P$4','U32.22(P7.6)','U32.22(P7.8)','U32.220','P7.9','J89.2 接 DATA','J89.1 与 TP75.P$3 连接消失','J89.1 所在网 CLK'])assert(check(p,a+t+'。'),t);
 assert(check(f([['P7',{},[['9','ANALOG']]]]),a+'核对 P7.5。'));
 assert(check(p,'J89.1 所在网 DATA2 失去端点。'));
});
test('两组并列脚号与网名按顺序配对，交换次序或少列一项不通过',()=>{
 const p=setup()('U38'),a='U38.9(PROG)、U38.8(STAT) 所在 I_SET、FLAG_2 分别失去对应脚。';
 assert.equal(check(p,a),'');assert(check(p,a.replace('I_SET、FLAG_2','FLAG_2、I_SET')));
 assert(check(p,a.replace('I_SET、FLAG_2','I_SET、FLAG_2、PACK')));
});
test('等值并联组只计算该组，拒绝不同标称、反向等效和跨网混淆',()=>{
 const p=fixture([['R79',{value:'300R'},[['1','LEFT'],['2','RIGHT']]],['R83',{value:'300R'},[['1','RIGHT'],['2','LEFT']]],
 ['R62',{value:'40k'},[['1','LEFT'],['2','VCC']]],['R63',{value:'20k'},[['1','RIGHT'],['2','INPUT']]]])('R79');
 assert.match(p.preview,/少装前 150 Ω，少装后 300 Ω/);
 const a='R79.1 所在网 LEFT 仍连 R83.2，R83 仍跨 LEFT 与 RIGHT。';
 for(const s of ['R83 标称值不同。','等效从300Ω变为150Ω。','R62 接 LEFT 与 RIGHT。','R62、R63 仅接 RIGHT/LEFT 与 VCC/INPUT。'])assert(check(p,a+s),s);
 assert.equal(check(p,a+'R62、R63 分别跨接 LEFT 与 VCC、RIGHT 与 INPUT。'),'');
 assert(check(p,a+'R62、R63 分别跨接 LEFT 与 VCC、RIGHT 与 VCC。'));
 assert.equal(check(p,a+'R62 接 VCC、R63 接 INPUT。这组由150Ω变为300Ω。'),'');
 assert.equal(check(p,a+'R62、R63 仅接 LEFT/RIGHT 与 VCC/INPUT。'),'');
});
test('解析阶段拒绝重复引用，即使去重后恰好完整；重新提问只带本机提示',()=>{
 const p=setup()('R81'),a='R81.2 所在网 I_SET 仍连 U38.9，失去本件偏置。';
 const r=readAnalysis(JSON.stringify({citations:['N1','N2','N1'],answer:a}),p.context);
 assert.equal(r.groundStatus,'unverified');assert(!p.check(r));
 const fix=p.retry('模型虚构端点 ABC998.8');assert(!fix.question.includes('ABC998.8'));
 assert(fix.question.startsWith(p.question)&&fix.question.length<=480&&fix.preview.includes('复核要求'));
 assert(p.preview.endsWith(p.question));assert(!p.preview.includes('复核要求'));
});

test('只有非电源网在移除后确实只留一个二端器件端点时才判缺少回路，第三个端点会推翻结论',()=>{
 const make=extra=>fixture([
  ['R77',{value:'1k'},[['1','3V3'],['2','LIGHT']]],
  ['D48',{},[['A','LIGHT'],['C','GND']]],
  ...extra])('R77');
 const p=make([]);
 assert.match(p.preview,/只剩 D48.A 一个器件端点/);assert.match(p.question,/D48.A 所在网 LIGHT 这一侧/);
 assert(check(p,'R77.2 所在网 LIGHT 仍连 D48.A，D48 能否点亮取决于另一侧供电。'));
 assert.equal(check(p,'R77.2 所在网 LIGHT 仍连 D48.A，该侧缺少稳态电流回路。'),'');
 for(const extra of [[['J37',{},[['8','LIGHT']]]],[['R93',{value:'1k',excluded:'dnp'},[['1','LIGHT'],['2','3V3']]]]])
  assert.doesNotMatch(make(extra).preview,/只剩 D48.A 一个器件端点/);
});

test('不能把低有效控制网名拼入连接器脚名，脚号正确也要核对',()=>{
 const p=fixture([
  ['R59',{value:'10k'},[['1','3V3'],['2','~CTRL-B~']]],
  ['J26',{},[['8','~CTRL-B~','~ACTIVE~']]],
  ['U28',{},[['X1','~CTRL-B~','1IN']]],
 ])('R59');
 const a='R59.2 所在网 ~CTRL-B~ 仍连 J26.8(~ACTIVE~) 和 U28.X1(1IN)，不再经该电阻上拉。';
 assert.equal(check(p,a),'');
 for(const b of ['CTRL_B','CTRL_B~ACTIVE~','ACTIVE','~INACTIVE~'])assert(check(p,a.replace('~ACTIVE~',b)));
 assert(check(p,a.replace('1IN','2IN')));
});

test('设定脚存在第三条支路时不使用唯一外接电阻的前提',()=>{
 const make=extra=>fixture([
  ['R72',{value:'33k'},[['1','GND'],['2','CFG_NODE']]],
  ['U17',{},[['18','CFG_NODE','ISET']]],...extra])('R72');
 const p=make([]);
 assert.match(p.preview,/无其他外接设定支路/);
 assert(!make([['R41',{value:'50k'},[['1','GND'],['2','CFG_NODE']]]]).preview.includes('无其他外接设定支路'));
 const a='R72.2 所在网 CFG_NODE 仍连 U17.18，少了这条设定支路。';
 assert(check(p,a+'其他供电与驱动不受本件影响。'));
 assert(!check(p,a+'不能认定其他供电与驱动不受本件影响。'));
});

test('跨跳线的阻性支路必须给模型两端定位，不能把跳线侧当成永久供电',()=>{
 const p=fixture([['R96',{value:'4k7'},[['A','CFG'],['B','DATA']]],
  ['JP38',{model:'JUMPER'},[['3','CFG'],['1','3V3'],['2','BUS']]],
  ['U77',{},[['1','DATA','SDA']]]])('R96');
 assert(p.question.includes('R96.A 所在网 CFG 和 R96.B 所在网 DATA'));
 assert(p.preview.includes('跳线状态未知'));
 assert(p.preview.includes('CFG 经该跳线接至 3V3')&&p.preview.includes('另一个端点在 BUS'));
 assert(check(p,'DATA 仍连 U77.1，CFG 仍连 JP38.3，失去本支路。'));
});

test('充电条件按手册绑定，型号、封装、脚表、VSS 回路及设定网缺一不可',()=>{
 const make=(opt={},extra=[],gnd='GND',pin='5')=>fixture([
  ['R94',{value:'4k7'},[['9','GND'],['8','SENSE_X']]],
  ['U65',{model:'MCP73832',footprint:'SOT23-5',...opt},[['1','STATE','STAT'],['2',gnd,'VSS'],['3','CELL','VBAT'],['4','IN','VDD'],[pin,'SENSE_X','PROG']]],
  ...extra])('R94');
 const p=make();
 assert.match(p.manual,/DS20001984H/);assert(p.preview.includes(p.manual));
 const a='R94.8 所在网 SENSE_X 仍连 U65.5，少装后失去经本件到 GND 的设定通路。';
 assert(!check(p,a+'若实板 PROG 浮置，该芯片禁用充电。'));
 for(const suffix of ['缺少手册。','实板必然禁用充电。','若实板 PROG 浮置，该芯片不会禁用充电。','若实板 PROG 浮置，禁用充电，实测100mA。'])assert(check(p,a+suffix));
 for(const q of [make({model:'MCP73832X'}),make({footprint:'SO8'}),make({},[],'AGND'),make({},[],'6'),
  make({},[['J75',{},[['1','SENSE_X']]]]),make({},[['R84',{value:'1k'},[['1','SENSE_X'],['2','GND']]]])])
  assert(!q?.manual);
});
test('局部连接只能确认网端点数量，不能证明某项功能为全板独有',()=>{
 const p=setup()('U38'),a='U38.9 所在网 I_SET 仍连 R81.2，失去本芯片的设定功能。';
 for(const t of ['该器件是图中唯一充电控制器件。','板上只有这一颗稳压芯片。','这是整板唯 一的驱动源。','这是惟一的偏置路径。','是否有其他电源，因该芯片是唯一电源。']){
  assert.match(check(p,a+t),/局部接线/,t);
 }
 for(const t of ['该网保留的唯一端点无法提供充电控制。','无法断言这是唯一的驱动源。','需核对是否有其他供电来源。','图中该支路仍只有两个端点。'])assert.equal(check(p,a+t),'',t);
});
test('共用一个网络的邻件须逐一核对，带空格的并列句不能将第一件的网络移给另一件',()=>{
 const p=fixture([
  ['Q20',{},[['2','DRIVE','B'],['3','FLAG','C'],['1','VCC','E']]],
  ['D91',{},[['A','FLAG'],['C','N$26']]],
  ['R75',{value:'1.2k'},[['2','FLAG'],['1','BUS+']]]])('Q20');
 const a='Q20.3 所在网 FLAG 仍连 D91.A、R75.2，失去本件驱动。';
 assert(p.question.includes('逐件分句'));
 for(const join of [' 与 ','和','、',' 及 ']){
  assert.equal(check(p,a+'D91'+join+'R75 仍跨 FLAG 与 N$26、BUS+。'),'');
  for(const dest of ['BUS+、N$26','BUS+、BUS+','N$26、GND','N$2、BUS+'])
   assert.match(check(p,a+'D91'+join+'R75 仍跨 FLAG 与 '+dest+'。'),/并列邻件/);
 }
 assert(check(p,a+'D91 与 R75 仍跨 FLAG 与 N$26、BUS+ 但 R75 接 FLAG 与 GND。'));
 assert(check(p,a+'D91 与 R75 仍跨 FLAG 与 N$26、BUS+，D91 与 R75 仍跨 FLAG 与 BUS+、N$26。'));
});
test('信号侧并有电容与电阻时，直流偏置与瞬态单列，不能在正确解释后又把电容当作直流来源',()=>{
 const rows=[['R64',{value:'10k'},[['1','BIAS'],['2','VCC']]],
   ['C72',{value:'1uF'},[['1','BIAS'],['2','GND']]],
   ['R91',{value:'10k'},[['1','BIAS'],['2','GND']]]];
 const p=fixture(rows)('R64');
 assert.match(p.preview,/C72 按理想电容分析/);
 const a='R64.1 所在网 BIAS 仍连 C72.1 和 R91.1，本件上拉消失。';
 const b='C72 为电容，不能提供稳态直流偏置。';
 assert.equal(check(p,a+b+'核对 R91 和外部驱动。'),'');
 assert.equal(check(p,a+'C72 仅影响瞬态，直流稳态下不提供偏置。'),'');
 for(const t of ['C72 能提供稳态直流偏置。',b+'核对 C72 和 R91 能否提供偏置。',b+'确认偏置是否由 C72 提供。'])
  assert.match(check(p,a+t),/电容/);
 const q=fixture([rows[0],rows[2],['C72',{value:'1uF',excluded:'dnp'},rows[1][2]]])('R64');
 assert(!q.preview.includes('按理想电容分析'));
});
