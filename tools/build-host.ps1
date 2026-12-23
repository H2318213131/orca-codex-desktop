#Requires -Version 7.2
[CmdletBinding()]
param(
    [string]$OrcaResources,
    [switch]$ReuseInstall
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'workspace/orca'
$tools = Join-Path $root 'tools'
$cache = Join-Path $root '.cache'
$env:ORCA_BACKGROUND_LAUNCH = '1'
$env:ORCA_PNPM_GLOBAL_VIRTUAL_STORE = '0'
$env:GOMAXPROCS = '1'
$env:pnpm_config_store_dir = Join-Path $cache 'store'
$env:pnpm_config_cache_dir = Join-Path $cache 'cache'
$env:TEMP = Join-Path $cache 'temp'
$env:TMP = $env:TEMP
$env:NODE_DISABLE_COMPILE_CACHE = '1'
New-Item -ItemType Directory -Force $env:TEMP | Out-Null

function Invoke-OrcaBuildStep([string]$program, [string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE -ne 0) { throw "$program $($arguments[0]) failed ($LASTEXITCODE)" }
}
if (-not $IsWindows) { throw 'This host currently targets Windows.' }
if ((node -p 'process.versions.node.split(".")[0]') -ne '24') { throw 'Install Node.js 24.' }
if (-not (Test-Path -LiteralPath $app)) {
    Invoke-OrcaBuildStep 'node' @((Join-Path $tools 'prepare.mjs'))
}
if ($OrcaResources) { $OrcaResources = (Resolve-Path -LiteralPath $OrcaResources).Path }
Push-Location -LiteralPath $app
try {
    $expected = (Get-Content -LiteralPath (Join-Path $root 'host/version.json') -Raw | ConvertFrom-Json).pluginTree
    if ((git write-tree) -ne $expected) { throw 'Unexpected source tree. Start with a clean distribution.' }
    if (-not $ReuseInstall) {
        if (Test-Path -LiteralPath 'node_modules') { throw 'Existing dependencies. Use -ReuseInstall or start in a clean checkout.' }
        Invoke-OrcaBuildStep 'pnpm' @('install')
        Invoke-OrcaBuildStep 'pnpm' @('-C', 'mobile', 'install', '--frozen-lockfile')
    }
    $env:pnpm_config_verify_deps_before_run = 'false'
    & (Join-Path $root 'workspace/scripts/native-codex/Build-Skydive.ps1')
    Invoke-OrcaBuildStep 'node' @('config/scripts/workspace-package-build/build-workspace-packages.mjs')
    Invoke-OrcaBuildStep 'node' @('config/scripts/cli-build/build-cli.mjs')
    Invoke-OrcaBuildStep 'node' @('config/scripts/desktop-build/execution/run-electron-vite-build.mjs')
    Invoke-OrcaBuildStep 'node' @('config/scripts/build/mobile-web-app/build-mobile-web-app-bundle.mjs')
    Invoke-OrcaBuildStep 'node' @('config/scripts/build/mobile-web-app/verify-mobile-web-app-bundle.mjs')
    Invoke-OrcaBuildStep 'node' @('config/scripts/native-build/composition/build-native-for-platform.mjs')
    # A linked dependency may resolve outside the application. Orca only trusts addons in its own tree.
    $security = Join-Path $app 'native/windows-security/build/Release/orca_windows_security.node'
    if (!(Test-Path -LiteralPath $security -PathType Leaf)) {
        Invoke-OrcaBuildStep 'node' @('config/scripts/native-build/windows/build-windows-security-addon.mjs')
        $arch = node -p 'process.arch'
        $security = Join-Path $app ".build/windows-security/$arch/windows-security.node"
    }
    Copy-Item -LiteralPath $security -Destination (Join-Path $app 'out/windows-security.node')
    Invoke-OrcaBuildStep 'node' @('-e', 'const w=require("./out/windows-security.node"); if(!w.currentUserSid() || typeof w.setDaclSddlAsync!=="function")process.exit(1)')
    if ($OrcaResources) {
        Invoke-OrcaBuildStep 'node' @('config/scripts/orcad-distribution/template/build-local-orcad-template.mjs', (Resolve-Path -LiteralPath $OrcaResources).Path)
    }
    # Use the audited payload. Rebuilding the worker with a different toolchain changes its identity.
    Invoke-OrcaBuildStep 'node' @((Join-Path $tools 'verify.mjs'))
    Invoke-OrcaBuildStep 'node' @('out/cli/index.js', 'plugin', 'validate', (Join-Path $root 'plugin'), '--json')
} finally {
    Pop-Location
}
