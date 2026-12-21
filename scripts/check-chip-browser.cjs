'use strict';
const fs=require('fs'),assert=require('node:assert/strict'),path=require('path');
const {pathToFileURL}=require('url'),{startBrowser,until}=require('./browser-test.cjs');
const version=require('../extension.json').version;
const dest='build/host/qa-'+version.replaceAll('.','');
const source=fs.readFileSync('build/dist/v'+version+'/jianwei-assembly-demo.html','utf8');
function demo(model){
  const components=[{id:'ic',ref:'U1',model},{id:'socket',ref:'X1',model:'connector'}];
  const nets=['DATA0','CLK0','3V3','GND'].map((name,i)=>({name,id:'n'+i,endpoints:[{componentId:'ic',pin:''+(i+1),pinName:'P'+i},{componentId:'socket',pin:''+(i+1)}]}));
  const data={title:'临时接线测试',catalog:[],schematics:[{id:'s',name:'验证',components,nets,pages:[{id:'netlist',name:'demo',startObject:'component:ic'}]}]};
  return source.replace(/(<script type="application\/json" id="project-data">)[\s\S]*?(<\/script>)/,(_,a,b)=>a+JSON.stringify(data)+b);
}
async function main(){
  fs.mkdirSync(dest,{recursive:true});
  const b=await startBrowser();
  try{
    for(const scenario of ['agree','disagree','wrong-pin','known','conflict']){
      const name=dest+'/'+scenario+'.html';
      fs.writeFileSync(name,demo(['known','conflict'].includes(scenario)?'CAP1188':'UNDOCUMENTED'));
      await b.cdp('Emulation.setDeviceMetricsOverride',{width:390,height:866,mobile:false,deviceScaleFactor:1});
      await b.cdp('Page.navigate',{url:pathToFileURL(path.resolve(name)).href});
      await until(()=>b.evaluate(()=>!!document.querySelector('dialog[open] form')),'model picker');
      const before=await b.evaluate(scenario=>{
        const picker=document.querySelector('#object-picker');
        picker.value='component:ic';picker.dispatchEvent(new Event('change',{bubbles:true}));
        const form=document.querySelector('dialog[open] form');
        window.sent=[];
        window.fetch=async(url,init)=>{
          if(new URL(url).pathname==='/models'){
            return Response.json({models:['A','B'].map(id=>({id,label:id,service:'回放',local:true})),defaultModel:'A'});
          }
          const {context,model,cardSummary}=JSON.parse(init.body);
          window.sent.push([model,context.target,!!cardSummary]);
          const data=context.nets.find(n=>n.line.startsWith('DATA0 = ')).id;
          const clock=context.nets.find(n=>n.line.startsWith('CLK0 = ')).id;
          const title=(scenario==='conflict'||(scenario==='disagree'&&model==='B'))?'热电偶测温':'电容触摸检测';
          if(model==='B')await new Promise(resolve=>window.finish=resolve);
          return Response.json({model,answer:title+'，需要进一步核对板上其他连接。',citations:[data,clock],groundStatus:'linked',
            cardSummary:{capability:title,beginner:title+'，这是回放结果，用于核对两个不同来源。',engineer:title+'，U1.1 接 DATA0，U1.2 接 CLK0。请核对实装型号。',
              pins:[{pin:'1',net:data},{pin:scenario==='wrong-pin'&&model==='B'?'9':'2',net:clock}]}});
        };
        form.dispatchEvent(new CustomEvent('jianwei-session',{detail:'fake-test'}));
        return document.querySelector('#selection .reading p').textContent;
      },scenario);
      await until(()=>b.evaluate(()=>!!document.querySelector('select[name="primary"]').value),'model list');
      await b.evaluate(()=>{
        const form=document.querySelector('dialog[open] form'),f=form.elements;
        f.scope.value='selected';f.primary.value='A';f.second.value='B';f.second.dispatchEvent(new Event('change'));
        form.requestSubmit();
      });
      await until(()=>b.evaluate(()=>!!window.finish),'second result held');
      assert.equal(await b.evaluate(()=>document.querySelector('#selection .reading p').textContent),before);
      await b.evaluate(()=>window.finish());
      await until(()=>b.evaluate(()=>document.querySelector('.reader-feedback')?.textContent?.includes('接线核对')||
        /各自至少|判断不同|缺少两份|本机识别/.test(document.querySelector('#selection')?.textContent)),'gate results');
      const out=await b.evaluate(()=>({copy:document.querySelector('#selection .reading p').textContent,feedback:document.querySelector('.reader-feedback')?.textContent,
        columns:document.documentElement.scrollWidth,links:[...document.querySelectorAll('a')].map(a=>a.href),sent:window.sent}));
      assert.deepEqual(out.sent,[['A','U1',true],['B','U1',true]]);
      if(scenario==='agree'||scenario==='known'){
        // A verified explanation also replaces the default for a known chip.
        assert.notEqual(out.copy,before);
        assert.equal(out.copy,'电容触摸检测，这是回放结果，用于核对两个不同来源。');
        assert(!out.copy.includes('本机另有接线记录'));
      }else assert.equal(out.copy,before,scenario+' '+JSON.stringify(out));
      assert(out.columns<=391);
      if(scenario==='known')assert(out.links.includes('https://www.microchip.com/en-us/product/CAP1188'));
      console.log(scenario,out.feedback);
    }
    assert.deepEqual(b.errors,[]);
  } finally{await b.close();}
}
main().catch(e=>{console.error(e.stack.slice(0,620));process.exitCode=1;});
