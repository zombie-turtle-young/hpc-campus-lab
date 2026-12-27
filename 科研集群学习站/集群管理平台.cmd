@echo off
set "WSL_UTF8=1"
chcp 65001 >nul
setlocal
if exist "%~dp0..\runtime\node.exe" set "PATH=%~dp0..\runtime;%PATH%"
cd /d "%~dp0"
title HPC-Lab - 集群管理平台
echo HPC-Lab
node "%~dp0实验环境\platform\launch.cjs" --open
if errorlevel 1 pause
