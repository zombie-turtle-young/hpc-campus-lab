@echo off
set "WSL_UTF8=1"
chcp 65001 >nul
setlocal
if exist "%~dp0..\runtime\node.exe" set "PATH=%~dp0..\runtime;%PATH%"
cd /d "%~dp0"
echo 仅适用于通过本版 Install-Lab.cmd 新装的 NVIDIA WSL2 教学环境。需联网。
node "实验环境\ai-install.cjs"
pause
