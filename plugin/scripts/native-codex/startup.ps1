# Windows PowerShell 5.1. No arguments, paths or port numbers come from panel messages.
. (Join-Path $PSScriptRoot 'desktop.ps1')

function Get-CodexListenerState {
    $sockets = @([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
        Where-Object { $_.Port -eq 19643 })
    if (!$sockets.Count) { return 'absent' }
    if ($sockets.Count -ne 1 -or $sockets[0].Address.ToString() -ne '127.0.0.1') { return 'portConflict' }
    try {
        $identity = & (Join-Path $PSScriptRoot 'verify.ps1') -Port 19643 | ConvertFrom-Json
        if ($identity.pid -gt 0) { return 'ready' }
    } catch { }
    return 'portConflict'
}

function Get-CodexProcessState {
    param($Desktop)
    $name = [IO.Path]::GetFileName($Desktop.Executable)
    if ($name -notmatch '^[^''\\/:*?"<>|]+\.exe$') { return 'unverified' }
    $instances = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='$name'" -ErrorAction Stop)
    $uncertain = $false
    foreach ($app in $instances) {
        if (!$app.ExecutablePath) { $uncertain = $true; continue }
        if ($app.ExecutablePath -ine $Desktop.Executable) { continue }
        if ($app.CommandLine -match '(?:^|\s)--type=') { $uncertain = $true; continue }
        if ($app.CommandLine -match '(?:^|\s)--remote-debugging-port=19643(?:\s|$)') { return 'starting' }
        return 'normal'
    }
    if ($uncertain) { return 'unverified' }
    return 'stopped'
}

function Get-CodexConnectionState {
    param($Desktop)
    $state = Get-CodexListenerState
    if ($state -ne 'absent') { return $state }
    return Get-CodexProcessState $Desktop
}

function Initialize-CodexActivation {
    if (!('OrcaCodex.DesktopActivation' -as [type])) {
        Add-Type -Path (Join-Path $PSScriptRoot 'CodexActivation.cs') -ErrorAction Stop
    }
}

function Start-RegisteredCodex {
    param($Desktop)
    [OrcaCodex.DesktopActivation]::Open($Desktop.AppId)
}

function Test-CodexInteractiveSession {
    return $env:ORCA_BACKGROUND_LAUNCH -ne '1' -and [Environment]::UserInteractive -and
        [Diagnostics.Process]::GetCurrentProcess().SessionId -ne 0
}

function Wait-CodexListener {
    $deadline = [DateTime]::UtcNow.AddSeconds(40)
    do {
        Start-Sleep -Milliseconds 500
        $state = Get-CodexListenerState
        if ($state -ne 'absent') { return $state }
    } while ([DateTime]::UtcNow -lt $deadline)
    return 'timeout'
}

function Invoke-CodexStartup {
    param([switch]$Launch, [Diagnostics.Process]$Owner)
    try { $desktop = Get-OfficialCodexDesktop } catch { return 'notInstalled' }
    $lock = $null
    $held = $false
    try {
        # Serialize the installed plugin, a second Orca window and the personal launcher.
        if ($Launch) {
            $lock = [Threading.Mutex]::new($false, 'Local\Orca.CodexDesktop.Start.19643')
            try { $held = $lock.WaitOne(0) }
            catch [Threading.AbandonedMutexException] { $held = $true }
            if (!$held) { return Wait-CodexListener }
        }
        $state = Get-CodexConnectionState $desktop
        if ($state -eq 'starting') { return Wait-CodexListener }
        if ($state -ne 'stopped' -or !$Launch) { return $state }
        if (!(Test-CodexInteractiveSession)) { return 'stopped' }
        try { Initialize-CodexActivation } catch { return 'launchFailed' }
        # A manual launch or a package update may have won the race during COM setup.
        $fresh = Get-OfficialCodexDesktop
        if ($fresh.AppId -cne $desktop.AppId -or $fresh.Executable -ine $desktop.Executable) { return 'unverified' }
        $state = Get-CodexConnectionState $fresh
        if ($state -eq 'starting') { return Wait-CodexListener }
        if ($state -ne 'stopped') { return $state }
        if ($Owner -and $Owner.HasExited) { return 'cancelled' }
        try { Start-RegisteredCodex $fresh } catch { return 'launchFailed' }
        return Wait-CodexListener
    } catch {
        return 'unverified'
    } finally {
        if ($held) { $lock.ReleaseMutex() }
        if ($lock) { $lock.Dispose() }
    }
}
