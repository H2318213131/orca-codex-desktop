param([Parameter(Mandatory)][ValidateRange(1024,65535)][int]$Port, [int]$ClientPort)
$ErrorActionPreference = 'Stop'
$package = Get-AppxPackage -Name OpenAI.Codex
if ($package.PackageFamilyName -ne 'OpenAI.Codex_2p2nqsd0c76g0') { throw 'Official desktop package missing.' }
$path = Join-Path $package.InstallLocation 'app\ChatGPT.exe'
$rows = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
if ($rows.Count -ne 1 -or $rows[0].LocalAddress -ne '127.0.0.1') { throw 'Expected one local desktop listener.' }
$app = Get-CimInstance Win32_Process -Filter "ProcessId=$($rows[0].OwningProcess)"
if ($app.ExecutablePath -ne $path -or $app.CommandLine -notmatch "(?:^|\s)--remote-debugging-port=$Port(?:\s|$)") {
    throw 'Unexpected debug port owner.'
}
$owner = Invoke-CimMethod -InputObject $app -MethodName GetOwnerSid
if ($owner.Sid -ne [Security.Principal.WindowsIdentity]::GetCurrent().User.Value) { throw 'Wrong desktop owner.' }
if ($ClientPort) {
    $peer = @(Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort $Port -RemoteAddress 127.0.0.1 -RemotePort $ClientPort -State Established)
    if ($peer.Count -ne 1 -or $peer[0].OwningProcess -ne $app.ProcessId) { throw 'Desktop connection changed.' }
}
[pscustomobject]@{ pid=$app.ProcessId; started=$app.CreationDate.ToUniversalTime().Ticks.ToString(); version=$package.Version.ToString() } | ConvertTo-Json -Compress
