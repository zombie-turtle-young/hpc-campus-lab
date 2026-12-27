@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title HPC-Lab - Inspect
node "%~dp0实验环境\inspect.cjs"
pause
