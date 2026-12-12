const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {BoardPlan}=require('../build/test/src/board-plan');
const {parseJlcNetlist,CircuitIndex}=require('../build/test/src/circuit');
const {parseBom,parseBomRows,checkBom,bomCsv}=require('../build/test/src/bom-review');
const {readBomFile}=require('../build/test/src/bom-file');
const original=require('./fixtures/host-netlist.json');
const plan=(d=original)=>new BoardPlan(parseJlcNetlist(JSON.stringify(d)));
const sample=n=>fs.readFileSync('examples/bom-v220/'+n+'.csv','utf8');
const testPlan=()=>new BoardPlan(new CircuitIndex([
  {id:'a',ref:'R1',model:'ABC',partNumber:'C123'},{id:'b',ref:'R2',model:'ABC',partNumber:'C123'}
],[]));
function choose(p,yes=true){
  const f=p.features.find(o=>o.refs==='R13、LED2');
  p.update([{id:f.id,intent:{goal:'omit',noAcceptance:yes,noDebug:true}}]);
}
const simple='位号,数量,制造商型号,立创编号\n"R1,R2",2,ABC,C123';
test('原始 BOM 与图纸 36 位逐项一致，未确认的条件不能进入发单方案',()=>{
  const p=plan(),source=parseBom(sample('original'));
  assert.equal(source.length,18);
  assert.equal(checkBom(p,source).matched,36);
  choose(p,false);
  assert.deepEqual(checkBom(p,source).omitted,[]);
  choose(p);
  assert.deepEqual(checkBom(p,source).checks.slice(0,2).map(c=>c.ref),['R13','LED2']);
  assert.equal(checkBom(p,parseBom(sample('planned'))).matched,36);
});
test('两份表用量、型号和料号完全相同，在 R13、R14 定位错位，核对不会修改方案',()=>{
  const p=plan();choose(p);
  const state=p.saved(),a=parseBom(sample('planned')),b=parseBom(sample('swapped'));
  const tally=rows=>rows.map(r=>[r.refs.length,r.code,r.model]);
  assert.deepEqual(tally(a),tally(b));
  const r=checkBom(p,b);
  assert.deepEqual([r.retained,r.matched,r.differences,r.uncertain],[34,34,2,0]);
  assert.deepEqual(r.checks.slice(0,2).map(c=>[c.ref,c.expected,c.actual]),[['R13','省装','装'],['R14','保留','未列出']]);
  assert.match(r.swaps[0],/C11702 .*13 行.*R13.*R14/);
  assert.deepEqual(p.saved(),state);
  const invalid=parseBom(sample('swapped').replace('C11702','C11703'));
  assert.deepEqual(checkBom(p,invalid).swaps,[]);
  assert.equal(checkBom(plan(),b).swaps.length,0);
});
test('不装、不进 BOM、明确 DNP 与空标记分开核对',()=>{
  const drawing=structuredClone(original);
  const props=ref=>Object.values(drawing.components).find(c=>c.props.Designator===ref).props;
  props('R13').DNP='Yes';props('C6')['Add into BOM']='no';
  const p=plan(drawing),r=checkBom(p,parseBom(sample('original')));
  assert.deepEqual(r.checks.slice(0,2).map(c=>[c.ref,c.level]),[['R13','差异'],['C6','待核']]);
  const check=val=>checkBom(p,parseBom('位号,数量,DNP\nR13,1,'+val)).checks.find(c=>c.ref==='R13');
  assert.equal(check(1).level,'一致');assert.equal(check(0).level,'差异');assert.equal(check('').level,'待核');
  assert.equal(parseBom('位号,数量,是否装配\nR1,0,否')[0].state,'不装');
  assert.equal(parseBom('位号,数量,是否装配\nR1,1,1')[0].state,'装');
  assert.throws(()=>parseBom('位号,数量,DNP,是否装配\nR1,1,1,是'),/同时存在/);
});
test('少料、换料、供货方不明、型号与数量缺失都不能给出全对结论',()=>{
  const p=testPlan(),run=csv=>checkBom(p,parseBom(csv));
  assert.equal(run(simple.replace('ABC','ABD')).differences,2);
  assert.equal(run(simple.replace('C123','C999')).differences,2);
  assert.equal(run(simple.replace('C123','')).uncertain,2);
  assert.equal(run(simple.replace('ABC','')).uncertain,2);
  assert.equal(run('位号,数量,型号,供应商编号,供应商\nR1、R2,2,ABC,C123,other').uncertain,2);
  assert.equal(run('位号,型号,立创编号\nR1、R2,ABC,C123').uncertain,2);
  assert.deepEqual(run(simple+'\nU9,1,AAA,C43').checks[0].title,'图纸未找到');
  assert.equal(run('位号,数量,DNP\nR1,0,1').differences,2);
});
test('中英表头、全角、大小写、稀疏单元格、TSV、分号与引号',()=>{
  const p=testPlan();
  for(const text of ['\uFEFF'+simple,'\n表一\n位号\tQty\tMPN\tLCSC\nＲ１、r2\t2.0\tabc\tc123',
    'Designator;Quantity;Manufacturer Part;Supplier Part\r\n"R1;R2";2;ABC;C123','位号,数量,型号,商品编号\n"R1\nR2",2,ABC,C123']){
    assert.equal(checkBom(p,parseBom(text)).matched,2);
  }
  assert.equal(parseBom('位号,数量,型号\nR1,1,"A""B"')[0].model,'A"B');
  const first=['位号',,'数量',,'型号','立创编号'],row=['R1 R2',,'2',,'ABC','C123'];
  assert.equal(checkBom(p,parseBomRows([first,row])).matched,2);
});
test('跨行和行内重复位号均不抵消漏装，图页重号不推定匹配',()=>{
  const p=testPlan();
  for(const csv of [simple.replace('R1,R2','R1,r1'),simple+'\nR1,1,ABC,C123']){
    const c=checkBom(p,parseBom(csv)).checks[0];assert.equal(c.title,'位号重复');
  }
  const dupe=new BoardPlan(new CircuitIndex([...p.parts,{...p.parts[0],id:'x',ref:'r1'}],[]));
  assert.equal(checkBom(dupe,parseBom(simple)).uncertain,1);
});
test('拒绝报价表、范围、引号错位、重复列、总批量、空表、公式数量、超限或乱码',()=>{
  for(const bad of ['','单价,购买数量\n2,1','位号,数量','位号,位号\nR1,R2','位号,数量\n,1',
    '位号,数量\nR1-R3,3','位号,数量\nR1~R2,2','位号,数量\nR1,100','位号,数量\nR1,0',
    '位号,数量\n"R1,1','位号,数量\n"R1"a,1','位号,数量\nR1,R2,2','位号,数量\nR1,=1+1',
    '位号,数量\nR1,1\0','位号,数量\nR1,1\uFFFD',' '.repeat(2097153)])assert.throws(()=>parseBom(bad));
  assert.throws(()=>parseBomRows(Array(20001).fill([])));
});
test('核对单给外部字段加保护，避免被电子表格当作公式执行',()=>{
  const r=checkBom(testPlan(),parseBom('位号,数量,型号,立创编号\nR1,1,=2+2,@SUM'));
  const bytes=bomCsv(r);
  assert.ok(bytes.startsWith('\uFEFF'));
  assert.ok(bytes.includes('"\'=2+2"')&&bytes.includes('"\'@SUM"'));
  assert.ok(bytes.includes('R2')&&bytes.includes('未列出'));
});
test('文件导入拦截格式错配、空文件、超限及非法 UTF-8',async()=>{
  for(const [v,name] of [['','test.csv'],['A','test.xls'],['PK123','test.csv'],['A','test.xlsx'],['x'.repeat(2097153),'test.tsv'],[new Uint8Array([255]),'test.csv']]){
    await assert.rejects(readBomFile(new File([v],name)));
  }
  assert.equal((await readBomFile(new File([simple],'a.csv'))).length,1);
});
