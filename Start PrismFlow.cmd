@echo off
cd /d "%~dp0"
if not exist node_modules\openrgb-sdk (
  call npm.cmd ci --ignore-scripts
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node -e "fetch('http://127.0.0.1:5173/').then(r=>r.text()).then(t=>process.exit(t.includes('PrismFlow')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" http://127.0.0.1:5173
  exit /b
)
start "" /b node -e "setTimeout(()=>require('child_process').execFile('explorer.exe',['http://127.0.0.1:5173']),1100)"
node server.js
pause
