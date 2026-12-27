@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title HPC-Lab - 管理平台账号
echo 仅限本人在本机查看，勿向他人展示。修改密码后初始口令失效。
node "%~dp0实验环境\platform\launch.cjs" --accounts
pause
cls
