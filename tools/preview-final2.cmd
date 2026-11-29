@echo off
call "%~dp0preview-master.cmd" --final2 %*
exit /b %errorlevel%
