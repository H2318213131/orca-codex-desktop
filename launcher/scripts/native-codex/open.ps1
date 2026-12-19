$ErrorActionPreference = 'Stop'
$port = 19643
$verify = Join-Path $PSScriptRoot 'verify.ps1'
$package = Get-AppxPackage -Name OpenAI.Codex
if ($package.PackageFamilyName -ne 'OpenAI.Codex_2p2nqsd0c76g0') { throw 'Official Codex Desktop not found.' }
$exe = Join-Path $package.InstallLocation 'app\ChatGPT.exe'
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    & $verify -Port $port | Out-Null
} elseif (Get-Process ChatGPT -ErrorAction SilentlyContinue | Where-Object Path -eq $exe) {
    throw 'Codex Desktop is already running. Save your work, quit it from the tray, then open Open-Codex.cmd again.'
}
& python.exe -B (Join-Path $PSScriptRoot 'activate.py') $port
if ($LASTEXITCODE -ne 0) { throw 'Windows could not activate Codex Desktop.' }
$deadline = [DateTime]::UtcNow.AddSeconds(45)
do {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        & $verify -Port $port
        return
    }
    Start-Sleep -Milliseconds 500
} while ([DateTime]::UtcNow -lt $deadline)
throw 'Desktop did not open the local connection. Check the official app window.'
