# Exercise the real decision function. Windows application activation and all notifications are stubbed.
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$env:ORCA_BACKGROUND_LAUNCH = '1'
. (Join-Path $PSScriptRoot '../plugin/scripts/native-codex/startup.ps1')

Initialize-CodexActivation
foreach ($id in 'other!App','OpenAI.Codex_2p2nqsd0c76g0!Skydive','OpenAI.Codex_2p2nqsd0c76g0!App --extra') {
    $refused = $false
    try { [OrcaCodex.DesktopActivation]::Validate($id) } catch [ArgumentException] { $refused=$true }
    if (!$refused) { throw 'Unexpected package accepted' }
}
if (Test-CodexInteractiveSession) { throw 'Background tests cannot launch applications' }

$script:app = [pscustomobject]@{Executable='F:\Other Location\app\ChatGPT.exe';AppId='fake!Main'}
function Get-OfficialCodexDesktop { if($script:missing){throw 'no app'}; return $script:app }
function Get-CodexListenerState { return $script:listener }
function Get-CimInstance { if ($script:probeError) {throw 'not accessible'}; return $script:running }
function Initialize-CodexActivation {
    if ($script:racing) { $script:running=@($script:normal) }
}
function Start-RegisteredCodex {
    param($Desktop)
    if ($Desktop.AppId -ne 'fake!Main') { throw 'non-fixture target' }
    $script:starts++
    if ($script:failLaunch) { throw 'refused' }
}
function Wait-CodexListener { return $script:waitResult }
function Assert-CodexCase([string]$Expected,[int]$Starts=0,[bool]$Launch=$true) {
    $script:starts=0
    $actual=Invoke-CodexStartup -Launch:$Launch
    if ($actual -ne $Expected -or $script:starts -ne $Starts) { throw "Expected $Expected with $Starts starts, got $actual and $script:starts" }
}

$script:normal=[pscustomobject]@{ExecutablePath=$script:app.Executable;CommandLine='ChatGPT.exe'}
$script:running=@()
$script:listener='absent'
$script:waitResult='ready'
Assert-CodexCase 'stopped'
function Test-CodexInteractiveSession { return $true }
Assert-CodexCase 'stopped' 0 $false
Assert-CodexCase 'ready' 1
$script:racing=$true
Assert-CodexCase 'normal'
$script:racing=$false
Assert-CodexCase 'normal'
$script:running=@([pscustomobject]@{ExecutablePath=$script:app.Executable;CommandLine='ChatGPT.exe --type=renderer'})
Assert-CodexCase 'unverified'
$script:running=@([pscustomobject]@{ExecutablePath=$null;CommandLine=$null})
Assert-CodexCase 'unverified'
$script:running=@([pscustomobject]@{ExecutablePath=$script:app.Executable;CommandLine='ChatGPT.exe --remote-debugging-port=19643'})
Assert-CodexCase 'ready'
$script:waitResult='timeout'
Assert-CodexCase 'timeout'
$script:running=@()
Assert-CodexCase 'timeout' 1
$script:failLaunch=$true
Assert-CodexCase 'launchFailed' 1
$script:probeError=$true
Assert-CodexCase 'unverified'
$script:listener='ready'
Assert-CodexCase 'ready'
$script:listener='portConflict'
Assert-CodexCase 'portConflict'
$script:missing=$true
Assert-CodexCase 'notInstalled'
Write-Output 'PASS Windows startup: existing, missing, conflict, no access, race, single launch, timeout and refusal'
