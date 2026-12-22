@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
echo FXGuard - Register one MCP server / 选择要接入的客户端
echo [1] Codex   [2] WorkBuddy   [3] DeepSeek Harness Desktop   [4] DeepSeek Harness Web
choice /c 1234Q /n /m "Choose / 请选择 [1-4], Q = Exit / 退出 "
if errorlevel 5 exit /b 0
if errorlevel 4 (set "target=web") else if errorlevel 3 (set "target=desktop") else if errorlevel 2 (set "target=workbuddy") else if errorlevel 1 (set "target=codex") else exit /b 1
node fxguard.mjs install %target%
if errorlevel 1 goto failed
node fxguard.mjs verify %target%
if errorlevel 1 goto failed
echo OK. Reload the client, then call fx_status. / 重新打开客户端并调用 fx_status。
pause
exit /b 0
:failed
echo See docs/INSTALL.en.md / 请查看 docs/INSTALL.zh-CN.md
pause
exit /b 1
