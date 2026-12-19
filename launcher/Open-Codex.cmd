@echo off
setlocal
powershell.exe -NoProfile -NonInteractive -File "%~dp0scripts\native-codex\open.ps1"
if errorlevel 1 pause
