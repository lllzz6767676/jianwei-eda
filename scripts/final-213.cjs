'use strict';
// Freeze reader + grading before drawing. Labels come from the input only.
// First runs are exclusive writes. Checks read the archive and compare bytes.
const fs=require('node:fs'),assert=require('node:assert/strict'),zip=require('jszip');
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const {execFileSync}=require('node:child_process'),{inspect}=require('./bench-260.cjs');
const {archivedModule}=require('./evaluate-history.cjs');
const replay=process.argv[2]==='--retest'||process.argv[2]==='--verify-retest';
const dir='examples/validation-2132/',input=replay?'examples/validation-2131/':dir;
const file='competition/'+(replay?'blind-v2.13.1-retested-v2.13.2':'blind-v2.13.2-first')+'.json';
const read=f=>fs.readFileSync(f,'utf8').replaceAll('\r\n','\n'),load=f=>JSON.parse(read(f));
const write=(f,s)=>fs.writeFileSync(f,s,{flag:'wx'}),json=o=>JSON.stringify(o,null,2)+'\n';
const sums=files=>files.map(f=>sha(f.endsWith('.zip')?fs.readFileSync(f):read(f))+'  '+f+'\n').join('');
const archive=dir+'src.zip',frozen=dir+'frozen.sha256',lock=dir+'protocol.sha256',labels=input+'labels.json',questions=input+'questions.json';
const files=[archive,dir+'method.md',...['bench-260.cjs','draw-270.py','field-boards.py','unseen-260.py','new-213.py','blind-213.cjs','new-2131.py','confirm-213.cjs','new-2132.py','final-213.cjs','evaluate-history.cjs'].map(k=>'scripts/'+k),
  'examples/validation-270/pool.json','examples/validation-2131/protocol.sha256','examples/validation-2131/first.sha256','competition/blind-v2.13.1-first.json','examples/validation-213/protocol.sha256','examples/validation-213/first.sha256','competition/blind-v2.13.0-first.json',...['270','270/confirmation','280','281','282','213','2131'].flatMap(n=>['draw','boards'].map(f=>'examples/validation-'+n+'/'+f+'.json')),
  ...['order','transfer'].map(n=>'examples/validation-'+n+'/manifest.json'),...['boards','holdout'].map(n=>'examples/validation-260/'+n+'.json')];
