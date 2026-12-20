import { assemblyVerdict, canOmit, readIntent, reviewOnly, type AssemblyIntent, type AssemblyPlan } from './assembly';

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  return el;
}

export function designWarning(parent: HTMLElement, plan?: AssemblyPlan) {
  if (!plan?.designIssue) return;
  const warning = node('aside');
  warning.className = 'design-warning';
  warning.setAttribute('role','note');
  warning.append(node('strong','手册限制 · 先核对接法'),node('span',plan.designIssue));
  parent.append(warning);
}

export function assemblyWidget(plan: AssemblyPlan, previous: AssemblyIntent | undefined, change: (intent: AssemblyIntent) => void,
  edit?: { ref: string; options?:{id:string;ref:string}[]; remove(scope: 'part' | 'feature'|'custom', chosen?:string[]): void }) {
  let intent = readIntent(previous);
  const block = node('section');
  block.className = 'assembly';
  const heading = node('div');
  heading.className = 'assembly-heading';
  const status = node('strong');
  status.className = 'assembly-status';
  status.setAttribute('role', 'status');
  heading.append(node('h3', '装配取舍'), status);
  block.append(heading, node('p', plan.feature));
  const recheck=node('p',plan.recheck);
  if (plan.recheck) { recheck.className='assembly-recheck'; block.append(recheck); }
  if (plan.packageLinks || plan.removalBlock) {
    const guard=node('div');
    guard.className='assembly-protection';
    guard.append(node('strong',plan.removalBlock?'已保护 · 不执行删除':'只核对当前器件 · 保留共用封装'));
    if(plan.removalBlock) guard.append(node('p',plan.removalBlock));
    for(const line of plan.packageLinks??[]) guard.append(node('div',line));
    block.append(guard);
  }
  if (plan.branch) {
    const path = node('p', plan.branch.labels.join(' ─ '));
    path.className = 'assembly-path'; path.setAttribute('aria-label','实际串联接线 ' + plan.branch.labels.join('，'));
    block.append(path);
  }
  const goals = node('div'), checks = node('div'), reason = node('p');
  goals.className = 'assembly-goals'; goals.setAttribute('role', 'group'); goals.setAttribute('aria-label', '本次装板的功能需求');
  checks.className = 'assembly-checks';
  reason.className = 'assembly-reason';
  const bus = plan.role === 'bus-pullup';
  const port=plan.role==='parallel-port';
  const choices = [['undecided', '还没决定'], ['keep', bus ? '保留本板上拉' : '需要这项功能'], ['omit', bus ? '改用整机上拉' : port?'仅保留 '+plan.keepPort:'接受失去这项功能']] as const;
  for (const [goal, label] of choices) {
    const button = node('button', label);
    button.type = 'button'; button.dataset.goal = goal;
    button.addEventListener('click', () => { if (intent.goal !== goal) update(readIntent({ goal })); });
    goals.append(button);
  }
  const portChecks=port?[['portAccessible',plan.keepPort+' 可接主机，供电路径已核对'],['portIndependent','不用此口级联或接入电源']] as const:[];
  const conditions = bus ? [['externalPullup', '整机同一条线上有同电压的上拉'], ['busMeasured', '不装此电阻时，工作速率和负载下的电平、上升时间实测合格']] as const :
    [...portChecks,['noDebug', '调试不用这项功能'], ['noAcceptance', '生产验收不用这项功能']] as const;
  for (const [key, label] of conditions) {
    const option = node('label'), input = node('input');
    input.type = 'checkbox'; input.name = key;
    input.addEventListener('change', () => update({ ...intent, [key]: input.checked }));
    option.append(input, document.createTextNode(label)); checks.append(option);
  }
  const flag = node('button');
  if (reviewOnly(plan)) {
    flag.type = 'button'; flag.dataset.goal = 'review'; flag.className = 'assembly-flag';
    flag.addEventListener('click', () => update(readIntent({ goal: intent.goal === 'review' ? 'undecided' : 'review' })));
    block.append(flag);
  } else block.append(goals, checks);
  block.append(reason);
  const details = node('details');
  details.id = 'assembly-evidence';
  const pins = node('ul');
  for (const line of plan.evidence) pins.append(node('li', line));
  details.append(node('summary', '查看接线和少焊的后果'), pins, node('p', plan.loss));
  if (plan.short) details.append(node('p', plan.short));
  details.append(node('p', plan.verify)); block.append(details);
  if (edit && plan.role !== 'test-point' && plan.role !== 'solder-link') {
    const actions = node('div');
    actions.className = 'assembly-remove';
    const add = (label: string, scope: 'part' | 'feature') => {
      const button = node('button', label);
      button.type = 'button';
      button.addEventListener('click', () => edit.remove(scope));
      actions.append(button);
    };
    if (!plan.removalBlock) {
      add('不装配并删除 ' + edit.ref + '…', 'part');
      if (plan.role === 'indicator' && plan.parts.length > 1) add('删除这项功能…', 'feature');
    }
    block.append(actions);
    if (edit.options?.length) {
      const custom=node('details'), list=node('div'), commit=node('button','删除勾选的功能组…');
      custom.append(node('summary','自选功能包含的元件'));
      list.className='remove-options'; commit.type='button';
      for (const part of edit.options) {
        const item=node('label'), input=node('input'); input.type='checkbox'; input.value=part.id;
        input.checked=plan.parts.some(p=>p.id===part.id); item.append(input,' '+part.ref); list.append(item);
      }
      const chosen=()=>[...list.querySelectorAll<HTMLInputElement>('input:checked')].map(i=>i.value);
      list.addEventListener('change',()=>{commit.disabled=!chosen().length;});
      commit.addEventListener('click',()=>edit.remove('custom',chosen()));
      custom.append(list,commit); block.append(custom);
    }
  }

  function display() {
    const verdict = assemblyVerdict(plan, intent);
    status.textContent = verdict.status; status.dataset.status = verdict.status;
    reason.hidden = (plan.role === 'unknown' && intent.goal !== 'review') || verdict.reason===plan.designIssue;
    reason.textContent = reviewOnly(plan) && intent.goal === 'review'
      ? '已将 ' + plan.parts[0].ref + ' 列入本图的待确认清单。' : verdict.reason;
    flag.textContent = intent.goal === 'review' ? '移出待确认清单' : '列入待确认清单';
    flag.setAttribute('aria-pressed', String(intent.goal === 'review'));
    for (const button of goals.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.goal === intent.goal));
    checks.hidden = intent.goal !== 'omit' || !canOmit(plan);
    for (const input of checks.querySelectorAll('input')) input.checked = intent[input.name as keyof AssemblyIntent] === true;
  }
  function update(next: AssemblyIntent) {
    intent = readIntent(next); recheck.remove(); display(); change(intent);
  }
  display();
  return block;
}
