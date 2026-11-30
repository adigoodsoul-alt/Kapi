@echo off
setlocal
cd /d "%~dp0.."
set "ELECTRON=%CD%\node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON%" exit /b 1
set "RUN=%CD%\dist\master-preview-%RANDOM%-%RANDOM%"
if exist "%RUN%" exit /b 2
mkdir "%RUN%" || exit /b 2
set "ELECTRON_RUN_AS_NODE=1"
set "MOTION_FLAG="
if /i "%~1"=="--motion2" set "MOTION_FLAG=--motion2"
if /i "%~2"=="--motion2" set "MOTION_FLAG=--motion2"
if /i "%~1"=="--approved" set "MOTION_FLAG=--approved"
if /i "%~2"=="--approved" set "MOTION_FLAG=--approved"
if /i "%~1"=="--expressive" set "MOTION_FLAG=--expressive"
if /i "%~2"=="--expressive" set "MOTION_FLAG=--expressive"
if /i "%~1"=="--approved-daily" set "MOTION_FLAG=--approved-daily"
if /i "%~2"=="--approved-daily" set "MOTION_FLAG=--approved-daily"
if /i "%~1"=="--polished" set "MOTION_FLAG=--polished"
if /i "%~2"=="--polished" set "MOTION_FLAG=--polished"
if /i "%~1"=="--final1" set "MOTION_FLAG=--final1"
if /i "%~2"=="--final1" set "MOTION_FLAG=--final1"
if /i "%~1"=="--final2" set "MOTION_FLAG=--final2"
if /i "%~2"=="--final2" set "MOTION_FLAG=--final2"
if /i "%~1"=="--final3" set "MOTION_FLAG=--final3"
if /i "%~2"=="--final3" set "MOTION_FLAG=--final3"
if /i "%~1"=="--final4" set "MOTION_FLAG=--final4"
if /i "%~2"=="--final4" set "MOTION_FLAG=--final4"
if /i "%~1"=="--lift" set "MOTION_FLAG=--lift"
if /i "%~2"=="--lift" set "MOTION_FLAG=--lift"
start "" /b /wait "%ELECTRON%" tools/master-art.js --preview "%RUN%\sprites" %MOTION_FLAG%
if errorlevel 1 exit /b 3
echo Preview: "%RUN%"
if /i "%~1"=="--build-only" exit /b 0
if /i "%~2"=="--build-only" exit /b 0
set "ELECTRON_RUN_AS_NODE="
set "KAPI_SPRITES=%RUN%\sprites"
set "KAPI_PREVIEW=1"
set "KAPI_SELFTEST="
set "KAPI_NO_UIA=1"
start "" /wait "%ELECTRON%" . "--user-data-dir=%RUN%\profile"
exit /b %errorlevel%
