const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CircuitIndex}=require('../build/test/src/circuit');
const {chipInsight,identifyChip,documentation}=require('../build/test/src/chip-facts');
const {reviewChip}=require('../build/test/src/cross-review');
const {componentCard}=require('../build/test/src/reader');
const device=model=>({id:'A',ref:'U7',model});
const get=model=>identifyChip(device(model));
test('保留完整型号边界。允许字母前缀和数字间的分隔符，不猜后缀和相近型号的资料地址',()=>{
  for(const [a,b] of [['MPU-6050','MPU6050'],['APDS_9960','APDS-9960'],['RV 8803','RV8803'],['TCA-8418','TCA8418']])
    assert.equal(get(a).title,get(b).title);
  assert.equal(get('PCF8575C').title,'输入输出扩展');
  assert.equal(get('PCF8523').title,'实时时钟');
  assert.equal(get('LIS3MDL').title,'磁场检测');
  assert.equal(get('CH552P').title,'主控微控制器');
  assert.equal(get('APDS9301').title,'光照检测');
  assert.equal(get('MCP9600').title,'热电偶测温');
  assert(!documentation(device('APDS_9960')));
  assert(!documentation(device('TCA8418E')));
  assert(!get('999APDS9960'));
  assert(!get('TMP117/ADS1115'));
  assert(!get('TCA84188'));
  assert(!identifyChip({...device('MPM3610'),description:'socket for MPM3610'}));
  assert(!documentation({...device('STMPE610'),value:'TMP117'}));
});
function fixture(model,names,peer='PAD',modify=()=>{}){
  const target=device(model),parts=[target],nets=[];
  for(const [i,label] of names.entries()){
    const dest={id:'p'+i,ref:'J'+(i+1),model:peer};
    parts.push(dest);
    nets.push({id:'n'+i,name:'Net'+(i+1),endpoints:[{componentId:'A',pin:String(i+1),pinName:label},{componentId:dest.id,pin:'1'}]});
  }
  modify(parts,nets);
  const ix=new CircuitIndex(parts,nets);
  return {chip:chipInsight(ix,target),card:componentCard(ix,target)};
}
test('空封装逐脚引出需要全部独立对端。共享、少脚、途中还有负载和真实芯片都应拒绝',()=>{
  const pins=Array.from({length:8},(_,i)=>'P$'+(i+1));
  const run=(modify)=>fixture('SMD-8',pins,'PERFHOLE',modify).chip;
  assert.equal(run().info.title,'接口转接与引脚引出');
  assert.match(run().engineer,/8 个独立/);
  for(const change of [(_,nets)=>nets.pop(),(p,n)=>n[1].endpoints.push({componentId:'p2',pin:'2'}),
    (p,n)=>n[1].endpoints[1].componentId='p0',p=>p[1].model='RESISTOR',p=>p[3].excluded='dnp'])
    assert(!run(change).info);
  assert.equal(run(p=>p[0].value='TMP117').info.title,'温度测量');
  assert(!fixture('UNKNOWN',pins).chip.info);
});
test('开发板的插接位和模块本体分开，不能只靠一对总线信号猜传感器',()=>{
  const pins=['SDA','SCL','GND','3V3','P1','P2','P3','P4'];
  assert.equal(fixture('MODULE_HEADER',pins).chip.info.title,'接口转接与引脚引出');
  assert.equal(fixture('ESP-WROOM-32',pins).chip.info.title,'主控微控制器');
  assert(!fixture('UNKNOWN',pins.slice(0,4)).chip.info);
  const guess=fixture('UNKNOWN',['SDA','SCL','ROW0','ROW1','COL0','COL1']);
  assert.equal(guess.chip.info.basis,'引脚组合推测');
  assert(!fixture('UNKNOWN',['SDA','SCL','ROW0','ROW1','COL0']).chip.info);
});
test('补充仅有总线接线的卡片时两份回答都要有效，其他卡片与已知异常保持原样',()=>{
  const capability='温湿度检测';
  const vote=model=>({model,summary:{capability,beginner:capability+'。',engineer:capability+'。',pins:[{net:'N1',pin:'1'},{net:'N2',pin:'2'}]}});
  const pair=[vote('One'),vote('Two')];
  const local={kind:'component',assembly:{role:'bus-device'},beginner:'本机 A',engineer:'本机 B'};
  const result=reviewChip(local,pair);
  assert(result.summary.beginner.endsWith(local.beginner));
  assert(result.summary.engineer.endsWith(local.engineer));
  assert(!reviewChip(local,[vote(' One'),vote('one')]).summary);
  assert(!reviewChip({...local,assembly:{role:'processor'}},pair).summary);
  assert(!reviewChip({...local,assembly:{designIssue:true}},pair,true).summary);
  assert(!reviewChip({...local,chip:{title:'气体检测'}},pair,true).summary);
  assert(!reviewChip(local,[pair[0],{model:'B'}]).summary);
  assert.equal(reviewChip({...local,needsModelSummary:true},pair).model,'One');
});

