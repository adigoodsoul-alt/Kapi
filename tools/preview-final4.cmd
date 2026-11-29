@echo off
call "%~dp0preview-master.cmd" --final4 %*
exit /b %errorlevel%
