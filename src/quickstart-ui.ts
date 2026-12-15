import { netlistProject } from './netlist-project';
import { projectHtml, type ProjectData } from './project-data';

interface Session { pair: string; drawingPath: string }
interface PageChoice { id: string; title: string; page: string }
const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const nav = document.querySelector('nav')!;
const chooser = document.querySelector('dialog')!;
const file = element<HTMLInputElement>('file');
const notice = element('notice');
const expired = '启动链接已失效。回到见微命令窗口按回车，重新打开点读页。';
let frame: HTMLIFrameElement | undefined;

function message(text = '', error = false) {
  notice.hidden = !text;
  notice.classList.toggle('error', error);
  notice.querySelector('span')!.textContent = text;
  element('dismiss').hidden = !(error && frame);
}

async function request(endpoint: string, bearer: string) {
  const response = await fetch('/start/' + endpoint, {
    method: 'POST', headers: { Authorization: 'Bearer ' + bearer }, redirect: 'error',
  }).catch(() => { throw Error('本机服务已断开。请重新启动见微。'); });
  if (response.status === 403) throw Error(expired);
  if (response.status === 409) throw Error('图页已切换、接线有改动或选择已过期。请在 EDA 中选中目标原理图，再重新读取。');
  if (!response.ok) throw Error('暂时无法读取图页。请确认嘉立创 EDA 专业版已打开原理图，并等待图纸加载完毕。');
  return response.json();
}

