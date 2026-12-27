@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title HPC-Lab - 关闭管理平台
echo HPC-Lab
node "%~dp0实验环境\platform\launch.cjs" --stop
if errorlevel 1 pause
