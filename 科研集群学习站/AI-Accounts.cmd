@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "WSL_UTF8=1"
set "ERRORLEVEL="
pushd "%~dp0" || (
  pause
  exit /b 1
)
set "labCodePage="
for /f "tokens=2 delims=:" %%P in ('chcp') do set "labCodePage=%%P"
chcp 65001 >nul
if exist "%~dp0..\runtime\node.exe" set "PATH=%~dp0..\runtime;%PATH%"
title HPC-Lab - Open WebUI accounts
echo 教学账号仅供本机使用。请勿录屏或在共享终端展示。关闭窗口即可结束查看。

node.exe "%~dp0..\tools\instance.cjs" ai-accounts
set "labResult=%ERRORLEVEL%"
popd
pause
cls
if defined labCodePage chcp %labCodePage% >nul
endlocal & exit /b %labResult%
