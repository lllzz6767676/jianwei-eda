import type { PathImpact, Route } from './path-impact';

function node<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls='') {
  const el=document.createElement(tag);
  el.textContent=text;
  if (cls) el.className=cls;
  return el;
}

export function pathWidget(report:PathImpact, mark?:(path?:Route)=>void) {
  const box=node('details','','jw-paths');
  box.id='path-impact';
  const focus=report.refs.length===1 ? report.refs[0] : report.refs.length+' 个位置';
  const count=report.changes.filter(c=>c.protected).length;
  box.append(node('summary','留空 '+focus+' 会怎样？'+(count?' · 涉及保留项':' · 通路预演')));
  box.append(node('p','只在网表副本上推演，不改图、不改变装配选择。信号沿接线列出，读图顺序不表示传输方向。','jw-path-note'));
  const buttons:HTMLButtonElement[]=[];
  function reset() {
    buttons.forEach(b=>b.setAttribute('aria-pressed','false'));
    mark?.();
  }
  box.addEventListener('toggle',()=>{if (!box.open && box.isConnected) reset();});
  function show(row:HTMLElement, path:Route, title:string) {
    const trace=node('div','','jw-path-trace');
    trace.append(node('strong',title),node('span',path.text));
    if (mark) {
      const btn=node('button','高亮通路');
      btn.type='button';
      btn.setAttribute('aria-pressed','false');
      btn.onclick=()=>{
        const active=btn.getAttribute('aria-pressed')==='true';
        reset();
        if (!active) {btn.setAttribute('aria-pressed','true');mark(path);}
      };
      buttons.push(btn);
      trace.append(btn);
    }
    row.append(trace);
  }
  for (const item of report.changes) {
    const row=node('div','','jw-path-row');
    const title={power:'供电',signal:'信号',bias:'电阻偏置'}[item.flow];
    row.append(node('strong',(item.protected?'涉及保留项 · ':'')+title+'　'+item.from+(item.flow==='signal'?' ↔ ':' → ')+item.to));
    show(row,item.before,'原接线');
    if (item.after) show(row,item.after,'留空后另有路径');
    const result={
      parallel:'还有候选路径，需核对电压、阻抗及工作条件。',
      lost:'在已识别的接线中，未找到替代路径。',
      removed:'端点随器件一起留空。不能据此判定同网其他器件失效。',
      unknown:'现有证据不足，无法排除其他路径。'
    }[item.state];
    row.append(node('p',result,item.state==='lost'||item.protected?'jw-path-risk':'jw-path-note'));
    box.append(row);
  }
  if (!report.changes.length) box.append(node('p','没有识别到可对比的完整通路，请对照引脚和功能说明。','jw-path-note'));
  if (report.limited) box.append(node('p','仅列出能跟踪的部分通路。请检查重名位号、未显示的分支或其他图页。','jw-path-risk'));
  box.append(node('p','推演只检查已标注的接口、稳压器和部分双脚元件。外接电源、芯片使能、焊桥状态与固件仍需确认。','jw-path-note'));
  return box;
}
