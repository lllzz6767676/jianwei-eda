[CmdletBinding()]
param([switch]$ReplaceKey, [switch]$CheckOnly, [string]$Netlist, [string]$Eda)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$kitId = '1.1.1'
$kitHash = 'f2559d658525aea68ba5e37ac76ef3915931cab24944c0f7f0d52e17f96d2de3'
$release = "https://github.com/lllzz6767676/jianwei-eda/releases/download/windows-setup-v$kitId"
$dataRoot = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Jianwei'))
$kit = Join-Path $dataRoot "kit-$kitId"
$vault = Join-Path $dataRoot 'siliconflow.dpapi'
$previousKey = $env:SILICONFLOW_API_KEY
$previousPath = $env:Path
$utf8 = New-Object Text.UTF8Encoding($false)

function Assert-Child([string]$file) {
    $absolute = [IO.Path]::GetFullPath($file)
    if ([IO.Path]::GetDirectoryName($absolute) -ne $dataRoot) { throw '安装临时目录超出当前用户的见微目录。' }
}
function Get-Archive([string]$url, [string]$hash, [string]$directory) {
    $download = Join-Path $directory 'download.zip'
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $download -ErrorAction Stop
            break
        } catch {
            if ($attempt -eq 3) { throw '下载失败，请检查网络后重新运行。' }
            Write-Host '下载中断，正在重试…'
            Start-Sleep -Seconds (2 * $attempt)
        }
    }
    if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $hash) { throw '下载文件校验失败，请重新运行。' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $expanded = Join-Path $directory 'expanded'
    [IO.Compression.ZipFile]::ExtractToDirectory($download, $expanded)
    return $expanded
}
function Install-ReadyDirectory([string]$new, [string]$target) {
    Assert-Child $target
    $source = [IO.Path]::GetFullPath($new)
    if (-not $source.StartsWith(($work + [IO.Path]::DirectorySeparatorChar), [StringComparison]::OrdinalIgnoreCase)) { throw '安装源不在本次临时目录。' }
    if (Test-Path -LiteralPath $target) {
        $saved = Join-Path $dataRoot ('previous-' + [Guid]::NewGuid().ToString('N'))
        Assert-Child $saved
        Move-Item -LiteralPath $target -Destination $saved
        try { Move-Item -LiteralPath $source -Destination $target }
        catch { Move-Item -LiteralPath $saved -Destination $target; throw }
    } else { Move-Item -LiteralPath $source -Destination $target }
}
function Test-Node([string]$exe) {
    if (-not $exe -or -not (Test-Path -LiteralPath $exe -PathType Leaf)) { return $false }
    try {
        $reported = & $exe --version
        return $LASTEXITCODE -eq 0 -and $reported -match '^v(\d+\.\d+\.\d+)$' -and [version]$Matches[1] -ge [version]'22.13.0'
    } catch { return $false }
}
function Save-Text([string]$target,[string]$text) {
    $part = Join-Path $dataRoot ('write-' + [Guid]::NewGuid().ToString('N'))
    try {
        [IO.File]::WriteAllText($part,$text,$utf8)
        if ([IO.File]::Exists($target)) { [IO.File]::Replace($part,$target,[Management.Automation.Language.NullString]::Value) }
        else {
            try { [IO.File]::Move($part,$target) }
            catch [IO.IOException] {
                if (-not [IO.File]::Exists($target)) { throw }
                [IO.File]::Replace($part,$target,[Management.Automation.Language.NullString]::Value)
            }
        }
    } finally { if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) } }
}
function As-Plain([Security.SecureString]$secure) {
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

try {
    if ($env:OS -ne 'Windows_NT') { throw '这个启动器适用于 Windows。' }
    # npm and its installation scripts do not need the model credential.
    $env:SILICONFLOW_API_KEY = $null
    if ($Netlist) { $Netlist = (Resolve-Path -LiteralPath $Netlist).Path }
    if ($Eda) { $Eda = (Resolve-Path -LiteralPath $Eda).Path }
    [void][IO.Directory]::CreateDirectory($dataRoot)
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $mutex = New-Object Threading.Mutex($false, ('Local\JianweiSetup-' + $sid))
    $locked = $false
    $work = Join-Path $dataRoot ('setup-' + [Guid]::NewGuid().ToString('N'))
    try {
        try { $locked = $mutex.WaitOne([TimeSpan]::FromMinutes(8)) } catch [Threading.AbandonedMutexException] { $locked = $true }
        if (-not $locked) { throw '另一个见微安装仍在运行。请等待该窗口完成。' }
        Assert-Child $work
        [void][IO.Directory]::CreateDirectory($work)
        $env:SILICONFLOW_API_KEY = $null
        $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
        $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
        $node = $nodeCmd.Source
        $npm = $npmCmd.Source
        if (-not $npm -or -not (Test-Node $node)) {
            $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
            switch ($arch) {
                'AMD64' { $cpu = 'x64'; $nodeHash = 'cc5149eabd53779ce1e7bdc5401643622d0c7e6800ade18928a767e940bb0e62' }
                'ARM64' { $cpu = 'arm64'; $nodeHash = 'c9eb7402eda26e2ba7e44b6727fc85a8de56c5095b1f71ebd3062892211aa116' }
                default { throw '自动下载运行环境支持 x64 和 ARM64。也可以先安装兼容的 Node.js 与 npm。' }
            }
            $folder = "node-v24.15.0-win-$cpu"
            $runtime = Join-Path $dataRoot $folder
            $node = Join-Path $runtime 'node.exe'
            $npm = Join-Path $runtime 'npm.cmd'
            if (-not (Test-Node $node) -or -not (Test-Path -LiteralPath $npm)) {
                Write-Host '正在安装当前用户专用的 Node.js 运行环境…'
                $scratch = New-Item -ItemType Directory -Path (Join-Path $work 'node')
                $expanded = Get-Archive "https://nodejs.org/dist/v24.15.0/$folder.zip" $nodeHash $scratch.FullName
                Install-ReadyDirectory (Join-Path $expanded $folder) $runtime
            }
        }
        $env:Path = [IO.Path]::GetDirectoryName($node) + ';' + $previousPath
        $marker = Join-Path $kit '.ready'
        $ready = (Test-Path -LiteralPath $marker) -and [IO.File]::ReadAllText($marker) -eq $kitHash
        if (-not $ready -or -not (Test-Path -LiteralPath (Join-Path $kit 'node_modules/pdfjs-dist/package.json')) -or -not (Test-Path -LiteralPath (Join-Path $kit 'node_modules/esbuild/package.json'))) {
            Write-Host '正在下载见微并安装模型服务依赖，首次运行需要联网…'
            $scratch = New-Item -ItemType Directory -Path (Join-Path $work 'kit')
            $expanded = Get-Archive "$release/jianwei-windows-kit-$kitId.zip" $kitHash $scratch.FullName
            Push-Location -LiteralPath $expanded
            try {
                Write-Host '正在准备点读和手册查询组件，首次下载可能需要几分钟。'
                $installArgs = @('ci','--include=dev','--include=optional','--prefer-offline','--no-audit','--no-fund','--no-update-notifier','--fetch-retries=2','--fetch-retry-mintimeout=2000')
                & $npm @installArgs
                if ($LASTEXITCODE -ne 0) {
                    Write-Host '依赖安装未完成，正在复用下载缓存重试一次…'
                    Start-Sleep -Seconds 2
                    & $npm @installArgs
                }
                if ($LASTEXITCODE -ne 0) { throw '依赖安装失败，请检查 npm 网络连接后重新运行。' }
            } finally { Pop-Location }
            [IO.File]::WriteAllText((Join-Path $expanded '.ready'),$kitHash,$utf8)
            Install-ReadyDirectory $expanded $kit
        }
        $launcher = Join-Path $dataRoot 'start.ps1'
        if ([IO.Path]::GetFullPath($PSCommandPath) -ne $launcher) {
            $part = Join-Path $work 'start.ps1'
            [IO.File]::Copy($PSCommandPath,$part)
            if ([IO.File]::Exists($launcher)) { [IO.File]::Replace($part,$launcher,[Management.Automation.Language.NullString]::Value) } else { [IO.File]::Move($part,$launcher) }
        }
        Save-Text (Join-Path $dataRoot 'start.cmd') "@echo off`r`npowershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%~dp0start.ps1`" %*`r`nif errorlevel 1 pause`r`n"
    } finally {
        if ($locked) {
            try { Assert-Child $work; if ([IO.Directory]::Exists($work)) { Remove-Item -LiteralPath $work -Recurse -Force } }
            finally { [void]$mutex.ReleaseMutex() }
        }
        $mutex.Dispose()
    }

    $plain = $null
    if (-not $ReplaceKey) {
        if ([IO.File]::Exists($vault)) {
            try { $saved = ConvertTo-SecureString ([IO.File]::ReadAllText($vault)); try { $plain = As-Plain $saved } finally { $saved.Dispose() } } catch {}
        }
        if (-not $plain) { $plain = $previousKey }
        if (-not $plain) { $plain = [Environment]::GetEnvironmentVariable('SILICONFLOW_API_KEY','User') }
    }
    if (-not $plain) {
        $inputKey = Read-Host '粘贴硅基流动国内站 API 密钥并按回车（输入隐藏）' -AsSecureString
        try { $plain = As-Plain $inputKey } finally { $inputKey.Dispose() }
    }
    if (-not $plain) { throw '未输入 API 密钥。' }
    $env:SILICONFLOW_API_KEY = $plain
    $argsForApp = @((Join-Path $kit 'scripts/quickstart.cjs'))
    if ($Netlist) { $argsForApp += @('--netlist',$Netlist) }
    & $node @argsForApp --check-only
    if ($LASTEXITCODE -ne 0) { throw '请检查网络或密钥。更换密钥可运行本机 start.cmd -ReplaceKey。' }
    if (-not $CheckOnly) {
        $toStore = ConvertTo-SecureString $plain -AsPlainText -Force
        try { Save-Text $vault (ConvertFrom-SecureString $toStore) } finally { $toStore.Dispose() }
        if (-not $Eda) { $Eda = Get-Process -Name lceda-pro -ErrorAction SilentlyContinue | Where-Object Path | Select-Object -ExpandProperty Path -First 1 }
        if ($Eda) { $argsForApp += @('--eda',$Eda) }
        Write-Host "下次启动可双击 $dataRoot\start.cmd"
        & $node @argsForApp
        if ($LASTEXITCODE -ne 0) { throw '见微服务已退出。' }
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    $env:SILICONFLOW_API_KEY = $previousKey
    $env:Path = $previousPath
}
