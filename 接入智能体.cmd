@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
node scripts/connect.mjs --check
if errorlevel 1 goto end
echo.
echo 只添加汇盾到本机已有的 Codex、WorkBuddy、DeepSeek Harness 配置。原配置会在同目录保留备份。
choice /c YN /n /m "继续接入？[Y/N] "
if errorlevel 2 goto end
node scripts/connect.mjs --apply codex workbuddy desktop web
:end
pause
