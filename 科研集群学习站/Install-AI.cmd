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
echo 仅适用于通过本版 Install-Lab.cmd 新装的 NVIDIA WSL2 教学环境。需联网。

node.exe "%~dp0实验环境\ai-install.cjs"
set "labResult=%ERRORLEVEL%"
popd
pause
if defined labCodePage chcp %labCodePage% >nul
endlocal & exit /b %labResult%
