@echo off
setlocal
cd /d "%~dp0.."
set "ELECTRON=%CD%\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" exit /b 1
set "RUN=%CD%\dist\master-preview-%RANDOM%-%RANDOM%"
if exist "%RUN%" exit /b 2
mkdir "%RUN%" || exit /b 2
set "ELECTRON_RUN_AS_NODE=1"
start "" /b /wait "%ELECTRON%" tools/master-art.js --preview "%RUN%\sprites"
if errorlevel 1 exit /b 3
echo Preview: "%RUN%"
if /i "%~1"=="--build-only" exit /b 0
set "ELECTRON_RUN_AS_NODE="
set "KAPI_SPRITES=%RUN%\sprites"
set "KAPI_PREVIEW=1"
set "KAPI_SELFTEST="
set "KAPI_NO_UIA=1"
start "" /wait "%ELECTRON%" . "--user-data-dir=%RUN%\profile"
exit /b %errorlevel%
