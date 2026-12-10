import type { AnalysisContext } from './analysis';
import type { View } from './reader';
import { branchConflicts, circuitFindings, withCircuitEvidence } from './answer-evidence';

const bridge = 'http://127.0.0.1:4186';
interface ModelChoice { id: string; label: string; service: string; local: boolean }
interface Reply { model: string; answer: string; citations: string[]; warnings?: string[] }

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

export function questionWidget(root: HTMLElement) {
  root.innerHTML = `<details class="questions"><summary>用模型分析原理图</summary><form>
    <small>使用 API 请在电脑上运行「启动云端问答.cmd」，把窗口的配对码填在这里。本地模型可用「启动本机问答.cmd」。</small>
    <label>本机服务配对码<input name="pair" type="password" required autocomplete="off" spellcheck="false"></label>
    <button type="button" name="load">读取模型</button>
    <div class="model-choices"><label>主模型<select name="primary" disabled></select></label>
    <label>对照模型<select name="second" disabled></select></label></div>
    <label>分析范围<select name="scope"><option value="selected">当前元件或线路</option><option value="board">整张原理图</option></select></label>
    <small class="ask-scope"></small>
    <label>你的问题<textarea name="question" maxlength="480" rows="2" required placeholder="这颗元件有什么用？在什么条件下可以省装？"></textarea></label>
    <label class="ask-use-evidence" hidden><input type="checkbox" name="withEvidence"> 附上本机网表复核</label>
    <small class="ask-destination"></small><button type="submit" disabled>开始分析</button></form>
    <p role="status" class="ask-status"></p>
    <section class="ask-evidence" hidden><h3>本机网表核对</h3><ul></ul></section>
    <div class="ask-answer" aria-live="polite"></div></details>`;
  const form = root.querySelector('form')!;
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
  const result = root.querySelector<HTMLElement>('.ask-answer')!;
  const evidence = root.querySelector<HTMLElement>('.ask-evidence')!;
  const evidenceList = evidence.querySelector('ul')!;
  const scopeNote = root.querySelector<HTMLElement>('.ask-scope')!;
  const destination = root.querySelector<HTMLElement>('.ask-destination')!;
  let snapshot: View['analysis'];
  let key = '';
  let preferBoard = false;
  let models: ModelChoice[] = [];
  let active: AbortController | undefined;
  let listing: AbortController | undefined;
  const context = () => scope.value === 'board' ? snapshot?.board : snapshot?.selected;
  const picked = () => [primary.value, second.value].filter((v, i, a) => v && a.indexOf(v) === i);

  function refresh() {
    const ctx = context();
    const available = Boolean(ctx && circuitFindings(ctx).length);
    includeEvidence.parentElement!.hidden = !available;
    includeEvidence.disabled = !available;
    const where = models.filter(m => picked().includes(m.id) && !m.local).map(m => m.service);
    scopeNote.textContent = ctx ? ctx.target + ' · 下方问题将附上 ' + ctx.components.length + ' 个元件、' + ctx.nets.length + ' 条网络的接线资料。' +
      (ctx.truncated ? '部分端点或网络已节选。' : '') : '';
    destination.textContent = where.length ? '点击后，问题和所选接线将发送至 ' + [...new Set(where)].join('、') + '。' :
      models.length ? '已选模型在本机读取这些接线；报价单和图纸文件不随请求发送。' : '';
    submit.disabled = !ctx || !primary.value || !models.length || Boolean(active);
  }
  function clearAnswers() {
    active?.abort();
    active = undefined;
    result.replaceChildren();
    evidenceList.replaceChildren();
    evidence.hidden = true;
    status.textContent = '';
    refresh();
  }
  function clearModels() {
    listing?.abort();
    listing = undefined;
    models = [];
    primary.replaceChildren();
    second.replaceChildren(new Option('只问主模型', ''));
    primary.disabled = second.disabled = true;
    load.disabled = false;
    clearAnswers();
  }
  pair.addEventListener('input', clearModels);
  scope.addEventListener('change', () => {
    preferBoard = scope.value === 'board';
    key = JSON.stringify(context()) || '';
    clearAnswers();
  });
  primary.addEventListener('change', () => {
    for (const option of second.options) option.disabled = option.value === primary.value;
    if (second.value === primary.value) second.value = '';
    clearAnswers();
  });
  second.addEventListener('change', clearAnswers);
  includeEvidence.addEventListener('change', clearAnswers);
  question.addEventListener('input', () => { if (active || result.childElementCount) clearAnswers(); });

  load.addEventListener('click', async () => {
    if (!pair.value.trim()) { pair.reportValidity(); return; }
    clearModels();
    const pending = listing = new AbortController();
    const timer = setTimeout(() => pending.abort(), 18000);
    load.disabled = true;
    status.textContent = '正在读取可用模型…';
    try {
      const data = await post('/models', {}, pair.value.trim(), pending.signal);
      if (pending !== listing) return;
      if (!Array.isArray(data.models) || !data.models.length) throw new Error('本机服务没有列出可用模型。');
      models = data.models;
      for (const m of models) {
        const label = m.label + ' · ' + m.service;
        primary.append(new Option(label, m.id));
        second.append(new Option(label, m.id));
      }
      primary.value = data.defaultModel;
      primary.disabled = false;
      second.disabled = models.length < 2;
      for (const option of second.options) option.disabled = option.value === primary.value;
      status.textContent = '已读取 ' + models.length + ' 个模型。选第二个模型可对照同一道题的回答。';
    } catch (error) { if (pending === listing) status.textContent = printable(error); }
    finally { clearTimeout(timer); if (pending === listing) { listing = undefined; load.disabled = false; refresh(); } }
  });

  function showReply(reply: Reply, ctx: AnalysisContext) {
    const article = document.createElement('article');
    article.append(node('strong', reply.model));
    const warnings = [...new Set([...(reply.warnings ?? []), ...branchConflicts(ctx, reply.answer)])];
    if (warnings.length) {
      const warning = node('p', '接线复核 · ' + warnings.join(' '));
      warning.className = 'ask-warning';
      article.append(warning);
    }
    article.append(node('p', reply.answer));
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

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const original = context();
    const ctx = original && includeEvidence.checked && !includeEvidence.disabled ? withCircuitEvidence(original) : original;
    const asked = question.value.trim();
    if (!ctx || !asked || submit.disabled) return;
    clearAnswers();
    const findings = circuitFindings(ctx);
    evidenceList.replaceChildren(...findings.map(finding => node('li', finding)));
    evidence.hidden = !findings.length;
    const pending = active = new AbortController();
    const choices = picked();
    const replies: Reply[] = [];
    refresh();
    for (const [i, id] of choices.entries()) {
      status.textContent = '正在分析 ' + (i + 1) + '/' + choices.length + ' · ' + id;
      const deadline = new AbortController();
      const abort = () => deadline.abort();
      pending.signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(abort, 605000);
      try {
        const data = await post('/analyze', { model: id, context: ctx, question: asked }, pair.value.trim(), deadline.signal);
        if (pending !== active) return;
        if (typeof data.answer !== 'string' || !Array.isArray(data.citations)) throw new Error('模型回答格式有误。');
        replies.push(data);
        showReply(data, ctx);
      } catch (error) {
        if (pending !== active) return;
        result.append(node('p', id + ' · ' + printable(error)));
      } finally { clearTimeout(timer); pending.signal.removeEventListener('abort', abort); }
    }
    if (active !== pending) return;
    active = undefined;
    if (replies.length === 2) {
      const common = ctx.nets.filter(n => replies.every(r => r.citations.includes(n.id)));
      status.textContent = common.length ? '两份回答共同引用 ' + common.map(n => n.id).join('、') + '。可展开接线核对各自的结论。' :
        '两份回答引用了不同的网络，可展开接线逐项核对。';
    } else status.textContent = '已收到 ' + replies.length + '/' + choices.length + ' 份分析。';
    refresh();
  });
  return (next?: View['analysis']) => {
    snapshot = next;
    root.hidden = !next;
    scope.options[0].disabled = !next?.selected;
    scope.value = next?.selected && !preferBoard ? 'selected' : 'board';
    const updated = next ? JSON.stringify(context()) : '';
    if (key !== updated) { key = updated; clearAnswers(); } else refresh();
  };
}
