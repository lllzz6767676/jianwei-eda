param([switch]$ReplaceKey)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if (-not $env:SILICONFLOW_API_KEY) {
    $env:SILICONFLOW_API_KEY = [Environment]::GetEnvironmentVariable('SILICONFLOW_API_KEY', 'User')
}
if ($ReplaceKey -or -not $env:SILICONFLOW_API_KEY) {
    Write-Host '请在硅基流动国内站创建 API 密钥。输入将隐藏，并保存到当前 Windows 用户的 SILICONFLOW_API_KEY 环境变量。'
    $masked = Read-Host '粘贴 API 密钥，按回车' -AsSecureString
    $secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($masked)
    try {
        $env:SILICONFLOW_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer).Trim()
        if (-not $env:SILICONFLOW_API_KEY) { throw '尚未输入密钥。' }
        [Environment]::SetEnvironmentVariable('SILICONFLOW_API_KEY', $env:SILICONFLOW_API_KEY, 'User')
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
        $masked.Dispose()
    }
}
& node (Join-Path $PSScriptRoot 'model.cjs') serve --provider siliconflow --base https://api.siliconflow.cn/v1 --protocol chat
exit $LASTEXITCODE
