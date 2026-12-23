# Run from PowerShell 7 on Windows. No app is activated and no user files are accessed.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../launcher/scripts/native-codex/desktop.ps1')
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
