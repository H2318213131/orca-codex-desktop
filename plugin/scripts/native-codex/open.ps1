#Requires -Version 5.1
param(
    [ValidateSet('Manual','Check','Connect')][string]$Mode = 'Manual',
    [ValidateRange(0,2147483647)][int]$OwnerId = 0
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'startup.ps1')
$ownerProcess = $null
if ($Mode -eq 'Connect') {
    if (!$OwnerId) { throw 'Orca owner is required.' }
    $ownerProcess = Get-Process -Id $OwnerId -ErrorAction Stop
    if ($ownerProcess.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) { throw 'Invalid session.' }
}
$state = Invoke-CodexStartup -Launch:($Mode -ne 'Check') -Owner $ownerProcess
if ($Mode -ne 'Manual') {
    Write-Output $state
} elseif ($state -eq 'ready') {
    Write-Output 'Codex Desktop is connected locally.'
} elseif ($state -eq 'normal') {
    throw 'Codex Desktop is running without local debugging. Save your work, exit Codex from the tray and retry.'
} else {
    throw "Could not connect to Codex Desktop ($state). Check the official app and the local port."
}
