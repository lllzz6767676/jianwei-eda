// Modified nodal analysis, SI units. null is the reference, never a net name.
// Positive current flows from a to b. Positive power is absorbed by the part.
type NodeId=string|null;
export type DcPart={id:string;a:NodeId;b:NodeId;value:number}&(
  {type:'R'|'V'|'I'}|{type:'E'|'G';plus:NodeId;minus:NodeId});
export type DcReading={volts:number;amps:number;watts:number};
type Fault='invalid'|'limit'|'floating'|'conflict'|'redundant'|'singular'|'precision';
export type DcResult={ok:false;code:Fault;message:string}|{ok:true;nodes:Map<string,number>;
  branches:Map<string,DcReading>;maxKcl:number;powerError:number;residual:number};
const fail=(code:Fault,message:string):DcResult=>({ok:false,code,message});
const ill=()=>fail('precision','数值尺度或残差超限，无法可靠求解。');

// Equilibrate both dimensions: KCL rows are in amperes, constraint rows
// in volts. No diagonal leakage or arbitrary grounding to mask a nullspace.
function eliminate(matrix:Float64Array[]){
  const n=matrix.length;
  const a=matrix.map(row=>row.slice());
  const scales=new Float64Array(n);
  for(const row of a){
    let s=0;
    for(let j=0;j<n;j++)s=Math.max(s,Math.abs(row[j]));
    if(!s||!Number.isFinite(s))return;
    for(let j=0;j<=n;j++){
      row[j]/=s;
      if(j<n)scales[j]=Math.max(scales[j],Math.abs(row[j]));
    }
  }
  if(scales.some(v=>!v))return;
  for(const row of a)for(let j=0;j<n;j++)row[j]/=scales[j];
  for(let k=0;k<n;k++){
    let pivot=k;
    for(let i=k+1;i<n;i++)if(Math.abs(a[i][k])>Math.abs(a[pivot][k]))pivot=i;
    if(Math.abs(a[pivot][k])<64*Number.EPSILON*n)return;
    [a[k],a[pivot]]=[a[pivot],a[k]];
    for(let i=k+1;i<n;i++){
      if(!a[i][k])continue;
      const m=a[i][k]/a[k][k];
      for(let j=k+1;j<=n;j++)a[i][j]-=m*a[k][j];
    }
  }
  const x=new Float64Array(n);
  for(let i=n-1;i>=0;i--){
    let rhs=a[i][n];
    for(let j=i+1;j<n;j++)rhs-=a[i][j]*x[j];
    x[i]=rhs/a[i][i];
  }
  return x.map((v,i)=>v/scales[i]);
}
export function solveLinear(parts:readonly DcPart[],requested:readonly string[]=[]):DcResult{
  if(parts.length>1024||requested.length>256)return fail('limit','支路或节点超出局部求解上限。');
  const indices=new Map<string,number>(),names=new Set<string>();
  const index=(k:NodeId)=>{
    if(k===null)return -1;
    if(!indices.has(k))indices.set(k,indices.size);
    return indices.get(k)!;
  };
  for(const k of requested)index(k);
  const ideal=(p:DcPart)=>p.type==='V'||p.type==='R'&&p.value===0;
  const constraint=(p:DcPart)=>ideal(p)||p.type==='E';
  const ties=new Map<NodeId,[NodeId,number,string][]>();
  const linked=new Map<NodeId,NodeId[]>();
  for(const p of parts){
    if(!p.id||names.has(p.id)||!Number.isFinite(p.value)||p.type==='R'&&p.value<0||
        !['V','I','G','E','R'].includes(p.type))return fail('invalid','元件重复或参数无效。');
    names.add(p.id);
    const all=p.type==='E'||p.type==='G'?[p.a,p.b,p.plus,p.minus]:[p.a,p.b];
    if(all.some(k=>k!==null&&(typeof k!=='string'||!k)))return fail('invalid','支路节点缺失。');
    all.forEach(index);
    for(const [a,b,sign] of [[p.a,p.b,-1],[p.b,p.a,1]] as const){
      if(ideal(p)){
        const group=ties.get(a)??[];
        group.push([b,sign*p.value,p.id]);ties.set(a,group);
      }
      if(p.type!=='I'&&p.type!=='G'){
        const group=linked.get(a)??[];
        group.push(b);linked.set(a,group);
      }
    }
  }
  const n=indices.size+parts.filter(constraint).length;
  if(n>256)return fail('limit','局部方程超过 256 个未知量，请缩小范围。');
  const known=new Map<NodeId,number>(),walked=new Set<string>();
  let cycle=false;
  for(const start of ties.keys()){
    if(known.has(start))continue;
    const queue=[start];known.set(start,0);
    for(const k of queue)for(const [other,v,id] of ties.get(k)??[]){
      if(walked.has(id))continue;
      walked.add(id);
      const want=known.get(k)!+v;
      if(!Number.isFinite(want))return ill();
      if(known.has(other)){
        if(Math.abs(known.get(other)!-want)>1e-12*Math.max(1,Math.abs(want)))
          return fail('conflict','理想电压约束冲突，检查短接和不同供电电压。');
        cycle=true;
      }else{known.set(other,want);queue.push(other);}
    }
  }
  if(cycle)return fail('redundant','理想电源或短路线构成闭环，支路电流不唯一。');
  if(!parts.some(p=>p.type==='E'||p.type==='G')){
    const reached=new Set<NodeId>([null]);
    for(const k of reached)for(const q of linked.get(k)??[])reached.add(q);
    if(reached.size<=indices.size)return fail('floating','存在没有直流参考的浮空节点，电流源不能代替参考电压。');
  }
  const m=Array.from({length:n},()=>new Float64Array(n+1));
  const stamp=(i:number,j:number,x:number)=>{if(i>=0&&j>=0)m[i][j]+=x;};
  let next=indices.size;
  for(const p of parts){
    const a=index(p.a),b=index(p.b),v=p.value;
    const k=constraint(p)?next++:-1;
    if(k>=0){
      stamp(a,k,1);stamp(b,k,-1);stamp(k,a,1);stamp(k,b,-1);
      if(ideal(p))stamp(k,n,v);
    }
    if(p.type==='R'&&v!==0){
      const g=1/v;
      if(!Number.isFinite(g))return ill();
      stamp(a,a,g);stamp(b,b,g);stamp(a,b,-g);stamp(b,a,-g);
    }else if(p.type==='I'){
      stamp(a,n,-v);stamp(b,n,v);
    }else if(p.type==='E'||p.type==='G'){
      const u=index(p.plus),w=index(p.minus);
      if(p.type==='E'){stamp(k,u,-v);stamp(k,w,v);}
      else{stamp(a,u,v);stamp(a,w,-v);stamp(b,u,-v);stamp(b,w,v);}
    }
  }
  const x=eliminate(m);
  if(!x)return fail('singular','方程奇异或接近奇异，请检查参考点和电源约束。');
  if(x.some(v=>!Number.isFinite(v)))return ill();
  let residual=0;
  for(const row of m){
    let e=-row[n],scale=Math.abs(e);
    for(let i=0;i<n;i++){const v=row[i]*x[i];e+=v;scale+=Math.abs(v);}
    residual=Math.max(residual,Math.abs(e)/Math.max(scale,1e-5));
  }
  const nodes=new Map([...indices].map(([k,i])=>[k,x[i]]));
  const get=(k:NodeId)=>k===null?0:nodes.get(k)!;
  const branches=new Map<string,DcReading>(),balances=new Map<NodeId,[number,number]>();
  let watts=0,power=0,maxKcl=0;
  next=indices.size;
  for(const p of parts){
    const volts=get(p.a)-get(p.b);
    const amps=constraint(p)?x[next++]:p.type==='I'?p.value:
      p.type==='G'?p.value*(get(p.plus)-get(p.minus)):volts/p.value;
    if(!Number.isFinite(volts*amps))return ill();
    branches.set(p.id,{volts,amps,watts:volts*amps});
    watts+=volts*amps;power+=Math.abs(volts*amps);
    for(const [k,i] of [[p.a,amps],[p.b,-amps]] as const){
      const [e,s]=balances.get(k)??[0,0];
      balances.set(k,[e+i,s+Math.abs(i)]);
    }
  }
  for(const [error,sum] of balances.values()){
    maxKcl=Math.max(maxKcl,Math.abs(error));
    if(Math.abs(error)>1e-11+1e-7*sum)return ill();
  }
  if(!(residual<=1e-8)||!(Math.abs(watts)<=1e-10+1e-7*power))return ill();
  return {ok:true,nodes,branches,maxKcl,powerError:Math.abs(watts),residual};
}

