@echo off
chcp 65001 >nul
setlocal
title HPC-Lab - Open WebUI accounts
echo 教学账号仅供本机使用。请勿录屏或在共享终端展示。关闭窗口即可结束查看。
echo http://127.0.0.1:18744
node "%~dp0..\tools\instance.cjs"
if errorlevel 1 (
  pause
  exit /b 1
)
"%SystemRoot%\System32\wsl.exe" -d HPC-Lab -u root --cd / --exec python3 -I -c "import json; d=json.load(open('/etc/hpc-ai/accounts.json'));print('\n'.join(n+'@hpc.lab    '+s for n,s in d.items() if n!='admin'))"
if errorlevel 1 echo 请先确认本机 AI 实训部署完成。
pause
cls
