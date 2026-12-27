@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
node "实验环境\ai-bill.cjs" %1
pause
