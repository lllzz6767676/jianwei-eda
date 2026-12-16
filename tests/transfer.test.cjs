const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {parseJlcNetlist}=require('../build/test/src/circuit');
const {componentCard}=require('../build/test/src/reader');
const {assemblyVerdict}=require('../build/test/src/assembly');
const {groundedCardSummary}=require('../build/test/src/card-summary');
const {config,requestFor}=require('../model/providers.cjs');
const {streamResult,clean,grade}=require('../scripts/check-reasoning.cjs');

function part(ref,model,pins) {
  return {Designator:ref,DeviceName:model,pins:Object.entries(pins).map(([name,net],i)=>({name,net,number:String(i+1)}))};
}
function card(parts,ref='U9'){
  const index=parseJlcNetlist(JSON.stringify({components:parts}));
  return componentCard(index,index.componentFor('',ref));
}
const jumper=labels=>part('J4','HEADER',Object.fromEntries(labels.map((v,i)=>[i+1,v])));
function check(model,pins,role,broken){
  const d=part('U9',model,pins),j=jumper([...new Set(Object.values(pins))]);
  const result=card([d,j]);
  assert.match(result.assembly.feature,role);
  assert(result.evidence.length&&!result.needsModelSummary);
  assert.notEqual(assemblyVerdict(result.assembly,{goal:'omit',noDebug:true,noAcceptance:true}).status,'省装候选');
  assert.deepEqual(card([j,{...d,pins:[...d.pins].reverse()}]),result);
  const damaged=structuredClone(d);
  for(const p of damaged.pins)if(broken.includes(p.name))p.net='UNCONNECTED';
  const after=card([damaged,j]);
  assert.doesNotMatch(after.assembly.feature,role);
  assert.notEqual(after.assembly.signature,result.assembly.signature);
  assert.doesNotMatch(card([{...d,DeviceName:'GENERIC'},j]).assembly.feature,role);
}

test('核对传感器与总线外设的供电、真实信号以及复用引脚，断线后回退',()=>{
  const p={VDD:'3V3',GND:'GND',SDA:'DATA',SCL:'CLOCK'};
  check('SHT31',p,/湿度/,['SDA']);
  check('BME280',{VDD:'3V3',VDDIO:'3V3',GND1:'GND','SCK/SCL':'a','SDI/SDA':'b','SDO/ADR':'c','!CS':'d'},/气压和湿度/,['SCK/SCL']);
  check('MCP4725',{...p,VOUT:'OUT'},/数模/,['VOUT']);
  check('PCA9536',{...p,GPIO1:'CTRL'},/输入输出扩展/,['GPIO1']);
  const short=part('U9','MCP4725',{...p,VOUT:'CLOCK'});
  assert.doesNotMatch(card([short,jumper(Object.values(p))]).assembly.feature,/数模/);
});

test('音频差分输出、无线天线与闪存总线中断时不能单看器件型号',()=>{
  check('TPA2016D2',{AGND:'AGND','PVDDL@1':'VDD','INL+':'a','INL-':'b','OUTL+':'c','OUTL-':'d'},/音频功放/,['OUTL+']);
  check('RFM69HCW',{VDD:'VDD',GND:'GND',SCK:'a',MISO:'b',MOSI:'c',ANT:'rf',NSS:'d'},/无线/,['ANT']);
  const p=part('U9','W25Q128',{VDD:'3V3',GND:'GND','!CS!':'a',CLK:'b','D0/DI':'c','D1/DO':'d'});
  const m=part('U12','RP2040',{QSPI_SS:'a',QSPI_CLK:'b',QSPI_D0:'c',QSPI_D1:'d',VDD:'3V3',GND:'GND'});
  assert.match(card([m,p]).assembly.feature,/闪存/);
  m.pins.find(pin=>pin.name==='QSPI_D1').net='elsewhere';
  assert.doesNotMatch(card([m,p,part('U7','RP2040',{QSPI_D1:'d'})]).assembly.feature,/闪存/);
});

test('升压要有电感和完整反馈网络，断开电阻或替换电感后撤回推断',()=>{
  const chip=part('U9','TPS61090',{VBAT:'VBAT',VOUT:'5V',SW:'node',FB:'fb',GND:'GND'});
  const coil=part('L8','INDUCTOR',{1:'VBAT',2:'node'}),upper=part('R8','10k',{1:'5V',2:'fb'}),lower=part('R9','1k',{1:'GND',2:'fb'});
  const parts=[chip,coil,upper,lower,jumper(['VBAT','GND','5V'])];
  assert.match(card(parts).assembly.feature,/升压/);
  assert.match(card(parts,'R8').assembly.feature,/反馈/);
  for(const bad of [parts.map(c=>c===coil?{...c,DeviceName:'RESISTOR'}:c),parts.filter(c=>c!==lower),
    parts.map(c=>c===upper?{...c,DNP:1}:c),parts.concat(part('R10','1k',{1:'5V',2:'fb'}))]){
    assert.doesNotMatch(card(bad).assembly.feature,/升压/);
  }
});

