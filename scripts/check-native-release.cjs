const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { parseArgs, promisify } = require('node:util');
const JSZip = require('jszip');

const root = path.resolve(__dirname, '..');
const exec = promisify(execFile);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourcePath = 'upstream/Hardware/ProPrj_stm32_2025-12-13.epro';

async function check({ eda, packagePath, sha256, out, featureRemoval = false, headless = false }) {
  const phases = featureRemoval ? ['delete-feature'] : ['inspect', 'export-original', 'rewire', 'delete', 'export'];
  const bytes = await fs.readFile(packagePath);
  const packageSha256 = hash(bytes);
  if (sha256 && packageSha256 !== sha256.toLowerCase()) throw new Error('扩展内容与冻结的 SHA-256 不一致');
  const zip = await JSZip.loadAsync(bytes);
  const manifest = JSON.parse(await zip.file('extension.json').async('string'));
  const entryPath = manifest.entry.replace(/^\.\//, '') + '.js';
  const [entry, viewer, source, harness] = await Promise.all([
    zip.file(entryPath).async('string'), zip.file('viewer/project.html').async('string'),
    fs.readFile(path.join(root, sourcePath)), fs.readFile(path.join(__dirname, 'check-native-release-entry.js'), 'utf8'),
  ]);
  assert.deepEqual(manifest.headerMenus.sch.flatMap(group => group.menuItems.map(item => item.registerFn)),
    ['openReader', 'exportProjectHtml', 'closeReader']);
  const cli = async (...args) => {
    let stdout;
    try {
      ({ stdout } = await exec(eda, args, { cwd: root, timeout: 160000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }));
    } catch (error) {
      stdout = error.stdout;
      if (!stdout?.trimStart().startsWith('{')) throw new Error('EDA CLI 操作失败，命令 ' + args[0]);
    }
    const reply = JSON.parse(stdout.trim());
    if (!reply.ok) throw new Error('EDA CLI ' + args[0] + ' · ' + reply.error?.message);
    return reply.value;
  };
  const { mode } = await cli('mode', 'query');
  assert(['OFFLINE', 'HALF_OFFLINE'].includes(mode), '当前客户端不支持隔离的本地文件夹导入');
  const before = await cli('session', 'list');
  const priorLive = before.filter(row => row.status === 'alive');
  await fs.mkdir(out, { recursive: true });
  const stage = await fs.mkdtemp(path.join(out, 'native-release-'));
  const projectFolder = path.join(stage, 'fixture');
  await fs.mkdir(projectFolder);
  const importProgram = path.join(stage, 'import-fixture.js');
  await fs.writeFile(importProgram, [
    'if (await eda.dmt_Project.getCurrentProjectInfo()) throw Error("隔离入口已有工程，停止验收");',
    "const data = Uint8Array.from(atob('" + source.toString('base64') + "'), c => c.charCodeAt(0));",
    "const file = new File([data], 'Reader-isolated-public.epro');",
    "const item = await eda.sys_FileManager.importProjectByProjectFile(file, 'JLCEDA Pro', undefined,",
    '  {operation:"Offline Client Local Path",folderPath:' + JSON.stringify(projectFolder.replaceAll('\\', '/')) + '});',
    'if (!item?.uuid || !await eda.dmt_Project.openProject(item.uuid)) throw Error("未能导入公开副本");',
    'await eda.dmt_Project.waitForReady(item.uuid, 14000);',
    'const project = await eda.dmt_Project.getCurrentProjectInfo();',
    'if (project?.uuid !== item.uuid) throw Error("隔离会话未进入刚导入的工程");',
    'const page = (await eda.dmt_Schematic.getAllSchematicPagesInfo()).find(p => p.name === "P1");',
    'const tab = page && await eda.dmt_EditorControl.openDocument(page.uuid);',
    'if (!tab || !await eda.dmt_EditorControl.waitForDocumentReady(tab)) throw Error("原理图 P1 未就绪");',
    'return {projectId:item.uuid,pageId:page.uuid,page:page.name,version:eda.sys_Environment.getEditorCurrentVersion()};',
  ].join('\n'));
  const hidden=featureRemoval||headless;
  const opened = await cli('open', ...(hidden ? ['--headless', 'true'] : []));
  const sessionId = opened.sessionId;
  assert(sessionId && !before.some(row => row.sessionId === sessionId), 'CLI 返回已有会话，停止验收');
  const testSession = (await cli('session', 'list')).find(row => row.sessionId === sessionId);
  assert(testSession?.origin === 'cli' && Boolean(testSession.headless) === hidden && !testSession.path, '无法确认新会话与其他工程隔离');
  const invoke = (file, timeout) => cli('invoke', '--session', sessionId, '--code-file', file, '--timeout', String(timeout));
  let result;
  try {
    const fixture = await invoke(importProgram, 75000);
    const [major, minor] = manifest.version.split('.').map(Number);
    fixture.v2 = major >= 2;
    fixture.checkRemovalNotice = major > 1 || major === 1 && minor >= 9;
    const files = await fs.readdir(projectFolder, { recursive: true });
    assert(files.some(file => file.endsWith('.eprj3')), '指定隔离目录未发现导入的 EDA 文件夹工程');
    result = {
      release: manifest.version, packageSha256, entrySha256: hash(entry), appVersion: fixture.version, mode,
      sourcePath, sourceSha256: hash(source), page: fixture.page,
      scope: '官方本地导入与真实原理图 SDK。正式包点读处理器使用宿主返回的真实器件，监听注册、选择派发、消息、对话框选择、保存目的地和偏好由隔离测试提供。',
      steps: {},
    };
    const sdkProgram = path.join(stage, 'read-native-sdk.js');
    await fs.writeFile(sdkProgram, [
      'const expected = ' + JSON.stringify(fixture) + ';',
      'if ((await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid !== expected.pageId) throw Error("图页已切换");',
      'const refs = (await eda.sch_PrimitiveComponent.getAll()).filter(p => p.getState_Designator());',
      'const selected = refs.find(p => p.getState_Designator() === "R14");',
      'if (!selected) throw Error("原生图页缺少 R14");',
      'const file = await eda.sch_ManufactureData.getNetlistFile("test", "JLCEDA");',
      'const doc = JSON.parse(await file.text());',
      'const r14 = Object.values(doc.components).find(p => p.props.Designator === "R14");',
      'return { componentCount: refs.length, r14Pin2: r14.pinInfoMap["2"].net, netlistComponentCount: Object.keys(doc.components).length };',
    ].join('\n'));
    try {
      result.steps.nativeRead = await invoke(sdkProgram, 17000);
      assert.equal(result.steps.nativeRead.r14Pin2, 'PC13');
      console.log('nativeRead 通过');
    } catch (error) {
      result.steps.nativeRead = { error: error.message };
      console.log('nativeRead ' + error.message);
    }
    if (!featureRemoval) {
      const selectProgram = path.join(stage, 'select-native-sdk.js');
      await fs.writeFile(selectProgram, [
        'if ((await eda.dmt_Schematic.getCurrentSchematicPageInfo())?.uuid !== ' + JSON.stringify(fixture.pageId) + ') throw Error("图页已切换");',
        'const r14 = (await eda.sch_PrimitiveComponent.getAll()).find(p => p.getState_Designator() === "R14");',
        'if (!r14) throw Error("原生图页缺少 R14");',
        'const primitive = r14.getState_PrimitiveId();',
        'await eda.sch_SelectControl.clearSelected();',
        'const control = eda.sch_SelectControl;',
        'const result = await control.doSelectPrimitives([primitive]);',
        'const report = {ref:"R14", applied:Boolean(result), verified:false};',
        // The desktop client may publish the selection one or more frames after the call returns.
        'for (let attempt=0; attempt<15; attempt++) {',
        '  const objects = typeof control.getAllSelectedPrimitives === "function" ? await control.getAllSelectedPrimitives() : [];',
        '  const ids = typeof control.getAllSelectedPrimitives_PrimitiveId === "function" ? await control.getAllSelectedPrimitives_PrimitiveId() : await control.getSelectedPrimitives_PrimitiveId();',
        '  report.objectCount=objects.length; report.idCount=ids.length;',
        '  const byObject=objects.some(p=>p.getState_PrimitiveId()===primitive && p.getState_Designator?.()==="R14");',
        '  if (byObject || ids.includes(primitive)) return {...report, verified:true, byObject, byId:ids.includes(primitive), attempt};',
        '  await new Promise(resolve => setTimeout(resolve, 100));',
        '}',
        'return report;',
      ].join('\n'));
      try {
        result.steps.nativeSelection = await invoke(selectProgram, 16000);
        assert.equal(result.steps.nativeSelection.verified, true, '宿主未确认原生选择');
        console.log('nativeSelection 通过');
      } catch (error) {
        result.steps.nativeSelection = { ...result.steps.nativeSelection, error: error.message };
        console.log('nativeSelection ' + error.message);
      }
    }
    for (const phase of phases) {
      const actualProgram = path.join(stage, 'probe-' + phase + '.js');
      await fs.writeFile(actualProgram, require('./native-viewer.cjs').compactHarness(harness)
        .replace('__NATIVE_FIXTURE__', () => JSON.stringify(fixture))
        .replace('__NATIVE_VIEWER__', () => require('./native-viewer.cjs').viewerExpression(viewer))
        .replace('__NATIVE_PHASE__', () => JSON.stringify(phase))
        .replace('__NATIVE_PACKAGE_ENTRY__', () => entry));
      try {
        const { exported, ...findings } = await invoke(actualProgram, 45000);
        assert.equal(findings.extensionNetworkRequests, 0);
        result.steps[phase] = findings;
        if (exported) {
          assert(exported.html.includes('<svg') || exported.html.includes('\\u003csvg'), '未从原生图页导出 SVG');
          const initial = phase === 'export-original';
          const html = path.join(stage, initial ? 'original-export.html' : 'offline-export.html');
          const data = exported.html.match(/<script type="application\/json" id="project-data">([\s\S]*?)<\/script>/);
          assert(data, '缺少导出图页的结构化数据');
          const parts = JSON.parse(data[1]).schematics.flatMap(s=>s.components);
          assert.equal(parts.some(p=>p.ref==='R14'),initial||fixture.v2,'导出文件中的 R14 与当前图页不同步');
          assert.equal(parts.length,initial||fixture.v2?36:35,'导出文件中器件数量不符合预期');
          await fs.writeFile(html, exported.html, { flag: 'wx' });
          result[initial?'original':'exported'] = { file: path.relative(root, html), componentCount:parts.length,
            size: Buffer.byteLength(exported.html), sha256: hash(exported.html) };
        }
      } catch (error) {
        result.steps[phase] = { error: error.message };
        if (/timed out|超时/i.test(error.message)) break;
      }
      console.log(phase + ' ' + (result.steps[phase].error || '通过'));
    }
    if(!featureRemoval&&(major>2||major===2&&minor>=1)&&result.original&&result.exported){
      const {review}=require('./review-revision.cjs');
      const {report}=await review({before:path.join(stage,'original-export.html'),after:path.join(stage,'offline-export.html')});
      const moved=report.changes.filter(c=>c.kind==='pin');
      assert.equal(moved.length,1,'原生导出应仅有一脚改接');
      assert.deepEqual([moved[0].field,moved[0].before,moved[0].after],['R14.2','PC13','3V3']);
      const affected=report.opportunities.filter(f=>f.status!=='stable');
      assert.deepEqual(affected.map(f=>[f.refs.join('、'),f.status]),[['R14、LED1','changed']]);
      result.revision={matched:report.matched,change:moved[0],affected:affected[0]};
      console.log('原生图页两次导出已对齐，复核命中 R14.2 的改接。');
    }
  } finally {
    const target = (await cli('session', 'list')).find(row => row.sessionId === sessionId);
    if (target?.origin === 'cli' && Boolean(target.headless) === hidden && (!target.path || path.resolve(target.path).startsWith(stage + path.sep))) {
      await cli('session', 'close', '--session', sessionId, '--destroy');
    }
    const after = await cli('session', 'list');
    const stillLive = new Set(after.filter(row => row.status === 'alive').map(row => row.sessionId));
    const missing=priorLive.filter(row=>!stillLive.has(row.sessionId));
    const audit={before:priorLive.length,after:stillLive.size,missing:missing.length,testSessionClosed:!stillLive.has(sessionId)};
    await fs.writeFile(path.join(stage,'session-audit.json'),JSON.stringify(audit,null,2)+'\n');
    if(missing.length||!audit.testSessionClosed){
      await fs.writeFile(path.join(stage,'native-failed.json'),JSON.stringify({...result,audit},null,2)+'\n');
    }
    assert(!missing.length,'已有 EDA 会话发生变化');
    assert(!stillLive.has(sessionId), '本次测试会话未清理');
  }
  const record = path.join(stage, 'native-acceptance.json');
  await fs.writeFile(record, JSON.stringify({ ...result, existingSessionsPreserved: true }, null, 2) + '\n');
  console.log(JSON.stringify({ ...result, record: path.relative(root, record), existingSessionsPreserved: true }, null, 2));
  const required = featureRemoval ? ['nativeRead', ...phases] : ['nativeRead', 'nativeSelection', ...phases];
  if (required.some(name => !result.steps[name] || result.steps[name].error)) process.exitCode = 1;
}

if (require.main === module) {
  const { values } = parseArgs({ options: {
    ...Object.fromEntries(['eda', 'package', 'sha256', 'out'].map(name => [name, { type:'string' }])),
    'feature-removal': { type: 'boolean' }, headless:{type:'boolean'},
  } });
  if (!values.package) throw new Error('用法 node scripts/check-native-release.cjs --package build/dist/扩展.eext [--sha256 摘要] [--eda EDA.exe]');
  check({ eda: values.eda || process.env.READER_EDA || (process.platform === 'win32' ? 'lceda-pro.exe' : 'lceda-pro'),
    packagePath: path.resolve(values.package), sha256: values.sha256, out: path.resolve(values.out || 'build/host/native-release'),
    featureRemoval: values['feature-removal'], headless:values.headless })
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
