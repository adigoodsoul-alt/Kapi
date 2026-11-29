@echo off
setlocal
cd /d "%~dp0.."
set "ELECTRON_RUN_AS_NODE=1"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Local Electron executable not found.
  exit /b 1
)
start "" /b /wait "node_modules\electron\dist\electron.exe" --test "test/*.test.js"
exit /b %errorlevel%
