const assert=require('node:assert/strict');
const {test}=require('node:test');
const {config}=require('../model/providers.cjs');
const {modelCatalog}=require('../scripts/model.cjs');
const {CircuitIndex}=require('../build/test/src/circuit');
const {componentCard}=require('../build/test/src/reader');
test('模型服务必须成功读取当前 API 的列表，不能把指定名称当成可用权限',async()=>{
  const cfg=config({provider:'custom',model:'selected',base:'https://unit.invalid/v1'}, {READER_API_KEY:'local-fixture'});
  let reply={data:[{id:'different'}]};
  const catalog=modelCatalog(cfg,{},async (url,opts)=>{
    assert.equal(url,'https://unit.invalid/v1/models');
    assert.equal(opts.redirect,'error');
    if(reply===401)return new Response('not for the UI',{status:401});
    return Response.json(reply);
  });
  assert.equal((await catalog.list()).models.length,0);
  assert.throws(()=>catalog.resolve('selected'));
  reply={data:[{id:'selected'}]};
  assert.deepEqual((await catalog.list()).models.map(m=>m.id),['selected']);
  assert.equal(catalog.resolve('selected').model,'selected');
  reply=401;
  await assert.rejects(catalog.list(),/401/);assert.throws(()=>catalog.resolve('selected'));
});
test('拒绝禁用、无权和非对话模型，隐藏未验证的对照项',async()=>{
  const cfg=config({provider:'siliconflow'},{SILICONFLOW_API_KEY:'fixture-primary'});
  const catalog=modelCatalog(cfg,{READER_PEERS:'deepseek/not-verified',DEEPSEEK_API_KEY:'fixture-peer'},async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer fixture-'+(url.includes('siliconflow')?'primary':'peer'));
    return Response.json({data:[{id:'usable'},{id:'usable'},{id:'disabled',enabled:false},{id:'private',accessible:false},
      {id:'text-embedding-3'},{id:'no',type:'rerank'},{id:'denied',status:'denied'},null]});
  });
  const r=await catalog.list();
  assert.equal(r.skipped,1);
  assert.deepEqual(r.models.map(m=>m.id),['usable']);assert.throws(()=>catalog.resolve('deepseek/not-verified'));
});
test('旧列表响应不能覆盖重新读取的模型',async()=>{
  const cfg=config({provider:'ollama'},{});let finish;
  let first=true;
  const a=modelCatalog(cfg,{},async url=>{
    assert.ok(url.endsWith('/api/tags'));
    if(first){first=false;return new Promise(r=>{finish=r;});}
    return Response.json({models:[{name:'second'},{name:'nomic-embed-text'}]});
  });
  const old=a.list();
  assert.deepEqual((await a.list()).models.map(m=>m.id),['second']);
  finish(Response.json({models:[{name:'first'}]}));
  await assert.rejects(old,/重新读取/);
  assert.throws(()=>a.resolve('first'));assert.equal(a.resolve('second').model,'second');
});
function card(ref,model,pins) {
  const c={id:'part',ref,model},nets=new Map();
  for(const [pin,pinName,id,name=id] of pins){
    if(!nets.has(id))nets.set(id,{id,name,endpoints:[]});
    nets.get(id).endpoints.push({pin,pinName,componentId:c.id});
  }
  return componentCard(new CircuitIndex([c],[...nets.values()]),c);
}
test('运放反馈按实际电气连接核对，不能仅因脚名或显示网名相同就认定跟随',()=>{
  const pins=[['1','OUTA','$1N43'],['2','INA-','$1N43'],['3','INA+','$1N42']];
  const a=card('U2','TLV9062IDR',pins);
  assert.match(a.engineer,/电压跟随器.*增益约为 1/);assert.match(a.beginner,/跟着输入电压/);
  assert.match(a.assembly.feature,/跟随/);assert.match(a.assembly.loss,/两路/);
  const sameName=card('U7','TLV9062IDR',[pins[0],['2','INA-','other','$1N43'],pins[2]]);
  assert.doesNotMatch(sameName.engineer,/跟随器|增益约为 1/);
  assert.doesNotMatch(card('U1','TLV9062IDR',[pins[0],pins[1],['3','INA+','$1N43']]).engineer,/跟随器/);
  assert.doesNotMatch(card('U1','TLV9062IDR',[pins[0],['2','INA+','$1N43'],pins[2]]).engineer,/跟随器/);
  assert.match(card('U8','TLV9062IDR',[['7','OUTB','x'],['6','INB-','x'],['5','INB+','y']]).engineer,/B 路.*电压跟随器/);
});
test('SMA 接口按型号与接线解释，不把二极管或别的同位号件当插座',()=>{
  const rf=card('RF4','KH-SMA-KE5.4',[['5','5','$1N31']]);
  assert.match(rf.engineer,/同轴连接器.*RF4.5.*\$1N31/);
  assert.match(rf.beginner,/同轴线/);assert.match(rf.assembly.feature,/SMA/);
  assert.doesNotMatch(rf.engineer,/主要端点为|信号输出口|接入天线/);
  assert.doesNotMatch(card('RF4','SMAJ5.0A',[['5','5','x']]).engineer,/同轴/);
});

