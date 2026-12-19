@echo off
setlocal EnableExtensions
rem L2 Windows SFX: copy the app and start the launcher.
rem 7zSD extracts this archive to a temporary folder and runs install.cmd,
rem then removes the temporary files after install.cmd exits. The app must
rem live in a persistent per-user folder; data stays outside it (the launcher
rem uses %LOCALAPPDATA%\DigitalCharsheets\data by default).
set "TARGET={{APP_TARGET}}"
if not defined LOCALAPPDATA (
  echo Could not determine LOCALAPPDATA; install stopped. 1>&2
  exit /b 1
)
if not exist "%TARGET%" mkdir "%TARGET%"
robocopy "%~dp0." "%TARGET%" /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:1 >nul
if errorlevel 8 (
  echo Could not copy the application to "%TARGET%". 1>&2
  exit /b 1
)
start "" "%TARGET%\start.cmd"
exit /b 0
