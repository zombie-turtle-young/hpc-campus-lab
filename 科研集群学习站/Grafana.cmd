@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title HPC-Lab - Grafana
node "%~dp0实验环境\grafana.cjs"
if errorlevel 1 pause