async function connect(): Promise<Session> {
  const ticket = location.hash.slice(1);
  history.replaceState(null, '', location.pathname);
  const key = 'jianwei-local-session';
  let session: Session | undefined;
  if (ticket) {
    session = await request('pair', ticket);
    try { sessionStorage.setItem(key, JSON.stringify(session)); } catch { /* Storage is optional. */ }
  } else {
    try { session = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { /* New launch needed. */ }
  }
  if (!session || !/^[a-f0-9]{32}$/.test(session.pair) || !/^\/start\/drawing\/[a-f0-9]{48}$/.test(session.drawingPath)) throw Error(expired);
  return session;
}

function choose(pages: PageChoice[]): Promise<string> {
  if (!pages.length) throw Error('没有找到打开的原理图。请在嘉立创 EDA 专业版中切到原理图页，再点「读取 EDA 图页」。');
  if (pages.length === 1) return Promise.resolve(pages[0].id);
  element('choices').replaceChildren(...pages.map(({ id, title, page }, i) => {
    const button = document.createElement('button');
    button.textContent = (i + 1) + '　' + title + ' · ' + page;
    button.onclick = () => chooser.close(id);
    return button;
  }));
  chooser.returnValue = '';
  chooser.showModal();
  return new Promise(resolve => chooser.onclose = () => resolve(chooser.returnValue));
}

function prepareControls(form: HTMLFormElement) {
  const doc = form.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = [
    'dialog.reader-start{width:min(644px,calc(100% - 20px))}',
    '.reader-start .model-choices,.entry-targets{display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}',
    '.entry-targets label{min-width:0}.entry-targets label:only-child{grid-column:1/-1}',
    '.entry-filter{display:flex;align-items:center;gap:10px}.entry-filter button{white-space:nowrap;flex:none}',
    '.entry-filter input{min-width:0;flex:1}.entry-filter small{white-space:nowrap}',
    '@media(max-width:540px){.reader-start .model-choices,.entry-targets{grid-template-columns:minmax(0,1fr)}}',
  ].join('\n');
  doc.head.append(style);
  const scope = form.querySelector<HTMLSelectElement>('select[name=scope]')!;
  const picker = doc.querySelector<HTMLSelectElement>('#object-picker')!;
  const start = picker.cloneNode(true) as HTMLSelectElement;
  start.id = 'start-object';
  const target = doc.createElement('label');
  target.append('首先分析', start);
  const group = doc.createElement('div');
  group.className = 'entry-targets';
  const scopeLabel = scope.closest('label')!;
  scopeLabel.before(group);
  group.append(scopeLabel);
  const sync = () => {
    if (scope.value === 'board') target.remove();
    else { group.append(target); start.value = picker.value; }
  };
  sync();
  scope.addEventListener('change', sync);
  new MutationObserver(sync).observe(form.closest('dialog')!, {attributes:true,attributeFilter:['open']});
  start.onchange = () => {
    picker.value = start.value;
    picker.dispatchEvent(new Event('change'));
  };
  const primary = form.querySelector<HTMLSelectElement>('select[name=primary]')!;
  const second = form.querySelector<HTMLSelectElement>('select[name=second]')!;
  const search = doc.createElement('input');
  search.type = 'search';
  search.placeholder = '搜索模型名称';
  search.setAttribute('aria-label', '筛选主模型与对照模型');
  search.autocomplete = 'off';
  search.onkeydown = e => { if (e.key === 'Enter') e.preventDefault(); };
  const count = doc.createElement('small');
  count.setAttribute('role','status');
  const filter = () => {
    const term = search.value.trim().toLowerCase();
    for (const field of [primary,second]) {
      field.title = field.value;
      for (const option of field.options) {
        option.hidden = !!option.value && !option.text.toLowerCase().includes(term);
      }
    }
    search.disabled=primary.disabled;
    const hits = [...primary.options].filter(o => o.value && !o.hidden).length;
    count.textContent = term ? (hits ? hits + ' 项匹配' : '无匹配') : '';
  };
  search.oninput = filter;
  for (const field of [primary,second]) field.addEventListener('change', () => { search.value = ''; filter(); });
  const load = form.querySelector<HTMLButtonElement>('button[name=load]')!;
  load.textContent = '刷新模型';
  const bar = doc.createElement('div');
  bar.className = 'entry-filter';
  bar.append(search, count, load);
  form.querySelector('.model-choices')!.before(bar);
  new MutationObserver(() => {
    for (const field of [primary,second]) for (const option of field.options) {
      // The service domain is already shown in the destination notice.
      if (option.value && option.text.startsWith(option.value + ' · ')) option.text = option.value;
    }
    filter();
  }).observe(primary, {childList:true});
  filter();
}

// Keep pairing and any fallback port in the live frame only. Exported HTML
// is generated from the reader's pristine shell, including its own title bar.
function pairFrame(next: HTMLIFrameElement, pair: string) {
  const child = next.contentWindow as Window & typeof globalThis;
  const form = child.document.querySelector<HTMLFormElement>('dialog #ask form');
  if (!form) throw Error('图纸无法打开，请检查导出的网表。');
  const originalFetch = child.fetch.bind(child);
  if (location.port !== '4186') child.fetch = (input, init) => {
    const url = typeof input === 'string' ? new URL(input, location.href) : null;
    if (url?.origin === 'http://127.0.0.1:4186' && ['/models','/analyze','/catalog','/handbook'].includes(url.pathname)) {
      return originalFetch(new URL(url.pathname, location.origin), init);
    }
    return originalFetch(input, init);
  };
  child.document.querySelector('.top')?.remove();
  prepareControls(form);
  form.dispatchEvent(new child.CustomEvent('jianwei-session', { detail: pair }));
}

async function show(html: string, pair: string, title: string, initial: boolean) {
  if (frame?.contentDocument?.querySelector('.plan-entry') &&
    !confirm('切换图纸会清空本页的装配选择。要保留方案，请先取消并导出点读 HTML。继续切换吗？')) return;
  const next = document.createElement('iframe');
  next.hidden = true;
  next.title = '原理图点读';
  next.srcdoc = html;
  const ready = new Promise<void>(resolve => next.onload = () => resolve());
  document.body.append(next);
  await ready;
  try { pairFrame(next, pair); }
  catch (error) { next.remove(); throw error; }
  frame?.remove();
  frame = next;
  frame.hidden = false;
  element('source').title = element('source').textContent = title;
  document.title = title + ' · 见微';
  element('reset').hidden = initial;
  nav.hidden = false;
}

async function busy(text: string, action: () => Promise<void>) {
  if (nav.hasAttribute('aria-busy')) return;
  nav.setAttribute('aria-busy', 'true');
  for (const button of nav.querySelectorAll('button')) button.disabled = true;
  message(text);
  try { await action(); message(); }
  catch (e) { message(e instanceof Error ? e.message : '读取失败，请重试。', true); }
  finally {
    nav.removeAttribute('aria-busy');
    for (const button of nav.querySelectorAll('button')) button.disabled = false;
  }
}

// Never load the submitted page in a frame with an active session. Only its
// drawing data is passed to the local viewer. Old single sheets open as netlists.
function savedProject(contents: string, filename: string): ProjectData {
  const data = /<script type="application\/json" id="(project|board)-data">([^<]*)<\/script>/.exec(contents);
  if (!data) throw Error('请选用见微导出的点读 HTML 或 JLCEDA 网表。');
  try {
    const input = JSON.parse(data[2]);
    const project: ProjectData = data[1] === 'project' ? input : {
      title: filename.replace(/\.html?$/i, '') + ' · 网表',
      schematics: [{ id: 'board', name: '原理图', components: input.components, nets: input.nets,
        pages: [{ id: 'netlist', name: '接线' }] }],
    };
    if (typeof project.title !== 'string' || !Array.isArray(project.schematics) || !project.schematics.length ||
      !project.schematics.every(s => Array.isArray(s.pages) && s.pages.length &&
        Array.isArray(s.components) && Array.isArray(s.nets))) throw Error();
    return project;
  } catch { throw Error('点读文件里的图纸数据不完整，请重新导出。'); }
}

void busy('正在连接本机的见微服务…', async () => {
  const session = await connect();
  const response = await fetch(session.drawingPath, { redirect: 'error' });
  if (!response.ok) throw Error(expired);
  const original = await response.text();
  // Only the installed viewer may supply markup. Files and CLI data enter
  // strictly through projectHtml, which escapes script delimiters.
  const data = /(<script type="application\/json" id="project-data">)([^<]*)(?=<\/script>)/;
  const match = data.exec(original);
  if (!match) throw Error('点读模板不完整，请重新安装启动器。');
  const title = JSON.parse(match[2]).title;
  const template = original.replace(data, '$1<!--PROJECT_JSON-->');
  const initial = () => show(original, session.pair, title, true);
  const display = (project: ProjectData, label: string) => show(projectHtml(template, project), session.pair, label, false);
  element('dismiss').onclick = () => message();
  element('cancel').onclick = () => chooser.close('');
  element('reset').onclick = () => busy('正在恢复初始图…', initial);
  element('open').onclick = () => file.click();
  file.onchange = () => {
    const selected = file.files?.[0];
    file.value = '';
    if (!selected) return;
    void busy('正在本机读取图纸…', async () => {
      if (selected.size > 32 * 1024 * 1024) throw Error('文件超过 32 MB，请按原理图分别导出。');
      const contents = await selected.text();
      if (/\.html?$/i.test(selected.name)) {
        const project = savedProject(contents, selected.name);
        await display(project, project.title);
        return;
      }
      let project: ProjectData;
      try { project = netlistProject(contents, selected.name); }
      catch { throw Error('未识别到有效接线。请从嘉立创 EDA 导出 JLCEDA 格式的 JSON 网表，再选择该文件。'); }
      await display(project, project.title + ' · 网表');
    });
  };
  element('eda').onclick = () => busy('正在查找 EDA 原理图…', async () => {
    const id = await choose(await request('pages', session.pair));
    if (!id) return;
    message('正在读取当前图页和所属原理图的网表…');
    const project: ProjectData = await request('capture/' + id, session.pair);
    const board = project.schematics[0];
    if (!board?.components.length || !board.nets.length) throw Error('当前原理图缺少器件或接线，请换一张图再试。');
    await display(project, project.title + ' · ' + board.pages[0].name);
  });
  await initial();
});
