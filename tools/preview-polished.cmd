@echo off
call "%~dp0preview-master.cmd" --polished %*
exit /b %errorlevel%