test('双模无线模块、普通蓝牙和明确 BLE 分开，不从 UART 推断协议',()=>{
  assert.equal(get('NINA-W102').title,'Wi-Fi 与蓝牙无线通信');
  assert.equal(get('BLUETOOTH_MODULE').title,'蓝牙通信');
  assert.equal(get('NRF52840').title,'低功耗蓝牙通信');
  assert(!fixture('UNKNOWN',['RXD','TXD','3V3','GND']).chip.info);
  assert.equal(get('74AHC1G125').title,'三态逻辑缓冲器');
  assert.equal(get('SN74LVC1G126').title,'三态逻辑缓冲器');
  assert.equal(get('DS1841').title,'数字电位器');
});
test('通用 DC/DC 必须有可追溯的输出采样，断开、短接、采样改接都不能沿用稳压讲解',()=>{
  function setup(change=()=>{}){
    const p=device('DC-DC_CONVERTER'),q={id:'q',ref:'J3',model:'HDR'};
    const nets=['VIN','VOUT','GND','TRIM'].map((name,i)=>({id:'n'+i,name,endpoints:[
      {componentId:'A',pin:String(i+1),pinName:name},{componentId:'q',pin:String(i+1)}]}));
    nets[1].endpoints.push({componentId:'A',pin:'5',pinName:'SENSE'});
    change(nets,p);
    return chipInsight(new CircuitIndex([p,q],nets),p);
  }
  assert.equal(setup().info.basis,'模块标识与输出采样接线');
  for(const fn of [n=>n[1].endpoints.pop(),n=>n[0].endpoints.push(n[1].endpoints.pop()),n=>n[2].endpoints.push(n[1].endpoints.shift()),
    n=>n[2].name='BUS',(_,p)=>p.model='PACKAGE'])assert(!setup(fn).info);
});

test('相似的数字前缀不覆盖音频 DAC、编解码器和总线上升沿加速器',()=>{
  assert.equal(get('TLV320DAC3100').title,'音频数模转换');
  assert.equal(get('TLV320AIC3204').title,'音频编解码');
  assert.equal(get('TLV3201').title,'电平比较器');
  assert(!get('TLV320UNKNOWN'));
  assert.equal(get('LTC4311').title,'总线上升沿加速');
  assert.equal(get('PCF8591').title,'模数与数模转换');
  assert.equal(get('RS-485').title,'差分总线通信');
  assert.equal(get('SI4707').title,'气象波段接收');
  assert.equal(get('SI4703').title,'调频收发');
  assert.equal(get('MAX7456').title,'视频字符叠加');
  assert.equal(get('74HCT2G34').title,'逻辑缓冲器');
  assert.equal(get('IMX_RT1010').title,'主控微控制器');
});
test('可堆叠插座按封装和多组引脚交叉确认，未连接端不生成事实行',()=>{
  const {componentMetadata}=require('../build/test/src/circuit');
  const pins=['VIN','GND','D1','D2','D3','D4','A0'];
  const run=(model,footprint)=>fixture(model,pins,'PINHD',(parts,nets)=>{
    Object.assign(parts[0],componentMetadata({DeviceName:model,FootprintName:footprint}));
    for(const net of nets.slice(3))net.endpoints.pop();
  }).chip;
  const header=run('SPARK_CORE','BOARD_STACKABLE');
  assert.equal(header.info.title,'接口转接与引脚引出');
  assert.equal(header.lines.length,3);
  assert(!run('SPARK_CORE','LQFP64').info);
  assert(!run('UNSPECIFIED','BOARD_STACKABLE').info);
});
