'use strict';
// Offline experiment only. Kept to reproduce the small-model retest.
// End the small model's input with the connections named in the question.
// Do not supply a series/parallel verdict or a solved voltage or resistance.
function focusQuestion(ctx,question,circuit){
  const at=circuit.lastIndexOf('\n用户问题\n');
  if(at<0||!ctx.readingCheck)return circuit;
  const {channels,comparison}=ctx.readingCheck;
  const rows=[];
  if(channels?.ohms&&/欧|合起来|总阻值|并联|串联/.test(question)){
    const lamps=ctx.components.filter(c=>/发光二极管|\bLED\b/i.test(c)).map(c=>c.split(' ')[0])
      .filter(ref=>/^[a-z0-9_$-]{1,40}$/i.test(ref)&&question.split(/[^a-z0-9_$-]+/i).includes(ref));
    if(lamps.length===1){
      const id=lamps[0];
      const ends=ctx.nets.filter(n=>n.line.split(' = ')[1]?.split(', ').some(p=>p.startsWith(id+'.')));
      const parts=channels.sections.filter(s=>s.nets.some(n=>ends.some(e=>e.id===n)));
      if(parts.length>1&&parts.length<=4){
        rows.push('题目中与 '+id+' 直接相连的电阻如下。');
        for(const s of parts){
          const terminals=s.nets.map(key=>{
            const row=ctx.nets.find(n=>n.id===key);
            return key+' '+row.line.split(' = ')[0];
          });
          rows.push(s.name+' 电阻 '+channels.ohms+' 欧，从 '+terminals[0]+' 到 '+terminals[1]+'。');
        }
        rows.push('只比较上面这些电阻的两端。接法是什么？请写出算式和最后的欧姆数。citations 列出两端的 N 编号。');
      }
    }
  }
  if(comparison&&question.includes(comparison.supply)&&/相等|等压/.test(question)){
    const netFor=pin=>ctx.nets.find(n=>n.line.split(' = ')[1]?.split(', ').some(p=>p.split('(')[0]===ctx.target+'.'+pin));
    const ref=netFor(2),mid=netFor(3),out=netFor(1);
    if(ref&&mid&&out){
      const label=ref.line.split(' = ')[0];
      const nominal=/^\+?(\d+)V(\d+)$/i.exec(label);
      rows.push('A 路比较 '+mid.line.split(' = ')[0]+' 和 '+label+(nominal?'（按标称 '+nominal[1]+'.'+nominal[2]+' 伏估算）':'')+'。');
      rows.push('请从中点电压倒推 '+comparison.supply+'。两个相等电阻各分一半电压时，整段电压是中点对地电压的两倍。');
      rows.push('别忘记查 A 路输出接到哪里。'+out.id+' '+out.line);
    }
  }
  return rows.length?circuit.slice(0,at)+'\n'+rows.join('\n')+circuit.slice(at):circuit;
}
module.exports={focusQuestion};
