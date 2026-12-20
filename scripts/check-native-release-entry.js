const real = eda;
const fixture = __NATIVE_FIXTURE__;
const rawViewer = fixtureViewer();
const phase = fixtureStep();
const state = { views: [], frames: [], dialogs: [], confirmations: [], networkCalls: 0 };
let nextConfirmation;
let receive;
let exported;
let selectedNativePart;
const transient = new Map();
const listenerIds = ['reader-selection', 'reader-schematic-change'];
const listeners = new Set();
const insist = (value, message) => { if (!value) throw new Error(message); };
const pause = () => new Promise(resolve => setTimeout(resolve, 90));
async function step(label, action, ms = 6500) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(action),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label + ' 超时')), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
async function until(read, message) {
  for (let i = 0; i < (fixture.v2 ? 115 : 55); i++) {
    const result = await read();
    if (result) return result;
    await pause();
  }
  throw new Error(message + (state.views.at(-1)?.notice || ""));
}
async function assertFixture() {
  const [project, page] = await step('确认当前项目和图页', () =>
    Promise.all([real.dmt_Project.getCurrentProjectInfo(), real.dmt_Schematic.getCurrentSchematicPageInfo()]));
  insist(project?.uuid === fixture.projectId && page?.uuid === fixture.pageId, '只允许操作测试项目与测试图页');
}
const adapter = {
  sys_Storage: {
    getExtensionUserConfig: key => transient.get(key),
    setExtensionUserConfig: (key, value) => { transient.set(key, value); return true; },
  },
  sys_MessageBus: {
    subscribe(topic, handler) {
      if (topic.startsWith('jianwei-workspace:')) return { cancel() {} };
      insist(topic === 'schematic-reader:request', '无法识别点读消息主题');
      receive = handler;
      return { cancel() { receive = undefined; } };
    },
    publish(topic, view) { if (topic === 'schematic-reader:view') state.views.push(view); },
  },
  sch_Event: {
    isEventListenerAlreadyExist: id => listeners.has(id),
    addMouseEventListener: id => listeners.add(id),
    addPrimitiveEventListener: id => listeners.add(id),
    removeEventListener: id => listeners.delete(id),
  },
  // Native selection is separately exercised through the SDK. The CLI may have a ready
  // canvas but still supply no selections, so dispatch the exact native component here.
  sch_SelectControl: {
    getAllSelectedPrimitives: async () => selectedNativePart ? [selectedNativePart] : [],
  },
  sys_IFrame: {
    openIFrame(url, width, height, id) { state.frames.push({ url, width, height, id }); return true; },
    closeIFrame: async () => true,
    showIFrame: async () => true,
  },
  sys_Dialog: {
    showInformationMessage(message) { state.dialogs.push(String(message)); },
    showConfirmationMessage(message, title, confirm, cancel, callback) {
      insist(typeof nextConfirmation === 'boolean', '未配置这次确认的预期选择');
      state.confirmations.push({ message, title, confirm, cancel, proceeded: nextConfirmation });
      const choice = nextConfirmation;
      nextConfirmation = undefined;
      callback(choice);
    },
  },
  sys_FileSystem: {
    getExtensionFile: file => file === '/viewer/project.html' ? new Blob([rawViewer]) : undefined,
    async saveFile(blob, file) { exported = { file, html: await blob.text() }; return true; },
  },
  sys_Window: { open() { throw new Error('专项测试禁用外部窗口'); } },
};
const auditedNamespaces = ['sys_FileManager', 'dmt_Project', 'dmt_Schematic', 'dmt_EditorControl', 'sch_SelectControl', 'sch_Primitive',
  'sch_PrimitiveComponent', 'sch_PrimitiveAttribute', 'sch_PrimitiveWire', 'sch_ManufactureData', 'sch_Net', 'sch_Netlist'];
const guardedEda = { ...Object.fromEntries(auditedNamespaces.map(name => [name, real[name]])), ...adapter };
if(fixture.verifyAssembly){
  state.writes=0;
  guardedEda.sch_PrimitiveComponent={
    getAll:(...args)=>real.sch_PrimitiveComponent.getAll(...args),
    delete:()=>{state.writes++;throw Error('装配演示禁止写入');}
  };
}
const denyNetwork = () => { state.networkCalls++; throw new Error('专项测试禁用扩展 HTTP'); };
const extension = (function (eda, fetch) {
__NATIVE_PACKAGE_ENTRY__
  return edaEsbuildExportName;
})(guardedEda, denyNetwork);
const handlers = Object.keys(extension).sort();
insist(['activate', 'openReader', 'closeReader', 'exportProjectHtml'].every(key => typeof extension[key] === 'function'),
  '正式包入口不完整');
