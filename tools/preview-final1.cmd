@echo off
call "%~dp0preview-master.cmd" --final1 %*
exit /b %errorlevel%
