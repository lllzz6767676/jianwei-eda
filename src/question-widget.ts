import { readingHints } from './reading-check';
import { explainTerms } from './reading-terms';
import type { DirectClient } from './direct-client';
import type {ReviewModels} from './rewire-ai';
import type { installNativeSetup } from './native-setup';
import { makeAnalysisContext, type AnalysisContext } from './analysis';
import { boardPages } from './board-pages';
import type { CircuitIndex } from './circuit';
import type { Card, View } from './reader';
import { groundedCardSummary, type CardSummary } from './card-summary';
import {decideChip,reviewChip} from './cross-review';
import { signalLimit } from './wiring-review';
import { pdfUrl } from './catalog';
import { assemblyReading, assemblyReviewFindings, withAssemblyReview } from './assembly-reading';

const bridge = 'http://127.0.0.1:4186';
let paired = '';
export const pairedCatalog = (path: string, payload: object) => {
  if (!paired) throw new Error('在线资料需要本机服务。请在「分析设置」连接服务，或打开商城原页。');
  return post(path, payload, paired, AbortSignal.timeout(60000));
};
export interface ModelChoice { id: string; label: string; service: string; local: boolean }
export interface Reply { model: string; answer: string; citations: string[]; warnings?: string[]; cardSummary?: CardSummary; groundStatus?: string; deviceReview?:{status:string};
  branchReview?: unknown; shuntReview?: { status?:string }; error?: string; attempts?: {attempt:number; answer?:string; issue?:string}[];
  handbooks?: {ref:string; model:string; pdf:string; pages:number[]}[]; manualFailures?:string[] }

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text: string) {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
}

async function post(path: string, payload: object, pair: string, signal: AbortSignal) {
  const headers = { Authorization: 'Bearer ' + pair, 'Content-Type': 'application/json' };
  const body = JSON.stringify(payload);
  const url = bridge + path;
  const aborted = new Promise<never>((_, reject) => {
    if (signal.aborted) return reject(new Error('等待已结束。'));
    signal.addEventListener('abort', () => reject(new Error('等待已结束。')), { once: true });
  });
  const request = typeof eda !== 'undefined' && eda.sys_ClientUrl ? eda.sys_ClientUrl.request(url, 'POST', body, { headers })
    : fetch(url, { method: 'POST', headers, body, signal, credentials: 'omit', redirect: 'error' });
  const response = await Promise.race([request, aborted]);
  if (response.status === 401) throw Error('连接已过期，请在配置助手中重新连接。');
  const data = await response.json().catch(()=>null);
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : '服务返回 HTTP '+response.status+'，请检查模型服务。');
  if(!data||typeof data!=='object')throw Error('服务返回的内容无法读取。');
  return data;
}

function printable(error: unknown): string {
  if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)) return error.message;
  return '未能连接本机服务。请检查启动窗口；使用 EDA 时请在扩展配置中允许外部交互。';
}

