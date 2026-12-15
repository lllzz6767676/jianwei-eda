// Test both directions. An unchanged re-open must preserve decisions. A pin
// reassignment or a missing use condition must revoke that decision.
const assert=require('node:assert/strict');
module.exports=function checkChoiceReset(api,source){
  const raw=JSON.parse(source);
  const plan=new api.BoardPlan(api.parse(source));
  const cases=[];
  for(const f of plan.features.filter(api.eligible)){
    const single=new api.BoardPlan(api.parse(source));
    const fields=f.plan.role==='bus-pullup'?['externalPullup','busMeasured']:
      f.plan.role==='parallel-port'?['noDebug','noAcceptance','portAccessible','portIndependent']:['noDebug','noAcceptance'];
    const intent={goal:'omit',...Object.fromEntries(fields.map(n=>[n,true]))};
    const decisions=()=>single.selected().map(row=>row.refs);
    const select=change=>single.update([{id:f.id,intent:{...intent,...change}}]);
    for(const key of fields){
      select({[key]:false});
      assert.deepEqual(decisions(),[],f.refs+' '+key);
    }
    select({});
    assert.deepEqual(decisions(),[f.refs]);
    const saved=JSON.parse(JSON.stringify(single.saved()));
    assert.deepEqual(new api.BoardPlan(api.parse(source),saved).selected().map(row=>row.refs),[f.refs]);
    const pins=[];
    for(const p of f.plan.parts){
      const part=raw.components[p.ref];
      assert(part,p.ref);
      for(const end of Object.values(part.pinInfoMap).filter(e=>e.net)){
        const from=end.net;
        assert.notEqual(from,'JW_UNRELATED_PIN');
        end.net='JW_UNRELATED_PIN';
        const next=new api.BoardPlan(api.parse(JSON.stringify(raw)),saved);
        assert.equal(next.selected().length,0,p.ref+'.'+end.number+' 沿用了原选择');
        pins.push([p.ref,end.number,from]);
        end.net=from;
      }
    }
    assert(pins.length>0);
    cases.push({refs:f.refs,role:f.plan.role,fields,pins});
  }
  return cases;
};
