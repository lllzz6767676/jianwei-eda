const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {inCopy}=require('./verify-pair-host.cjs');
const esbuild=require('esbuild');
const body=async function(eda){
  const read=async()=>JSON.parse(await(await eda.sch_ManufactureData.getNetlistFile('pair','JLCEDA')).text());
  const raw=await read(),d=pair.asDrawing(raw),c=d.components.find(p=>p.ref==='R13');
  const target={id:c.id,pin:'1'};
  const snap=await live.capturePair(d,()=>true);
  const link=pair.matchPin(d,snap,target);
  if(!link.pad)throw Error(link.reason);
  const expected={source:snap.source,revision:snap.revision,time:snap.time,target};
  const now=await live.capturePair(d,()=>true,expected);
  const selected=await eda.pcb_SelectControl.getAllSelectedPrimitives_PrimitiveId();
  const back=await live.backToSch(now.board,link.pad.id,now.source.project,()=>true);
  return {ref:c.ref,pin:target.pin,pad:link.pad.id,net:link.pad.net,tracks:now.board.tracks.filter(t=>t.net===link.pad.net).length,
    selected,back,netlistUnchanged:JSON.stringify(raw)===JSON.stringify(await read())};
};
function bundle(f,name){
  return esbuild.buildSync({entryPoints:['pcb/src/'+f+'.ts'],write:false,platform:'browser',target:'es2022',bundle:true,globalName:name,format:'iife',minify:true}).outputFiles[0].text;
}
inCopy(async invoke=>invoke('readPair',bundle('live','live')+bundle('pair','pair')+'\nreturn ('+body.toString()+')(eda);')).then(r=>{
  console.log(r);
  assert(r.tracks>0&&r.selected.includes(r.pad)&&r.back.ref===r.ref&&r.back.pin===r.pin&&r.back.net===r.net&&r.netlistUnchanged);
  fs.writeFileSync('build/host/qa-2110/roundtrip.json',JSON.stringify(r,null,2)+'\n');
}).catch(e=>{console.error(e.message);process.exitCode=1;});
