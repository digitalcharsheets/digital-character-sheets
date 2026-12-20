@echo off
setlocal EnableExtensions
rem Digital Character Sheets: allow LAN access through Windows Firewall.
rem Adds an inbound rule for the bundled Node.js runtime on the private
rem network profile only. The application itself runs as the current user;
rem administrator rights are needed only for this firewall rule.
rem Run it from the Start Menu shortcut, from the installer option or directly.
set "RULE=Digital Character Sheets (LAN)"
set "NODE=%~dp0runtime\node.exe"

if not exist "%NODE%" (
  echo Could not find "%NODE%". Run this file from the Digital Character Sheets installation folder. 1>&2
  pause
  exit /b 1
)

rem fltmc and net session succeed only in an elevated (administrator) process.
fltmc >nul 2>&1
if not errorlevel 1 goto apply
net session >nul 2>&1
if not errorlevel 1 goto apply

echo Administrator rights are required to add the firewall rule. Windows will ask for confirmation.
set "DCS_LAN_HELPER=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Process -FilePath $env:DCS_LAN_HELPER -Verb RunAs -ErrorAction Stop } catch { exit 1 }"
if errorlevel 1 (
  echo Could not start the elevated helper. Run this file as administrator. 1>&2
  pause
  exit /b 1
)
exit /b 0

:apply
rem Replace an older rule with the same name so the helper is idempotent and
rem follows the app if it was installed to another folder.
netsh advfirewall firewall delete rule name="%RULE%" >nul 2>&1
netsh advfirewall firewall add rule name="Digital Character Sheets (LAN)" dir=in action=allow program="%~dp0runtime\node.exe" profile=private enable=yes
if errorlevel 1 (
  echo Could not add the firewall rule. Run this file as administrator. 1>&2
  pause
  exit /b 1
)
echo Firewall rule "%RULE%" added: inbound allow for "%NODE%" on private networks.
exit /b 0
