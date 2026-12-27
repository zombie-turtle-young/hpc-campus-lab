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
title HPC-Lab - 管理平台账号
echo 仅限本人在本机查看，勿向他人展示。修改密码后初始口令失效。

node.exe "%~dp0实验环境\platform\launch.cjs" --accounts
set "labResult=%ERRORLEVEL%"
popd
pause
cls
if defined labCodePage chcp %labCodePage% >nul
endlocal & exit /b %labResult%
