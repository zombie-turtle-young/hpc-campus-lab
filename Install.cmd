@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "WSL_UTF8=1"
chcp 65001 >nul
title HPC Campus Lab
cd /d "%~dp0" || exit /b 1
if exist "%~dp0runtime\node.exe" (
  set "PATH=%~dp0runtime;%PATH%"
  "%~dp0runtime\node.exe" "%~dp0tools\one-click.cjs" %*
) else (
  where.exe node.exe >nul 2>&1
  if errorlevel 1 (
    echo 这个源码目录没有内置 Node.js。请解压带 runtime 的发布包，或安装 x64 Node.js 18 以上版本。
    echo 无需安装即可双击「科研集群学习站」中的 index.html 阅读全部课程。
    if "%~1"=="" pause
    exit /b 1
  )
  node.exe "%~dp0tools\one-click.cjs" %*
)
set "labResult=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %labResult%
