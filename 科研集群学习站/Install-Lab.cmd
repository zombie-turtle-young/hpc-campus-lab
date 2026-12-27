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
title HPC-Lab - Install-Lab
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo 请先安装 x64 Node.js 18 或更高版本，再重新运行 Install-Lab.cmd。
  set "labResult=1"
  goto finish
)
node.exe "%~dp0实验环境\install.cjs"
set "labResult=%ERRORLEVEL%"
:finish
popd
pause
if defined labCodePage chcp %labCodePage% >nul
endlocal & exit /b %labResult%
