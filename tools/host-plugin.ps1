#Requires -Version 7.2
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('review','load','disable','enable','unload','list','register-projects')][string]$Action,
    [string]$Approve
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'workspace/orca'
$profile = Join-Path $root 'workspace/.runtime/desktop/profile'
$plugin = Join-Path $root 'plugin'
$key = 'local.codex-desktop-bridge'
if (!(Test-Path -LiteralPath (Join-Path $app 'out/cli/index.js'))) { throw 'Build the host first.' }
if ($Action -eq 'register-projects') {
    if (!(Test-Path -LiteralPath $profile)) { throw 'Start the enhanced app first.' }
    $record = Join-Path $profile 'codex-workspace-projects.json'
    if (!(Test-Path -LiteralPath $record)) {
        $stream = [IO.File]::Open($record, 'CreateNew', 'Write', 'None')
        try { $stream.Write([Text.Encoding]::UTF8.GetBytes('[]')) } finally { $stream.Dispose() }
    }
    Write-Output 'Restart the enhanced app to use automatic local project registration.'
    return
}
if ($Action -ne 'review' -and !(Test-Path -LiteralPath $profile)) { throw 'Start the enhanced app first.' }
$env:ORCA_USER_DATA_PATH = $profile
$env:ORCA_DEV_USER_DATA_PATH = $profile
$env:ORCA_BACKGROUND_LAUNCH = '1'
$env:ORCA_ENVIRONMENT = $null
$env:ORCA_REMOTE_PAIRING = $null
$env:ORCA_PAIRING_CODE = $null
$cli = Join-Path $app 'out/cli/index.js'
$arguments = switch ($Action) {
    'review' { 'inspect', $plugin }
    'load' { 'dev', 'load', $plugin }
    'unload' { 'dev', 'unload', $plugin }
    'enable' { 'enable', $key }
    'disable' { 'disable', $key }
    'list' { 'list' }
}
$arguments = @($arguments)
if ($Action -ne 'review') { $arguments += @('--environment', 'local') }
if ($Approve) {
    if ($Action -notin @('load','enable')) { throw 'Approval only applies to load and enable.' }
    $arguments += @('--approve', $Approve)
}
& node $cli plugin @arguments --json
exit $LASTEXITCODE
