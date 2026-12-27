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
title HPC-Lab - Shell
node.exe "%~dp0..\tools\instance.cjs" shell
set "labResult=%ERRORLEVEL%"
popd
if not "%labResult%"=="0" pause
if defined labCodePage chcp %labCodePage% >nul
endlocal & exit /b %labResult%
