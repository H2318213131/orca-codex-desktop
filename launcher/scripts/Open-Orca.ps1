# Keep Orca and CODEX_HOME isolated. Claude alone uses the existing system profile.
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'orca'
$electron = Join-Path $app 'node_modules\electron\dist\electron.exe'
$profileRoot = Join-Path $root '.runtime\desktop'
$history = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
foreach ($path in @($electron, "$app\out\main\index.js", "$app\out\renderer\index.html", "$app\out\preload\index.js")) {
  if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing build file $path" }
}
foreach ($dir in 'home','profile','roaming','local','temp','logs') {
  [void][IO.Directory]::CreateDirectory((Join-Path $profileRoot $dir))
}
$arguments = '--user-data-dir="' + "$profileRoot\profile" + '" "' + $app + '"'
$vars = @{}
foreach ($key in [Environment]::GetEnvironmentVariables().Keys) {
  if ($key -match '^(ORCA_|CODEX_|ELECTRON_RUN_AS_NODE$|ELECTRON_RENDERER_URL$|NODE_OPTIONS$|OPENAI_API_KEY$|OPENAI_ACCESS_TOKEN$)') {
    $vars[$key] = $null
  }
}
$vars['ORCA_LOCAL_START_MENU'] = [Environment]::GetFolderPath('Programs')
$vars['ORCA_LOCAL_CLAUDE_USER_HOME'] = [Environment]::GetFolderPath('UserProfile')
$vars['HOME'] = "$profileRoot\home"
$vars['USERPROFILE'] = "$profileRoot\home"
$vars['APPDATA'] = "$profileRoot\roaming"
$vars['LOCALAPPDATA'] = "$profileRoot\local"
$vars['TEMP'] = "$profileRoot\temp"
$vars['TMP'] = "$profileRoot\temp"
$vars['ORCA_DEV_USER_DATA_PATH'] = "$profileRoot\profile"
$vars['ORCA_USER_DATA_PATH'] = "$profileRoot\profile"
$vars['ORCA_CLOUD_API_URL'] = 'https://login.onorca.dev'
$vars['ORCA_CLOUD_CLIENT_ID'] = 'orca-desktop'
$vars['CODEX_HOME'] = "$profileRoot\home\.codex"
$vars['ORCA_LOCAL_CODEX_HISTORY_HOME'] = [IO.Path]::GetFullPath($history)
$vars['ORCA_LOCAL_CODEX_CATALOG_READ'] = '1'
$vars['ORCA_LOCAL_CODEX_MOBILE_READ'] = '1'
$vars['ORCA_LOCAL_CODEX_DESKTOP_PORT'] = '19643'
$vars['ORCA_LOCAL_CODEX_MOBILE_SEND'] = '1'
$saved = @{}
try {
  foreach ($key in $vars.Keys) {
    $saved[$key] = [Environment]::GetEnvironmentVariable($key)
    [Environment]::SetEnvironmentVariable($key, $vars[$key])
  }
  $process = Start-Process -FilePath $electron -WorkingDirectory $app -ArgumentList $arguments -WindowStyle Normal -RedirectStandardOutput "$profileRoot\logs\stdout-$PID.log" -RedirectStandardError "$profileRoot\logs\stderr-$PID.log" -PassThru
} finally {
  foreach ($key in $saved.Keys) {
    [Environment]::SetEnvironmentVariable($key, $saved[$key])
  }
}
$process.WaitForExit()
exit $process.ExitCode
