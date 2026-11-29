@echo off
call "%~dp0preview-master.cmd" --approved-daily %*
exit /b %errorlevel%
