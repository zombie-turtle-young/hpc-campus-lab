@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title HPC-Lab - 集群管理平台
echo HPC-Lab
node "%~dp0实验环境\platform\launch.cjs" --open
if errorlevel 1 pause
