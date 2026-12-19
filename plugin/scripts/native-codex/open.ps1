$ErrorActionPreference = 'Stop'
$port = 19643
$verify = Join-Path $PSScriptRoot 'verify.ps1'
. (Join-Path $PSScriptRoot 'desktop.ps1')
$package = Get-OfficialCodexDesktop
$exe = $package.Executable
if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    & $verify -Port $port | Out-Null
    Write-Output 'Codex Desktop is already connected locally.'
    exit 0
} elseif (Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($exe)) -ErrorAction SilentlyContinue | Where-Object Path -eq $exe) {
    throw 'Codex Desktop is already running. Save your work, quit it from the tray, then open Open-Codex.cmd again.'
}
$scriptPath = Join-Path $PSScriptRoot 'activate.py'
if (Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue) {
    & py.exe -3 -B $scriptPath $port $package.AppId
} elseif (Get-Command python.exe -CommandType Application -ErrorAction SilentlyContinue) {
    & python.exe -B $scriptPath $port $package.AppId
} else {
    throw 'Python 3 is required. Install it, then open Open-Codex.cmd again.'
}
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
