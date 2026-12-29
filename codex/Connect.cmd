@echo off
setlocal
cd /d "%SystemRoot%" || exit /b 1
node "%~dp0launcher.mjs"
set "result=%errorlevel%"
if not "%result%"=="0" pause
exit /b %result%
