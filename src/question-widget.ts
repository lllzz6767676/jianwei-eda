import type { AnalysisContext } from './analysis';
import type { View } from './reader';
import { pdfUrl } from './catalog';
import { assemblyReading, assemblyReviewFindings, withAssemblyReview } from './assembly-reading';
import cloudPresets from '../model/cloud-models.json';

const bridge = 'http://127.0.0.1:4186';
let paired = '';
export const pairedCatalog = (path: string, payload: object) => {
  if (!paired) throw new Error('在线资料需要本机服务。请在「分析设置」连接服务，或打开商城原页。');
  return post(path, payload, paired, AbortSignal.timeout(60000));
};
interface ModelChoice { id: string; label: string; service: string; local: boolean }
interface Reply { model: string; answer: string; citations: string[]; warnings?: string[];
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
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : '本机服务未能处理此次请求。');
  return data;
}

function printable(error: unknown): string {
  if (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)) return error.message;
  return '未能连接本机服务。请检查启动窗口；使用 EDA 时请在扩展配置中允许外部交互。';
}

export function questionWidget(root: HTMLElement, archive?: HTMLElement) {
  root.innerHTML = `<details class="questions detailed-review" open><summary>开始使用见微</summary>
    <form><div class="ask-fields">
    <div class="model-choices"><label>主模型<select name="primary"></select></label>
    <label>对照模型<select name="second"></select></label></div>
    <label>分析方式<select name="scope"><option value="selected">点到哪个就分析哪个</option><option value="board">先分析整张原理图</option></select></label>
    <small>可先选常用模型。运行「启动云端问答.cmd」或「启动本机问答.cmd」，填配对码后可读取服务中的全部模型。</small>
    <label>本机服务配对码<input name="pair" type="password" required autocomplete="off" spellcheck="false"></label>
    <button type="button" name="load">读取模型</button>
    <small class="ask-scope"></small>
    <label>想重点了解什么（选填）<textarea name="question" maxlength="480" rows="2" placeholder="按默认问题分析，也可以填写自己的问题"></textarea></label>
    <label class="ask-use-evidence" hidden><input type="checkbox" name="withEvidence"> 附上本机网表复核</label>
    <small class="ask-destination"></small></div>
    <p role="status" class="ask-connection"></p>
    <div class="ask-actions"><button type="button" name="offline">仅离线点读</button><button type="submit" disabled>开始</button></div></form>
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
  const slot = document.createComment('见微分析设置');
  root.before(slot);
  const dialog = document.createElement('dialog');
  dialog.className = 'reader-start';
  dialog.setAttribute('aria-label','选择模型和分析方式');
  document.body.append(dialog); dialog.append(root); root.hidden = false;
  let displayed = '';
  function mount(parent: HTMLElement, identity: string) {
    if (displayed !== identity && !dialog.open) details.open = false;
    displayed = identity;
    parent.append(slot);
    if (!dialog.open) slot.after(root);
    sources.replaceChildren();
    return sources;
  }
  function enter() {
    if (dialog.open) { dialog.close(); slot.after(root); }
    heading.textContent = '详细复核';
    heading.removeAttribute('tabindex');
    form.hidden = true;
    details.open = false;
  }
  const field = (name: string) => form.elements.namedItem(name)!;
  const pair = field('pair') as HTMLInputElement;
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
  let preferred:{primary?:string;second?:string;scope?:string;pair?:string}={};
  try {
    const stored=native?eda.sys_Storage.getExtensionUserConfig(preferenceKey):JSON.parse(localStorage.getItem(preferenceKey)||'{}');
    if(stored && typeof stored==='object') preferred=stored;
  } catch { /* Storage may be disabled for a file viewer. */ }
  if(preferred.scope==='board')scope.value='board';
  function savePreference() {
    preferred={primary:primary.value,second:second.value,scope:scope.value};
    try {
      if (native) void Promise.resolve(eda.sys_Storage.setExtensionUserConfig(preferenceKey,{...preferred,pair:paired})).catch(()=>{});
      else localStorage.setItem(preferenceKey,JSON.stringify(preferred));
    } catch { /* Current selections remain usable. */ }
  }
  let snapshot: View['analysis'];
  let key = '';
  let following = false;
  let generation = 0;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  type LocatedReply = {reply:Reply; ctx:AnalysisContext};
  const cache = new Map<string, LocatedReply[]>();
  let models: ModelChoice[] = [];
  let active: AbortController | undefined;
  let listing: AbortController | undefined;
  const context = () => scope.value === 'board' ? snapshot?.board : snapshot?.selected;
  const contextKey = () => JSON.stringify([context(),scope.value==='board'?snapshot?.pages:undefined,
    scope.value==='board'?snapshot?.boardManuals:snapshot?.selectedManuals]);
  const picked = () => [primary.value, second.value].filter((v, i, a) => v && a.indexOf(v) === i);
  let wantedPrimary = preferred.primary || '', wantedSecond = preferred.second || '';
  function showPresets() {
    const options = new Map(cloudPresets.map(m => [m.id, m.name]));
    for (const id of [wantedPrimary, wantedSecond]) if (id && !options.has(id)) options.set(id, id);
    primary.replaceChildren(...[...options].map(([id, name]) => new Option(name, id)));
    second.replaceChildren(new Option('只问主模型',''), ...[...options].map(([id, name]) => new Option(name, id)));
    if (wantedPrimary) primary.value = wantedPrimary;
    second.value = wantedSecond === primary.value ? '' : wantedSecond;
    for (const option of second.options) option.disabled = option.value === primary.value;
    primary.disabled = second.disabled = false;
  }
  showPresets();

  function refresh() {
    const ctx = context();
    const available = Boolean(ctx && assemblyReviewFindings(ctx).length);
    includeEvidence.parentElement!.hidden = !available;
    includeEvidence.disabled = !available;
    const where = models.filter(m => picked().includes(m.id) && !m.local).map(m => m.service);
    scopeNote.textContent = ctx ? ctx.target + ' · 下方问题将附上 ' + ctx.components.length + ' 个元件、' + ctx.nets.length + ' 条网络的接线资料。' +
      (ctx.truncated ? '部分端点或网络已节选。' : '') : '';
    if (scope.value==='board' && ctx && snapshot?.pages?.length) scopeNote.textContent=
      '全图 '+ctx.componentCount+' 个元件、'+ctx.netCount+' 条网络。每个模型分 '+snapshot.pages.length+' 次分析，按段列出回答与引脚。';
    destination.textContent = where.length ? '点击后，问题和所选接线将发送至 ' + [...new Set(where)].join('、') + '。' :
      models.length ? '已选模型在本机读取这些接线；报价单和图纸文件不随请求发送。' : '';
    submit.disabled = !primary.value || !pair.value.trim() || !!listing || (scope.value === 'board' && !ctx);
  }
  function showFindings(ctx?: AnalysisContext) {
    const findings = ctx ? assemblyReviewFindings(ctx) : [];
    evidenceList.replaceChildren(...findings.map(finding => node('li', finding)));
    evidence.hidden = !findings.length;
  }
  function clearAnswers() {
    generation++;
    active?.abort();
    active = undefined;
    clearTimeout(debounce);
    result.replaceChildren();
    showFindings(following ? context() : snapshot?.selected ?? context());
    status.textContent = '';
    refresh();
  }
  function clearModels() {
    paired = '';
    following = false;
    cache.clear();
    listing?.abort();
    listing = undefined;
    models = [];
    showPresets();
    load.disabled = false;
    connection.textContent = '';
    clearAnswers();
  }
  pair.addEventListener('input', clearModels);
  scope.addEventListener('change', () => {
    following = false;
    key = contextKey();
    clearAnswers();
  });
  primary.addEventListener('change', () => {
    following = false;
    wantedPrimary = primary.value;
    for (const option of second.options) option.disabled = option.value === primary.value;
    if (second.value === primary.value) {second.value = ''; wantedSecond = '';}
    clearAnswers();
  });
  for (const input of [second, includeEvidence, question]) input.addEventListener(input === question ? 'input' : 'change', () => {
    if (input === second) wantedSecond = second.value;
    following = false; clearAnswers();
  });
  const settings = root.querySelector<HTMLButtonElement>('.review-settings')!;
  function openSettings() {
    dialog.append(root);
    heading.textContent = '开始使用见微';
    heading.tabIndex = -1;
    form.hidden = false;
    details.open = true;
    dialog.showModal();
    primary.focus({preventScroll:true});
  }
  settings.addEventListener('click', openSettings);
  heading.addEventListener('click', event => { if (dialog.open) event.preventDefault(); });
  const offline = () => { following = false; clearAnswers(); enter(); };
  (field('offline') as HTMLButtonElement).addEventListener('click', offline);
  dialog.addEventListener('cancel', event => { event.preventDefault(); offline(); });

  async function readModels() {
    if (!pair.value.trim()) { pair.reportValidity(); return false; }
    clearModels();
    const pending = listing = new AbortController();
    const timer = setTimeout(() => pending.abort(), 18000);
    load.disabled = true;
    primary.disabled = second.disabled = true;
    submit.disabled = true;
    connection.textContent = '正在读取可用模型…';
    try {
      const data = await post('/models', {}, pair.value.trim(), pending.signal);
      if (pending !== listing) return false;
      if (!Array.isArray(data.models) || !data.models.length) throw new Error('本机服务没有列出可用模型。');
      models = data.models;
      primary.replaceChildren();
      second.replaceChildren(new Option('只问主模型', ''));
      for (const m of models) {
        const label = m.label + ' · ' + m.service;
        primary.append(new Option(label, m.id));
        second.append(new Option(label, m.id));
      }
      primary.value = models.some(m => m.id === wantedPrimary) ? wantedPrimary :
        models.some(m => m.id === data.defaultModel) ? data.defaultModel : models[0].id;
      if (models.some(m=>m.id===wantedSecond) && wantedSecond!==primary.value) second.value=wantedSecond;
      paired = pair.value.trim();
      primary.disabled = false;
      second.disabled = models.length < 2;
      for (const option of second.options) option.disabled = option.value === primary.value;
      const missing = [wantedPrimary, wantedSecond].filter(id=>id && !models.some(m=>m.id===id));
      connection.textContent = '已读取 ' + models.length + ' 个模型。' +
        (missing.length ? missing.join('、')+' 未在本次列表中，请确认当前选择。' : '选第二个模型可对照同一道题的回答。');
      return !missing.length;
    } catch (error) { if (pending === listing) {showPresets();connection.textContent = printable(error);} return false; }
    finally { clearTimeout(timer); if (pending === listing) { listing = undefined; load.disabled = false; refresh(); } }
  }
  load.addEventListener('click', () => void readModels());

  function showReply(reply: Reply, ctx: AnalysisContext) {
    const article = document.createElement('article');
    article.append(node('strong',reply.model+(ctx.target.startsWith('整图分段 ')?' · '+ctx.target:'')));
    const review = assemblyReading(ctx, reply);
    if (review.conclusion && review.status) {
      const labels = {verified:'模型的结构化引脚和支路判断已通过当前接线核对', reviewed:'本机核对的焊盘与芯片引脚',
        'local-review':'本机接线结论 · 模型未通过支路核对', 'needs-confirmation':'装配待确认 · 现有接线证据不足',
        'package-review':'本机按同一封装的实际引脚复核'};
      article.append(node('h4', labels[review.status]), node('p', review.conclusion));
    }
    const warnings = review.warnings;
    if (warnings.length) {
      const warning = node('p', '接线复核 · ' + warnings.join(' '));
      warning.className = 'ask-warning';
      article.append(warning);
    }
    if (review.status || warnings.length) {
      const raw = document.createElement('details');
      raw.append(node('summary', '查看模型原文与重试记录'));
      for (const entry of reply.attempts ?? []) {
        if (entry.issue) raw.append(node('small', '第 ' + entry.attempt + ' 次 · ' + entry.issue));
        if (entry.answer && entry.answer !== reply.answer) raw.append(node('p', entry.answer));
      }
      raw.append(node('p', reply.answer || reply.error || '没有收到可读的模型正文。'));
      article.append(raw);
    } else article.append(node('p', reply.answer));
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
    result.append(article);
  }

  async function analyze() {
    if (active) return;
    const original = context();
    const ctx = original && includeEvidence.checked && !includeEvidence.disabled ? withAssemblyReview(original) : original;
    if (!ctx || !following || !primary.value) return;
    const asked = question.value.trim() || (scope.value === 'board' ? '分析整张原理图的功能、主要供电和信号路径，指出装配影响和需要查原厂手册的参数。' :
      '沿实际接线解释当前器件或网络的作用、少装的影响和需要复核的参数。');
    const sent = generation;
    const materials = (scope.value==='board' ? snapshot?.boardManuals : snapshot?.selectedManuals)?.slice(0,6) ?? [];
    const segments=scope.value==='board' && snapshot?.pages?.length ? snapshot.pages : [ctx];
    const cacheKey = JSON.stringify([picked(),asked,segments,materials]);
    result.replaceChildren();
    showFindings(ctx);
    const prior = cache.get(cacheKey);
    if (prior) { prior.forEach(r => showReply(r.reply,r.ctx)); status.textContent = '已显示本次会话中相同接线的分析。'; return; }
    const pending = active = new AbortController();
    const choices = picked();
    const jobs=segments.flatMap(segment=>choices.map(id=>({segment,id})));
    const replies: LocatedReply[] = [];
    refresh();
    for (const [i, {segment,id}] of jobs.entries()) {
      status.textContent = '正在分析 ' + (i + 1) + '/' + jobs.length + ' · ' + id;
      const deadline = new AbortController();
      const abort = () => deadline.abort();
      pending.signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, 605000);
      try {
        const data = await post('/analyze', { model: id, context: segment, question: asked, materials }, pair.value.trim(), deadline.signal);
        if (sent !== generation) break;
        if (typeof data.answer !== 'string' || !Array.isArray(data.citations)) throw new Error('模型回答格式有误。');
        replies.push({reply:data,ctx:segment});
        showReply(data, segment);
      } catch (error) {
        if (sent !== generation) break;
        result.append(node('p',segment.target+' · '+ id + ' · ' + printable(error)));
      } finally { clearTimeout(timer); pending.signal.removeEventListener('abort', abort); }
    }
    if (active === pending) active = undefined;
    if (sent !== generation) return;
    const withText = replies.filter(r => r.reply.answer.trim().length > 0);
    if (replies.length === jobs.length && replies.every(r => r.reply.answer.trim() && !r.reply.error)) {
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(cacheKey, replies);
    }
    if (segments.length === 1 && replies.length === 2) {
      const common = ctx.nets.filter(n => replies.every(r => r.reply.citations.includes(n.id)));
      if (withText.length < replies.length) {
        status.textContent = '两款模型中，' + withText.length + ' 款返回了可读原文。缺少原文的模型未计入对照。';
      } else if (ctx.packageSummary) {
        status.textContent = '两份模型原文均已收起。装配取舍按同一颗封装的实际引脚核对。' +
          (common.length ? '两款模型共同引用 ' + common.map(n => n.id).join('、') + '。' : '');
      } else if (ctx.branchEvidence) {
        const passed = replies.filter(r => assemblyReading(ctx, r.reply).status === 'verified').length;
        status.textContent = '两款模型中，' + passed + ' 款的支路判断通过当前接线核对。' +
          (common.length ? '共同引用 ' + common.map(n => n.id).join('、') + '。' : '');
      } else status.textContent = common.length ? '两份回答共同引用 ' + common.map(n => n.id).join('、') + '。可展开接线核对各自的结论。' :
        '两份回答引用了不同的网络，可展开接线逐项核对。';
    } else status.textContent = '已收到 ' + withText.length + '/' + jobs.length + ' 份模型原文。';
    refresh();
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || !dialog.open) return;
    if ((!models.length || paired !== pair.value.trim()) && !await readModels()) return;
    if (!dialog.open || submit.disabled) return;
    savePreference(); clearAnswers(); following = true; enter();
    if (context()) void analyze(); else status.textContent = '逐项分析已开启。点选原理图上的元件或线路即可。';
  });
  openSettings();
  if(native && typeof preferred.pair==='string' && preferred.pair){pair.value=preferred.pair;load.click();}
  function update(next?: View['analysis']) {
    snapshot = next;
    const updated = next ? contextKey() : '';
    if (key !== updated) {
      key = updated; clearAnswers();
      if (following && context()) debounce = setTimeout(() => { void analyze(); }, 350);
    } else {
      if (!following) showFindings(snapshot?.selected ?? context());
      refresh();
    }
  }
  return { mount, update };
}
