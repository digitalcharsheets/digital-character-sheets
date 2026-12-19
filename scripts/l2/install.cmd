@echo off
setlocal EnableExtensions
rem ─── L2 Windows SFX: копирование приложения и запуск лаунчера ───────────
rem 7zSD распаковывает этот архив во временный каталог и запускает install.cmd,
rem а после выхода удаляет временные файлы. Приложение должно жить в
rem постоянном каталоге пользователя, а data/ — вне его (лаунчер по умолчанию
rem использует %LOCALAPPDATA%\DigitalCharsheets\data).
set "TARGET={{APP_TARGET}}"
if not defined LOCALAPPDATA (
  echo Не удалось определить LOCALAPPDATA; установка остановлена. 1>&2
  exit /b 1
)
if not exist "%TARGET%" mkdir "%TARGET%"
robocopy "%~dp0." "%TARGET%" /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:1 >nul
if errorlevel 8 (
  echo Не удалось скопировать приложение в "%TARGET%". 1>&2
  exit /b 1
)
start "" "%TARGET%\start.cmd"
exit /b 0
