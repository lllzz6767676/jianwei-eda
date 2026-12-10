@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\pdfjs-dist\package.json" (
  call npm ci
  if errorlevel 1 goto failed
)
node "scripts\start-local.cjs"
if errorlevel 1 goto failed
exit /b 0
:failed
pause
exit /b 1
