@echo off
set "WSL_UTF8=1"
chcp 65001 >nul
setlocal
if exist "%~dp0..\runtime\node.exe" set "PATH=%~dp0..\runtime;%PATH%"
cd /d "%~dp0"
title HPC-Lab - Install-Lab
where node.exe >nul 2>&1
if errorlevel 1 (
  echo 请先安装 x64 Node.js 18 或更高版本，再重新运行 Install-Lab.cmd。
  pause
  exit /b 1
)
node "%~dp0实验环境\install.cjs"
pause
