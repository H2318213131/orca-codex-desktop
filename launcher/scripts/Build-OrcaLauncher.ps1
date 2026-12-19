$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /codepage:65001 "/win32icon:$root\orca\resources\build\icon.ico" "/out:$root\Orca.exe" "$PSScriptRoot\OrcaLauncher.cs"
if ($LASTEXITCODE) { throw 'Orca launcher build failed' }
