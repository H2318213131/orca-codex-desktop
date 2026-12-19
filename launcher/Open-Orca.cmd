@echo off
if exist "%~dp0Orca.exe" (
  start "" "%~dp0Orca.exe"
  exit /b
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -File "%~dp0scripts\Open-Orca.ps1"
if errorlevel 1 pause
