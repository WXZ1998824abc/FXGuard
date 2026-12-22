@echo off
setlocal
cd /d "%~dp0"
node fxguard.mjs ui --open
if errorlevel 1 pause
