@echo off
call "%~dp0preview-master.cmd" --final3 %*
exit /b %errorlevel%
