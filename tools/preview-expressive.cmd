@echo off
call "%~dp0preview-master.cmd" --expressive %*
exit /b %errorlevel%
