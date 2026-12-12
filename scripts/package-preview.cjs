// Local previews use the same hash verification and Node bootstrap as Windows
// releases. Never change the public launcher, its data directory or its pin.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const {createScanner} = require('./release-safety.cjs');
const root = path.resolve(__dirname,'..');
const folder = path.join(root,'build/dist');
const version = require('../extension.json').version;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function main() {
  assert.match(version,/^\d+\.\d+\.\d+$/);
  const log = execFileSync(process.execPath,['scripts/package-quickstart.cjs'],
    {cwd:root,windowsHide:true,encoding:'utf8'}).trim();
  const [kit,size,digest] = log.split(' ');
  assert.match(kit,/^jianwei-windows-kit-(?:local-)?\d+\.\d+\.\d+\.zip$/);
  const payload = await fs.readFile(path.join(folder,kit));
  assert.equal(payload.length,Number(size));
  assert.equal(sha(payload),digest);
  const contents = await JSZip.loadAsync(payload,{checkCRC32:true});
  assert.equal(JSON.parse(await contents.file('extension.json').async('string')).version,version);
  const ext = 'schematic-reader_v'+version+'.eext';
  const extension = await contents.file('build/dist/'+ext).async('nodebuffer');
  const data = 'Jianwei-Preview-'+version;
  let source = (await fs.readFile(path.join(root,'windows/setup.ps1'),'utf8')).replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
  function change(pattern,value) {
    assert.match(source,pattern,'Windows installer changed, review local bootstrap before packaging');
    source = source.replace(pattern,()=>value);
  }
  change(/^\$kitId = '[^']+'$/m,"$kitId = '"+version+"'");
  change(/^\$kitHash = '[a-f0-9]{64}'$/m,"$kitHash = '"+digest+"'");
  change(/^\$release = .*$/m,"$release = 'bundled'");
  change(/\$env:LOCALAPPDATA 'Jianwei'/,"$env:LOCALAPPDATA '"+data+"'");
  // Keep retries for the optional runtime download. The application ZIP must
  // come from beside the script and pass the exact same SHA-256 check.
  change(/^            Invoke-WebRequest -Uri \$url -UseBasicParsing -OutFile \$download -ErrorAction Stop$/m, [
    "            if ($url.StartsWith('bundled/')) {",
    "                $local = Join-Path $PSScriptRoot 'kit.zip'",
    "                [IO.File]::Copy($local,$download)",
    "            } else {",
    "                Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $download -ErrorAction Stop",
    "            }",
  ].join('\n'));
  change(/            if \(\$attempt -eq 3\)/, "            if ($url.StartsWith('bundled/')) { throw '请重新解压完整的体验包，再运行启动命令。' }\n            if ($attempt -eq 3)");
  change(/正在下载见微并安装模型服务依赖/,'正在校验随包的见微并安装模型服务依赖');
  assert(!source.includes('github.com/'));
  const zip = new JSZip(),opts={date:new Date('2025-01-01T00:00:00Z'),createFolders:false};
  zip.file('kit.zip',payload,opts);
  zip.file(ext,extension,opts);
  zip.file('preview.ps1','\uFEFF'+source,opts);
  // When invoked from PowerShell 7 via a batch file, Windows PowerShell 5.1
  // can inherit incompatible modules. Use its built-in modules in this child.
  zip.file('启动见微.cmd',[
    '@echo off',
    'setlocal',
    'set "PSModulePath=%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\Modules"',
    '"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0preview.ps1" %*',
    'if not errorlevel 1 exit /b 0',
    'if /i not "%~1"=="-CheckOnly" pause',
    'exit /b 1',
    '',
  ].join('\r\n'),opts);
  zip.file('先读我.txt','\uFEFF'+[
    '见微 v'+version+' Windows 体验包',
    '1. 将整个压缩包解压到同一目录，保留 kit.zip 原样。关闭旧的见微问答窗口。',
    '2. 需要在原图中点读时，到嘉立创 EDA 专业版的高级 → 扩展管理器，导入 '+ext+' 并启用。在配置中勾选允许外部交互。',
    '3. 双击「启动见微.cmd」。首次需要网络，按提示输入自己的硅基流动国内站 API 密钥。密钥用当前 Windows 账户加密保存。',
    '4. 浏览器中可选「读取 EDA 图页」。原图点读请等到命令窗口提示 EDA 已自动配对，再从高级菜单开启见微。',
    '5. 看到已连接和模型数量后再选模型，点开始才会发送选中的接线并产生问答费用。只看离线讲解时无需启动问答服务。',
    '6. 体验版的启动器和依赖保存在 %LOCALAPPDATA%\\'+data+'。可重新双击本包启动，或使用该目录的 start.cmd。更换密钥用 start.cmd -ReplaceKey。',
    '体验版与公开版的 EDA 扩展使用同一个扩展标识。导入会切换版本。要切回公开版，请重新导入公开版扩展并重启对应的问答服务。',
  ].join('\r\n'),opts);
  const name = '见微-v'+version+'-Windows体验包.zip';
  const bytes = await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
  await createScanner().inspect(name,bytes);
  await fs.writeFile(path.join(folder,name),bytes);
  console.log(name,bytes.length,sha(bytes));
}
main().catch(err=>{console.error(err.message);process.exitCode=1;});
