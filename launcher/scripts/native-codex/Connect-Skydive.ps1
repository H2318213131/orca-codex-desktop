# Manual connection only. Never launch an elevated Orca or pass task text to a process.
#Requires -Version 5.1
param(
    [Parameter(Mandatory)][ValidateSet('Desktop','Worker')][string]$Mode,
    [Parameter(Mandatory)][ValidateRange(1,2147483647)][int]$OwnerId,
    [Parameter(Mandatory)][ValidatePattern('^[a-f0-9]{32}$')][string]$Session
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$ownerProcess = Get-Process -Id $OwnerId
if ($ownerProcess.SessionId -ne [Diagnostics.Process]::GetCurrentProcess().SessionId) { throw 'Wrong session.' }
$caller = Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
if ($caller.ParentProcessId -ne $OwnerId) { throw 'Host is not the caller.' }
. (Join-Path $PSScriptRoot 'desktop.ps1')
$codex = Get-OfficialCodexDesktop
if (!(Test-Path -LiteralPath (Join-Path (Split-Path $codex.Executable) 'resources\skydive\Skydive.exe') -PathType Leaf)) { throw 'Skydive not installed.' }

if ($Mode -eq 'Worker') {
    $worker = Get-CimInstance Win32_Process -Filter "ProcessId=$OwnerId"
    $parent = Get-Process -Id $worker.ParentProcessId
    $path = $ownerProcess.Path
    if (!$path -or (Split-Path -Leaf $path) -ine 'Orca.exe' -or $path -ine $parent.Path -or
        $parent.SessionId -ne $ownerProcess.SessionId -or $parent.StartTime -gt $ownerProcess.StartTime -or
        $worker.CommandLine -notmatch '\\app\.asar\.unpacked\\(?:out\\main\\)?plugin-host-entry\.js("|$|\s)') {
        throw 'Expected the installed Orca plugin worker.'
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $path
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )CN=SignPath Foundation(,|$)' -or
        $ownerProcess.MainModule.FileVersionInfo.ProductName -ne 'Orca') { throw 'Unsupported Orca signature.' }
    $dir = Join-Path ([IO.Path]::GetTempPath()) ('OrcaSkydive-' + $Session)
    if (Test-Path -LiteralPath $dir) { throw 'Destination already exists.' }
    [void][IO.Directory]::CreateDirectory($dir)
    $helper = Join-Path $dir 'OrcaSkydive.exe'
    $identity = Join-Path $dir 'ApprovedWorker.cs'
    $start = $ownerProcess.StartTime.ToUniversalTime().Ticks
    [IO.File]::WriteAllText($identity, "static class ApprovedWorker { public const int Id=$OwnerId; public const long Start=$($start)L; }")
    $fx = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
    & "$fx\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 /define:STOCK_ORCA /r:System.Windows.Forms.dll "/r:$fx\WPF\UIAutomationClient.dll" "/r:$fx\WPF\UIAutomationTypes.dll" "/r:$fx\WPF\WindowsBase.dll" "/out:$helper" "$PSScriptRoot\SkydiveWindow.cs" "$PSScriptRoot\SkydiveSession.cs" $identity
    if ($LASTEXITCODE) { throw 'Cannot build the Skydive helper.' }
} else {
    if ($ownerProcess.Path -ine (Join-Path $root 'orca\node_modules\electron\dist\electron.exe')) { throw 'Unexpected desktop.' }
    $helper = Join-Path $root '.runtime\desktop\bin\OrcaSkydive.exe'
}
if ($ownerProcess.HasExited -or !(Test-Path -LiteralPath $helper -PathType Leaf)) { throw 'No host or helper.' }
try {
    $child=Start-Process -FilePath $helper -ArgumentList @($OwnerId,$Session) -WorkingDirectory (Split-Path $helper) -Verb RunAs -WindowStyle Hidden -PassThru
} catch {
    if ($_.Exception.NativeErrorCode -eq 1223 -or $_.Exception.InnerException.NativeErrorCode -eq 1223) { exit 1223 }
    throw
}
if ($child.WaitForExit(250)) { throw 'The Skydive helper refused this host.' }
