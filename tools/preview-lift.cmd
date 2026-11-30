@echo off
call "%~dp0preview-master.cmd" --lift %*
exit /b %errorlevel%
