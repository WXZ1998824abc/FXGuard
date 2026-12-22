@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
node scripts/connect.mjs --check
node scripts/verify-clients.mjs
pause
