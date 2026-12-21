const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs, promisify } = require('node:util');
const { gzipSync } = require('node:zlib');
const JSZip = require('jszip');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const qwiic=process.argv.includes('--qwiic');
const upstream = qwiic?'examples/field-boards/qwiic-tmp117/Sparkfun_TMP117_Qwiic.sch':'examples/uno-rev3/A000066-cad-files.zip';
const payload = 'A000066-cad-files/UNO-TH_Rev3e.sch';
const run = promisify(execFile);
const sha = input => createHash('sha256').update(input).digest('hex');
const relative = file => path.relative(root, file);

async function main({ eda, out, packagePath, expectedSha }) {
  const tool = eda || process.env.READER_EDA || (process.platform === 'win32' ? 'lceda-pro.exe' : 'lceda-pro');
  const cli = async (...args) => {
    let stdout;
    try { ({ stdout } = await run(tool, args, { windowsHide: true, timeout: 150000, maxBuffer: 16 * 1024 * 1024 })); }
    catch (error) {
      stdout = error.stdout;
      if (!stdout?.trimStart().startsWith('{')) throw new Error('CLI 执行失败，' + args[0]);
    }
    const out = JSON.parse(stdout.trim());
    if (!out.ok) throw new Error(out.error?.message || 'EDA 端无结果');
    return out.value;
  };
  const { mode } = await cli('mode', 'query');
  assert(['OFFLINE', 'HALF_OFFLINE'].includes(mode), '当前客户端不支持隔离的本地文件夹导入');
  const archive = packagePath && await fs.readFile(packagePath);
  const packageSha256 = archive && sha(archive);
  if (expectedSha) assert.equal(packageSha256, expectedSha.toLowerCase(), '与冻结包 SHA-256 不一致');
  const allBefore = await cli('session', 'list');
  const aliveBefore = allBefore.filter(s => s.status === 'alive');
  const source = await fs.readFile(path.join(root, upstream));
  const eagle = qwiic?source:await (await JSZip.loadAsync(source)).file(payload).async('nodebuffer');
  await fs.mkdir(out, { recursive: true });
  const directory = await fs.mkdtemp(path.join(out, qwiic?'sensor-eagle-':'arduino-eagle-'));
  const fixture = path.join(directory, 'fixture');
  await fs.mkdir(fixture);
  const program = path.join(directory, qwiic?'read-original-sensor.js':'read-original-uno.js');
  const inflate = await esbuild.build({
    stdin: { contents: "export { ungzip } from 'pako';", resolveDir: root },
    bundle: true, platform: 'browser', format: 'iife', globalName: 'NativeQaInflater', minify: true, write: false,
  });
  await fs.writeFile(program, [
    'if (await eda.dmt_Project.getCurrentProjectInfo()) throw Error("当前会话并非新建验收会话");',
    inflate.outputFiles[0].text,
    'const zipped = Uint8Array.from(atob(' + JSON.stringify(gzipSync(eagle).toString('base64')) + '), c => c.charCodeAt(0));',
    'const bytes = NativeQaInflater.ungzip(zipped);',
    'const source = new File([bytes], '+JSON.stringify(qwiic?'TMP117-original.sch':'Arduino-UNO-Rev3-original.sch')+');',
    'const imported = await eda.sys_FileManager.importProjectByProjectFile(source, "EAGLE", undefined,',
    '  {operation:"Offline Client Local Path",folderPath:' + JSON.stringify(fixture.replaceAll('\\', '/')) + '});',
    'if (!imported?.uuid || !await eda.dmt_Project.openProject(imported.uuid)) throw Error("原厂 EAGLE 原理图未能导入");',
    'await eda.dmt_Project.waitForReady(imported.uuid, 15000);',
    'const project = await eda.dmt_Project.getCurrentProjectInfo();',
    'if (project?.uuid !== imported.uuid) throw Error("导入后未打开独立测试图");',
    'const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();',
    'if (!pages?.length) throw Error("原理图图页缺失");',
    'const page = pages[0];',
    'if (!await eda.dmt_EditorControl.waitForDocumentReady(await eda.dmt_EditorControl.openDocument(page.uuid))) throw Error("未完成图页加载");',
    'const file = await eda.sch_ManufactureData.getNetlistFile("Arduino-UNO-original", "JLCEDA");',
    'const data = JSON.parse(await file.text());',
    qwiic?'const primitives = (await eda.sch_PrimitiveComponent.getAll()).map(p=>({ref:p.getState_Designator(),type:p.getState_PrimitiveType()})).filter(p=>p.ref);':
    'const primitives = (await eda.sch_PrimitiveComponent.getAll()).filter(p => /^(?:RN4|ON)$/.test(p.getState_Designator())).map(p => ({ ref:p.getState_Designator(), primitive:p.getState_PrimitiveId(), unique:p.getState_UniqueId(), type:p.getState_PrimitiveType() }));',
    'return { version: eda.sys_Environment.getEditorCurrentVersion(), projectId: project.uuid, pageId: page.uuid, page: page.name, data, primitives };',
  ].join('\n'));
  const created = await cli('open', '--headless', 'true');
  const id = created.sessionId;
  assert(id && !allBefore.some(s => s.sessionId === id));
  const instance = (await cli('session', 'list')).find(s => s.sessionId === id);
  assert(instance?.origin === 'cli' && instance.headless && !instance.path);
  try {
    const { version, projectId, pageId, page, data, primitives } = await cli('invoke', '--session', id, '--code-file', program, '--timeout', '125000');
    const all = Object.entries(data.components);
    if(qwiic){
      await fs.writeFile(path.join(directory,'sensor.netlist.json'),JSON.stringify(data,null,2)+'\n');
      const drawn=primitives.map(p=>p.ref).sort(),exported=all.map(([,p])=>p.props.Designator).sort();
      const summary={version,mode,upstream,sha256:sha(source),page,components:all.length,
        drawingOnly:drawn.filter(ref=>!exported.includes(ref)),netlistOnly:exported.filter(ref=>!drawn.includes(ref)),
        scope:'原始 EAGLE 工程的隔离副本。测试代发菜单、选择和确认操作，原生 SDK 执行删除、复查与恢复。'};
      console.log('图页额外位号',summary.drawingOnly,'网表额外位号',summary.netlistOnly);
      if(archive){
        const kit=await JSZip.loadAsync(archive,{checkCRC32:true});
        const manifest=JSON.parse(await kit.file('extension.json').async('string'));
        const entry=await kit.file(manifest.entry.replace(/^\.\//,'')+'.js').async('string');
        const harness=await fs.readFile(path.join(__dirname,'check-native-release-entry.js'),'utf8');
        const exportProgram=path.join(directory,'export-port.js');
        const viewer=await kit.file('viewer/project.html').async('string');
        await fs.writeFile(exportProgram,require('./native-viewer.cjs').compactHarness(harness)
          .replace('__NATIVE_FIXTURE__',()=>JSON.stringify({projectId,pageId,v2:true}))
          .replace('__NATIVE_VIEWER__',()=>require('./native-viewer.cjs').viewerExpression(viewer))
          .replace('__NATIVE_PHASE__','"export-original"').replace('__NATIVE_PACKAGE_ENTRY__',()=>entry));
        const captured=await cli('invoke','--session',id,'--code-file',exportProgram,'--timeout','55000');
        assert.equal(captured.extensionNetworkRequests,0);
        assert.ok(captured.exported.html.includes('project-data'));
        await fs.writeFile(path.join(directory,'sensor-original.html'),captured.exported.html);
        summary.viewerSha256=sha(captured.exported.html);
        const probe=path.join(directory,'probe-port.js');
        await fs.writeFile(probe,harness
          .replace('__NATIVE_FIXTURE__',()=>JSON.stringify({projectId,pageId,v2:true,checkRemovalNotice:true}))
          .replace('__NATIVE_VIEWER__','null').replace('__NATIVE_PHASE__','"trim-port"').replace('__NATIVE_PACKAGE_ENTRY__',()=>entry));
        summary.package={version:manifest.version,sha256:packageSha256,entrySha256:sha(entry)};
        summary.product=await cli('invoke','--session',id,'--code-file',probe,'--timeout','65000');
        assert.equal(summary.product.extensionNetworkRequests,0);
        assert.equal(summary.product.restored.components,all.length);
        await fs.writeFile(path.join(directory,'port-removal.json'),JSON.stringify(summary,null,2)+'\n');
      }
      console.log('TMP117',all.length,'个元件',relative(directory),archive?'J3 删除前后及恢复复核通过':'仅读网表');
      return;
    }
    const expected = all.filter(([, part]) => /^RN4|^ON$/i.test(part.props?.Designator ?? ''));
    const on = expected.find(([, part]) => /^ON$/i.test(part.props?.Designator ?? ''));
    const onNets = on ? new Set(Object.values(on[1].pinInfoMap ?? {}).map(p => p.net).filter(Boolean)) : new Set();
    const projectPart = ([componentId, part]) => ({
      componentId,
      props: Object.fromEntries(Object.entries(part.props ?? {}).filter(([key]) =>
        /^(?:Designator|Value|Manufacturer|Manufacturer Part|Supplier Part|DeviceName|Device|Gate|GateName|Package|Name|MPN|Part Number|Description|Footprint|Origin Footprint|Symbol|Relevance|Multi-Part Group)$/i.test(key))),
      attributeNames: Object.keys(part.props ?? {}),
      pins: part.pinInfoMap,
    });
    const peers = all.flatMap(pair => {
      if (expected.includes(pair)) return [];
      const part = pair[1];
      const touched = Object.entries(part.pinInfoMap ?? {}).filter(([, p]) => onNets.has(p.net) && !/^(?:(?:[ASP])?GND|VCC|5V|\+5V|3V3|3\.3V)$/i.test(p.net));
      return touched.length ? [{ componentId: pair[0], ref: part.props?.Designator, pins: Object.fromEntries(touched) }] : [];
    });
    const rawNetlist = path.join(directory, 'jlc-native-uno.json');
    await fs.writeFile(rawNetlist, JSON.stringify(data, null, 2) + '\n');
    const summary = { upstream, upstreamSha256: sha(source), eagleSha256: sha(eagle), version, mode, page, componentCount: all.length, primitives,
      onAndRN4: expected.map(projectPart), onPeers: peers, nativeNetlist: relative(rawNetlist), nativeNetlistSha256: sha(await fs.readFile(rawNetlist)) };
    if (archive) {
      const zip = await JSZip.loadAsync(archive);
      const manifest = JSON.parse(await zip.file('extension.json').async('string'));
      const entry = await zip.file(manifest.entry.replace(/^\.\//, '') + '.js').async('string');
      const harness = await fs.readFile(path.join(__dirname, 'check-native-release-entry.js'), 'utf8');
      const probe = path.join(directory, 'probe-uno-release.js');
      await fs.writeFile(probe, harness
        .replace('__NATIVE_FIXTURE__', () => JSON.stringify({ projectId, pageId, verifyStages:process.argv.includes('--stages') }))
        .replace('__NATIVE_VIEWER__', 'null')
        .replace('__NATIVE_PHASE__', '"uno"')
        .replace('__NATIVE_PACKAGE_ENTRY__', () => entry));
      summary.package = { version: manifest.version, sha256: packageSha256, entrySha256: sha(entry) };
      const [major,minor]=manifest.version.split('.').map(Number);
      if(major>2||major===2&&minor>=1){
        const core=await require('./review-revision.cjs').load();
        const before=core.readRevision(await fs.readFile(rawNetlist,'utf8'),'原生导出');
        const unchanged=core.compareRevisions(before,core.readRevision(core.exportRevision(before)));
        assert.deepEqual(unchanged.changes,[]);
        // This copy is in memory only. The EDA document and saved source stay unchanged.
        const copy=structuredClone(data);
        const lamp=Object.values(copy.components).find(c=>c.props?.Designator==='ON');
        assert.equal(lamp.pinInfoMap.C.net,'GND');
        lamp.pinInfoMap.C.net='IO0';
        const result=core.compareRevisions(before,core.readRevision(JSON.stringify(copy),'内存改接副本'));
        assert.deepEqual(result.changes.map(c=>[c.field,c.before,c.after]),[['ON.C','GND','IO0']]);
        assert.deepEqual(result.opportunities.map(f=>[f.refs.join('、'),f.status]),[['ON','blocked'],['RX','stable'],['TX','stable']]);
        assert.deepEqual([result.wasEligible,result.nowEligible],[3,2]);
        summary.revision={scope:'宿主原始网表与仅改 ON.C 的内存副本，未写回 EDA。',matched:result.matched,
          before:result.wasEligible,after:result.nowEligible,change:result.changes[0],
          outcomes:result.opportunities.map(f=>[f.refs,f.status]),unchangedDifferences:unchanged.changes.length};
      }
      summary.executionScope = '真实原生图页与网表，正式包处理器读取原生器件对象。测试代码派发选择及面板消息，未安装扩展。';
      try {
        summary.product = await cli('invoke', '--session', id, '--code-file', probe, '--timeout', '42000');
        assert.equal(summary.product.extensionNetworkRequests, 0);
      } catch (error) {
        summary.product = { error: error.message };
        process.exitCode = 1;
      }
    }
    const file = path.join(directory, 'rn4-on-fragment.json');
    await fs.writeFile(file, JSON.stringify(summary, null, 2) + '\n');
    console.log(JSON.stringify({ ...summary, report: relative(file) }, null, 2));
  } finally {
    const target = (await cli('session', 'list')).find(s => s.sessionId === id);
    if (target?.origin === 'cli' && target.headless && (!target.path || path.resolve(target.path).startsWith(directory + path.sep))) {
      await cli('session', 'close', '--session', id, '--destroy');
    }
    const aliveAfter = (await cli('session', 'list')).filter(s => s.status === 'alive');
    assert(aliveBefore.every(s => aliveAfter.some(t => t.sessionId === s.sessionId)) && !aliveAfter.some(s => s.sessionId === id));
  }
}

const { values } = parseArgs({ options:{stages:{type:'boolean'},qwiic:{type:'boolean'},...Object.fromEntries(['eda', 'out', 'package', 'sha256'].map(name => [name, { type: 'string' }]))} });
main({ eda: values.eda, out: path.resolve(values.out || 'build/host/native-release'), packagePath: values.package, expectedSha: values.sha256 })
  .catch(error => { console.error(error.message); process.exitCode = 1; });
