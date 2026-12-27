@echo off
set "WSL_UTF8=1"
chcp 65001 >nul
setlocal
if exist "%~dp0..\runtime\node.exe" set "PATH=%~dp0..\runtime;%PATH%"
title HPC-Lab - Open WebUI accounts
echo 教学账号仅供本机使用。请勿录屏或在共享终端展示。关闭窗口即可结束查看。
node "%~dp0..\tools\instance.cjs" ai-accounts
pause
cls
