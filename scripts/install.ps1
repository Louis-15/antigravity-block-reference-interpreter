<#
.SYNOPSIS
    Antigravity Block Reference Interpreter 本地一键安装脚本。
.DESCRIPTION
    1. 将 Antigravity MCP 插件（plugin.json、mcp_config.json、assets/logo.png、dist/mcp-server.cjs）
       安装到 %USERPROFILE%\.gemini\config\plugins\block-reference-interpreter（不默认挂载全局系统提示词，避免污染非笔记工作区）；
    2. 检查或可选重新构建/打包 IDE 编辑器扩展 .vsix，并提示用户手动卸载旧版后安装新版 .vsix。
.PARAMETER Build
    安装前重新执行 npm run build 与 npm run package:vsix。
#>
param(
    [switch]$Build
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$pluginTarget = Join-Path $env:USERPROFILE '.gemini\config\plugins\block-reference-interpreter'

Write-Host '=== Antigravity Block Reference Interpreter 本地安装 ===' -ForegroundColor Cyan

if ($Build) {
    Write-Host '[1/3] 正在构建 MCP Server、IDE 扩展并打包 .vsix...' -ForegroundColor Yellow
    Push-Location $repoRoot
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { throw 'npm run build 失败' }
        npm run package:vsix
        if ($LASTEXITCODE -ne 0) { throw 'npm run package:vsix 失败' }
    } finally {
        Pop-Location
    }
}

$mcpBundle = Join-Path $repoRoot 'dist\mcp-server.cjs'
if (-not (Test-Path $mcpBundle)) {
    throw "未找到 $mcpBundle，请先运行 npm run build 或加 -Build 参数执行本脚本。"
}

Write-Host "[2/3] 正在安装 Antigravity MCP 插件到: $pluginTarget" -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path `
    (Join-Path $pluginTarget 'assets'), `
    (Join-Path $pluginTarget 'dist') | Out-Null

# 清理旧版可能残留的全局 rules 目录，避免在非笔记工作区重复占用 Token
$legacyRulesDir = Join-Path $pluginTarget 'rules'
if (Test-Path $legacyRulesDir) {
    Remove-Item -Path $legacyRulesDir -Recurse -Force
}

Copy-Item -Path (Join-Path $repoRoot 'plugin.json') -Destination (Join-Path $pluginTarget 'plugin.json') -Force
Copy-Item -Path (Join-Path $repoRoot 'mcp_config.json') -Destination (Join-Path $pluginTarget 'mcp_config.json') -Force
Copy-Item -Path (Join-Path $repoRoot 'assets\logo.png') -Destination (Join-Path $pluginTarget 'assets\logo.png') -Force
Copy-Item -Path $mcpBundle -Destination (Join-Path $pluginTarget 'dist\mcp-server.cjs') -Force

Write-Host 'Antigravity MCP 插件已安装完成。请在 Antigravity 的 Customizations / Plugins 中启用 Block Reference Interpreter。' -ForegroundColor Green
Write-Host '提示：AI 协作规则模板位于 docs\block-reference-rules.md，请按需复制到笔记工作区（或公共规则文件夹）的 .agents\rules\ 目录中。' -ForegroundColor DarkGray

Write-Host ''
Write-Host '[3/3] Antigravity IDE 编辑器扩展（.vsix）安装提醒：' -ForegroundColor Yellow
Write-Host '  ⚠️ 安装新版 .vsix 前，请务必先卸载旧版 VS Code 扩展 louis-15.block-reference-interpreter！' -ForegroundColor Red

$vsix = Get-ChildItem -Path $repoRoot -Filter 'antigravity-block-reference-interpreter-*.vsix' |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1

if ($vsix) {
    Write-Host "  最新 .vsix 路径: $($vsix.FullName)" -ForegroundColor Cyan
    Write-Host '  请在 Antigravity IDE 扩展面板点击 ... -> Install from VSIX... 选择上述文件安装，并重载窗口。'
} else {
    Write-Host '  当前目录尚未生成 .vsix，可运行 .\scripts\install.ps1 -Build 自动构建打包。' -ForegroundColor Yellow
}
