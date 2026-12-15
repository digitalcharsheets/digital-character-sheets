@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "DCS_NODE=runtime\node.exe"
if not exist "%DCS_NODE%" set "DCS_NODE=node"
set "DCS_LAUNCHER=launcher.mjs"
if not exist "%DCS_LAUNCHER%" if exist "..\launcher.mjs" set "DCS_LAUNCHER=..\launcher.mjs"
"%DCS_NODE%" "%DCS_LAUNCHER%" %*
if errorlevel 1 pause
