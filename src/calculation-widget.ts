import { Calculation, evaluateCalculation } from './calculations';

export function calculationWidget(plan: Calculation): HTMLDetailsElement {
  const details = document.createElement('details');
  details.className = 'calculation';
  const summary = document.createElement('summary');
  summary.textContent = plan.title;
  const branch = document.createElement('p');
  branch.textContent = plan.branch;
  const assumption = document.createElement('p');
  assumption.textContent = plan.assumption;
  const result = document.createElement('output');
  result.setAttribute('aria-live', 'polite');
  const entries: Record<string, string> = {};
  const update = () => result.textContent = evaluateCalculation(plan, entries).join('\n');
  details.append(summary, branch, assumption);
  if(plan.type==='i2c'){
    const source=document.createElement('a');
    source.href='https://www.ti.com/lit/an/slva689/slva689.pdf#page=3';
    source.target='_blank';source.rel='noopener noreferrer';
    source.textContent='公式来源 · TI 上拉电阻计算，第 3 页';
    details.append(source);
  }
  if(plan.type==='sense'){
    const source=document.createElement('a');
    const is219=plan.family==='219';
    source.href=is219?'https://www.ti.com/lit/ds/symlink/ina219.pdf#page=21':'https://www.ti.com/lit/ds/symlink/ina226.pdf#page=5';
    source.target='_blank';source.rel='noopener noreferrer';
    source.textContent=is219?'量程来源 · TI INA219 第 21 页':'量程来源 · TI INA226 第 5 页';
    details.append(source);
  }
  for (const item of plan.fields) {
    const label = document.createElement('label');
    label.textContent = item.label + ' (' + item.unit + ')';
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.name = item.key;
    input.placeholder = '待确认';
    input.value = item.value === undefined ? '' : String(item.value);
    const source = document.createElement('small');
    source.textContent = item.source;
    const reference = document.createElement('input');
    reference.type = 'text';
    reference.className = 'parameter-source';
    reference.maxLength = 180;
    reference.placeholder = '参数出处，如手册页码或测量条件';
    reference.setAttribute('aria-label', item.label + ' 的参数出处');
    reference.hidden = item.value !== undefined;
    const updateSource = () => {
      const changed = input.value !== (item.value === undefined ? '' : String(item.value));
      reference.hidden = !changed && item.value !== undefined;
      source.textContent = reference.value && !reference.hidden ? '本次填写的出处 · ' + reference.value :
        changed && input.value ? '本次手动输入 · 出处待补充' : item.source;
    };
    reference.addEventListener('input', updateSource);
    input.addEventListener('input', () => {
      entries[item.key] = input.value;
      updateSource();
      update();
    });
    const inputs = document.createElement('div');
    inputs.className = 'parameter';
    label.append(input);
    inputs.append(label, source, reference);
    details.append(inputs);
  }
  update();
  details.append(result);
  return details;
}
