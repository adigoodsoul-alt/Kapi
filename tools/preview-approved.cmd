@echo off
call "%~dp0preview-master.cmd" --approved %*
exit /b %errorlevel%
