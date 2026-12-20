@echo off
setlocal EnableExtensions
rem L2 Windows SFX: copy the app and start the launcher.
rem 7zSD extracts this archive to a temporary folder and runs install.cmd,
rem then removes the temporary files after install.cmd exits. The app must
rem live in a persistent per-user folder; data stays outside it (the launcher
rem uses %LOCALAPPDATA%\DigitalCharsheets\data by default).
rem DCS_SFX_NO_START=1 is the headless/CI opt-out: copy the files and exit
rem without launching start.cmd (no launcher console, data or browser).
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
if "%DCS_SFX_NO_START%"=="1" (
  echo Installed to "%TARGET%". Launcher not started because DCS_SFX_NO_START=1.
  exit /b 0
)
start "" "%TARGET%\start.cmd"
exit /b 0
