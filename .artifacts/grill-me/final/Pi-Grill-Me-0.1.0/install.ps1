param(
    [string]$AgentDir = $env:PI_CODING_AGENT_DIR
)
$ErrorActionPreference = 'Stop'
if ([string]::IsNullOrWhiteSpace($AgentDir)) { $AgentDir = Join-Path $env:USERPROFILE '.pi\agent' }
$AgentDir = [IO.Path]::GetFullPath($AgentDir)
$source = Join-Path $PSScriptRoot 'pi-grill-me'
$manifest = Get-Content -LiteralPath (Join-Path $source 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.name -ne '@local/pi-desktop-grill-me' -or @($manifest.pi.extensions).Count -ne 1 -or $manifest.pi.extensions[0] -ne './extension.js') {
    throw 'Invalid Grill plugin package.'
}
$files = @('package.json', 'extension.js', 'LICENSE')
foreach ($name in $files) {
    $item = Get-Item -LiteralPath (Join-Path $source $name) -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Invalid package file: $name" }
}
function Assert-RealDirectory([string]$Path) {
    $current = [IO.Path]::GetFullPath($Path)
    while ($current) {
        if (Test-Path -LiteralPath $current) {
            $item = Get-Item -LiteralPath $current -Force
            if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "Invalid installation directory: $current" }
        }
        $parent = [IO.Directory]::GetParent($current)
        if ($null -eq $parent) { break }
        $current = $parent.FullName
    }
}
$root = Join-Path $AgentDir 'local-plugins'
$target = Join-Path $root 'pi-grill-me'
Assert-RealDirectory $target
New-Item -ItemType Directory -Path $root -Force | Out-Null
if (Test-Path -LiteralPath $target) {
    $existing = @(Get-ChildItem -LiteralPath $target -Force)
    $same = $existing.Count -eq $files.Count
    foreach ($name in $files) {
        $path = Join-Path $target $name
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { $same = $false; continue }
        $item = Get-Item -LiteralPath $path -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { $same = $false; continue }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath (Join-Path $source $name) -Algorithm SHA256).Hash) { $same = $false }
    }
    if (-not $same) { throw "A different or modified plugin already exists: $target" }
} else {
    $stage = Join-Path $root ('.grill-install-' + [guid]::NewGuid().ToString())
    try {
        New-Item -ItemType Directory -Path $stage | Out-Null
        foreach ($name in $files) { Copy-Item -LiteralPath (Join-Path $source $name) -Destination (Join-Path $stage $name) }
        [IO.Directory]::Move($stage, $target)
    } finally {
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
    }
}
Write-Host "已安装到：$target"
Write-Host '打开 Pi Desktop 的“设置 > 插件 > 本地插件”，启用 Grill，然后重新加载会话或新建会话。'
Write-Host '使用方式：/grill-me 你的需求'
