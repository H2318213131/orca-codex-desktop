param([Parameter(Mandatory)][ValidateRange(1024,65535)][int]$Port, [int]$ClientPort)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'desktop.ps1')
$package = Get-OfficialCodexDesktop
$path = $package.Executable
# Match the listener and the client's connection against one Windows TCP snapshot.
$connections = @(Get-NetTCPConnection -LocalPort $Port -ErrorAction Stop)
$rows = @($connections | Where-Object { $_.State -eq 'Listen' })
if ($rows.Count -ne 1 -or $rows[0].LocalAddress -ne '127.0.0.1') { throw 'Expected one local desktop listener.' }
$app = Get-CimInstance Win32_Process -Filter "ProcessId=$($rows[0].OwningProcess)"
if ($app.ExecutablePath -ne $path -or $app.CommandLine -notmatch "(?:^|\s)--remote-debugging-port=$Port(?:\s|$)") {
    throw 'Unexpected debug port owner.'
}
$owner = Invoke-CimMethod -InputObject $app -MethodName GetOwnerSid
if ($owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { throw 'Wrong desktop owner.' }
if ($ClientPort) {
    $peer = @($connections | Where-Object {
        $_.State -eq 'Established' -and $_.LocalAddress -eq '127.0.0.1' -and
        $_.RemoteAddress -eq '127.0.0.1' -and $_.RemotePort -eq $ClientPort
    })
    if ($peer.Count -ne 1 -or $peer[0].OwningProcess -ne $app.ProcessId) { throw 'Desktop connection changed.' }
}
[pscustomobject]@{ pid=$app.ProcessId; started=$app.CreationDate.ToUniversalTime().Ticks.ToString(); version=$package.Version.ToString() } | ConvertTo-Json -Compress
