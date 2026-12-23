# Windows PowerShell 5.1. Resolve the Store package for the current user only.
function Resolve-CodexDesktopEntry {
    param($Package, [array]$Applications)
    if ($Package.PackageFamilyName -cne 'OpenAI.Codex_2p2nqsd0c76g0' -or
        $Package.SignatureKind -ne 'Store' -or $Package.Status -ne 'Ok' -or
        $Package.InstallLocation -notmatch '^[a-zA-Z]:[\\/]') {
        throw 'A healthy official Codex Store package is required.'
    }
    $visible = @($Applications | Where-Object {
        $_.VisualElements -and $_.VisualElements.AppListEntry -ne 'none' -and
        $_.EntryPoint -eq 'Windows.FullTrustApplication' -and $_.Executable -match '\.exe$'
    })
    # Desktop and Skydive may share an executable. Only Desktop owns the codex URI.
    $handlers = @($visible | Where-Object {
        @($_.Extensions.Extension | Where-Object {
            $_.Category -eq 'windows.protocol' -and $_.Protocol.Name -eq 'codex'
        }).Count -gt 0
    })
    if ($handlers.Count) { $visible = $handlers }
    if ($visible.Count -ne 1 -or $visible[0].Id -eq 'Skydive' -or
        $visible[0].Id -notmatch '^[A-Za-z][A-Za-z0-9.-]*$') {
        throw 'Cannot identify a unique desktop application in the package manifest.'
    }
    $root = [IO.Path]::GetFullPath($Package.InstallLocation).TrimEnd('\') + '\'
    $relative = [string]$visible[0].Executable
    if ([IO.Path]::IsPathRooted($relative) -or $relative -match '(^|[\\/])\.\.([\\/]|$)|:') {
        throw 'Unexpected application path in the package manifest.'
    }
    $exe = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $relative))
    if (!$exe.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Application path is outside the package.'
    }
    [pscustomobject]@{
        Executable = $exe
        AppId = $Package.PackageFamilyName + '!' + $visible[0].Id
        Version = $Package.Version.ToString()
    }
}

function Get-OfficialCodexDesktop {
    $packages = @(Get-AppxPackage -Name OpenAI.Codex)
    if ($packages.Count -ne 1) { throw 'Expected one official Codex Store installation for this user.' }
    $manifest = Get-AppxPackageManifest -Package $packages[0].PackageFullName
    $entry = Resolve-CodexDesktopEntry $packages[0] @($manifest.Package.Applications.Application)
    if (!(Test-Path -LiteralPath $entry.Executable -PathType Leaf)) {
        throw 'The application file declared in the package manifest is missing.'
    }
    return $entry
}
