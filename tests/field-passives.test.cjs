const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const test = require('node:test');
const {assemblyPlan, assemblyVerdict, savedAssembly, validAssembly} = require('../build/test/src/assembly');
const {makeAnalysisContext, parseJlcNetlist, reviewAnalysis} = require('../build/test/src/model-core');
const {applyConnectionChange} = require('../scripts/evaluate.cjs');
const data = board => readFileSync('examples/field-boards/' + board + '/original.netlist.json','utf8');
const keep = {goal:'keep'}, omit = {goal:'omit',noDebug:true,noAcceptance:true};
function selected(text, ref) {
  const index = parseJlcNetlist(text);
  return {ctx:makeAnalysisContext(index,'component',ref), plan:assemblyPlan(index,index.componentFor('',ref))};
}

test('末端 R2 跨差分线；只改一脚后，旧装配签名与旧终端建议均失效', () => {
  const text = data('qwiic-pca9615');
  const before = selected(text,'R2');
  assert.equal(before.plan.role,'termination');
  assert.equal(assemblyVerdict(before.plan,keep).status,'应保留');
  const altered = applyConnectionChange(text,{ref:'R2',pin:'1',from:'DSCL-',to:'GND'});
  const {ctx,plan} = selected(altered,'R2');
  assert.equal(ctx.shunt?.kind,'differential-to-ground');
  assert.equal(ctx.shunt.signal.net,'DSCL+');
  assert.equal(ctx.shunt.other.net,'DSCL-');
  assert.equal(ctx.shunt.other.pin,'U1.6(DSCL-)');
  assert.equal(validAssembly(plan,savedAssembly(before.plan,'R2',keep)), undefined);
  const ids = [ctx.shunt.signal.cite, ctx.shunt.ground.cite];
  const first = require('../competition/field-runs/kimi-k2_7-code.json').cases.find(c=>c.id==='pca-ground-shunt').modelResult.answer;
  assert(reviewAnalysis(ctx,first,ids).some(w=>w.includes('终端')));
  assert.deepEqual(reviewAnalysis(ctx,'R2 只对 DSCL+ 提供对地负载，不能作为 DSCL+ 与 DSCL- 之间的跨线终端。',ids),[]);
  // The existing 390 Ω bias leg on the unmodified board is a legitimate pull-down.
  const bias = selected(text,'R3').ctx;
  assert.deepEqual(reviewAnalysis(bias,'R3 提供对地偏置，需与 R1 和跨线电阻 R2 一起核对整网端接。',[bias.shunt.signal.cite,bias.shunt.ground.cite]),[]);
});

test('去耦改到时钟网后引用芯片供电脚，且不能继续将它当供电旁路', () => {
  const text = data('qwiic-tmp117');
  const {plan} = selected(text,'C1');
  assert.equal(plan.role,'decoupling'); assert.equal(assemblyVerdict(plan,keep).status,'应保留');
  const after = selected(applyConnectionChange(text,{ref:'C1',pin:'1',from:'3.3V',to:'SCL'}),'C1');
  assert.equal(after.ctx.shunt?.kind,'bus-capacitor');
  assert.equal(after.ctx.shunt.other.pin,'U1.5(V+)');
  assert.equal(after.ctx.shunt.other.net,'3.3V');
  assert.equal(after.ctx.shunt.capacitancePf,100000);
  assert.equal(validAssembly(after.plan,savedAssembly(plan,'C1',keep)),undefined);
  assert(reviewAnalysis(after.ctx,'为传感器供电去耦，必须保留。',[after.ctx.shunt.ground.cite]).length);
  const previous = require('../competition/field-runs/glm5_3-flash.json').cases.find(c=>c.id==='tmp-scl-shunt').modelResult;
  assert(reviewAnalysis(after.ctx,previous.answer,previous.citations).some(w=>w.includes('上升时间')));
});

test('只改邻居到同一控制网，同时使以往的省装候选失效', () => {
  const text = data('pro-micro-v20'), prior = selected(text,'R6').plan;
  const picked = savedAssembly(prior,'R6',omit);
  assert.equal(assemblyVerdict(prior,omit).status,'省装候选');
  const withLoad = applyConnectionChange(text,{ref:'R1',pin:'1',from:'GND',to:'TXLED'});
  const current = selected(withLoad,'R6').plan;
  assert.equal(validAssembly(current,picked),undefined);
  assert.equal(assemblyVerdict(current,omit).status,'待确认');
});

test('SCL 外部上拉须在同一电压且经过本板不装时的测量，改接会丢弃先前的装配记录', () => {
  const text = data('qwiic-tmp117');
  const {plan} = selected(text,'R5');
  assert.equal(plan.role,'bus-pullup');
  assert.equal(assemblyVerdict(plan,omit).status,'待确认');
  const conditions = {goal:'omit',externalPullup:true,busMeasured:true};
  assert.equal(assemblyVerdict(plan,conditions).status,'省装候选');
  for(const k of ['externalPullup','busMeasured']) assert.equal(assemblyVerdict(plan,{...conditions,[k]:false}).status,'待确认');
  const altered = selected(applyConnectionChange(text,{ref:'R5',pin:'1',from:'SCL',to:'SDA'}),'R5');
  assert.equal(validAssembly(altered.plan,savedAssembly(plan,'R5',conditions)),undefined);
});
