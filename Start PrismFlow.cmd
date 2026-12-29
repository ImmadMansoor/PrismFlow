@echo off
cd /d "%~dp0"
if not exist node_modules\ws (
  call npm.cmd ci --ignore-scripts
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
if not exist PrismFlow.exe (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\build-native.ps1
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
start "" "%~dp0PrismFlow.exe"
exit /b 0
