@echo off
setlocal
cd /d "%SystemRoot%" || exit /b 1
node "%~dp0setup.mjs"
set "result=%errorlevel%"
pause
exit /b %result%