const sources=()=>fs.readdirSync('src').filter(x=>x.endsWith('.ts')).sort().map(x=>'src/'+x);
const data=()=>JSON.parse(execFileSync(process.env.PYTHON||'python',['-B',replay?'scripts/new-2131.py':'scripts/new-2132.py',...(process.argv.includes('--download')?['--download']:[])],{windowsHide:true,maxBuffer:134217728}));
const gates={
  shift:[/电平转换/,/低电平|拉低|双向/],
  reset:[/复位|使能/,/延时|延迟|时间|充电|上升|干扰|滤波|上拉/],
  xtal:[/晶体|晶振|振荡/,/负载|起振|时钟|频率/],
  pull:[/上拉/,/高电平|空闲|升高|通信|通讯|拉高/],
  bypass:[/去耦|旁路|退耦|电源滤波/,/干扰|纹波|噪声|波动|复位|不稳|供电|抖动|尖峰/]
};
// Deterministic question selection independent of the index, role engine and answers.
function question(board){
  const parts=Object.entries(board.components).map(([ref,b])=>({ref,name:b.props.DeviceName,val:b.props.Value,pins:Object.values(b.pinInfoMap)}));
  const rail=n=>/^\+?(?:\d+(\.\d+)?V\d*|VDD|VCC|VCCIO|VDDIO|VIN|VBUS|VIO)$/i.test(n),gnd=n=>/^(?:[AD]?GND|VSS)$/i.test(n);
  const opts=[];
  for(const {ref,name,val,pins} of parts){
    if(pins.some(p=>!p.net)||new Set(pins.map(p=>p.net)).size!==pins.length)continue;
    const nets=pins.map(p=>p.net),ask=category=>opts.push({category,ref,nets});
    if(pins.length===3&&/^Q\d/.test(ref)&&/BSS138|MOSFET-N|NMOS/i.test(name+' '+val)&&
       pins.some(p=>/^G$/.test(p.name)&&rail(p.net))&&nets.filter(n=>/SDA|SCL/i.test(n)).length===2)ask('shift');
    if(pins.length!==2)continue;
    if(/^[XY]\d/.test(ref)&&/XTAL|CRYSTAL/i.test(name))ask('xtal');
    if(/^R\d/.test(ref)&&nets.some(rail)&&nets.some(n=>/SDA|SCL/i.test(n))&&!/^(?:0|DNP|NC)(?:R|Ω)?$/i.test(val))ask('pull');
    if(!/^C\d/.test(ref)||!nets.some(gnd))continue;
    if(nets.some(n=>/^(?:!?RESET|N?RST)(_N)?$/i.test(n))&&parts.some(q=>/^R\d/.test(q.ref)&&q.pins.some(p=>rail(p.net))&&q.pins.some(p=>!gnd(p.net)&&nets.includes(p.net))))ask('reset');
    if(nets.some(rail)&&/^(?:0?\.1u|100n|10n|0?\.01u|1u|1000n|0?\.47u|470n|220n|0?\.22u)f?$/i.test((val||'').replace(/µ|μ/g,'u').replace(/\s/g,''))&&
      parts.some(k=>/^(?:IC|U)\$?\d/.test(k.ref)&&k.pins.some(p=>rail(p.net)&&nets.includes(p.net)&&/^(?:VCC|VDD|VDDIO|AVDD|VCCA|VDDD|VDDA)(?:@\d+)?$/i.test(p.name))&&k.pins.some(p=>gnd(p.net)&&nets.includes(p.net))))ask('bypass');
  }
  return opts.sort((a,b)=>Object.keys(gates).indexOf(a.category)-Object.keys(gates).indexOf(b.category)||(a.ref<b.ref?-1:a.ref>b.ref?1:0))[0]??null;
}
function grade(api,ix,q){
  if(!q)return null;
  const p=ix.componentFor('',q.ref),c=api.componentCard(ix,p),s=c.lesson?.stage;
  const context=[c.beginner,c.engineer,c.lesson?.title,s?.facts].join(' '),outcome=[s?.loss,c.assembly?.loss,c.beginner,c.engineer].join(' ');
  const [a,b]=gates[q.category];
  const role=a.test(context);
  const loss=[s?.loss,c.assembly?.loss,...(c.beginner+'。'+c.engineer).split('。').filter(x=>/不装|漏装|少装|移除|拿掉|留空|去掉|拆掉/.test(x))].filter(Boolean).join(' ');
  const effect=b.test(outcome)&&!!loss&&/失去|无法|断开|不再|改变|降低|容易|减弱|变|不足|可能|失效|悬空|不稳|更快|不可靠|更慢|噪声|干扰|消失|不能|中断/.test(loss);
  const evidence=q.nets.every(n=>c.evidence.some(e=>e.includes(n)&&e.includes(q.ref+'.')));
  const pass=role&&effect&&evidence&&!c.needsModelSummary;
  return {...q,pass,role,effect,evidence,loss,pending:!!c.needsModelSummary,beginner:c.beginner,engineer:c.engineer,pins:c.evidence};
}
function permute(api,x,seed){
  const mix=items=>{const a=[...items];for(let i=a.length-1;i;i--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const j=seed%(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
  return new api.CircuitIndex(mix(x.components.values()),mix(x.nets.values()).map(n=>({...n,endpoints:mix(n.endpoints)})));
}
async function main(){
  const mode=process.argv[2];assert(['--freeze','--questions','--seal','--first','--check','--current','--retest','--verify-retest'].includes(mode));
  if(mode==='--freeze'){
    fs.mkdirSync(dir,{recursive:true});assert(!fs.existsSync(dir+'boards.json')&&!fs.existsSync(labels)&&!fs.existsSync(file));
    const z=new zip();for(const f of sources())z.file(f,read(f),{createFolders:false,date:new Date('2026-12-17T00:00:00Z')});
    write(archive,await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));write(frozen,sums(files));
  }
  assert.equal(sums(files),read(frozen));
  const z=await zip.loadAsync(fs.readFileSync(archive),{checkCRC32:true});
  if(mode==='--current'||mode==='--freeze'){
    assert.deepEqual(Object.keys(z.files).sort(),sources());
    for(const f of sources())assert.equal(sha(await z.file(f).async('string')),sha(read(f)),f);
    console.log('frozen',sha(read(frozen)));return;
  }
  const batch=data(),meta=load(input+'boards.json');assert.equal(batch.length,replay?50:40);
  const queries=batch.map(question);
  if(mode==='--questions'){
    write(questions,json(queries));
    meta.forEach(({ref},i)=>{const v=batch[i].components[ref].props;console.log(i+1,v.DeviceName,v.Value?.slice(0,24),queries[i]?.category||'-');});return;
  }
  assert.deepEqual(load(questions),queries);
  const key=load(labels);assert.equal(key.length,replay?50:40);
  for(const [i,item] of key.entries()){
    assert.equal(item.id,i+1);assert(item.role&&typeof item.rule==='string'&&item.rule.length>=2&&!/(\.\*|\.\+|\|\||^\||\|$)/.test(item.rule));
    new RegExp(item.rule,'i');
  }
  const protocol=sums([replay?input+'frozen.sha256':frozen,input+'boards.json',input+'draw.json',questions,labels]);
  if(mode==='--seal'){write(lock,protocol);console.log('protocol',sha(protocol));return;}
  assert.equal(read(replay?input+'protocol.sha256':lock),protocol);
  const stamp=dir+(replay?'retest':'first')+'.sha256';
  if((mode==='--first'||mode==='--retest'))assert(!fs.existsSync(file));
  const api=await archivedModule(f=>z.file(f).async('string'),[
    "export {CircuitIndex} from './src/circuit';","export {parseNativeJlcNetlist as parse} from './src/native-netlist';",
    "export {BoardPlan,eligible} from './src/board-plan';","export {componentCard,netCard} from './src/reader';",
    "export {makeAnalysisContext} from './src/analysis';","export {pathImpact} from './src/path-impact';"
  ].join('\n'));
  const rows=meta.map(({repo,ref,sha256},i)=>{
    assert.equal(batch[i].source.sha256,sha256);
    const ix=api.parse(JSON.stringify(batch[i])),rule=new RegExp(key[i].rule,'i');
    const now=inspect(api,ix,ref,rule),extra=grade(api,ix,queries[i]);
    const consistent=[1,2,3,4,5,6].filter(seed=>inspect(api,permute(api,ix,seed),ref,rule).witness===now.witness).length;
    const stages=[...ix.components.values()].flatMap(p=>{const s=api.componentCard(ix,p).lesson?.stage;return s?[{ref:p.ref,role:s.role,family:s.network?.type||'other'}]:[];});
    return {id:i+1,repo,sha256,ref,expected:key[i].role,parts:ix.components.size,now,extra,stages,consistent};
  });
  const sum=f=>rows.reduce((a,r)=>a+Number(f(r)),0);
  const summary={total:rows.length,first:sum(r=>r.now.pass),parts:sum(r=>r.parts),grounded:sum(r=>r.now.grounded>=2),
    extraCount:sum(r=>!!r.extra),extraPass:sum(r=>!!r.extra?.pass),stageBoards:sum(r=>!!r.stages.length),stageCards:sum(r=>r.stages.length),
    pending:sum(r=>r.now.pending),consistent:sum(r=>r.consistent),permutations:rows.length*6,active:sum(r=>r.now.active)};
  const body=json({protocol:sha(protocol),source:sha(read(frozen)),summary,rows});
  if((mode==='--first'||mode==='--retest')){write(file,body);write(stamp,sums([file]));}
  assert.equal(sha(read(file)),sha(body));assert.equal(read(stamp),sums([file]));
  console.log(summary,sha(body));
}
if(require.main===module)main().catch(e=>{console.error(String(e.stack).replace(/data:text\/javascript;base64,[^:]+/g,'source').slice(0,650));process.exitCode=1;});