test('复核运放回答时区分缓冲信号传递和导线直连，反馈改线后不套用原来的判断',()=>{
  const {wiringConflicts,signalCheckPrompt}=require('../build/test/src/wiring-review');
  const ctx={scope:'component',target:'U6',partModel:'TLV9062IDR',components:['U6 TLV9062IDR'],anchors:[],
    nets:[{id:'N1',line:'$1N72 = U6.3(INA+)'},{id:'N2',line:'$1N73 = U6.1(OUTA), U6.2(INA-)'}]};
  assert.ok(signalCheckPrompt(ctx).length);
  for(const answer of ['少装则N1与N2断开，信号丢失。','N2 和 N1 直接相连。']){
    assert.match(wiringConflicts(ctx,answer).join(''),/两条不同的网络/);
  }
  assert.deepEqual(wiringConflicts(ctx,'N1 与 N2 不是同一根线。少装后，N1 的信号不能通过 U6 传到 N2。'),[]);
  assert.match(wiringConflicts(ctx,'构成比较或放大功能。').join(''),/单位增益缓冲/);
  assert.deepEqual(wiringConflicts(ctx,'这一路是跟随器，并非用作比较器。'),[]);
  assert.deepEqual(wiringConflicts({...ctx,nets:[...ctx.nets,{id:'N4',line:'X = U6.7(OUTB)'}]},'B 路用作比较器。'),[]);
  ctx.nets[1].line='$1N73 = U6.1(OUTA)';
  ctx.nets.push({id:'N3',line:'$1N74 = U6.2(INA-)'});
  assert.deepEqual(signalCheckPrompt(ctx),[]);
  assert.deepEqual(wiringConflicts(ctx,'N1与N2断开'),[]);
});
test('单点同轴接口不能凭型号断言外接天线或具体触点，保留一般用途的讲解',()=>{
  const {wiringConflicts}=require('../build/test/src/wiring-review');
  const ctx={scope:'component',target:'J9',partModel:'KH-SMA-KE5.4',components:['J9 KH-SMA-KE5.4'],anchors:[],
    nets:[{id:'N1',line:'$1N91 = J9.5'}]};
  const {assemblyReading}=require('../build/test/src/assembly-reading');
  const limit=assemblyReading(ctx,{answer:'只知道这里能连接一根同轴线。'});
  assert.equal(limit.status,'needs-confirmation');
  assert.match(limit.conclusion,/只看到 J9 的一个接点/);
  assert.match(wiringConflicts(ctx,'系统失去射频通信能力。').join(''),/整机功能/);
  assert.deepEqual(wiringConflicts(ctx,'不能证明系统失去射频通信能力。'),[]);
  for(const answer of ['少装将导致射频链路物理断开。','J9 外接天线。','5号脚是芯线。']){
    assert.match(wiringConflicts(ctx,answer).join(''),/只显示一个接点/);
  }
  assert.deepEqual(wiringConflicts(ctx,'J9 是 SMA 射频连接器，常用于连接同轴线。无法确定是否外接天线。'),[]);
  ctx.nets[0].line+=', ANT1.1';
  assert.deepEqual(wiringConflicts(ctx,'J9 外接天线。'),[]);
});
