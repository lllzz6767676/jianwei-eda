import type { Card } from './reader';
import { answerFromCard, topics } from './questions';
import type { Topic } from './questions';

const routeUrl = 'http://127.0.0.1:4186/route';

export function questionWidget(root: HTMLElement) {
  root.innerHTML = `<details class="questions"><summary>问当前元件或线路</summary>
    <form><label>你的问题<input name="question" maxlength="480" required placeholder="例如：不用这盏灯，还要焊这颗电阻吗？"></label>
    <label>本机服务配对码<input name="pair" type="password" required autocomplete="off" spellcheck="false"></label>
    <small>在电脑上运行 <code>npm run ai -- serve</code> 可取得配对码。模型只接收问题文字和对象类型，接线与报价由本机读取。</small>
    <button type="submit">查找对应资料</button></form>
    <p role="status" class="ask-status"></p><div class="ask-answer"></div></details>`;
  const form = root.querySelector('form')!;
  const question = form.elements.namedItem('question') as HTMLInputElement;
  const pairing = form.elements.namedItem('pair') as HTMLInputElement;
  const button = form.querySelector('button')!;
  const status = root.querySelector<HTMLElement>('.ask-status')!;
  const result = root.querySelector<HTMLElement>('.ask-answer')!;
  let card: Card | undefined;
  let fingerprint = '';
  let generation = 0;
  let selectedTopic: Topic | undefined;
  let controller: AbortController | undefined;

  function showAnswer() {
    if (!card || !selectedTopic) return;
    const answer = answerFromCard(card, selectedTopic);
    const heading = document.createElement('strong');
    heading.textContent = answer.heading + ' · ' + card.title;
    const copy = document.createElement('p');
    copy.textContent = answer.text;
    result.replaceChildren(heading, copy);
    if (answer.evidence.length) {
      const links = document.createElement('ul');
      for (const evidence of answer.evidence) {
        const item = document.createElement('li');
        item.textContent = evidence;
        links.append(item);
      }
      result.append(links);
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!card || button.disabled || !question.value.trim()) return;
    const current = ++generation;
    const pending = new AbortController();
    controller = pending;
    const timeout = setTimeout(() => pending.abort(), 100000);
    const headers = { Authorization: 'Bearer ' + pairing.value.trim(), 'Content-Type': 'application/json' };
    const body = JSON.stringify({ kind: card.kind, question: question.value.trim() });
    selectedTopic = undefined;
    result.replaceChildren();
    status.textContent = '正在查找与问题相关的资料…';
    button.disabled = true;
    try {
      const request = typeof eda !== 'undefined' && eda.sys_ClientUrl
        ? eda.sys_ClientUrl.request(routeUrl, 'POST', body, { headers })
        : fetch(routeUrl, { method: 'POST', headers, body, signal: pending.signal, credentials: 'omit', redirect: 'error' });
      const response = await Promise.race([request, new Promise<never>((_, reject) =>
        pending.signal.addEventListener('abort', () => reject(new Error('等待结束')), { once: true }))]);
      const data = await response.json();
      if (generation !== current) return;
      if (!response.ok || !topics.includes(data.topic)) {
        status.textContent = typeof data.error === 'string' ? data.error : '模型返回的栏目无法识别。';
        return;
      }
      selectedTopic = data.topic;
      status.textContent = '模型选取栏目 · ' + data.model;
      showAnswer();
    } catch {
      if (generation === current) status.textContent = '没有收到本机服务的回答。请检查服务是否启动；在 EDA 中还需允许扩展的外部交互。仍可直接阅读上方点读卡。';
    } finally {
      clearTimeout(timeout);
      if (generation === current) button.disabled = false;
    }
  });
  return (next?: Card) => {
    const key = next ? JSON.stringify([next.kind, next.title, next.beginner, next.engineer, next.evidence, next.endpoints]) : '';
    card = next;
    root.hidden = !next;
    if (key === fingerprint) { showAnswer(); return; }
    fingerprint = key;
    ++generation;
    controller?.abort();
    selectedTopic = undefined;
    question.value = '';
    result.replaceChildren();
    status.textContent = '';
    button.disabled = false;
  };
}