export function questionWidget(root: HTMLElement, archive?: HTMLElement, setup?:typeof installNativeSetup, nativeDesk=false) {
  root.innerHTML = `<details class="questions detailed-review" open><summary>开始使用见微</summary>
    <form><div class="jw-offline-open">
      <div><b>先读这张图</b><small>无需密钥。看供电、点元件、查接线。</small></div>
      <button type="button" name="offline">仅离线点读</button>
    </div><div class="ask-fields">
    <button type="button" name="load">刷新模型</button>
    <div class="model-choices"><label>主模型<select name="primary"></select></label>
    <label>对照模型<select name="second"></select></label></div>
    <label>分析方式<select name="scope"><option value="selected">点到哪个就分析哪个</option><option value="board">先分析整图，再随点选分析</option></select></label>
    <small class="ask-scope"></small>
    <label>想重点了解什么（选填）<textarea name="question" maxlength="480" rows="2" placeholder="按默认问题分析，也可以填写自己的问题"></textarea></label>
    <label class="ask-use-evidence" hidden><input type="checkbox" name="withEvidence"> 附上本机网表复核</label>
    <small class="ask-destination"></small></div>
    <p role="status" class="ask-connection"></p>
    <div class="ask-actions"><span>模型分析可选</span><button type="submit" disabled>开始</button></div></form>
    <div class="review-body"><p role="status" class="ask-status"></p>
    <section class="ask-evidence" hidden><h3>本机网表核对</h3><ul></ul></section>
    <div class="ask-answer"></div><button class="review-settings" type="button">更换模型或分析方式</button>
    <div class="review-sources"></div></div></details>`;
  const form = root.querySelector('form')!;
  const details = root.querySelector<HTMLDetailsElement>('details')!;
  const heading = details.querySelector('summary')!;
  const sources = root.querySelector<HTMLElement>('.review-sources')!;
  const reviewBody = root.querySelector<HTMLElement>('.review-body')!;
  if (archive) reviewBody.append(archive);
  const boardReport = document.createElement('details');
  boardReport.className = 'questions board-review';
  boardReport.hidden = true;
  const boardStatus = node('p', '');
  boardStatus.className = 'board-status';
  boardStatus.setAttribute('role', 'status');
  const boardResult = node('div', '');
  boardResult.className = 'board-result';
  boardResult.setAttribute('aria-label', '整图模型回答');
  boardReport.append(node('summary', '整图分析'), boardStatus, boardResult);
  const slot = document.createComment('见微分析设置');
  root.before(boardReport, slot);
  const dialog = document.createElement('dialog');
  dialog.className = 'reader-start';
  dialog.setAttribute('aria-label','选择模型和分析方式');
  document.body.append(dialog); dialog.append(root); root.hidden = false;
  let displayed = '';
  let reading: {parent: HTMLElement; card:Card} | undefined;
  let answer: {text:string; summary?:CardSummary; audience?:AnalysisContext['audience']} | undefined;
  let needsSummary = false;
  let viewMode:'beginner'|'engineer'|'both'='beginner';
  type Phase='idle'|'waiting'|'thinking'|'done'|'failed'|'partial'|'cache'|'review';
  let phase:Phase='idle', phaseDetail='', currentModel='';
  let boardPhase:Phase='idle', boardNote='';
  let paused='';
  function markBoard(next:Phase,note=''){
    boardPhase=next;boardNote=note;
    boardReport.dataset.state=next;
    boardReport.hidden=next==='idle';
    const title=next==='thinking'?' · 模型思考中':next==='waiting'?' · 等待模型':next==='done'||next==='cache'?' · 已完成':
      next==='partial'?' · 部分失败':next==='failed'?' · 失败':next==='review'?' · 需复核':'';
    boardReport.querySelector('summary')!.textContent='整图分析'+title;
    if(phase==='idle')paintReading();
  }
  function mark(next:Phase,detail='',model=''){
    phase=next;phaseDetail=detail;currentModel=model;paintReading();
  }
  function paintReading() {
    if (!reading) return;
    const {parent,card} = reading;
    const sections = [...parent.querySelectorAll<HTMLElement>('.reading[data-mode]')];
    if(!sections.length)return;
    // A single answer is shared when the model did not supply two grounded
    // explanations. A mode change alone must never cause a second request.
    const available=!paused&&(phase==='done'||phase==='cache')?answer:undefined;
    const ai=available?.summary||available?.audience===viewMode?available:undefined;
    const both=sections.length>1;
    const split=both&&ai?.summary&&ai.summary.beginner!==ai.summary.engineer;
    const one=both&&!!ai&&!split;
    for (const [i,section] of sections.entries()) {
      const mode = section.dataset.mode === 'beginner' ? 'beginner' : 'engineer';
      section.hidden=one&&i!==0;
      section.querySelector<HTMLElement>('h2,h3')!.hidden=one;
      const body=section.querySelector('p')!;
      const summary=ai?.summary;
      const text=ai?(summary&&(split||!both&&ai.audience!==mode)?summary[mode]:ai.text):card[mode];
      body.textContent=section.hidden?'':text;
      section.classList.toggle('ai-reading',!!ai);
      if(mode==='beginner')explainTerms(section,body.textContent);
      section.querySelectorAll('.summary-source,.reader-indicator,.reader-feedback,.reader-answer-action').forEach(el=>el.remove());
    }
    // Retain the interactive circuit exercise without a second open explanation.
    const lesson=parent.querySelector<HTMLElement>('.jw-lesson');
    if(lesson){
      const box=lesson.closest('details.reader-practice');
      if(ai&&!box){
        const fold=node('details','');fold.className='reader-practice';
        lesson.replaceWith(fold);fold.append(node('summary','查看接线与练习'),lesson);
      }else if(!ai&&box)box.replaceWith(lesson);
    }
    const role=parent.querySelector<HTMLElement>('.jw-role');
    if(role)role.hidden=!!ai&&card.kind==='component';
    const last=one?sections[0]:sections[sections.length-1];
    const onBoard=phase==='idle'&&boardPhase!=='idle';
    // A completed overview is not an analysis of the highlighted part.
    const boardOnly=onBoard&&(boardPhase==='done'||boardPhase==='cache');
    const state=paused?'failed':onBoard&&!boardOnly?boardPhase:phase;
    const busy=state==='thinking'||state==='waiting';
    const label=ai?(state==='cache'?'AI 讲解 · 缓存':'AI 讲解'):state==='thinking'?'AI 分析中':state==='waiting'?'等待 AI':state==='failed'?'分析失败':
      state==='review'?'需复核':state==='partial'?'部分失败':state==='cache'?'已读缓存':state==='done'?'分析完成':'本机讲解';
    const badge=node('small',label);badge.className='reader-indicator';badge.dataset.state=state;
    badge.setAttribute('role','status');
    if(currentModel)badge.title=currentModel;
    sections[0].firstElementChild?.after(badge);
    const note=paused||(boardOnly?'整图回答在上方。当前选区还没有单独分析。':
      onBoard?'整图分析 · '+boardNote:busy?'暂显本机讲解，AI 返回后自动替换。':phaseDetail);
    if(note||ai){
      const line=node('small',note);
      line.className='reader-feedback';line.dataset.state=state;
      const failed=state==='failed'||state==='partial';
      line.setAttribute('role',failed?'alert':'status');
      const askTarget=onBoard&&following&&validChoice()&&!busy ? snapshot?.selected?.target : undefined;
      const canRead=!onBoard&&result.querySelector('article')&&!busy&&phase!=='idle'&&phase!=='failed';
      if(askTarget||canRead){
        const link=node('button',askTarget?'单独分析 '+askTarget:ai?'核对引用':'查看模型回答');
        link.type='button';
        link.className='reader-answer-action '+(askTarget?'ask-selected':'reader-show-answer');
        link.onclick=()=>{
          if(!parent.contains(link))return;
          if(askTarget){
            if(phase==='idle'&&validChoice()&&snapshot?.selected?.target===askTarget)queue('selected');
            return;
          }
          details.open=true;
          if(!ai)for(const raw of result.querySelectorAll<HTMLDetailsElement>('.model-original'))raw.open=true;
          result.scrollIntoView({block:'start'});
        };
        badge.after(link);
      }
      if(failed&&(following||paused)){
        const action=node('span','');action.className='reader-actions';
        if(!onBoard&&retrySelection&&validChoice()){
          const retry=node('button',state==='partial'?'只重试失败的模型':'重新分析');
          retry.type='button';retry.className='reader-retry';
          retry.onclick=()=>{
            if(!parent.contains(retry)||!retrySelection||!following||!validChoice())return;
            queue('selected');
          };
          action.append(retry);
        }
        const change=node('button','检查连接或换模型');
        change.type='button';change.className='reader-reconnect';
        change.onclick=()=>settings.click();
        action.append(change);
        line.append(action);
      }
      if(note)last.append(line);
    }
    // Keep the original response on demand, without repeating the active text
    // when opening the evidence panel.
    result.classList.toggle('reading-shown',!!ai);
    for(const copy of result.querySelectorAll<HTMLElement>('.model-copy'))
      copy.hidden=!!ai&&sections.some(s=>!s.hidden&&s.querySelector('p')?.textContent===copy.textContent);
  }
  function mount(parent: HTMLElement, identity: string, card?: Card) {
    reading = card ? {parent,card} : undefined;
    paintReading();
    if (displayed !== identity && !dialog.open) details.open = false;
    displayed = identity;
    parent.append(slot);
    if (!dialog.open) slot.after(root);
    sources.replaceChildren();
    return sources;
  }
  function enter() {
    clearInterval(sessionWatch);
    if (dialog.open) { dialog.close(); slot.after(root); }
    if(nativeDesk){
      root.hidden=true;
      document.dispatchEvent(new Event('jw-model-change'));
      return;
    }
    heading.textContent = '接线与引用';
    heading.removeAttribute('tabindex');
    form.hidden = true;
    details.open = false;
  }
  const field = (name: string) => form.elements.namedItem(name)!;
  const fields = form.querySelector<HTMLElement>('.ask-fields')!;
  const offlineButton = field('offline') as HTMLButtonElement;
  const question = field('question') as HTMLTextAreaElement;
  const load = field('load') as HTMLButtonElement;
  const primary = field('primary') as HTMLSelectElement;
  const second = field('second') as HTMLSelectElement;
  const scope = field('scope') as HTMLSelectElement;
  const includeEvidence = field('withEvidence') as HTMLInputElement;
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const status = root.querySelector<HTMLElement>('.ask-status')!;
  const connection = root.querySelector<HTMLElement>('.ask-connection')!;
  const result = root.querySelector<HTMLElement>('.ask-answer')!;
  const evidence = root.querySelector<HTMLElement>('.ask-evidence')!;
  const evidenceList = evidence.querySelector('ul')!;
  const scopeNote = root.querySelector<HTMLElement>('.ask-scope')!;
  const destination = root.querySelector<HTMLElement>('.ask-destination')!;
  const preferenceKey='jianwei-analysis-entry-v1';
  const native=typeof eda!=='undefined' && !!eda.sys_Storage;
  function preferences(): {primary?:string; second?:string; scope?:string; pair?:string} {
    try {
      const stored = native ? eda.sys_Storage.getExtensionUserConfig(preferenceKey)
        : JSON.parse(localStorage.getItem(preferenceKey) || '{}');
      if (stored && typeof stored === 'object') return stored;
    } catch { /* Offline reading also works without storage. */ }
    return {};
  }
  const preferred = preferences();
  let session = '';
  let direct:DirectClient|undefined;
  let ready:DirectClient|undefined;
  const directPref='jianwei-direct-models-v1';
  let sessionWatch: ReturnType<typeof setInterval> | undefined;
  if(preferred.scope==='board')scope.value='board';
  function savePreference() {
    const choices = {primary:primary.value, second:second.value, scope:scope.value};
    // Reopening the helper must validate the last submitted choice against
    // the refreshed list, even if persistent storage is unavailable.
    if(!direct)Object.assign(preferred,choices);
    try {
      if (direct) {
        if(!direct.preferenceId)return;
        void Promise.resolve(eda.sys_Storage.setExtensionUserConfig(directPref,
          { ...choices, provider:direct.provider, preferenceId:direct.preferenceId })).catch(()=>{});
      }
      else if (native) void Promise.resolve(eda.sys_Storage.setExtensionUserConfig(preferenceKey, {...preferences(), ...choices})).catch(()=>{});
      else localStorage.setItem(preferenceKey, JSON.stringify(choices));
    } catch { /* Current selections remain usable. */ }
  }
  let snapshot: View['analysis'];
  const keys = { selected: '', board: '' };
  let following = false;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  type Scope = 'selected' | 'board';
  type LocatedReply = {reply:Reply; ctx:AnalysisContext};
  const output = {
    selected: { status, result, generation: 0 },
    board: { status: boardStatus, result: boardResult, generation: 0 },
  };
  const cache = new Map<string, LocatedReply[]>();
  // Keep successes only within this exact selection, question and pair of models.
  // The user must explicitly request a retry. Partial results never enter the cache.
  let retrySelection:{key:string; successes:Map<number,LocatedReply>}|undefined;
  const queued = new Set<Scope>();
  let models: ModelChoice[] = [];
  let running = false;
  let listing: AbortController | undefined;
  const context = (target: Scope) => target === 'board' ? snapshot?.board : snapshot?.selected;
  const entryScope = () => !nativeDesk&&scope.value === 'board' ? 'board' : 'selected';
  const picked = () => [primary.value, second.value].filter((v, i, a) => v && a.indexOf(v) === i);
  let wantedPrimary = preferred.primary || '', wantedSecond = preferred.second || '';
  function resetModels(){
    primary.replaceChildren(new Option('请先读取模型',''));
    second.replaceChildren(new Option('只问主模型',''));
    primary.disabled=second.disabled=true;
  }
  function connectionNote(text:string,state:'waiting'|'pending'|'ok'|'error'){
    connection.textContent=text;
    connection.dataset.state=state;
    connection.setAttribute('role',state==='error'?'alert':'status');
  }
  function validChoice(){
    return !listing&&(direct ? direct===ready : !!paired&&paired===session)&&models.some(m=>m.id===primary.value)&&
      (!second.value||primary.value!==second.value&&models.some(m=>m.id===second.value));
  }
  resetModels();

  function refresh() {
    const ctx = context(entryScope());
    const available = Boolean(ctx && assemblyReviewFindings(ctx).length);
    includeEvidence.parentElement!.hidden = !available;
    includeEvidence.disabled = !available;
    const where = models.filter(m => picked().includes(m.id) && !m.local).map(m => m.service);
    scopeNote.textContent = ctx ? ctx.target + ' · 下方问题将附上 ' + ctx.components.length + ' 个元件、' + ctx.nets.length + ' 条网络的接线资料。' +
      (ctx.truncated ? '部分端点或网络已节选。' : '') : '';
    if (scope.value==='board' && ctx && snapshot?.pages?.length) scopeNote.textContent=
      '全图 '+ctx.componentCount+' 个元件、'+ctx.netCount+' 条网络。每个模型分 '+snapshot.pages.length+' 次分析，按段列出回答与引脚。';
    destination.textContent = where.length ? '点击后，问题和所选接线将发送至 ' + [...new Set(where)].join('、') + '。' :
      models.length ? '已选模型在本机读取这些接线。报价单和图纸文件不随请求发送。' : '';
    if(models.length)scopeNote.textContent+=' 讲解深度跟随当前视图。只切换视图不会再次调用模型。';
    if (models.some(m=>m.local && picked().includes(m.id))) {
      destination.textContent += ' 小模型可能算错或看错脚号。先看图旁的本机讲解，再用图上的连线核对回答。';
    }
    if (direct && where.length) destination.textContent += picked().length > 1
      ? ' 两款模型分别计费，整图分段会增加调用次数。' : ' 云端可能计费。';
    if (scope.value==='board' && models.some(m=>picked().includes(m.id)&&!m.local))
      destination.textContent += ' 整图分析可能需要额外推理，等待时间和费用可能增加。';
    submit.disabled = !validChoice() || (entryScope() === 'board' && !ctx);
    if(nativeDesk){
      includeEvidence.parentElement!.hidden=true;
      scopeNote.textContent='完成设置后，主模型随本项目的选区和阅读模式自动点读。会发送局部位号、型号、参数、脚号与网名。整图导读在本机运行，删减评估另行发送。';
      destination.textContent=where.length?'模型服务为 '+[...new Set(where)].join('、')+'，可能计费。':'';
    }
  }
  function showFindings(ctx?: AnalysisContext,question='') {
    const findings = ctx ? [...readingHints(ctx,question),...assemblyReviewFindings(ctx)] : [];
    evidenceList.replaceChildren(...findings.map(finding => node('li', finding)));
    evidence.hidden = !findings.length;
  }
  function clearOutput(target: Scope) {
    const area = output[target];
    area.generation++;
    queued.delete(target);
    area.result.replaceChildren();
    area.status.textContent = '';
    if(target==='board'){
      boardReport.open=false;
      markBoard('idle');
    }
    if (target === 'selected') {
      clearTimeout(debounce);
      retrySelection=undefined;
      answer = undefined;
      mark('idle');
      showFindings(snapshot?.selected);
    }
  }

  function clearAnswers() {
    clearOutput('selected');
    clearOutput('board');
    refresh();
  }
  function clearModels() {
    paused='';
    ready = undefined;
    paired = '';
    following = false;
    cache.clear();
    listing?.abort();
    listing = undefined;
    models = [];
    resetModels();
    load.disabled = false;
    clearAnswers();
  }
  scope.addEventListener('change', () => {
    following = false;
    clearAnswers();
  });
  primary.addEventListener('change', () => {
    following = false;
    wantedPrimary = primary.value;
    second.disabled=models.length<2||!primary.value;
    for (const option of second.options) option.disabled = option.value === primary.value;
    if (second.value === primary.value) {second.value = ''; wantedSecond = '';}
    clearAnswers();
  });
  for (const input of [second, includeEvidence, question]) input.addEventListener(input === question ? 'input' : 'change', () => {
    if (input === second) wantedSecond = second.value;
    following = false; clearAnswers();
  });
  const settings = root.querySelector<HTMLButtonElement>('.review-settings')!;
  function sessionKey(value: unknown) {
    return typeof value === 'string' ? value.trim() : '';
  }
  function connect(token: string) {
    direct?.close();direct=undefined;
    session = token;
    wantedPrimary=preferred.primary||'';wantedSecond=preferred.second||'';
    fields.hidden = submit.hidden = !session;
    if (session) {
      void readModels();
      return;
    }
    clearModels();
    connectionNote(native
      ? '等待配置助手。请在扩展配置中勾选「允许外部交互」，并在电脑上启动助手。也可选择 API 直连。'
      : '可直接离线点读。使用 AI 时，请从配置助手打开浏览器点读，点「打开图纸」选择此文件。', 'waiting');
  }
  const access = native && setup ? setup(form, {
    note:connectionNote,
    pause(reason){
      if(!direct || ready!==direct)return;
      paused=reason;
      following=false;
      if(nativeDesk)document.dispatchEvent(new CustomEvent('jw-model-change',{detail:reason}));
      clearTimeout(debounce);
      queued.clear();
      ready=undefined;
      status.textContent=reason;
      connectionNote(reason,'error');
      refresh();
      paintReading();
    },
    async forgetPreferences(){
      // A deleted profile ID can never match a newly saved credential.
      try { await eda.sys_Storage.setExtensionUserConfig(directPref,{}); } catch { /* optional preferences */ }
    },
    helper:()=>connect(sessionKey(preferences().pair)),
    reset:()=>connect(''),
    async connect(client,restore){
      direct=client;session='';
      let saved;
      try{saved=eda.sys_Storage.getExtensionUserConfig(directPref);}catch{ /* session only */ }
      const use=restore && !!client.preferenceId && saved?.preferenceId===client.preferenceId && saved.provider===client.provider;
      wantedPrimary=use?saved.primary||'':'';
      wantedSecond=use?saved.second||'':'';
      scope.value=use&&saved.scope==='board'?'board':'selected';
      fields.hidden=submit.hidden=true;
      const ok=await readModels();
      if(client!==direct)return false;
      if(!ok)direct=undefined;
      fields.hidden=submit.hidden=!ok;
      refresh();
      return ok;
    },
  }) : undefined;
  function syncEditor() {
    if(direct || (access&&!access.helperAllowed()))return false;
    const token = sessionKey(preferences().pair);
    if (token === session) return false;
    if(token)access?.foundHelper();
    connect(token);
    return true;
  }
  // Only the running local viewer supplies a browser session. Exported files
  // contain neither a credential nor a way to obtain one from the bridge.
  if (!native) form.addEventListener('jianwei-session', event => {
    if (dialog.open) connect(sessionKey((event as CustomEvent).detail));
  });
  function openSettings() {
    if (following) {
      following=false;clearAnswers();
      if(nativeDesk)document.dispatchEvent(new Event('jw-model-change'));
    }
    dialog.append(root);
    heading.textContent = nativeDesk?'AI 点读设置':'开始使用见微';
    if(nativeDesk)root.hidden=false;
    heading.tabIndex = -1;
    form.hidden = false;
    details.open = true;
    dialog.showModal();
    if(access)access.open(!!sessionKey(preferences().pair));
    else connect(native ? sessionKey(preferences().pair) : session);
    if (native) sessionWatch = setInterval(syncEditor, 2000);
    offlineButton.focus({preventScroll:true});
  }
  settings.addEventListener('click', openSettings);
  heading.addEventListener('click', event => { if (dialog.open) event.preventDefault(); });
  const offline = () => {
    access?.offline();
    if(listing)clearModels();
    following=false;clearAnswers();enter();
  };
  if(nativeDesk)document.addEventListener('jw-end-connection',()=>{if(following||dialog.open)offline();});
  offlineButton.addEventListener('click', offline);
  dialog.addEventListener('cancel', event => { event.preventDefault(); offline(); });

  async function readModels() {
    if (!session&&!direct) return false;
    clearModels();
    const pending = listing = new AbortController();
    const timer = setTimeout(() => pending.abort(), 18000);
    load.disabled = true;
    primary.disabled = second.disabled = true;
    submit.disabled = true;
    connectionNote('正在连接服务并读取模型…','pending');
    try {
      const data = direct ? await direct.list(pending.signal) : await post('/models', {}, session, pending.signal);
      if (pending !== listing) return false;
      if(!Array.isArray(data.models))throw Error('服务没有返回模型列表。');
      const ids=new Set<string>();
      const choice=(m:ModelChoice)=>m&&typeof m.id==='string'&&m.id.trim()===m.id&&m.id.length>0&&m.id.length<=480&&
        !/[\s\0]/.test(m.id)&&typeof m.label==='string'&&!!m.label.trim()&&typeof m.service==='string'&&
        !!m.service.trim()&&typeof m.local==='boolean'&&!ids.has(m.id)&&ids.add(m.id);
      models=data.models.filter(choice);
      if(!models.length)throw Error('没有可选的对话模型，请检查服务、密钥权限或本机安装情况。');
      primary.replaceChildren();
      second.replaceChildren(new Option('只问主模型', ''));
      for (const m of models) {
        const label = m.label + ' · ' + m.service;
        primary.append(new Option(label, m.id));
        second.append(new Option(label, m.id));
      }
      if(wantedPrimary && !models.some(m=>m.id===wantedPrimary)){
        const placeholder=new Option('上次的模型不可用，请重新选择','');
        placeholder.disabled=true;
        primary.prepend(placeholder);
        primary.value='';
      } else primary.value=wantedPrimary || (models.some(m=>m.id===data.defaultModel)?data.defaultModel:models[0].id);
      if (models.some(m=>m.id===wantedSecond) && wantedSecond!==primary.value) second.value=wantedSecond;
      if(direct)ready=direct;
      else paired=session;
      primary.disabled = false;
      second.disabled = models.length < 2 || !primary.value;
      for (const option of second.options) option.disabled = option.value === primary.value;
      const missing = [wantedPrimary, wantedSecond].filter(id=>id && !models.some(m=>m.id===id));
      connectionNote('已连接，已读取 '+models.length+' 个模型。'+
        (missing.length?'上次选择不在当前列表中，请确认新选择。':'')+
        (data.skipped?'部分对照模型未验证，已隐藏。':''),'ok');
      return true;
    } catch(error) {
      if(pending===listing){
        paired='';models=[];resetModels();
        connectionNote(pending.signal.aborted?'读取失败，连接超时。请检查服务和网络后重试。':'读取失败。'+printable(error),'error');
      }
      return false;
    }
    finally { clearTimeout(timer); if (pending === listing) { listing = undefined; load.disabled = false; refresh(); } }
  }
  load.addEventListener('click', () => {
    if (!native || !syncEditor()) void readModels();
  });

  function showReply(reply: Reply, ctx: AnalysisContext, parent: HTMLElement) {
    const isBoard=ctx.scope==='board';
    if(isBoard&&(reply.error||!reply.answer.trim())){
      parent.append(node('p',ctx.target+' · '+reply.model+' · '+(reply.error||'没有收到可读的模型正文。')));
      return;
    }
    const article = document.createElement('article');
    if (!isBoard) article.append(node('strong', reply.model));
    if(ctx.audience)article.append(node('small',ctx.audience==='engineer'?'工程师讲解':ctx.audience==='both'?'双版讲解':'入门讲解'));
    const review = assemblyReading(ctx, reply);
    if (review.conclusion && review.status) {
      const labels = {verified:'模型的结构化引脚和支路判断已通过当前接线核对', reviewed:'本机核对的焊盘与芯片引脚',
        'shared-output':'本机接线核对 · 多个输出接到同一个接口脚',
        'i2c-bus':'本机接线核对 · I²C 时钟和数据',
        'local-review':'本机接线结论 · 模型未通过支路核对', 'needs-confirmation':'装配待确认 · 现有接线证据不足',
        'package-review':'本机按同一封装的实际引脚复核'};
      article.append(node('h4', labels[review.status]), node('p', review.conclusion));
    }
    const warnings = review.warnings;
    if (reply.deviceReview?.status === 'reviewed' && !warnings.length)
      article.append(node('small','已核对所选型号的传输方向、OE 有效电平和本次可追到的接口脚。'));
    if (warnings.length) {
      const warning = node('p', '接线复核 · ' + warnings.join(' '));
      warning.className = 'ask-warning';
      article.append(warning);
    }
    const failedAttempt = reply.attempts?.some(entry => entry.issue);
    if (!review.status && !warnings.length) {
      const copy=node('p',reply.answer);
      copy.className='model-copy';article.append(copy);
    }
    const visibleExplanation=review.status||warnings.length ? [review.conclusion,...warnings].join(' ') : reply.answer;
    explainTerms(article,visibleExplanation);
    if (review.status || warnings.length || failedAttempt) {
      const raw = document.createElement('details');
      raw.className='model-original';
      raw.append(node('summary', '查看模型原文与重试记录'));
      for (const entry of reply.attempts ?? []) {
        if (entry.issue) raw.append(node('small', '第 ' + entry.attempt + ' 次 · ' + entry.issue));
        if (entry.answer && entry.answer !== reply.answer) raw.append(node('p', entry.answer));
      }
      if (review.status || warnings.length) raw.append(node('p', reply.answer || reply.error || '没有收到可读的模型正文。'));
      article.append(raw);
    }
    for (const doc of reply.handbooks??[]) {
      if (!pdfUrl(doc.pdf)) continue;
      const line=node('p',doc.ref+' · '+doc.model+' ');
      if (!doc.pages.length) line.append('没有提取到匹配的参数行。');
      for (const page of doc.pages) if (Number.isSafeInteger(page) && page>=1) {
        const a=node('a','手册第 '+page+' 页');a.href=doc.pdf+'#page='+page;a.target='_blank';a.rel='noopener noreferrer';
        line.append(a,' ');
      }
      article.append(line);
    }
    if (reply.manualFailures?.length) article.append(node('small','未取得手册 · '+reply.manualFailures.join('、')));
    const ids = new Set(reply.citations);
    const linked = ctx.nets.filter(n => ids.has(n.id));
    if (linked.length) {
      const details = document.createElement('details');
      details.append(node('summary', '核对引用的接线（' + linked.length + '）'));
      const list = document.createElement('ul');
      for (const net of linked) list.append(node('li', net.id + '　' + net.line));
      details.append(list);
      article.append(details);
    }
    if (!linked.length || linked.length !== ids.size) article.append(node('small', '部分判断缺少可定位的网络引用，请对照原图。'));
    if (isBoard) {
      const section = document.createElement('details');
      section.className = 'board-answer';
      // Show the first usable result as soon as it arrives. A later segment
      // must not undo a collapse made by the reader. Cache hits use this path too.
      section.open = !parent.querySelector('.board-answer')&&!warnings.length;
      section.append(node('summary', ctx.target + ' · ' + reply.model+(warnings.length?' · 需复核':'')), article);
      parent.insertBefore(section,parent.querySelector(':scope > p'));
    } else parent.append(article);
  }

  async function analyze(target: Scope) {
    const original = context(target);
    const ctx = original && includeEvidence.checked ? withAssemblyReview(original) : original;
    if (!ctx || !following) return;
    if(!validChoice()){
      output[target].status.textContent='未连接，请重新读取模型。';
      if(target==='selected')mark('failed','未连接，请重新读取模型。');
      else markBoard('failed','未连接，请重新读取模型。');
      return;
    }
    const isBoard = target === 'board';
    const choices = picked();
    const compareChip = !isBoard && choices.length===2 && ctx.scope==='component' &&
      /^(?:IC|U)\$?\d/i.test(ctx.target) && !ctx.packageSummary && !ctx.branchEvidence && !ctx.shunt;
    const followPart = entryScope()==='board' && !isBoard && ctx.scope==='component' &&
      !ctx.branchEvidence && !ctx.shunt && !ctx.packageSummary && !signalLimit(ctx) && !reading?.card.assembly?.designIssue;
    const getSummary = !isBoard && (needsSummary || compareChip || followPart) && ctx.scope === 'component';
    if(!isBoard)answer=undefined;
    const customQuestion=target===entryScope()?question.value.trim():'';
    const audience=/高中|小白|入门/.test(customQuestion)?'beginner':/工程师/.test(customQuestion)?'engineer':viewMode;
    const asked = customQuestion || (audience==='engineer'?(isBoard
      ? '帮我接手这张图。按用途、核心芯片、供电路径、主要接口、控制条件和一个待查项组织答案。列出可以快速定位的位号和网名。'
      : '我在核对这张图。简述当前器件或网络的作用，给出关键引脚、供电或信号的上下游和一个可以在图上核实的检查点。')
      : isBoard
      ? '只解释当前网表片段能证实的供电、信号路径及器件作用。用位号和网络给出依据。涉及范围以外的功能、装配影响和数值请说明还需核对的条件。'
      : '用高中物理能懂的话讲这颗器件或这根线在这里做什么。举一个输入或电压变化的例子，沿实际接线解释结果。最后列出能在图上找到的引脚和网名。看不出来的部分请说明原因。');
    const area = output[target];
    const { status, result } = area;
    const sent = area.generation;
    const pairingCode = paired, client=direct;
    const segments = isBoard && snapshot?.pages?.length ? snapshot.pages : [ctx];
    const manuals = (isBoard ? snapshot?.boardManuals : snapshot?.selectedManuals) ?? [];
    const attached = new Set<string>();
    // Changing the display alone never bills a new request. Each new request
    // records the selected audience in its cache key and response heading.
    const parts = segments.map(original => {
      const segment:AnalysisContext={...original,audience};
      const refs = new Set(segment.components.map(line => line.split(/[\s\[]/, 1)[0]));
      const materials = manuals.filter(part => !isBoard || !!part.ref && refs.has(part.ref) &&
        (!part.code || !attached.has(part.code))).slice(0, 6);
      for (const part of materials) if (part.code) attached.add(part.code);
      return { segment, materials };
    });
    const cacheKey = JSON.stringify([target, choices, asked, parts, getSummary]);
    result.replaceChildren();
    if (!isBoard) showFindings(ctx,asked);
    if(isBoard&&snapshot?.panelPaths?.length){
      const local=node('article','');
      local.className='board-paths';
      local.append(node('strong','沿本图接线核对'));
      for(const path of snapshot.panelPaths){
        if(audience!=='engineer')local.append(node('p',path.beginner));
        if(audience!=='beginner')local.append(node('p',path.engineer));
      }
      if(audience!=='engineer')explainTerms(local,local.textContent||'');
      local.append(node('small','以上由本机按引脚生成。下方保留各模型的独立回答。'));
      result.append(local);
    }
    const prior = cache.get(cacheKey);
    function complete(items:LocatedReply[],expected:number,cached=false,failure=''){
      const readable=items.filter(x=>!!x.reply.answer.trim()&&!x.reply.error);
      const errors=items.find(x=>x.reply.error)?.reply.error;
      const reason=failure||errors||'模型没有返回可读内容。';
      if(!readable.length) {
        const tip='模型调用失败。'+reason+(isBoard?'':' 图旁的本机讲解仍可使用。');
        status.textContent=tip;
        if(isBoard)markBoard('failed',tip);
        else mark('failed',tip);
        return;
      }
      if(isBoard){
        if(readable.length!==expected){
          status.textContent='已收到 '+readable.length+'/'+expected+' 份结果。'+reason;
          markBoard('partial',status.textContent);
        }else if(readable.some(x=>x.reply.groundStatus==='unverified'||x.reply.warnings?.length)){
          status.textContent='有回答需要复核。请对照下方提示与图中的引脚。';
          markBoard('review',status.textContent);
        }else{
          const paths=result.querySelector('.board-paths');
          if(paths){
            const more=node('details','');
            paths.replaceWith(more);more.append(node('summary','查看本机接线依据'),paths);
          }
          markBoard(cached?'cache':'done');
        }
        return;
      }
      const from=readable.map(x=>x.reply.model).join('、');
      if(readable.length!==expected){mark('partial','仅收到部分结果。'+reason,from);return;}
      const boundary=signalLimit(readable[0].ctx);
      if(boundary){
        mark('review',boundary+' 请核对引用。',from);
        return;
      }
      const flagged=readable.filter(({reply,ctx})=>{
        const review=assemblyReading(ctx,reply);
        return reply.groundStatus!=='linked'||!reply.citations.length||
          reply.citations.some(id=>!ctx.nets.some(n=>n.id===id))||review.warnings.length||
          review.status==='local-review'||review.status==='needs-confirmation';
      });
      if(flagged.length){
        const issue=assemblyReading(flagged[0].ctx,flagged[0].reply).warnings[0];
        mark('review',issue?'保留本机讲解。'+issue:'这次回答的依据还不够，请先看本机讲解。',from);
        return;
      }
      const {reply,ctx:context}=readable[0];
      let summary=groundedCardSummary(reply.cardSummary,context,reply.citations);
      if(compareChip){
        const votes=items.map(({reply,ctx})=>({model:reply.model,summary:
          reply.groundStatus==='linked' ? groundedCardSummary(reply.cardSummary,ctx,reply.citations) : undefined}));
        const review=reading ? reviewChip(reading.card,votes,needsSummary) : undefined;
        const decision=review?.decision??decideChip(votes);
        status.textContent=decision.message;
        if(decision.status!=='agree'||reading?.card.assembly?.designIssue){
          mark('review',decision.message,from);
          return;
        }
        summary=votes.find(v=>decision.members.includes(v.model))?.summary;
      }
      answer={text:reply.answer.trim(),summary,audience:context.audience};
      mark(cached?'cache':'done','',from);
    }
    if (prior) {
      prior.forEach(r => showReply(r.reply, r.ctx, result));
      status.textContent = '已显示本次会话中相同接线的分析。';
      complete(prior,prior.length,true);
      return;
    }
    const jobs = parts.flatMap(part => choices.map(id => ({ ...part, id })));
    const replies: LocatedReply[] = [];
    const previous=!isBoard&&retrySelection?.key===cacheKey?retrySelection.successes:undefined;
    const successes=new Map<number,LocatedReply>();
    if(!isBoard)retrySelection=undefined;
    let failure='';
    for (const [i, {segment,id,materials}] of jobs.entries()) {
      if (sent !== area.generation) return;
      const existing=previous?.get(i);
      if(existing){
        replies.push(existing);successes.set(i,existing);
        showReply(existing.reply,segment,result);
        continue;
      }
      status.textContent = '正在分析 ' + segment.target + ' · ' + (i + 1) + '/' + jobs.length;
      if(isBoard)markBoard('thinking','先显示本机讲解。'+(i+1)+'/'+jobs.length+' · '+id);
      else mark('thinking',(jobs.length>1?(i+1)+'/'+jobs.length+' · ':'')+id,id);
      try {
        const data = client ? await client.analyze(id,segment,asked,getSummary && (compareChip || id === choices[0]))
          : await post('/analyze', { model: id, context: segment, question: asked, materials,
          ...(getSummary && (compareChip || id === choices[0]) ? {cardSummary:true} : {}) }, pairingCode, AbortSignal.timeout(605000));
        if (sent !== area.generation) return;
        if (typeof data.answer !== 'string' || !Array.isArray(data.citations)) throw new Error('模型回答格式有误。');
        showReply(data, segment, result);
        const located={reply:data,ctx:segment};
        replies.push(located);
        if(data.answer.trim()&&!data.error)successes.set(i,located);
        else failure=id+' · '+(data.error||'模型没有返回可读内容。');
      } catch (error) {
        if (sent !== area.generation) return;
        failure=id+' · '+printable(error);
        result.append(node('p',segment.target+' · '+failure));
      }
      // Stop queued selections and board segments after a credential, quota
      // or rate limit failure. The user must refresh or change the connection.
      if (client && paused) {
        failure=paused;
        break;
      }
    }
    if(!isBoard&&successes.size!==jobs.length)retrySelection={key:cacheKey,successes};
    const withText = replies.filter(r => r.reply.answer.trim().length > 0);
    if (replies.length === jobs.length && replies.every(r => r.reply.answer.trim() && !r.reply.error)) {
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(cacheKey, replies);
    }
    if (segments.length === 1 && replies.length === 2) {
      const common = ctx.nets.filter(n => replies.every(r => r.reply.citations.includes(n.id)));
      const flagged = replies.filter(r => assemblyReading(r.ctx,r.reply).warnings.length).length;
      if (withText.length < replies.length) {
        status.textContent = '两款模型中，' + withText.length + ' 款返回了可读原文。缺少原文的模型未计入对照。';
      } else if (replies.some(r=>r.reply.deviceReview)) {
        const passed = replies.filter(r=>r.reply.deviceReview?.status === 'reviewed' && !assemblyReading(r.ctx,r.reply).warnings.length).length;
        status.textContent = '两款模型中，' + passed + ' 款通过本次器件手册和接线核对。';
      } else if (ctx.packageSummary) {
        status.textContent = '两份模型原文均已收起。装配取舍按同一颗封装的实际引脚核对。' +
          (common.length ? '两款模型共同引用 ' + common.map(n => n.id).join('、') + '。' : '');
      } else if (ctx.branchEvidence) {
        const passed = replies.filter(r => assemblyReading(ctx, r.reply).status === 'verified').length;
        status.textContent = '两款模型中，' + passed + ' 款的支路判断通过当前接线核对。' +
          (common.length ? '共同引用 ' + common.map(n => n.id).join('、') + '。' : '');
      } else if (flagged) {
        status.textContent = '两份回答中有 ' + flagged + ' 份未通过复核。已收起有疑问的原文，请按实际接线核对。';
      } else status.textContent = common.length ? '两份回答共同引用 ' + common.map(n => n.id).join('、') + '。可展开接线核对各自的结论。' :
        '两份回答引用了不同的网络，可展开接线逐项核对。';
    } else status.textContent = '已收到 ' + withText.length + '/' + jobs.length + ' 份模型回答 · ' + ctx.target;
    complete(replies,jobs.length,false,failure);
    refresh();
  }

  // The bridge serves one inference at a time. Let the outstanding request finish
  // and send the latest selected object once it is ready.
  async function runQueued() {
    if (running || !following) return;
    const target = queued.has('board') ? 'board' : queued.has('selected') ? 'selected' : undefined;
    if (!target) return;
    queued.delete(target);
    running = true;
    const stamp=output[target].generation;
    try { await analyze(target); }
    catch (error) {
      if(output[target].generation===stamp){
        output[target].status.textContent=printable(error);
        if(target==='selected')mark('failed',printable(error));
        else markBoard('failed',printable(error));
      }
    }
    finally { running = false; void runQueued(); }
  }

  function queue(target: Scope) {
    if (!following || !context(target)) return;
    queued.add(target);
    if(target==='selected'){
      boardReport.open=false;
      mark('waiting',boardPhase==='thinking'?'整图请求结束后分析当前选区。':'');
    }else{
      markBoard('waiting',direct?'正在连接模型。':'等待本机服务。');
      boardReport.open=true;
      boardResult.scrollTop=0;
      boardReport.scrollIntoView({block:'nearest'});
    }
    output[target].status.textContent = '等待分析 ' + context(target)!.target + '…';
    void runQueued();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || !dialog.open) return;
    if (native && syncEditor()) return;
    if (!validChoice()) {connectionNote('尚未读取模型，请先连接。','error');refresh();return;}
    if (!dialog.open || submit.disabled) return;
    savePreference(); clearAnswers(); following = true; enter(); refresh();
    if(nativeDesk)return;
    if (entryScope() === 'board') {
      status.textContent = '点选元件或连线后，在这里查看对应的模型解释。';
      queue('board');
    } else if (context('selected')) queue('selected');
    else status.textContent = '逐项分析已开启。点选原理图上的元件或线路即可。';
  });
  // A native frame can start on either canvas. Keep the local reader usable
  // without contacting a saved provider or opening a modal over the PCB.
  if(nativeDesk){
    dialog.classList.add('jw-ai-settings');
    dialog.setAttribute('aria-label','AI 点读设置');
    details.classList.remove('detailed-review');
    heading.textContent='AI 点读设置';
    reviewBody.remove();
    boardReport.remove();
    scope.value='selected';
    scope.parentElement!.hidden=question.parentElement!.hidden=true;
    question.disabled=scope.disabled=true;
    form.querySelector('.jw-offline-open div')!.textContent='断开后仅显示本机讲解。';
    offlineButton.textContent='断开并关闭';
    submit.textContent='完成设置';
    enter();
  }else if(native&&setup)enter();
  else openSettings();
  function suspend(){
    if(nativeDesk&&!dialog.open){clearAnswers();return;}
    if(dialog.open)offline();
    else {following=false;clearAnswers();}
  }
  function update(next?: View['analysis'], requestSummary = false, mode:typeof viewMode='beginner') {
    viewMode=mode;
    snapshot = next;
    needsSummary = requestSummary;
    if(nativeDesk){
      const id=JSON.stringify([next?.selected,next?.selectedManuals]);
      if(keys.selected!==id){keys.selected=id;clearOutput('selected');}
      refresh();return;
    }
    const boardKey = next ? JSON.stringify([next.board, next.pages, next.boardManuals,next.panelPaths]) : '';
    const selectionKey = next?.selected ? JSON.stringify([next.selected, next.selectedManuals, needsSummary]) : '';
    const boardChanged=keys.board !== boardKey;
    const selectionChanged=keys.selected !== selectionKey;
    if (boardChanged) {
      keys.board = boardKey;
      clearOutput('board');
      if(entryScope()==='board'){
        if(!selectionChanged)clearOutput('selected');
        queue('board');
      }
    }
    if (selectionChanged) {
      keys.selected = selectionKey;
      clearOutput('selected');
      if (following && next?.selected && !(boardChanged && entryScope()==='board')) {
        status.textContent = '等待分析 ' + next.selected.target + '…';
        mark('waiting');
        debounce = setTimeout(() => queue('selected'), 350);
      }
      if(!next?.selected && boardPhase!=='idle')boardReport.open=true;
    }
    refresh();
  }
  // The native guide takes a fresh snapshot. Never link a different circuit's
  // analysis just because the two diagrams have the same component count.
  function boardAction(index:CircuitIndex){
    if(boardReport.hidden||!snapshot)return;
    const board=makeAnalysisContext(index,'board');
    if(JSON.stringify([board,boardPages(index,board)])!==JSON.stringify([snapshot.board,snapshot.pages]))return;
    const generation=output.board.generation;
    return ()=>{
      if(boardReport.hidden||output.board.generation!==generation)return;
      boardReport.open=true;
      if(!boardResult.querySelector('.board-answer[open],.board-paths')){
        const first=boardResult.querySelector<HTMLDetailsElement>('.board-answer');
        if(first)first.open=true;
      }
      boardReport.querySelector('summary')!.focus({preventScroll:true});
      boardReport.scrollIntoView({block:'start'});
    };
  }
  // Capture the same explicit model selection and connection as point reading.
  const reviewModels:ReviewModels=()=>{
    if(!following||paused||!validChoice())return [];
    const client=direct,code=paired,generation=output.selected.generation;
    return picked().map(id=>{
      const selected=models.find(m=>m.id===id)!;
      return {label:selected.label+' · '+selected.service,local:selected.local,
        async ask(context,question,signal){
          const current=()=>!signal.aborted&&following&&!paused&&client===direct&&
            generation===output.selected.generation&&code===paired&&validChoice()&&picked().includes(id);
          if(!current())throw Error('模型已切换。');
          const data=client?await client.analyze(id,context,question,false):
            await post('/analyze',{model:id,context,question,materials:[]},code,signal);
          if(!current())throw Error('原选区或连接已失效。');
          return data;
        }};
    });
  };
  return { mount, update, boardAction, openSettings, suspend, reviewModels };
}