test('多焊盘充电管理要求输入、系统输出和电池分网，设定电阻必须到地',()=>{
  const chip=part('U9','MCP73871',{VIN1:'VBUS',VIN2:'VBUS',VSS1:'GND',PROG1:'set',VBAT1:'cell',VOUT1:'sys'});
  const prog=part('R7','1k',{1:'set',2:'GND'}),j=jumper(['GND','VBUS','cell','sys']);
  assert.match(card([chip,prog,j]).assembly.feature,/充电/);
  for(const key of ['VIN2','VOUT1','PROG1']){
    const d=structuredClone(chip);
    d.pins.find(p=>p.name===key).net='cell';
    assert.doesNotMatch(card([d,prog,j]).assembly.feature,/充电/);
  }
});

test('模型可引用完整的原始脚名，但错脚、错网、错名及伪造的后缀仍被拒绝',()=>{
  const ctx={scope:'component',target:'IC9',components:['IC9 BME280'],anchors:[],traces:[],
    nets:[{id:'N1',line:'3V3 = IC9.8(VDD), C9.1'},{id:'N2',line:'DATA = IC9.3(SDI/SDA), R6.1'}]};
  const item={id:'T',beginner:'这颗传感器可以检测气压和湿度。',engineer:'IC9.8(VDD) 接 3V3，IC9.3(SDI/SDA) 接 DATA，用于气压检测。',
    pins:[{pin:'8(VDD)',net:'N1'},{pin:'3(SDI/SDA)',net:'N2'}]};
  const read=x=>groundedCardSummary(x,ctx,['N1','N2']);
  assert.deepEqual(read(item).pins.map(p=>p.pin),['8','3']);
  const named={...item,pins:[{pin:'IC9.8(VDD)',net:'N1 (3V3)'},{pin:'IC9.3',net:'N2(DATA)'}]};
  assert.deepEqual(read(named),read(item));
  for(const net of ['N1 (GND)','N2(3V3)','N1 (3V3) extra','3V3','N1(3V3 )']){
    assert.equal(read({...item,pins:[{pin:'IC9.8',net},item.pins[1]]}),undefined);
  }
  for(const pin of ['8(GND)','88(VDD)','8(UNKNOWN)','8(VDD) extra','3(SDI/SDA)','IC8.8','IC9.8(GND)']){
    assert.equal(read({...item,pins:[{pin,net:'N1'},item.pins[1]]}),undefined);
  }
  const tasks=[{ctx,role:'environment',id:'T',ref:'IC9'}],api={groundedCardSummary};
  assert.equal(grade(api,tasks,[item])[0].match,false);
  assert.equal(grade(api,tasks,[item],true)[0].match,true);
  assert.equal(grade(api,tasks,[item,item],true)[0].match,false);
});

test('推理测试显式启用高档，普通连接保持原设置，配置不跨服务传递',()=>{
  const make=(model,mode,base)=>config({provider:'siliconflow',model,base,siliconFlowMode:mode},{READER_API_KEY:'fixture'});
  const body=cfg=>requestFor(cfg,'JSON','问题').body;
  const deep=body(make('deepseek-ai/DeepSeek-V4-Pro','deep'));
  assert.equal(deep.reasoning_effort,'max');
  assert.equal(deep.thinking_budget,32768);
  assert.equal(deep.enable_thinking,true);
  assert.equal(body(make('Qwen/Qwen3.8-27B','deep')).reasoning_effort,undefined);
  assert.equal(body(make('Qwen/Qwen3.8-27B')).enable_thinking,false);
  assert.equal(body(make('test','deep','https://example.org/v1')).thinking_budget,undefined);
  assert.throws(()=>make('test','auto'),/模式|仅支持/);
});

test('长推理流只保留最终文本和计数，断流不计成绩',async()=>{
  const line=obj=>'data: '+JSON.stringify(obj)+'\r\n\r\n';
  const text=line({model:'test',choices:[{delta:{reasoning_content:'private-fixture'}}]})+
    line({choices:[{delta:{content:'{"items":[]}'},finish_reason:'stop'}]})+line({usage:{completion_tokens:14}});
  const bytes=Buffer.from(text+'data: [DONE]\n\n');
  const r=await streamResult({body:[bytes.subarray(0,19),bytes.subarray(19)]});
  assert(r.thinking);
  assert(!JSON.stringify(r).includes('private-fixture'));
  assert.equal(r.data.usage.completion_tokens,14);
  assert.deepEqual(clean(r.data.choices[0].message.content),[]);
  await assert.rejects(streamResult({body:[Buffer.from(text)]}),/interrupted/);
});

test('新题旧版和针对性修正前首次成绩分别封存，题目、协议和来源一致',()=>{
  for(const list of ['first','snapshots']){
    for(const line of fs.readFileSync('examples/validation-transfer/'+list+'.sha256','utf8').trim().split(/\r?\n/)){
      const [hash,name]=line.split('  ');
      assert.equal(createHash('sha256').update(fs.readFileSync(name)).digest('hex'),hash);
    }
  }
  const first=require('../competition/transfer-first.json');
  const blind=require('../competition/transfer-v2.5.2-first.json');
  const tuned=require('../competition/transfer-v2.5.2.json');
  assert.deepEqual([first,blind,tuned].map(a=>a.total.matches),[1,8,11]);
  for(const r of [blind,tuned]){
    assert.equal(r.protocol,first.protocol);
    assert.deepEqual(r.results.map(a=>[a.sha256,a.ref,a.role,a.candidates]),first.results.map(a=>[a.sha256,a.ref,a.role,a.candidates]));
  }
});
