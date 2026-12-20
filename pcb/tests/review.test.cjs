const test=require('node:test'),assert=require('node:assert/strict');
const {validate,request,models,publicFacts,facts}=require('../build/check/reviewer');
const {batch}=require('./bench-review.cjs');
const {SnapCursor,RouteIndex}=require('../build/check/follow');
const {parseBoard}=require('../build/check/model');
const {Study}=require('../build/check/study');
const {readPart}=require('../build/check/readout');
const good={check:'sense',evidence:'E2',why:'电源取样端可能受噪声干扰',verify:'核对取样走线与开关回路间隔'};
test('所有复核模型只读匿名电气特征，不发送任意板图字符串、坐标或标识',()=>{
  const board=structuredClone(require('../examples/stm32.json'));
  const s=new Study(board),part=s.parts.get('e6');
  part.ref=part.value=part.model=part.footprint=board.name='PRIVATE_PROMPT_INJECTION';
  const data=facts(s,part);
  assert(data.length&&models.length===7);
  assert(!publicFacts(data).includes('PRIVATE'));
  for(const i of models.keys()){
    const req=request(i,data);
    assert.equal(req.model,models[i][1]);
    assert(!/PRIVATE|primitiveId|3V3|GND|api_key|\.epcb2/.test(JSON.stringify(req)));
    assert(req.messages[1].content.includes(data[0].text));
  }
});
test('未提供依据、越权输出、臆造数值、错用供电分类及残缺 JSON 均被拦截',()=>{
  const check=v=>validate(JSON.stringify({...good,...v}),batch[1].data);
  assert.equal(check({}).key,'sense');
  for(const v of [{check:'power',evidence:'E3'},{evidence:'E96'},{evidence:'E1'},{why:'<img onerror=x>'},{verify:'直接改成八条线 5mA'},{verify:'必须移动芯片焊盘'},{check:'constructor'}])assert.throws(()=>check(v));
  assert.throws(()=>validate('{"check":',batch[1].data));
  assert.throws(()=>validate('a'.repeat(2050),batch[1].data));
});
test('异步命中返回时若切换选中对象，不恢复过期吸附',async()=>{
  const b=require('../examples/stm32.json'),cursor=new SnapCursor(new RouteIndex(b));
  const p=b.parts.find(t=>t.id==='e6').pads[0];
  let done;
  const result=cursor.sample(p,()=>new Promise(r=>{done=r}),1);
  cursor.reset();done({primitiveId:p.id,net:p.net});
  assert.equal(await result,undefined);
  assert.equal(cursor.originPad,undefined);
});
test('原生矩形焊盘、关闭默认锡膏开窗、历史记录和删除项按板图实际状态读取',()=>{
  const rows=[],row=(type,id,d,ticket=1)=>rows.push(JSON.stringify({type,id,ticket})+'||'+JSON.stringify(d)+'|');
  row('DOCHEAD','',{docType:'FOOTPRINT',uuid:'fp'});
  row('PAD','p',{num:'1',centerX:0,centerY:0,layerId:1,topPasteExpansion:-3937,defaultPad:{padType:'RECT',width:80,height:80}});
  row('DOCHEAD','',{docType:'PCB',uuid:'pcb'});
  row('COMPONENT','c',{x:0,y:0,layerId:1});
  row('COMPONENT','c',{x:120,y:100,layerId:1},2);
  row('COMPONENT','deleted',{x:30,y:100,layerId:1});
  row('COMPONENT','deleted',null,2);
  row('ATTR','ff',{parentId:'c',key:'Footprint',value:'fp'});
  row('PAD_NET','["PAD_NET","c","","p"]',{padNet:'GND'});
  row('VIA','v',{netName:'GND',centerX:120,centerY:100,viaDiameter:12,holeDiameter:6});
  row('POLY','outline',{layerId:11,path:['R',0,300,300,300,0,0]});
  const text=rows.join('\n');
  const board=parseBoard(text,'test'),s=new Study(board);
  assert.equal(s.parts.size,1);
  assert.equal(s.padVias.get('cp'),1);
  assert.match(readPart(s,board.parts[0]).where,/锡膏开口已关闭/);
  assert.throws(()=>parseBoard(text,'test',[{...board.parts[0],id:'other'}]),/元件清单/);
});
