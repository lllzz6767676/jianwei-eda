// Run with scripts/check-order.py. All permutations preserve electrical identities.
// The original implementation is always read from Git, never from a rewritten score.
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {archivedModule, fileReader} = require('./evaluate-history.cjs');
const manifest = require('../examples/validation-order/manifest.json');
const [batch, mode] = process.argv.slice(2);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read = f => fs.readFileSync(f,'utf8').replaceAll('\r\n','\n');
const terms = {
  环境:/气压|湿度|大气压/, 稳压:/稳压|降压|调节电压|转换.*电压/, 主控:/主控|微控制器|单片机|运行程序/,
  存储卡:/存储卡|SD ?卡|读卡|卡座/, 充电:/充电/, 无线:/射频|无线|收发器/,
  闪存:/闪存|掉电保存|断电后内容/, 彩灯:/彩灯|串接的灯|灯珠|彩色|RGB/, 数模:/数模|模拟电压|模拟量|DAC/,
  总线:/总线|时钟|两线|通信|I²C/, 串口:/串口|串行|UART/, 升压:/升压|提高电压|电压升高/,
  功放:/功放|音频|扬声器|喇叭/, 焊桥:/焊桥|跳线|焊盘/, 电量:/电量|剩余容量|电池.*容量/,
};
const confirmed = {goal:'omit',noDebug:true,noAcceptance:true,externalPullup:true,
  busMeasured:true,portAccessible:true,portIndependent:true};

function* variants(api, data, index) {
  const parse = input => api.parse(JSON.stringify(input));
  yield ['components', parse({...data,components:Object.fromEntries(Object.entries(data.components).reverse())})];
  // Enumerate pins as arrays too: reversing integer object keys has no effect in JS.
  const input = structuredClone(data);
  for (const part of Object.values(input.components)) part.pinInfoMap = Object.values(part.pinInfoMap).reverse();
  yield ['pins', parse(input)];
  const parts = [...index.components.values()], nets = [...index.nets.values()];
  yield ['nets', new api.CircuitIndex(parts, [...nets].reverse())];
  yield ['endpoints', new api.CircuitIndex(parts,nets.map(n=>({...n,endpoints:[...n.endpoints].reverse()})))];
  for (let seed of [17, 8675309]) {
    const key = 'shuffle-' + seed;
    const shuffle = list => {
      const copy = [...list];
      for (let n = copy.length-1; n>0; --n) {
        seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
        const k = seed % (n+1);
        [copy[n],copy[k]] = [copy[k],copy[n]];
      }
      return copy;
    };
    yield [key, new api.CircuitIndex(shuffle(parts),shuffle(nets).map(n=>({...n,endpoints:shuffle(n.endpoints)})))];
  }
}

function snapshot(api,index,targets) {
  const board = new api.BoardPlan(index);
  const cards = new Map([...index.components].map(([id,p])=>[id,api.componentCard(index,p)]));
  const nets = new Map([...index.nets].map(([id,net])=>[id,hash(api.netCard(index,net))]));
  const features = board.features.map(f=>[f.plan.key,f.id,f.blocked,api.eligible(f),api.decision(f),api.decision({...f,intent:confirmed})]);
  const contexts = [api.makeAnalysisContext(index,'board'),...targets.map(([ref])=>
    api.makeAnalysisContext(index,'component',index.componentFor('',ref).id,{followConnectedDevices:true}))];
  return {cards,nets,features:hash(features),contexts:hash(contexts),
    eligible:board.features.filter(api.eligible).map(f=>f.refs).sort(),selected:board.selected().length};
}

