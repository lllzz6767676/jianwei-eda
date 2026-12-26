import {qwenBase,qwenWorkspace,targetFor} from '../model/native-adapter.cjs';
import {account,directClient,hostBase,platforms,type DirectClient} from './direct-client';
import {forgetAccount,hasAccount,recallAccount,rememberAccount,type Account} from './native-key';

interface Events {
  connect:(client:DirectClient,restore:boolean)=>Promise<boolean>;
  pause:(reason:string)=>void;
  forgetPreferences:()=>Promise<void>;
  reset:()=>void;
  helper:()=>void;
  note:(text:string,state:'pending'|'error'|'waiting'|'ok')=>void;
}

// Installed only in the extension iframe, never in shared or user-loaded HTML.
export function installNativeSetup(form:HTMLFormElement, events:Events) {
  const box=document.createElement('div');
  box.className='native-ai';
  box.innerHTML=`<div class="native-method" role="group" aria-label="连接方式">
    <button type="button" name="apiDirect">API 直连</button>
    <button type="button" name="apiHelper">配置助手</button>
  </div>
  <div class="native-editor">
    <label>模型平台<select name="apiProvider"></select></label>
    <label hidden>接口基础地址<input name="apiBase" type="url" placeholder="https://api.example.com/v1" autocomplete="off" spellcheck="false"></label>
    <label hidden>百炼北京工作空间 ID（可选）<input name="apiWorkspace" type="text" autocomplete="off" maxlength="63" spellcheck="false" placeholder="留空使用北京公共地址"></label>
    <label>API Key<input name="apiSecret" type="password" maxlength="4096" placeholder="粘贴这个平台的密钥" autocomplete="off" spellcheck="false" autocapitalize="off"></label>
    <small class="native-to"></small>
    <label class="native-save"><input name="apiRemember" type="checkbox">在本机加密记住，下次自动连接</label>
    <button name="apiConnect" type="button">连接并读取模型</button>
    <small>在扩展配置勾选「允许外部交互」。连接时仅读取模型列表。完成设置后自动点读，切换选区和模式可能计费。公用电脑请勿勾选记住。</small>
  </div>
  <div class="native-manage"><span></span><button type="button" name="apiChange">更换连接</button>
    <button type="button" name="apiRestore">重新连接</button><button type="button" name="apiForget">清除本机密钥</button></div>
  <small class="native-save-status" role="status"></small>`;
  const offline=form.querySelector('.jw-offline-open');
  if(offline)offline.after(box);else form.prepend(box);
  const input=(name:string)=>box.querySelector<HTMLInputElement>('input[name='+name+']')!;
  const button=(name:string)=>box.querySelector<HTMLButtonElement>('button[name='+name+']')!;
  const direct=button('apiDirect'),helper=button('apiHelper'),start=button('apiConnect');
  const forget=button('apiForget'),restore=button('apiRestore'),change=button('apiChange');
  const provider=box.querySelector('select')!,address=input('apiBase'),workspace=input('apiWorkspace'),secret=input('apiSecret'),remember=input('apiRemember');
  const target=box.querySelector<HTMLElement>('.native-to')!, editor=box.querySelector<HTMLElement>('.native-editor')!;
  const manage=box.querySelector<HTMLElement>('.native-manage')!,name=manage.querySelector('span')!;
  const note=box.querySelector<HTMLElement>('.native-save-status')!;
  for(const [value,text] of platforms)provider.append(new Option(text,value));
  let active:DirectClient|undefined;
  let auto=true, usingHelper=false, serial=0, busy=false, saving=false;
  function destination() {
    const custom=provider.value==='custom';
    address.parentElement!.hidden=!custom;
    address.disabled=!custom||usingHelper||busy||saving;
    const qwen=provider.value==='qwen';
    workspace.parentElement!.hidden=!qwen;
    workspace.disabled=!qwen||usingHelper||busy||saving;
    let base=custom?address.value.trim():hostBase(provider.value);
    if(qwen)try{base=qwenBase(workspace.value);}catch{target.textContent='工作空间 ID 格式不正确，请检查。';return;}
    const local=/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(base);
    secret.placeholder=local?'本机服务没有密钥可留空':'粘贴这个平台的密钥';
    const model=targetFor(provider.value);
    target.textContent=custom?'仅填写你信任的 OpenAI 兼容地址，需支持列出模型。':'连接到 '+base+
      (provider.value==='siliconflow'?'。读取四家可用型号。未开放的型号会跳过。':model?'。只用 '+model.id+'。请使用所选平台自己的密钥。':'');
  }
  function render() {
    const stored=hasAccount();
    direct.setAttribute('aria-pressed',String(!usingHelper));
    helper.setAttribute('aria-pressed',String(usingHelper));
    editor.hidden=!!active||usingHelper;
    manage.hidden=usingHelper||(!stored&&!active);
    name.textContent=active?platforms.get(active.provider)||'已连接':stored?'已有保存的连接':'';
    change.hidden=!active;forget.hidden=!stored;restore.hidden=!stored||!!active;
    start.textContent=busy?'正在连接…':'连接并读取模型';
    for(const el of [start,provider,secret,remember])el.disabled=editor.hidden||busy||saving;
    // Hidden URL fields still participate in native form validation unless
    // explicitly disabled. An unfinished URL must not block the helper.
    address.disabled=editor.hidden||provider.value!=='custom'||busy||saving;
    workspace.disabled=editor.hidden||provider.value!=='qwen'||busy||saving;
    for(const el of [forget,restore,change])el.disabled=busy||saving;
    direct.disabled=helper.disabled=saving;
  }
  function reset() {
    serial++;
    active?.close();
    active=undefined;
    busy=false;
    note.textContent='';
    secret.value='';
    events.reset();
  }
  function mode(useHelper:boolean,automatic=false) {
    reset();
    auto=automatic;
    usingHelper=useHelper;
    render();
    if(useHelper)events.helper();
    else events.note('可直接离线点读。使用 AI 请先连接模型。','waiting');
  }
  async function activate(saved:boolean) {
    if(busy||saving)return;
    const token=++serial;
    auto=false;usingHelper=false;busy=true;
    note.textContent='';
    events.note('正在准备连接…','pending');
    render();
    let candidate:DirectClient|undefined;
    try {
      let input:Account;
      if(saved){
        const value=await recallAccount();
        if(token!==serial)return;
        if(!value)throw Error('本机凭据不可用。');
        input=account(value.provider,value.base,value.key);
        if(input.base!==value.base)throw Error('服务地址已改变。');
        if(value.preferenceId && /^[0-9a-f]{32}$/.test(value.preferenceId))input.preferenceId=value.preferenceId;
        provider.value=input.provider;
        address.value=input.provider==='custom'?input.base:'';
        workspace.value=input.provider==='qwen'?qwenWorkspace(input.base):'';
        destination();
      } else input=account(provider.value,provider.value==='qwen'?qwenBase(workspace.value):address.value,secret.value);
      secret.value='';
      candidate=directClient(input,reason=>{
        if(token===serial)events.pause(reason);
      });
      const ok=await events.connect(candidate,saved);
      if(token!==serial){candidate.close();return;}
      if(!ok){candidate.close();return;}
      active=candidate;
      if(!saved&&remember.checked){
        saving=true;
        render();
        try {
          await rememberAccount(input);
          note.textContent='已在本机记住。可随时清除。';
        } catch {
          note.textContent='已连接，但本机加密保存失败。'+(hasAccount()?'下次仍会尝试原来保存的连接。':'下次需重新输入。');
        } finally {saving=false;}
      } else note.textContent=saved?'已使用本机保存的连接。':hasAccount()?'仅本次使用。上次保存的连接仍在。':'仅本次使用。关闭点读窗口后需重新输入。';
    } catch(e) {
      candidate?.close();
      if(token===serial)events.note(saved?'本机连接无法恢复，请重新填写或清除已保存的密钥。':
        e instanceof Error&&/[\u4e00-\u9fff]/.test(e.message)?e.message:'请检查平台、接口地址和密钥。','error');
    } finally {
      if(token===serial){busy=false;render();}
    }
  }
  direct.onclick=()=>{if(usingHelper)mode(false);};
  helper.onclick=()=>mode(true);
  change.onclick=()=>{mode(false);remember.checked=false;secret.focus();};
  provider.onchange=()=>{auto=false;remember.checked=false;address.value=workspace.value=secret.value='';destination();};
  workspace.oninput=address.oninput=()=>{auto=false;secret.value='';destination();};
  secret.oninput=()=>{auto=false;};
  secret.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();void activate(false);}};
  start.onclick=()=>void activate(false);
  restore.onclick=()=>void activate(true);
  forget.onclick=async()=>{
    if(busy||saving)return;
    mode(false);
    saving=true;render();
    try {
      await forgetAccount();
      await events.forgetPreferences();
      remember.checked=false;
      events.note('已清除保存的密钥并断开直连。','ok');
    }catch{events.note('已断开，但未能确认密钥已清除。请检查本机存储后重试。','error');}
    finally{saving=false;render();}
  };
  destination();
  return {
    open(paired:boolean) {
      if(active){render();return;}
      if(hasAccount()&&!usingHelper){void activate(true);return;}
      mode(paired||usingHelper,true);
    },
    helperAllowed(){return usingHelper||auto;},
    foundHelper(){usingHelper=true;render();},
    offline() {
      secret.value='';
      if(!usingHelper){reset();render();}
    },
  };
}
