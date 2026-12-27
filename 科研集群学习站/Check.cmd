@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title HPC-Lab - Check
node "%~dp0..\tools\instance.cjs"
if errorlevel 1 (
  pause
  exit /b 1
)
"%SystemRoot%\System32\wsl.exe" -d HPC-Lab -u root --cd / --exec /usr/local/sbin/hpc-lab check
pause