function checkBoard(api,data,spec) {
  assert.equal(data.source.sha256,spec.sha256);
  const index = api.parse(JSON.stringify(data)), base = snapshot(api,index,spec.targets);
  const refs = id=>index.components.get(id).ref;
  const changes = {};
  const diff = {titles:new Set(),cards:new Set(),judgments:new Set(),nets:new Set()};
  const comparisons = {};
  for (const [key,alternate] of variants(api,data,index)) {
    const next = snapshot(api,alternate,spec.targets);
    assert.equal(base.cards.size,next.cards.size);
    assert.equal(base.nets.size,next.nets.size);
    const counts = {titles:0,cards:0,judgments:0,nets:0};
    const flag = (field,id)=>{counts[field]++;diff[field].add(id);};
    for(const [id,card] of base.cards) {
      const other = next.cards.get(id);
      const a = card.assembly, b = other.assembly;
      if(a.feature !== b.feature) {
        flag('titles',id);
        changes[id] ??= {order:key,before:a.feature,after:b.feature};
      }
      if(hash(card)!==hash(other)) flag('cards',id);
      const result = plan=>[plan.role,plan.parts,api.assemblyVerdict(plan),api.assemblyVerdict(plan,confirmed)];
      if(hash(result(a))!==hash(result(b))) flag('judgments',id);
    }
    for(const [id,h] of base.nets) if(next.nets.get(id)!==h) flag('nets',id);
    comparisons[key] = {...counts,boardChanged:next.features!==base.features,
      contextChanged:next.contexts!==base.contexts,candidatesChanged:hash(next.eligible)!==hash(base.eligible)};
  }
  const targets = spec.targets.map(([ref,pin,expect])=>{
    const card = base.cards.get(index.componentFor('',ref).id);
    const copy = structuredClone(data);
    const endpoint = copy.components[ref].pinInfoMap[pin];
    const net = endpoint.net;
    assert(net && !index.nets.has('JW_ISOLATED_PIN'));
    endpoint.net = 'JW_ISOLATED_PIN';
    const ix = api.parse(JSON.stringify(copy));
    const after = api.componentCard(ix,ix.componentFor('',ref));
    const basic = terms[expect].test(card.beginner), technical = terms[expect].test(card.engineer);
    const match = !!(basic && technical && card.evidence.length && !card.needsModelSummary);
    return {ref,pin,net,expect,basic,technical,match,feature:card.assembly.feature,
      beginner:card.beginner,engineer:card.engineer,evidence:card.evidence,
      signatureChanged:card.assembly.signature!==after.assembly.signature,
      isolated:{feature:after.assembly.feature,engineer:after.engineer}};
  });
  return {name:spec.repo,source:data.source.schematic,sha256:spec.sha256,parts:base.cards.size,nets:base.nets.size,
    pending:[...base.cards].filter(([,card])=>card.needsModelSummary).map(([id])=>refs(id)).sort(),
    eligible:base.eligible,selected:base.selected,targets,comparisons,changes,
    diffs:Object.fromEntries(Object.entries(diff).map(([k,set])=>[k,[...set].sort()])),
    originalDigest:hash([[...base.cards],[...base.nets],base.features,base.contexts])};
}

async function main(){
  assert(['first','holdout','known'].includes(batch) && ['freeze','replay','check','record'].includes(mode));
  const before = mode==='freeze' || mode==='replay';
  const inputs = JSON.parse(fs.readFileSync(0,'utf8'));
  const cases = manifest.cases.filter(item=>item.batch===batch);
  assert.equal(inputs.length,cases.length);
  const dependencies = new Map();
  const api = await archivedModule(before ? await fileReader(manifest.baseline,'顺序一致性首次测试') : read,[
    "export {CircuitIndex} from './src/circuit';",
    "export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan,eligible,decision} from './src/board-plan';",
    "export {assemblyVerdict} from './src/assembly';",
    "export {componentCard,netCard} from './src/reader';",
    "export {makeAnalysisContext} from './src/analysis';"
  ].join('\n'),dependencies);
  const results = inputs.map((data,n)=>checkBoard(api,data,cases[n]));
  const sum = f=>results.reduce((s,r)=>s+f(r),0);
  const total = {boards:results.length,parts:sum(r=>r.parts),nets:sum(r=>r.nets),pending:sum(r=>r.pending.length),
    targets:sum(r=>r.targets.length),matches:sum(r=>r.targets.filter(t=>t.match).length),
    rewired:sum(r=>r.targets.filter(t=>t.signatureChanged).length),
    ...Object.fromEntries(['titles','cards','judgments','nets'].map(k=>[k+'Changed',sum(r=>r.diffs[k].length)])),
    ...Object.fromEntries(['boardChanged','contextChanged','candidatesChanged'].map(k=>[k,sum(r=>Number(Object.values(r.comparisons).some(v=>v[k])))]))};
  const report = {batch,baseline:before?manifest.baseline:undefined,sourceDigest:hash([...dependencies].sort()),
    protocol:hash([manifest,read('scripts/check-order.py'),read('scripts/check-order.cjs'),read('scripts/field-boards.py')]),total,results};
  const file = 'competition/order-'+batch+(before?'-first':'-after')+'.json';
  const bytes = JSON.stringify(report,null,2)+'\n';
  if (!before) {
    const initial = JSON.parse(read('competition/order-'+batch+'-first.json'));
    assert.equal(initial.protocol,report.protocol);
    for(const [n,r] of results.entries()){
      assert.equal(r.selected,0);
      assert.deepEqual(r.eligible,initial.results[n].eligible);
      assert.deepEqual(r.targets.filter(t=>!t.signatureChanged),[]);
      for(const t of initial.results[n].targets.filter(t=>t.match)) assert(r.targets.some(v=>v.ref===t.ref && v.match),t.ref);
    }
    for(const key of Object.keys(total).filter(k=>k.endsWith('Changed'))) assert.equal(total[key],0,key);
  }
  if(mode==='freeze'||mode==='record') fs.writeFileSync(file,bytes,{flag:'wx'});
  else assert.equal(hash(read(file)),hash(bytes),file+' 已变化');
  console.log(batch,mode,report.sourceDigest.slice(0,12),before && batch==='holdout' && mode==='freeze' ? '封存' : JSON.stringify(total));
}
main().catch(e=>{console.error((e.stack||String(e)).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,700));process.exitCode=1;});
