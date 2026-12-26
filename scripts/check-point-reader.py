"""Packaged point reader. Simulated bus and responses, network access blocked.
Use after npm run build and npm run package:marketplace.
"""
import json,zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
version=json.loads((root/'extension.json').read_bytes())['version']
archive=root/('build/dist/marketplace/schematic-reader_v'+version+'.eext')
z=zipfile.ZipFile(archive)
refs=['R13','R27','R41','OUT']
parts=[dict(id=ref,ref=ref,model='R',value='10k') for ref in refs[:3]]
nets=[dict(name=name,id=name,endpoints=[dict(componentId=c['id'],pin=str(i)) for c in parts]) for i,name in [(1,'OUT'),(2,'GND')]]
data={}
for ref in refs:
 kind='net' if ref=='OUT' else 'component'
 key=kind+':'+ref
 data[ref]=dict(mode='beginner',selectionKey=key,pinData=dict(key=key,components=parts,nets=nets,revision=1),
   card=dict(kind=kind,title=ref,engineer='工程师本机讲解',beginner='入门本机讲解',evidence=[],endpoints=[]))
project='first'
with sync_playwright() as driver:
 browser=driver.chromium.launch(headless=True,channel='msedge')
 p=browser.new_page(viewport={'width':390,'height':825})
 p.set_default_timeout(8000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)[:130]))
 def route(r):
  prefix='https://jw.test/'
  if not r.request.url.startswith(prefix):return r.abort()
  name=r.request.url[len(prefix):]
  if name not in z.namelist():return r.fulfill(status=404,body='')
  mime={'js':'application/javascript','html':'text/html','css':'text/css'}[name.split('.')[-1]]
  r.fulfill(status=200,body=z.read(name),content_type=mime+'; charset=utf-8')
 p.route('**/*',route)
 p.add_init_script(r"""
 window.calls=[];window.hooks={};window.out=[];window.rev=0;
 window.doc=(project,side='sch')=>hooks['jianwei-workspace:view']({document:JSON.stringify([project,side+'1']),side,busy:false});
 window.pick=(ref,mode='beginner',pin='')=>{
   const v=structuredClone(views[ref]);v.mode=mode;v.pinData.revision=++rev;
   if(pin){v.pinData.pin=pin;v.selectionKey+=pin;}
   window.ref=ref;window.pin=pin;hooks['schematic-reader:view'](v);
 };
 window.eda={
 sys_Storage:{getExtensionUserConfig:()=>undefined,setExtensionUserConfig:async()=>true},
 sys_MessageBus:{subscribe:(k,f)=>{hooks[k]=f;return{cancel(){}}},publish:(k,m)=>{out.push(m);if(k==='schematic-reader:request'&&m.action==='mode')pick(ref,m.mode,pin);}},
 sys_ClientUrl:{request:async(url,method,body,{headers})=>{
   const ctl=window.behavior;calls.push({url,method,body});

   if(method==='GET')return Response.json({data:[{id:'deepseek-ai/DeepSeek-V4.1-Flash'}]});
   if(ctl==='pause')await new Promise(r=>window.resend=r);
   if(ctl==='429')return Response.json({},{status:429});
   if(ctl==='down')throw Error('deliberate transport failure');
   const payload=JSON.parse(body),msg=payload.messages.at(-1).content;
   const first=msg.match(/点读依据 · ([^\n]+)/)[1];
   const phrase=msg.match(/必须原样包含“([^”]+)”(?:和“([^”]+)”)?/);
   const answer=first+'，'+[phrase[1],phrase[2]].filter(Boolean).join('，')+'，当前试验只检查异步选区隔离。';
   return Response.json({model:payload.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify({answer,citations:ctl==='invalid'?['N98']:phrase[2]?['N1','N2']:['N1']})}}]});
 }}};
 """)
 p.goto('https://jw.test/iframe/index.html')
 p.evaluate('arg=>{window.views=arg.views;doc(arg.project)}',dict(views=data,project=project))
 def pick(ref,mode='beginner',pin=''):p.evaluate('a=>pick(...a)',[ref,mode,pin])
 def click(text):p.get_by_role('button',name=text,exact=True).click()
 def posts():return p.evaluate("calls.filter(v=>v.method==='POST').length")
 def status():return p.locator('.jr-answer:visible').last.inner_text() if p.locator('.jr-answer:visible').count() else ''
 def save(tag):
  t=p.locator('body').inner_text()
  assert not p.locator('input[type=password]:visible').count()
  print(tag,posts(),flush=True)
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
 def answer(tag,ref):
  try:p.wait_for_function("""()=>[...document.querySelectorAll('.jr-answer')].some(e=>!e.hidden&&e.getBoundingClientRect().height&&e.querySelector('p'))||!!document.querySelector('.jr-again')""",timeout=26000)
  except Exception:save(tag+'-timedout');raise
  save(tag)
  assert 'DeepSeek' in status() and ref in status() and '正在' not in status(),status()
  assert '详细复核' not in p.locator('body').inner_text()
  if tag in ('pin','pin-expert'):
   assert not p.locator('dialog[open] .fm-tip>p:visible, dialog[open] .jp-main>.jp-why:visible').count()
  else:
   assert not p.locator('.jr-card>.jr-reading>p:visible').count()
  return status()
 a,b,c,net=refs
 pick(a)
 save('local');assert posts()==0
 def connect():
  click('工具');click('AI 设置')
  f=p.locator('input[name=apiSecret]');f.fill('fixture-only-input-1234')
  click('连接并读取模型')
  p.locator('button[type=submit]',has_text='完成设置').wait_for()
  click('完成设置')
 connect()
 answer('online',a)
 p.evaluate("behavior='pause'");pick(b)
 p.wait_for_function('!!window.resend')
 p.evaluate("behavior='ok'");pick(c)
 answer('before-late',c);p.evaluate('resend()');p.wait_for_timeout(850);save('after-late')
 assert c in status() and posts()==3
 pick(b);pick(a);pick(b);pick(c);p.wait_for_timeout(900)
 assert posts()==3
 p.evaluate("behavior='invalid'");pick(net);p.locator('button.jr-again').wait_for();save('rejected')
 assert '本机讲解' in status() and '未通过' in status()
 p.evaluate("behavior='down'");click('重试');p.locator('button.jr-again').wait_for();save('network-down')
 p.evaluate("behavior='ok'");click('重试');answer('retry',net)
 p.evaluate("behavior='pause'");pick(b);p.wait_for_function('calls.filter(c=>c.method==="POST").length===7')
 p.evaluate("doc('another')");pick(a);p.evaluate('resend()');p.wait_for_timeout(920);save('private')
 assert posts()==7 and not status()
 p.evaluate("behavior='429'");connect();p.wait_for_timeout(1500);save('limit')
 assert '429' in status()
 pick(c);p.wait_for_timeout(780);assert posts()==8
 assert not errors,errors
 browser.close()
 print("Packaged point reader passed")
