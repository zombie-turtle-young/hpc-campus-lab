@echo off
set "WSL_UTF8=1"
chcp 65001 >nul
setlocal
if exist "%~dp0..\runtime\node.exe" set "PATH=%~dp0..\runtime;%PATH%"
cd /d "%~dp0"
node "实验环境\ai-bill.cjs" %1
pause
