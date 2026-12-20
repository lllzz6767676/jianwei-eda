// Build the standalone launcher from the public runtime. Does not change the
// published extension, the SiliconFlow launcher or the user's saved keys.
const path=require('node:path');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const JSZip=require('jszip');
const root=path.resolve(__dirname,'..');
const sha=b=>createHash('sha256').update(b).digest('hex');
const opts={date:new Date('2025-01-01T00:00:00Z'),createFolders:false};
const win=text=>text.replace(/\r?\n/g,'\r\n');
const readText=async p=>(await fs.readFile(path.join(root,p),'utf8')).replace(/\r\n/g,'\n');

function installer(input,digest){
  // Reuse the checked Node bootstrap and first-run npm setup. Cut before all
  // SiliconFlow-specific persistence and launch logic.
  const end=input.indexOf("        $launcher = Join-Path $dataRoot 'start.ps1'");
  assert(end>0,'Review Windows bootstrap before packaging');
  let s=input.slice(0,end).replace(/^\uFEFF/,'');
  function patch(pattern,replacement){
    assert.match(s,pattern,'Bootstrap changed. Review the API helper.');
    s=s.replace(pattern,()=>replacement);
  }
  patch(/^param\(.*\)$/m,'param([switch]$CheckOnly)');
  patch(/^\$kitId = .*$/m,"$kitId = '"+digest.slice(0,16)+"'");
  patch(/^\$kitHash = .*$/m,"$kitHash = '"+digest+"'");
  patch(/^\$release = .*$/m,"$bundle = Join-Path $PSScriptRoot 'kit.zip'");
  patch(/Join-Path \$env:LOCALAPPDATA 'Jianwei'/,"Join-Path $env:LOCALAPPDATA 'Jianwei-API'");
  patch(/\$vault = [\s\S]*?\$previousPath =/,[
    "# This is a dedicated PowerShell process. Do not share other API accounts with npm or the helper.",
    "foreach ($item in Get-ChildItem Env:) {",
    "    if ($item.Name -match '(_API_KEY$|^READER_|^GH_TOKEN$|^GITHUB_TOKEN$)') { [Environment]::SetEnvironmentVariable($item.Name,$null,'Process') }",
    "}",
    "$previousPath ="
  ].join('\n'));
  patch(/function Save-Text[\s\S]*?\ntry \{/, 'try {');
  patch(/    if \(\$Netlist\).*?\n    if \(\$Eda\).*?\n/,'');
  patch(/Local\\JianweiSetup-/,'Local\\JianweiAPISetup-');
  patch(/正在下载见微并安装模型服务依赖，首次运行需要联网…/,'正在准备配置助手，第一次运行需要联网安装依赖…');
  patch(/            \$expanded = Get-Archive "\$release[^\n]+/,[
    "            if (-not [IO.File]::Exists($bundle) -or (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ne $kitHash) { throw '缺少完整助手文件，请重新下载并解压整个 ZIP。' }",
    "            Add-Type -AssemblyName System.IO.Compression.FileSystem",
    "            $expanded = Join-Path $scratch.FullName 'expanded'",
    "            [IO.Compression.ZipFile]::ExtractToDirectory($bundle,$expanded)"
  ].join('\n'));
  s=s.replace(/^ +\$env:SILICONFLOW_API_KEY = \$null\n/gm,'');
  // Some clean Windows profiles have not populated the module discovery cache.
  s=s.replace(/^\$kitId =/m,()=>"Import-Module -Name (Join-Path $PSHOME 'Modules\\Microsoft.PowerShell.Utility\\Microsoft.PowerShell.Utility.psd1') -ErrorAction Stop\n$kitId =");
  const clean=input.slice(end).match(/    \} finally \{\n        if \(\$locked\) \{\n            try \{ Assert-Child \$work[\s\S]*?\$mutex.Dispose\(\)\n    \}/);
  assert(clean);
  s+=clean[0]+'\n'+[
    "    $run = @((Join-Path $kit 'windows/api/server.cjs'))",
    "    if ($CheckOnly) { $run += '--check-only' }",
    "    & $node @run",
    "    if ($LASTEXITCODE -ne 0) { throw '启动未成功，请检查已解压的文件或网络连接。' }",
    "} catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }",
    "finally { $env:Path = $previousPath }",
    ""
  ].join('\n');
  assert(!/SILICONFLOW_API_KEY|\$vault|cloud\.siliconflow|github\.com\/|start\.ps1/.test(s));
  return '\uFEFF'+win(s);
}
async function build(){
  const manifest=require('../extension.json');
  assert.match(manifest.version,/^\d+\.\d+\.\d+$/);
  assert.equal(manifest.version,require('../package.json').version);
  const ext='schematic-reader_v'+manifest.version+'.eext';
  const result=execFileSync(process.execPath,['scripts/package-quickstart.cjs'],{encoding:'utf8',cwd:root,windowsHide:true});
  const name=result.trim().split(' ')[0];
  assert.match(name,/^jianwei-windows-kit-[0-9a-z.-]+\.zip$/);
  const kit=await JSZip.loadAsync(await fs.readFile(path.join(root,'build/dist',name)),{checkCRC32:true});
  for(const f of ['server.cjs','connection.cjs','index.html','app.js']){
    const p='windows/api/'+f;
    kit.file(p,await readText(p),opts);
  }
  const data=await kit.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  const extension=await kit.file('build/dist/'+ext).async('nodebuffer');
  const hashes=(await readText('competition/checksums.txt')).split('\n');
  assert.ok(hashes.includes(sha(extension)+'  build/dist/'+ext),'请核对同版插件及其发布校验值');
  const archive=new JSZip();
  archive.file('双击配置API.cmd',win([
    '@echo off','setlocal','cd /d "%~dp0"',
    'if not exist "%~dp0app\\run.ps1" (echo Extract the entire ZIP before running. & pause & exit /b 1)',
    'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\\run.ps1" %*',
    'if errorlevel 1 (pause & exit /b 1)',''
  ].join('\n')),opts);
  archive.file(ext,extension,opts);
  archive.file('app/kit.zip',data,opts);
  archive.file('app/run.ps1',installer(await readText('windows/setup.ps1'),sha(data)),opts);
  archive.file('先读我.txt','\uFEFF'+win([
    '见微｜用自己的 API',
    '1. 完整解压到电脑。只想试浏览器点读，可以跳过第 2 步。',
    '2. 在嘉立创 EDA 专业版打开原理图，点「高级 → 扩展管理器 → 导入」，选同包 .eext。启用后在「配置」勾选「允许外部交互」。',
    '3. 关闭旧问答窗口，双击「双击配置API.cmd」。首次联网安装需要几分钟。保留命令窗口。',
    '4. 在弹出的本机网页选择平台，填这个平台的 API Key，点「连接并读取模型」。自建服务选「用自己的接口地址」。',
    '5. 看到「EDA 已连接」后回到原理图，从「高级 → 见微 → 开启点读」进入，点「AI 点读 → 配置助手」。选模型和分析方式，再点「开始」。',
    '直连 DeepSeek 默认用日常点读。复杂问题可在连接前选深入复核，推理会消耗更多输出。',
    '如果点读窗口仍要求输入配对码，请重新导入本包中的插件。配置页可查看用量和输入命中率。',
    '读取列表不发图纸。云端分析会按选择发送问题和接线，可能产生费用。只用你信任的地址。',
    '下次双击同一个文件即可。密钥默认不保存，勾选记住时使用当前 Windows 账号加密，可在助手中清除。',
    '确认只用一个本机服务窗口。用完按 Ctrl+C 结束。使用说明 https://github.com/lllzz6767676/jianwei-eda',
    ''
  ].join('\n')),opts);
  const bytes=await archive.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  await require('./release-safety.cjs').createScanner().inspect('jianwei-api.zip',bytes);
  const out='build/dist/v'+manifest.version+'/jianwei-api.zip';
  await fs.writeFile(path.join(root,out),bytes);
  console.log(out,bytes.length,sha(bytes));
}
build().catch(e=>{console.error(e.message);process.exitCode=1;});
