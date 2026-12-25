# Only synthetic AppX manifests are used in this test.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../plugin/scripts/native-codex/desktop.ps1')
$pkg = [pscustomobject]@{
    PackageFamilyName = 'OpenAI.Codex_2p2nqsd0c76g0'
    SignatureKind = 'Store'
    Status = 'Ok'
    InstallLocation = 'F:\应用 目录\另一个版本'
    Version = '1.0'
}
$entry = [pscustomobject]@{
    Id = 'Desktop'
    EntryPoint = 'Windows.FullTrustApplication'
    VisualElements = @{ DisplayName='Codex' }
    Executable = 'client/Codex App.exe'
}
$helper = [pscustomobject]@{Id='Worker';VisualElements=@{AppListEntry='none'};EntryPoint=$entry.EntryPoint;Executable='helper.exe'}
$result = Resolve-CodexDesktopEntry $pkg @($helper,$entry)
if ($result.Executable -cne 'F:\应用 目录\另一个版本\client\Codex App.exe' -or $result.AppId -cne 'OpenAI.Codex_2p2nqsd0c76g0!Desktop') {throw 'Resolution failed'}
function Assert-DesktopRejected([scriptblock]$Check) {
    try { & $Check | Out-Null } catch { return }
    throw 'Unexpected identity accepted'
}
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($entry,$entry) }
$side = [pscustomobject]@{Id='Skydive';VisualElements=@{DisplayName='Skydive'};EntryPoint=$entry.EntryPoint;Executable=$entry.Executable}
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($side) }
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($entry,$side) }
$protocol = @{Category='windows.protocol';Protocol=@{Name='codex'}}
$entry | Add-Member -NotePropertyName Extensions -NotePropertyValue @{Extension=@(@{Category='windows.appExecutionAlias'},$protocol)}
$primary = Resolve-CodexDesktopEntry $pkg @($helper,$side,$entry)
if ($primary.AppId -cne $result.AppId -or $primary.Executable -cne $result.Executable) { throw 'Skydive shadowed Desktop' }
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($entry,$entry,$side) }
$protocol.Protocol.Name='codex-other'
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($entry,$side) }
$protocol.Protocol.Name='codex'
$entry.Executable = '..\outside.exe'
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($entry) }
$entry.Executable = 'X:\outside.exe'
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($entry) }
$entry.Executable = 'client.exe'
$pkg.PackageFamilyName = 'other'
Assert-DesktopRejected { Resolve-CodexDesktopEntry $pkg @($entry) }
Write-Output 'PASS package path, unicode, Skydive and protocol ownership, ambiguous/untrusted identity, traversal and absolute override'

if ($env:OS -eq 'Windows_NT') {
    $verify = Join-Path $PSScriptRoot '../plugin/scripts/native-codex/verify.ps1'
    $testExe = (Get-Process -Id $PID).Path
    $pkg.PackageFamilyName = 'OpenAI.Codex_2p2nqsd0c76g0'
    $pkg.InstallLocation = Split-Path -Parent $testExe
    $entry.Executable = Split-Path -Leaf $testExe
    $listener = [pscustomobject]@{ State='Listen'; LocalAddress='127.0.0.1'; OwningProcess=111 }
    $socket = [pscustomobject]@{
        State='Established'; LocalAddress='127.0.0.1'; RemoteAddress='127.0.0.1'
        RemotePort=55555; OwningProcess=111
    }
    function Get-AppxPackage { $pkg }
    function Get-AppxPackageManifest { @{ Package=@{ Applications=@{ Application=@($entry) } } } }
    function Get-NetTCPConnection { $listener; $socket }
    function Get-CimInstance {
        [pscustomobject]@{
            ProcessId=111; ExecutablePath=$testExe; CreationDate=[datetime]::UtcNow
            CommandLine='test.exe --remote-debugging-port=19643'
        }
    }
    function Invoke-CimMethod { @{ Sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value } }
    $check = { & $verify -Port 19643 -ClientPort 55555 | ConvertFrom-Json }
    if ((& $check).pid -ne 111) { throw 'Missing verified peer' }
    $socket.OwningProcess = 222
    Assert-DesktopRejected $check
    $socket.OwningProcess = 111
    $socket.RemoteAddress = '192.0.2.1'
    Assert-DesktopRejected $check
    $socket.RemoteAddress = '127.0.0.1'
    $socket.RemotePort = 55556
    Assert-DesktopRejected $check
    $socket.RemotePort = 55555
    $listener.LocalAddress = '0.0.0.0'
    Assert-DesktopRejected $check
    Write-Output 'PASS local listener, client port, peer address and owner'
}
