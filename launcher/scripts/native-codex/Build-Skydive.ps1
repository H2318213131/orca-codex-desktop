$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$bin = Join-Path $root '.runtime\desktop\bin'
[void][IO.Directory]::CreateDirectory($bin)
$fx = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
& "$fx\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 /r:System.Windows.Forms.dll "/r:$fx\WPF\UIAutomationClient.dll" "/r:$fx\WPF\UIAutomationTypes.dll" "/r:$fx\WPF\WindowsBase.dll" "/out:$bin\OrcaSkydive.exe" "$PSScriptRoot\SkydiveWindow.cs" "$PSScriptRoot\SkydiveSession.cs"
if ($LASTEXITCODE) { throw 'Skydive helper build failed' }
