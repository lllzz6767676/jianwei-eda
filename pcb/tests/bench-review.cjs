// Real, opt-in comparison. Only synthetic boards and the bundled public sample.
const fs=require('node:fs'),path=require('node:path');
const {Study}=require('../build/check/study');
const {models,api,facts,publicFacts,request,validate,profiles}=require('../build/check/reviewer');
const sample=require('../examples/stm32.json');
const testSet=[
 ['选装时钟电容','optional',[['C1',['RTC_OSCI','GND'],'','excluded'],['Y1',['RTC_OSCI','RTC_OSCO']]],0],
 ['稳压器反馈共网','sense',[['U1',['EN','','3V3','GND','DC_SW','VBAT'],'TPS6282533DMQR'],['L1',['DC_SW','3V3']],['C1',['3V3','GND']]],2],
 ['接口差分串阻','pair',[['J1',['USB_DP','USB_DM'],'USB'],['R1',['USB_DP','CPU_USB_DP']],['U1',['CPU_USB_DP','CPU_USB_DM'],'ESP32']],0],
 ['地焊盘过孔','mask',[['U1',['GND'],'ESP32']],0,true],
 ['射频匹配与预留位','feed',[['U8',['W_RF_CHIP'],'ML307'],['R4',['W_RF_CHIP','W_RF_ANT']],['C2',['W_RF_CHIP','GND'],'','excluded'],['J1',['W_RF_ANT']]],0],
 ['空脚','unknown',[['U6',['','GND'],'STM32']],0],
 ['开关电源电感','loop',[['L5',['REG_SW','VDD']],['U5',['REG_SW','VDD'],'TPS62825']],0],
 ['采样信号','analog',[['R1',['BAT_ADC','GND']],['U5',['BAT_ADC','GND'],'ESP32']],0],
 ['时钟负载','xtal',[['C5',['XTAL_N','GND']],['Y1',['XTAL_N','XTAL_P']]],0],
 ['公开板复位','reset','C5',1],
 ['公开板 USB','pair','USB1',-1],
 ['公开板晶振','xtal','X1',-1],
 ['装配排除与供电','optional',[['C9',['VDD','GND'],'','excluded'],['U1',['VDD'],'STM32']],0],
 ['充电器电池取样','sense',[['U2',['VBUS','PMID','GND','','CHG_SW','VBAT'],'ETA6098D3K'],['L4',['CHG_SW','VBAT']]],5],
 ['另一地焊盘','mask',[['U2',['GND','VDD'],'MCU']],0,true],
];
function input([title,expected,rows,pin,via]){
 const own=typeof rows!=='string';
 const board=own?{...sample,layers:[1,2,15,16],pairs:[],tracks:[],vias:via?[{x:1400,y:0,net:'GND',id:'v'}]:[],
  parts:rows.map(([ref,nets,model='',assembly],j)=>({id:ref,ref,layer:1,x:1400+120*j,y:0,model,value:'',footprint:'',angle:0,assembly,
   pads:nets.map((net,i)=>({id:ref+':'+i,num:String(i+1),x:1400+120*j,y:70*i,w:50,h:50,rect:true,angle:0,net}))}))}:sample;
 const s=new Study(board),p=own?board.parts[0]:board.parts.find(p=>p.ref===rows);
 const q=pin===-1?p.pads.find(a=>s.nets.get(a.net)?.kind==={xtal:'晶振',pair:'差分'}[expected]):own?p.pads[pin]:p.pads.find(a=>a.net==='NRST');
 const e=s.pads.get(q.id),data=facts(s,undefined,s.nets.get(q.net),e);
 if(!data.some(f=>f.tags.includes(expected)))throw Error(title+' fixture');
 return {title,expected,data};
}
const batch=testSet.map(input);
async function run(){
 const mode=process.argv[2],key=process.env.SILICONFLOW_API_KEY;
 if(!['base','tuned','adjust','hold','sample'].includes(mode)||!key)throw Error('Use base/tuned/adjust/hold/sample with SILICONFLOW_API_KEY');
 const cases=mode==='hold'?batch.slice(4,9):mode==='sample'?batch.slice(9):batch.slice(0,4);
 const dir=path.resolve(__dirname,'../build/models',mode);fs.mkdirSync(dir,{recursive:true});
 let work=models.map((m,i)=>i).filter(i=>!process.argv[3]||process.argv[3].split(',').includes(String(i)));
 async function one(){
  while(work.length){
   const i=work.shift();
   for(const [j,c] of cases.entries()){
    const file=path.join(dir,i+'-'+j+'.json');if(fs.existsSync(file)){
     if(JSON.parse(fs.readFileSync(file,'utf8')).model!==models[i][1])throw Error('Different model in existing result');
     continue;
    }
    const req=request(i,c.data,mode!=='base');
    const item={model:req.model,title:c.title,expected:c.expected,facts:publicFacts(c.data),time:new Date().toISOString(),ms:0,pass:false};
    const now=Date.now();
    try{
     const r=await fetch(api,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(req),redirect:'error',signal:AbortSignal.timeout(mode==='base'?65000:profiles[i].timeout)});
     item.status=r.status;
     if([401,402,403,429].includes(r.status)){work=[];return console.log('stopped',r.status,i)}
     if(!r.ok)throw Error('HTTP '+r.status);
     const v=await r.json();item.actualModel=v.model;item.tokens=v.usage?.total_tokens;
     item.finish=v.choices?.[0]?.finish_reason;
     const raw=v.choices?.[0]?.message?.content;
     if(typeof raw==='string'&&!raw.includes(key))item.reply=raw.slice(0,1100);
     const ans=validate(item.reply,c.data);item.actual=ans.key;item.pass=ans.key===c.expected;
    }catch(e){item.error=(e.message||'失败').slice(0,66)}
    item.ms=Date.now()-now;fs.writeFileSync(file,JSON.stringify(item,null,2));
    console.log(i,j,item.status,item.ms,item.pass?'OK':item.error||item.actual);
    if(item.status===400)break;
   }
  }
 }
 await Promise.all([one(),one(),one()]);
}
if(require.main===module)run();
module.exports={batch};
