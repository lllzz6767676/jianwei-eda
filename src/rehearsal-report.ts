import type {rehearse} from './rehearsal';

export interface ReportFacts {
  title:string;release:string;time:string;side:string;page:string;anchor:string;position:string;
  dc?:string[];evidence:string[];status:string;result:ReturnType<typeof rehearse>;
}
// Only reviewed fields are rendered. No project JSON, credentials, URLs,
// remembered choices, raw IDs, or imported markup travel with this page.
function safe(input:string){
  return String(input).slice(0,3000)
    .replace(/(?:[A-Z]:[\\/]|\\\\[^\\]|\/(?:Users|home|mnt|private|tmp|root)\/|https?:\/\/|Bearer\s|sk-[\w-]{5}|(?:token|key|secret|password)[\s_]*[:=]|密钥|令牌)[^\n]*/ig,'〔已隐藏〕')
    .replace(/[\w.-]+@[\w.-]+\.\w+/g,'〔已隐藏〕')
    .replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]!));
}
export function reportHtml(f:ReportFacts){
  const {result:r}=f;
  const line=(s:string)=>s?'<p>'+safe(s)+'</p>':'';
  const section=(name:string,v:string[])=>'<details open><summary>'+safe(name)+'</summary>'+v.filter(Boolean).map(line).join('')+'</details>';
  const version=(name:string,c:typeof r.after)=>'<article><h2>'+name+'</h2>'+
    (c?[c.role,c.beginner,c.engineer,c.term,c.warning||''].map(line).join(''):line('元件从预演副本移除，实际工程未变。'))+'</article>';
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<title>见微 · 单项改动复核</title><style>body{max-width:880px;margin:auto;padding:24px 14px;background:#f6f8fb;color:#162f43;font:15px/1.65 system-ui;overflow-wrap:anywhere}h2,summary{font-weight:700;color:#10605c;font-size:17px}details,article,header{background:white;margin:12px 0;padding:14px 18px;border:1px solid #dae4e8;border-radius:12px}summary,label{cursor:pointer}label{padding:7px}input:checked+label{color:#075950;font-weight:bold}#old:checked~section article:nth-child(2),#new:checked~section article:first-child{display:none}a{color:#075950}p{margin:7px 0}</style>'+
    '<header><strong>见微 · 单项改动复核　'+safe(f.release)+'</strong><h1>'+safe(r.message)+'</h1>'+
    line(f.title+' · '+f.page)+line(f.side+' · '+f.time)+line(f.anchor)+line(r.verdict)+line('只读历史快照。源图变化后请重新采集，禁止据此直接改板。')+
    '<a href="#proof">看接线依据</a>　<a href="#check">看核对条件</a></header>'+
    (r.move?'<div id="impact">'+section('改线影响 · 仅预演原理图',[r.board,...r.move.alerts,
      ...(r.move.limited?['部分路径无法确认，请逐项核对。']:[])])+
      r.move.sides.map(s=>section(s.role+' · '+s.label+'　网表端点 '+s.before+' → '+s.after,[
        ...s.findings.map(f=>f.text),s.endpoints.length?'其余网表端点 '+s.endpoints.slice(0,12).join('、')+
          (s.endpoints.length>12?' 等 '+s.endpoints.length+' 个':''):'',...s.evidence,...s.limits])).join('')+
      section('还要核对什么',r.move.checks)+'</div>':'')+
    (f.dc?.length?'<div id="dc">'+section('直流求解 · 仅适用于列出的假设',f.dc)+'</div>':'')+
    '<input id="all" type="radio" name="v" checked><label for="all">对照</label><input id="old" type="radio" name="v"><label for="old">原接法</label><input id="new" type="radio" name="v"><label for="new">预演</label>'+
    '<section>'+version('原接法',r.current)+version('单变量预演',r.after)+'</section>'+
    '<div id="proof">'+section('工程事实与端点',[r.evidence.join(' ↔ '),f.position,...f.evidence,f.status,r.stop||r.board,...r.shared,...r.protectedChannels])+'</div>'+
    section('预演影响与重判',[r.broken,...r.calls,...r.paths.map(p=>p.before+' → '+(p.after||'需核对剩余通路')),r.changedPeers.length?'新网原有端点 '+r.changedPeers.join('、'):''])+
    section('对照项',r.control)+
    '<div id="check">'+section('条件、假设与待实测',[r.warning,r.current.check,r.after?.check||'','计算仅在列出的接法和参数下成立。上电状态、波形、阻抗和实物性能仍需实测。未使用模型作装配决策。'])+'</div>'+
    section('如何恢复',['在见微「试改动」中选「恢复原图」，或关闭复核窗口。只丢弃本次副本，原工程与装配选择保持不变。'])+'</html>';
}