extension.activate();
await assertFixture();
const readParts = async () => (await step('读取原生器件', () => real.sch_PrimitiveComponent.getAll())).filter(p => p.getState_Designator());
const selected = [];
async function select(ref) {
  await assertFixture();
  await step('关闭上次点读入口', () => extension.closeReader());
  const matches = (await readParts()).filter(p => p.getState_Designator() === ref);
  insist(matches.length === 1 || (phase === 'uno' && matches.length > 0), '无法选中 ' + ref + '（' + matches.length + ' 个图符）');
  selectedNativePart = matches[0];
  const id = selectedNativePart.getState_PrimitiveId();
  const offset = state.views.length;
  await step('开启正式包点读 ' + ref, () => extension.openReader(), 9500);
  const view = await until(() => state.views.slice(offset).find(v => v.analysis?.selected?.target === ref), '点读未返回 ' + ref);
  insist(listeners.has('reader-selection'), '点读未请求注册鼠标事件');
  const info = view.analysis.selected;
  if (view.impact) {
    insist(view.impact.refs.length === 1 && view.impact.refs[0] === ref, '通路预演串用了上一次选择');
    const target = view.assemblyReview?.options?.find(p=>p.ref===ref)?.id;
    if (target) insist(view.impact.changes.every(c=>c.before.parts.includes(target)&&!c.after?.parts.includes(target)), '预演前后器件归属错误');
  }
  if (!selected.length && (phase==='inspect'||phase==='uno')) {
    const start=state.views.length;
    receive({action:'guide'});
    const data=await until(()=>state.views.slice(start).find(v=>v.guideData)?.guideData,'正式包未返回只读导读');
    insist(data.components.some(p=>p.ref===ref)&&data.nets.length===view.analysis.board.netCount,'导读快照与选中图纸不一致');
    insist(!state.confirmations.length,'导读意外唤起改图确认');
    state.guide={components:data.components.length,nets:data.nets.length};
  }
  selected.push({
    ...(view.impact ? { impact: {refs:view.impact.refs, paths:view.impact.changes.length,
      states:view.impact.changes.map(c=>c.state),limited:view.impact.limited} } : {}),
    ref, title: view.card.title, topology: info.branchEvidence?.topology ?? null, componentCount: view.analysis.board.componentCount,
    netCount: view.analysis.board.netCount, endpoints: view.card.endpoints, selectedPins: info.branchEvidence?.path?.pins ?? null,
    ...(phase === 'uno' ? { engineer: view.card.engineer, beginner: view.card.beginner, evidence: view.card.evidence,
      packageSummary: info.packageSummary, citedNets: info.nets.filter(n => /^(?:N\$3|IO[01]|M8(?:RXD|TXD)) =/.test(n.line)) } : {}),
  });
  return { id, view, info };
}
const pinNet = async (ref, pin) => {
  const file = await step('重读真实网表', () => real.sch_ManufactureData.getNetlistFile('native-reader-fixture', 'JLCEDA'));
  const body = JSON.parse(await file.text());
  return Object.values(body.components).find(row => row.props?.Designator === ref)?.pinInfoMap?.[pin]?.net;
};
try {
  const summary = () => ({ phase, handlers, selected, guide:state.guide, nativeDocumentReady: true,
    extensionNetworkRequests: state.networkCalls, frames: state.frames, messages: state.dialogs });
  if (phase === 'uno') {
    if(fixture.verifyAssembly){
      const read=async()=>JSON.stringify(Object.values(JSON.parse(await (await real.sch_ManufactureData.getNetlistFile('review','JLCEDA')).text()).components)
        .map(c=>JSON.stringify([c.props.Designator,Object.values(c.pinInfoMap||{}).map(p=>[p.number,p.net]).sort()])).sort());
      const before=await read(),guard=[],cards=[];
      for(const ref of ['U5','RN4','ON']){
        const {view}=await select(ref);
        const {token,options}=view.assemblyReview;
        const custom=ref==='ON', start=state.views.length;
        const chosen=custom?['ON','RN4'].map(r=>options.find(p=>p.ref===r).id):undefined;
        receive({action:'remove',token,scope:custom?'custom':'part',chosen});
        const message=await until(()=>state.views.slice(start).find(v=>v.notice?.includes('拦截')&&v.notice.includes(custom?'RN4':ref))?.notice,'未拦截 '+ref);
        await pause();await pause();
        guard.push({ref,scope:custom?'ON + RN4':ref,message,unchanged:before===await read()});
        cards.push({ref,plan:view.card.assembly});
      }
      insist(!state.writes&&!state.confirmations.length&&guard.every(r=>r.unchanged),'保护未生效');
      return {...summary(),guard,cards,writes:state.writes,confirmations:state.confirmations.length};
    }
    if(fixture.verifyStages){
      const u=(await select('U5')).view.card;
      insist(u.lesson?.stage?.compare?.threshold===6.6&&/RN1A.*RN1B.*6\.6 V.*SCK.*RN2A/.test(u.engineer),'双路运放证据不完整 '+u.engineer);
      const sw=(await select('T1')).view.card;
      insist(sw.lesson?.stage?.key===u.lesson.stage.key&&/USBVCC.*\+5V.*U5.*GATE_CMD/.test(sw.beginner),'开关管未追溯到比较输出 '+sw.beginner);
    }
    const pack = await select('RN4');
    insist(/A、B 通道连接串口.*保留整个 RN4/.test(pack.view.card.engineer), '实际原生入口未认出整颗排阻串口通道');
    const lamp = await select('ON');
    insist(/C、D 通道并联.*等效 500 Ω/.test(lamp.view.card.engineer) && /只留空 ON/.test(lamp.view.card.beginner), '实际原生入口未算出并联支路和留空范围');
    insist(lamp.info.nets.some(n => /^N\$3 =/.test(n.line) && /TP_ONL\.X/.test(n.line) && /ON\.A/.test(n.line)), '实际原生入口未读出测试点');
    return summary();
  }
  if (phase === 'inspect') {
    const original = await select('R14');
    insist(original.info.branchEvidence?.topology === 'gpio-source', '初始 R14 未识别为 GPIO 源电流支路');
    insist(await pinNet('R14', '2') === 'PC13', '初始 R14.2 未接 PC13');
    if (fixture.checkRemovalNotice) {
      insist(original.view.card.assembly?.designIssue?.includes('PC13'), '点读未显示手册限制');
      const control = await select('R12');
      insist(control.view.card.assembly?.role === 'enable-bias' && control.view.card.beginner.includes('LDO1'), '稳压器使能脚没有同时反映在点读和装配建议里');
      const cc = await select('R9');
      insist(cc.view.card.assembly?.role === 'usb-cc', '没有认出 USB-C 识别电阻');
    }
    const supply = await select('R13');
    insist(supply.info.branchEvidence?.topology === 'supply', 'R13 未识别为电源指示支路');
    const capacitor = await select('C6');
    insist(capacitor.info.nets.some(n => /\b3V3\b/.test(n.line)) && capacitor.info.nets.some(n => /\bGND\b/.test(n.line)),
      'C6 网表未读出 3V3 与 GND');
    return summary();
  }
  if (phase === 'rewire') {
    await assertFixture();
    insist(await pinNet('R14', '2') === 'PC13', '改线前 R14.2 已离开 PC13');
    const stub = (await real.sch_PrimitiveWire.getAll()).find(wire => wire.getState_PrimitiveId() === 'e1785');
    insist(stub?.getState_Net() === 'PC13', '未找到历史核对的 PC13 走线段 e1785');
    let oldPlan,staleDecision;
    if(fixture.v2){
      await select('R14');
      receive({action:'plan-scan'});
      oldPlan=await until(()=>state.views.find(v=>v.planning)?.planning,'改线前扫描无返回');
    }
    const prior = await pinNet('R14', '1');
    await real.sch_PrimitiveWire.modify(stub.getState_PrimitiveId(), { net: '3V3' });
    await until(async () => await pinNet('R14', '2') === '3V3', '改线后宿主网表未出现预期变更');
    insist(await pinNet('R14', '1') === prior, '改线意外变化了 R14.1');
    if(oldPlan){
      const id=oldPlan.components.find(c=>['R14','LED1'].includes(c.ref)).id;
      receive({action:'plan-delete',token:oldPlan.token,choices:[{id,intent:{goal:'omit',noDebug:true,noAcceptance:true}}]});
      staleDecision=await until(()=>state.views.find(v=>v.notice?.includes('原理图或装配选择已变化'))?.notice,'未拦截旧方案');
      insist(!state.confirmations.length&&await pinNet('R14','2')==='3V3','旧方案进入了写入流程');
    }
    const rewired = await select('R14');
    insist(rewired.info.branchEvidence?.topology === 'supply', '改单脚后点读未更新支路用途');
    if (fixture.checkRemovalNotice) insist(!rewired.view.card.assembly?.designIssue && !rewired.view.card.beginner.includes('PC13'), '改线后仍显示旧的手册限制');
    return { ...summary(), staleDecision, rewire: { performed: true, from: 'PC13', to: '3V3', otherPinUnchanged: true } };
  }
  if (phase === 'delete' || phase === 'delete-feature' || phase === 'trim-port') {
    const port = phase === 'trim-port';
    const feature = phase === 'delete-feature'||port;
    const scope = feature ? 'feature' : 'part';
    const expectedRemoved = port ? ['J3'] : feature ? ['R14', 'LED1'] : ['R14'];
    const target = await select(expectedRemoved[0]);
    if(port)insist(target.view.card.assembly?.keepPort==='J2','没有核对出第二个并联接口 '+target.view.card.engineer);
    const token = target.view.assemblyReview?.token;
    insist(token && receive, '无法定位实际菜单绑定的装配操作');
    const before = (await readParts()).map(p => p.getState_Designator()).sort();
    insist(expectedRemoved.every(ref => before.includes(ref)), '删除前缺少预期位号');
    async function readWiring() {
      const file = await real.sch_ManufactureData.getNetlistFile('native-reader-function-removal', 'JLCEDA');
      const parts = Object.values(JSON.parse(await file.text()).components);
      const refs = parts.map(part => part.props.Designator).sort();
      const keptPins = parts.filter(part => !expectedRemoved.includes(part.props.Designator)).flatMap(part =>
        Object.entries(part.pinInfoMap || {}).map(([pin, data]) => JSON.stringify([part.props.Designator, pin, data.net ?? null]))).sort();
      const pins = parts.flatMap(part => Object.entries(part.pinInfoMap || {}).map(([pin,data]) =>
        JSON.stringify([part.props.Designator,pin,data.net??null]))).sort();
      return { refs, keptPins, pins };
    }
    const originalWiring = await readWiring();
    let request={ action:'remove', token, scope };
    if (fixture.v2 && feature) {
      receive({action:'plan-scan'});
      const plan=await until(()=>state.views.find(v=>v.planning)?.planning,'未收到整板扫描');
      const id=plan.components.find(c=>expectedRemoved.includes(c.ref))?.id;
      insist(id&&plan.editable.includes(id),'候选不在当前图页');
      request={action:'plan-delete',token:plan.token,choices:[{id,intent:{goal:'omit',noDebug:true,noAcceptance:true,...(port?{portIndependent:true,portAccessible:true}:{})}}]};
    }
    nextConfirmation = false;
    receive(request);
    await until(() => state.confirmations[0], '删件取消未进入确认流程');
    insist(expectedRemoved.every(ref => state.confirmations[0].message.includes(ref)), '确认框缺少待删位号');
    if(fixture.v2)await until(()=>state.views.some(v=>v.notice==='已取消删除。'),'没有取消提示');
    await pause();
    const cancelled = (await readParts()).map(p => p.getState_Designator()).sort();
    insist(JSON.stringify(cancelled) === JSON.stringify(before), '取消操作意外改变器件清单');
    await assertFixture();
    nextConfirmation = true;
    const noticeStart = state.views.length;
    receive(request);
    await until(() => state.confirmations[1], '确认删件未进入确认流程');
    insist(expectedRemoved.every(ref => state.confirmations[1].message.includes(ref)), '执行前的确认框缺少待删位号');
    const after = await until(async () => {
      const remaining = (await readParts()).map(p => p.getState_Designator()).sort();
      return expectedRemoved.some(ref => remaining.includes(ref)) ? undefined : remaining;
    }, '确认后实际原理图仍含待删器件');
    insist(JSON.stringify(after) === JSON.stringify(before.filter(ref => !expectedRemoved.includes(ref))), '其他位号意外变化');
    await assertFixture();
    await until(async () => (await pinNet(expectedRemoved[0],'2')) === undefined, '实际宿主网表仍包含被删除的器件');
    const postCheck = fixture.checkRemovalNotice ? await until(
      () => state.views.slice(noticeStart).map(v => v.notice).find(s => s && /已核对其余|删除后复查异常|删除后未能/.test(s)),
      '未收到插件自己的删除复查结果') : undefined;
    if (fixture.checkRemovalNotice) insist(postCheck.includes('未发现计划外变化'), postCheck);
    const finalWiring = await readWiring();
    // EAGLE import also draws numbered supply/ground symbols with no BOM row.
    // Verify those separately and compare the complete page and netlist deltas.
    const labels=port?before.filter((ref,i)=>!originalWiring.refs.includes(ref)||before.indexOf(ref)!==i):[];
    // Both units of the EAGLE drawing frame share a designator. Match their
    // exact multiplicity on the page before and after, including restoration.
    insist(labels.every(ref=>/^(GND|SUPPLY)\d+$/.test(ref)||ref==='FRAME1'&&
      originalWiring.refs.includes(ref)&&before.filter(r=>r===ref).length===2), '出现未知的图页专有图元');
    insist(JSON.stringify([...originalWiring.refs,...labels].sort()) === JSON.stringify(before) &&
      JSON.stringify([...finalWiring.refs,...labels].sort()) === JSON.stringify(after) &&
      JSON.stringify(originalWiring.refs.filter(ref=>!expectedRemoved.includes(ref)))===JSON.stringify(finalWiring.refs),
      '原生网表与图页位号不一致 '+JSON.stringify({before,after,orig:originalWiring.refs,final:finalWiring.refs}));
    insist(originalWiring.keptPins.length && JSON.stringify(originalWiring.keptPins) === JSON.stringify(finalWiring.keptPins),
      '余下器件有引脚的网络发生变化');
    let restored;
    if(fixture.v2) {
      const backup=await until(()=>state.views.slice(noticeStart).find(v=>v.recovery?.ready)?.recovery,'缺少删除前备份');
      insist(JSON.stringify([...backup.refs].sort())===JSON.stringify([...expectedRemoved].sort()),'恢复清单不符');
      const restore={action:'restore',token:backup.token};
      nextConfirmation=false;receive(restore);
      await until(()=>state.views.some(v=>v.notice==='已取消恢复。'),'未收到取消恢复结果');
      insist(JSON.stringify(await readWiring())===JSON.stringify(finalWiring),'取消恢复改变了接线');
      await assertFixture();
      nextConfirmation=true;receive(restore);
      const notice=await until(()=>state.views.find(v=>v.notice?.startsWith('已恢复 '))?.notice,'恢复后未通过插件检查');
      const actual=await readWiring();
      insist(JSON.stringify(actual)===JSON.stringify(originalWiring),'恢复后原生引脚网名不同');
      insist(JSON.stringify((await readParts()).map(p=>p.getState_Designator()).sort())===JSON.stringify(before),'恢复后位号不符');
      restored={notice,components:actual.refs.length,pins:actual.pins.length,unchangedWhenCancelled:true,boardPlan:feature};
    }
    return { ...summary(), restored, confirmation: { dialogs: state.confirmations, postCheck, before, afterCancel: cancelled,
      afterConfirm: after, netlistAfter: finalWiring.refs, removed: expectedRemoved, retainedPinsChecked: finalWiring.keptPins.length,
      unchangedWhenCancelled:true, retained:feature ? undefined : 'LED1' } };
  }
  insist(phase === 'export' || phase === 'export-original', '未知验收环节');
  await assertFixture();
  await extension.exportProjectHtml();
  insist(exported?.html?.length > 30000, '实际原理图导出未返回完整 HTML');
  return { ...summary(), exported };
} finally {
  await step('释放测试点读入口', () => extension.closeReader());
  insist(listenerIds.every(id => !listeners.has(id)), '点读退出后残留测试监听');
}

// Keep the variable-length test payload after the unmodified extension JS.
// Otherwise changing only the phase can move all UTF-8 source boundaries in
// long CLI invocations, which the desktop host may then fail to parse.
function fixtureStep() { return __NATIVE_PHASE__; }
function fixtureViewer() { return __NATIVE_VIEWER__; }
