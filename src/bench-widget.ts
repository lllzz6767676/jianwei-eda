import { benchCsv, benchReport, measureKeys, measureLabels, paymentKeys, paymentLabels, planForBench,
  type TestData, type Payment, type Measurement } from './bench';
import { boardWitness, type BoardPlan } from './board-plan';
import { money,validBatch } from './board-cost';
import type { CircuitIndex } from './circuit';

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls=''){
  const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;
}
function button(text:string,run:()=>void,cls=''){
  const b=el('button',text,cls);b.type='button';b.onclick=run;return b;
}
async function hash(bytes:ArrayBuffer){
  const sum=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(sum),v=>v.toString(16).padStart(2,'0')).join('');
}
const payment=(batch:number):Payment=>({lot:'',count:String(batch),board:'',parts:'',assembly:'',other:''});
const blank=(refs:string):Measurement=>({refs,item:'',unit:'',min:'',max:'',before:'',after:''});

export function benchTab(index:CircuitIndex,board:BoardPlan,label:string,batch:()=>number,
    save:(name:string,content:string)=>void,features:()=>void){
  const panel=el('section','','bt-tab');
  const current=()=>planForBench(board,batch());
  let source='',witness='',generation=0;
  const form=el('div','','bt-form'),intro=el('div','','jw-feature'),summary=el('div','','bt-summary');
  const output=el('p'),actions=el('div','','jw-tools');
  let data:TestData,active:ReturnType<typeof planForBench>;
  const status=el('div','','bom-result'),fields=el('div','','bt-fields');
  status.setAttribute('role','status');
  const download=button('导出验收单',()=>{
    if(witness&&source===JSON.stringify(current()))save('见微-实板验收',benchCsv(label,active,data,witness));
  },'bt-export');
  const reset=button('新建记录',()=>{if(window.confirm('新建记录会清空当前录入。已导出的文件不受影响，确定继续？'))start();});
  function refresh(){
    const r=benchReport(active,data);
    status.className='bom-result'+(r.issues.length?' bom-attention':'');
    const delta=r.delta;
    const amount=delta===undefined?'差额待核':delta===0?'两批合计相同':
      (delta>0?'本批少付 ':'本批多付 ')+money(Math.abs(delta))+' · 每板 '+Math.abs(r.perBoard!).toFixed(4)+' 元';
    status.replaceChildren(el('strong',r.status),el('span',amount));
    if(r.before!==undefined&&r.after!==undefined)status.append(el('p','原板 '+money(r.before)+'　裁剪板 '+money(r.after)));
    form.querySelectorAll<HTMLElement>('.bt-measure output').forEach((out,i)=>out.textContent=r.checks[i]);
    output.textContent=r.issues[0]||'只核对录入值和范围。仍需人工核查原件、测量方法以及费用变化原因。';
    download.disabled=!witness||source!==JSON.stringify(current());
  }
  function input(caption:string,value:string,change:(v:string)=>void,hint=''){
    const wrap=el('label',caption),field=el('input');
    field.value=value;field.maxLength=180;field.placeholder=hint;
    field.oninput=()=>{change(field.value);refresh();};
    wrap.append(field);return wrap;
  }
  function proof(caption:string,change:(hash?:string)=>void){
    const row=el('div','','bt-proof'),picker=el('input'),msg=el('small','未记录');
    let request=0;
    const owner=generation;
    function invalidate(){
      if(!request)return;
      request++;change();msg.title='';msg.textContent='填写内容已变，请重新选取';
    }
    picker.hidden=true;picker.type='file';
    picker.onchange=async()=>{
      const file=picker.files?.[0];if(!file)return;
      const id=++request;
      picker.value='';msg.title='';change();refresh();
      if(!file.size||file.size>40*1024*1024){msg.textContent='请选择 40 MB 内的非空文件';return;}
      msg.textContent='计算文件摘要…';
      try{
        const h=await hash(await file.arrayBuffer());
        if(owner!==generation||id!==request)return;
        msg.textContent='SHA-256　'+h.slice(0,12)+'…';msg.title=h;
        change(h);refresh();
      }catch{if(id===request)msg.textContent='无法读取，请在本机浏览器重试。';}
    };
    row.append(button(caption,()=>picker.click()),picker,msg);return {row,invalidate};
  }
  function tick(caption:string,change:(value:boolean)=>void){
    const box=el('input'),l=el('label');box.type='checkbox';l.append(box,caption);
    box.onchange=()=>{change(box.checked);refresh();};return l;
  }
  function start(){
    active=current();source=JSON.stringify(active);witness='';
    const owner=++generation;
    data={before:payment(active.batch),after:payment(active.batch),conditions:'',sameScope:false,sameTest:false,measures:active.items.map(p=>blank(p.refs))};
    fields.replaceChildren();
    const costs=el('div','','jw-feature');
    costs.append(el('strong','两批实付金额'),el('small','按人民币填写含税净支出。未发生的费用填 0，不能把报价当作实付。'));
    const grid=el('div','','bt-grid');
    for(const [title,row] of [['原板',data.before],['裁剪板',data.after]] as const){
      const col=el('div');col.append(el('h3',title));
      const bill=proof(title+'凭证',h=>row.receipt=h);
      paymentKeys.forEach((k,i)=>col.append(input(paymentLabels[i],row[k],v=>{row[k]=v;bill.invalidate();},i>1?'元':'')));
      col.append(bill.row);grid.append(col);
    }
    costs.append(grid,tick('两批费用范围、税运和余料口径一致',v=>data.sameScope=v));
    const measures=el('div','','jw-feature'),list=el('div');
    const log=proof('选择测试记录',h=>data.log=h);
    function draw(){
      list.replaceChildren();
      data.measures.forEach((m,i)=>{
        const card=el('div','','bt-measure'),top=el('div','','jw-line'),grid=el('div','','bt-grid');
        const goal=active.items.find(p=>p.refs===m.refs)!;
        top.append(el('strong',goal.refs+' · '+goal.check),el('output'));
        if(data.measures.filter(row=>row.refs===m.refs).length>1)top.append(button('移除这一项',()=>{data.measures.splice(i,1);log.invalidate();draw();refresh();}));
        measureKeys.forEach((k,n)=>grid.append(input(measureLabels[n],m[k],v=>{m[k]=v;log.invalidate();},n===0?'例如连续读取成功率':n===1?'例如 %':'')));
        const add=button('为 '+m.refs+' 添加测试项',()=>{
          data.measures.splice(i+1,0,blank(m.refs));log.invalidate();draw();refresh();
        });
        card.append(top,grid,add);list.append(card);
      });
    }
    draw();
    measures.append(el('strong','保留功能实测'),el('small','每项裁剪至少测一项保留功能。按设计要求填写合格范围，原板和裁剪板都须合格。'),
      input('共同测试条件','',v=>{data.conditions=v;log.invalidate();},'供电、固件、负载、样本数和测量方法'),list,
      log.row,
      tick('两次供电、固件、负载和测法一致',v=>data.sameTest=v));
    fields.append(costs,measures);refresh();
    void hash(new TextEncoder().encode(JSON.stringify([boardWitness(index),active])).buffer)
      .then(h=>{if(generation===owner){witness=h;refresh();}})
      .catch(()=>{if(generation===owner)output.textContent='此环境无法计算摘要，请在本机 Edge 或 Chrome 打开点读文件。';});
  }
  function render(){
    const p=current();
    intro.replaceChildren(el('strong','实板验收 · '+(validBatch(p.batch)?'每批 '+p.batch+' 块':'板数待确认')));
    const stale=!!source&&JSON.stringify(p)!==source;
    form.hidden=!p.items.length||!validBatch(p.batch)||stale;
    if(!p.items.length||!validBatch(p.batch)){
      intro.append(el('p','先在功能清单确认拟省位号和生产板数。只用样板演练时，请勿把试填结果当作真实节省。'),button('回到功能清单',features));return;
    }
    if(stale){
      intro.append(el('p','位号或板数已变，原记录已暂停。可回到原方案，或清空后按当前方案重新填写。'),
        button('回到功能清单',features),button('清空并新建',()=>{if(window.confirm('清空上一方案的录入内容？')){source='';render();}}));return;
    }
    intro.append(el('p','拟省 '+p.items.map(x=>x.refs).join('、')+'。重点复测 '+[...new Set(p.items.map(x=>x.check))].join('、')+'。'),
      el('small','请先填数据再选凭证。仅在本机计算摘要，原件自行保管。记录不写入图纸，关闭整板取舍前请导出。'));
    if(!source)start();else refresh();
  }
  actions.append(download,reset);summary.append(status,output,actions);form.append(summary,fields);
  panel.append(intro,form);
  return {panel,render};
}
