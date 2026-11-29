@echo off
setlocal
cd /d "%~dp0.."
set "ELECTRON_RUN_AS_NODE=1"
if not exist "node_modules\electron\dist\electron.exe" exit /b 1
start "" /b /wait "node_modules\electron\dist\electron.exe" tools/benchmark-electron.js %*
exit /b %errorlevel%
