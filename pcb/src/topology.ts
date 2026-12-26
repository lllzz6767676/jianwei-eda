import type {Study,Net,End,Signal,Role} from './study';
import type {Part} from './model';

// Only refine how a net is explained. The EDA pair and the pad-to-net assignments
// remain on the original board even when electrical function takes precedence.
const usbPort=(p:Part)=>/USB|TYPE[-_ ]?C/i.test([p.ref,p.footprint,p.model,p.value].join(' '));
const canBus=/^CAN[_-]?\d*[_-]?[HL]$/i;
const bareUSB=/^D[PMN]$/i;
const sameChannel=/^(?:(?:\w+_)?(?:USB|OTG)(?:[_-][A-Z0-9]+)*[_-]?D[PMN+-]|D[+-])$/i;
const resistor=(p:Part)=>p.pads.length===2&&(/^R\d/i.test(p.ref)||/^R\d{4}/i.test(p.footprint)||/^RES[_-]/i.test(p.model));
const cap=(p:Part)=>p.pads.length===2&&/^C\d/i.test(p.ref);
const active=(e:End)=>!e.part.assembly;
function mark(n:Net,kind:Signal){
  if(n.kind!==kind){n.kind=kind;n.inferredKind=true;}
}
function inferPairs(s:Study){
  const names=new Map<string,Net[]>();
  for(const n of s.nets.values()){
    const k=n.name.toUpperCase();
    const group=names.get(k)||[];group.push(n);names.set(k,group);
  }
  for(const a of s.nets.values()){
    if(a.pair||!a.ends.length)continue;
    const key=a.name.toUpperCase(),last=key.slice(-1),prefix=key.slice(0,-1);
    const can=canBus.test(key),bare=bareUSB.test(key);
    // A short prefix on a USB segment (for example, behind a series
    // resistor) is not by itself sufficient to infer a pair.
    const segmented=!sameChannel.test(key)&&/^[A-Z0-9_]{1,12}D\+$/.test(key);
    if(!(can||bare||sameChannel.test(key)||segmented))continue;
    // Start only at positive polarity. Never choose arbitrarily between DN and DM.
    const suffixes=can&&last==='H'?['L']:last==='+'?['-']:last==='P'?['N','M']:[];
    const choices=suffixes.flatMap(end=>names.get(prefix+end)||[]);
    if(choices.length!==1||names.get(key)?.length!==1)continue;
    const b=choices[0];
    if(b.pair||!b.ends.length||![a,b].every(n=>['普通','差分'].includes(n.kind)))continue;
    if(bare&&!a.ends.some(e=>s.role(e.part)==='port'&&usbPort(e.part)&&s.for(e.part).includes(b)))continue;
    if(segmented){
      const port=(x:Net,y:Net)=>x.ends.some(e=>active(e)&&s.role(e.part)==='port'&&usbPort(e.part)&&s.for(e.part).includes(y));
      if(!port(a,b)){
        const remote=(x:Net)=>x.ends.flatMap(e=>active(e)&&resistor(e.part)?s.for(e.part).filter(t=>t!==x):[]);
        const plus=remote(a),minus=remote(b);
        if(plus.length!==1||minus.length!==1||!plus[0].name.endsWith('D+')||
          plus[0].name.slice(0,-1)+'-'!==minus[0].name||!port(plus[0],minus[0])||
          !a.ends.some(e=>active(e)&&['mcu','chip'].includes(s.role(e.part))&&s.for(e.part).includes(b)))continue;
      }
    }
    if(can&&!a.ends.some(e=>s.for(e.part).includes(b)))continue;
    a.pair=b.name;b.pair=a.name;a.inferredPair=b.inferredPair=true;
    a.kind=b.kind='差分';
  }
}
export function identifyCircuits(s:Study){
  const role=(e:End)=>s.role(e.part);
  const connected=(n:Net,r:Role)=>n.ends.some(e=>active(e)&&role(e)===r);
  const other=(e:End,n:Net)=>s.for(e.part).find(t=>t!==n);
  inferPairs(s);
  for(const n of s.nets.values()){
    // A supply-looking name may actually label an isolated divider midpoint.
    // Require both resistors and a single controller. Never reclassify a shared rail.
    const detect=/^(?:V_?)?BAT(?:T|TERY)?[_-](?:DET|SENSE|MON)$/i.test(n.name);
    if(!detect&&!/^(?:V_?BAT|BATTERY)$/i.test(n.name)||n.ends.some(e=>!active(e))||n.pair)continue;
    const shunts=detect?n.ends.filter(e=>cap(e.part)&&other(e,n)?.kind==='地'): [];
    if(n.ends.length-shunts.length!==3)continue;
    const legs=n.ends.filter(e=>resistor(e.part));
    if(legs.length!==2||!connected(n,'mcu'))continue;
    const ends=legs.map(e=>other(e,n));
    if(ends.some(t=>t?.kind==='地')&&ends.some(t=>t?.kind==='供电'&&t.ends.length>2)){
      n.sample=true;mark(n,'模拟');
    }
  }
  for(const p of s.board.parts){
    if(p.assembly)continue;
    const ns=s.for(p);
    if(s.role(p)==='crystal'){
      const pins=ns.filter(n=>!['地','供电'].includes(n.kind));
      if(pins.length===2&&pins.every(n=>n.ends.some(e=>active(e)&&e.part!==p))){
        const sameIC=pins[0].ends.some(e=>active(e)&&['mcu','chip','rtc','radio'].includes(role(e))&&s.for(e.part).includes(pins[1]));
        for(const n of pins)if((n.kind==='普通'&&(sameIC||pins.some(q=>q.kind==='晶振')))||
          (n.kind==='差分'&&sameIC&&pins.some(m=>m.name===n.pair)))mark(n,'晶振');
      }
    }
    if(/^ESP32-S3/i.test(p.model)&&['mcu','radio'].includes(s.role(p))){
      const en=ns.find(n=>/^(?:SW_)?EN$/i.test(n.name));
      if(en&&['普通','数字'].includes(en.kind)&&en.ends.some(e=>active(e)&&resistor(e.part)&&other(e,en)?.kind==='供电'))mark(en,'复位');
    }
    if(/^FD6288/i.test(p.model)){
      for(const phase of ['A','B','C']){
        const at=(prefix:string)=>ns.find(n=>n.name.toUpperCase()===prefix+'_'+phase);
        const vs=at('VS'),vb=at('VB');
        if(!vs||!vb||vs===vb)continue;
        const fetEnds=vs.ends.filter(e=>active(e)&&/^Q\d/i.test(e.part.ref));
        if(new Set(fetEnds.map(e=>e.part)).size<2)continue;
        const capacitors=vb.ends.filter(e=>active(e)&&cap(e.part)&&other(e,vb)===vs);
        if(capacitors.length!==1)continue;
        vs.bridgeSwitch=true;mark(vs,'开关节点');
        vb.boot={ic:vb.ends.find(e=>e.part===p)!,cap:capacitors[0],sw:vs.name};mark(vb,'自举');
        for(const signal of ['HO','LO']){
          const n=at(signal);
          if(!n||n.ends.length!==2||n.kind!=='普通')continue;
          const r=n.ends.find(e=>active(e)&&resistor(e.part)),to=r&&other(r,n);
          if(!r||!to||to.kind!=='普通'||to.ends.length!==2)continue;
          const fet=to.ends.find(e=>active(e)&&fetEnds.some(v=>e.part===v.part));
          if(!fet)continue;
          // Only follow a high-side return when this FET also touches
          // the supply rail and the shared phase reaches the same driver.
          const floating=signal==='HO'&&s.for(fet.part).some(t=>t.kind==='供电')?
            vs.ends.find(e=>e.part===p):undefined;
          n.gate=to.gate={driver:n.ends.find(e=>e.part===p)!,resistor:r,fet,floating,side:phase+' 相'+(signal==='HO'?'高侧':'低侧')};
          mark(n,'数字');mark(to,'数字');
        }
      }
    }
    if(s.role(p)!=='buck')continue;
    for(const n of ns)if(/^(?:SW|LX)[_-]\d+V\d*$/i.test(n.name)&&connected(n,'coil')&&n.kind==='普通')mark(n,'开关节点');
    // Unlabelled nets qualify only with a single direct inductor path to a known rail.
    const sw=ns.filter(n=>/^(?:\$\d+N\d+|N\$\d+)$/i.test(n.name)&&n.ends.some(e=>active(e)&&role(e)==='coil'&&other(e,n)?.kind==='供电'));
    if(sw.length===1&&sw[0].kind==='普通'&&!ns.some(n=>n.kind==='开关节点'))mark(sw[0],'开关节点');
    const switches=ns.filter(n=>n.kind==='开关节点'&&connected(n,'coil'));
    if(!switches.length)continue;
    for(const n of ns){
      const ic=n.ends.find(e=>e.part===p);
      if(!ic)continue;
      const fbName=/^FB[-_]\d+V\d*$/i.test(n.name);
      if(fbName&&n.kind==='普通'&&n.ends.some(e=>active(e)&&resistor(e.part)))mark(n,'反馈');
      if(/^(?:BOOT|BST|BS)(?:\d*|[_-]\d+V\d*)$/i.test(n.name)&&['普通','数字'].includes(n.kind)){
        const paths=n.ends.filter(active).flatMap<{cap:End;sw:string;series?:End}>(e=>{
          const mid=other(e,n);
          if(!mid)return [];
          if(cap(e.part)&&switches.includes(mid))return [{cap:e,sw:mid.name,series:undefined}];
          if(!resistor(e.part)||mid.ends.length!==2||mid.kind!=='普通')return [];
          const c=mid.ends.find(q=>active(q)&&cap(q.part));
          const sw=c&&other(c,mid);
          return c&&sw&&switches.includes(sw)?[{cap:c,sw:sw.name,series:e}]:[];
        });
        if(paths.length===1){
          n.boot={ic,...paths[0]};mark(n,'自举');
          const mid=paths[0].series&&other(paths[0].series,n);
          if(mid){mid.boot=n.boot;mark(mid,'自举');}
        }
      }
      if(/^COMP\d*$/i.test(n.name)&&n.kind==='普通'&&n.ends.some(e=>cap(e.part)||resistor(e.part)))mark(n,'反馈');
      if(n.kind!=='反馈'&&!(n.kind==='普通'&&/^\$\d+N\d+$/i.test(n.name)))continue;
      const legs=n.ends.filter(e=>active(e)&&resistor(e.part));
      if(legs.length===1&&n.kind==='反馈'&&n.ends.length===2){
        const tap=legs[0],mid=other(tap,n);
        if(mid?.kind==='普通'&&mid.ends.length===3){
          const arms=mid.ends.filter(e=>active(e)&&resistor(e.part)&&e.part!==tap.part);
          const lo=arms.find(e=>other(e,mid)?.kind==='地'),hi=arms.find(e=>other(e,mid)?.kind==='供电');
          const rail=hi&&other(hi,mid);
          if(rail&&lo&&hi&&switches.some(t=>t.ends.some(e=>active(e)&&role(e)==='coil'&&other(e,t)===rail))){
            mid.divider=n.divider={ic,hi,lo,tap,rail:rail.name};mark(mid,'反馈');
          }
        }
      }
      if(legs.length!==2)continue;
      const lo=legs.find(e=>other(e,n)?.kind==='地'),hi=legs.find(e=>e!==lo);
      if(!lo||!hi)continue;
      const step=other(hi,n);
      if(!step)continue;
      const upper=step.kind==='普通'&&step.ends.length===2?step.ends.find(e=>active(e)&&e.part!==hi.part&&resistor(e.part)):undefined;
      const rail=upper?other(upper,step):step;
      if(!rail||rail.kind!=='供电')continue;
      const output=switches.some(t=>t.ends.some(e=>active(e)&&role(e)==='coil'&&other(e,t)===rail));
      if(!output&&!/^FB\d*$/i.test(n.name))continue;
      n.divider={hi,lo,ic,rail:rail.name,upper};mark(n,'反馈');
      if(upper){step.divider=n.divider;mark(step,'反馈');}
    }
  }
}
