; -*- coding: utf-8 -*-
; ─── LANDMARK: L2 WINDOWS INSTALLER (NSIS) ─────────────────────────────────
; Per-user installer for Digital Character Sheets on Windows x64.
;
; RequestExecutionLevel user: installing and uninstalling never ask for UAC.
; The application goes to %LOCALAPPDATA%\DigitalCharsheets\app by default
; (the directory page can change it); user data always stays in
; %LOCALAPPDATA%\DigitalCharsheets\data, which the launcher creates and this
; script never creates, edits or removes.
;
; Entry points: the Start Menu, desktop and finish-page shortcuts start
; dcs-tray.exe (the tray starts the server in the background and opens the
; browser). start.cmd stays in the folder as an emergency console entry point;
; lan-access.cmd stays as the fallback LAN helper. The old LAN Start Menu
; shortcut is removed on install/update/uninstall. The optional Startup
; shortcut runs dcs-tray.exe --background.
;
; Language rules (0.60.0-rc.2):
;   * every interactive install starts with the standard NSIS language dialog
;     (English / Русский), even when a language was saved before; the saved
;     value HKCU\${APP_KEY}\InstallerLanguage is the pre-selected default and
;     is written back after the dialog. Cancel exits before any file or
;     setting changes. `/S` never shows the dialog and uses the saved language
;     or the Windows UI language; `$LANGUAGE` 1049 means Russian, anything
;     else English;
;   * the uninstaller remembers the installer language (MUI_UNGETLANGUAGE):
;     a saved value is used without a dialog, without one the dialog is shown
;     interactively (or the system language is used in /S). Cancel exits
;     without changes;
;   * every helper call receives `--lang en|ru` derived from `$LANGUAGE`
;     (`$DCS_LANG`): shutdown, allow-lan, uninstall-data and remove-lan;
;   * on a clean install (no manifest, dcs-tray.exe or launcher.mjs in
;     $INSTDIR) and only when %LOCALAPPDATA%\DigitalCharsheets\desktop.json
;     does not exist yet, setup atomically (tmp + rename) seeds the tray UI
;     language as `{"version":1,"language":"en"|"ru"}`. Updates and an existing
;     desktop.json are never touched (the user's choice wins); a seeding error
;     is reported in the details and never fails the installation. The tray
;     reads desktop.json.language; `--lang` overrides it for one helper call.
;
; Update rules:
;   * before any file is touched, the new helper extracted to $PLUGINSDIR runs
;     `--shutdown --report-running --app-dir $INSTDIR`: 0 — nothing was running,
;     4 — the tray was stopped and is started again in the background after the
;     update, 2 — old console processes from the folder were found (nothing is
;     killed; the update is aborted before removing files), 1 — timeout/error
;     (also aborted before removing files);
;   * default app folder — the new payload and manifest are unpacked into
;     app.staging next to the app, the old app is renamed to app.old, staging
;     becomes app, portable data/ from app.old moves into the new app, the
;     required files are checked and only then is app.old removed. Any failure
;     restores app.old (and its data/) and aborts the installation; a locked
;     file never leaves the app half replaced;
;   * custom app folder — the new payload is unpacked into .dcs-staging inside
;     the folder and checked, then only the files listed in the install
;     manifest of the previous setup are removed and the staged files are
;     moved into place; foreign files and data/ are kept. A failure restores
;     the previous manifest so the next run can finish the cleanup and aborts;
;   * the desktop/autostart checkbox state on an update follows the actual
;     .lnk files, so an update never silently turns them off (or back on);
;   * desktop.json, the per-user data folder and backups/ live outside the app
;     folder and are never created, overwritten or removed by setup.
; Uninstall rules: the installed helper stops the tray/server first
; (`--shutdown --report-running`: 2 — old console processes, 1 — timeout/error;
; both abort before any file is removed). In the interactive uninstaller the
; installed helper then runs `--uninstall-data --app-dir $INSTDIR` before any
; app file is removed: it shows the native data/backups/final-backup dialogs
; (default: keep data and backups) and returns 0 to continue, 2 when the user
; cancelled (abort, nothing removed) or 1 on error (abort, data/app not
; removed). `/S` never calls the interactive helper: data/ and backups/ are
; always kept and no UI is shown. Default folder — remove everything except
; data/; custom folder — remove only the files listed in the install manifest
; (or the known payload entries when the manifest is missing); foreign files
; and data/ are kept either way. Files still in use abort the removal before
; shortcuts/registry are deleted. After a successful removal the shortcuts,
; Startup link, HKCU entries, desktop.json and data-move.json are deleted;
; data/, backups/ and logs stay. The firewall rule is removed best-effort via
; `$PLUGINSDIR\dcs-tray.exe --remove-lan` in the interactive uninstaller
; (no UAC when the rule is absent, cancel/error only shows a message) and via
; an unelevated netsh fallback in /S (no UAC there); the uninstall continues
; either way.
;
; Build: scripts/l2/build-windows-installer.mjs substitutes the double-brace
; placeholders below (version, publisher, build paths, tray helper, manifest
; and the fallback cleanup list) and runs makensis; do not compile the template
; by hand. The placeholders are listed in build-windows-installer.mjs.

Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 32
SetDatablockOptimize on
BrandingText "Digital Character Sheets"
ShowInstDetails hide
ShowUninstDetails hide
XPStyle on
ManifestDPIAware true

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "Sections.nsh"

!define APP_NAME "Digital Character Sheets"
!define APP_ID "DigitalCharsheets"
!define VERSION "{{VERSION}}"
!define VERSION4 "{{VERSION4}}"
!define PUBLISHER "{{PUBLISHER}}"
; Fixed per-user targets: the app folder can be changed on the directory page,
; the data folder is where the launcher always keeps user data by default.
!define APP_TARGET "$LOCALAPPDATA\DigitalCharsheets\app"
!define DATA_TARGET "$LOCALAPPDATA\DigitalCharsheets\data"
!define PAYLOAD_GLOB "{{PAYLOAD_GLOB}}"
!define OUT_FILE "{{OUT_FILE}}"
!define ICON_FILE "{{ICON_FILE}}"
!define TRAY_HELPER "{{TRAY_HELPER}}"
!define LAN_HELPER "{{LAN_HELPER}}"
!define MANIFEST_FILE "{{MANIFEST_FILE}}"
!define MANIFEST_NAME ".dcs-installed-files.txt"
!define TRAY_EXE "dcs-tray.exe"
!define ESTIMATED_SIZE_KB "{{ESTIMATED_SIZE_KB}}"
!define RULE_NAME "Digital Character Sheets (LAN)"
!define APP_KEY "Software\${APP_ID}"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
; NSIS language ids used for the tray language seeding and --lang.
!define LANG_EN 1033
!define LANG_RU 1049

; Section indices for the flag calls that run before the sections themselves
; are declared below (the declaration order is: main, desktop, autostart, LAN).
!define SEC_APP 0
!define SEC_DESKTOP 1
!define SEC_AUTOSTART 2
!define SEC_LAN 3

Name "${APP_NAME} ${VERSION}"
Caption "${APP_NAME} ${VERSION} Setup"
OutFile "${OUT_FILE}"
; Leave the default empty so /D=, InstallDirRegKey and the per-user default
; below are resolved in that order at runtime (see .onInit).
InstallDir ""
InstallDirRegKey HKCU "${APP_KEY}" "InstallDir"
RequestExecutionLevel user

; State shared between the sections and callbacks: where the old app is moved
; aside, where the new payload is unpacked, and whether the tray was running.
Var DCS_OLD
Var DCS_STAGING
Var DCS_WAS_RUNNING
; "en"/"ru" for helper calls (from $LANGUAGE after MUI language selection) and
; whether $INSTDIR already holds an installation (no language seeding then).
Var DCS_LANG
Var DCS_IS_UPDATE

VIProductVersion "${VERSION4}"
VIAddVersionKey /LANG=0 "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=0 "CompanyName" "${PUBLISHER}"
VIAddVersionKey /LANG=0 "FileDescription" "${APP_NAME} ${VERSION} Setup"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "InternalName" "DigitalCharsheetsSetup"
VIAddVersionKey /LANG=0 "LegalCopyright" "Copyright (c) 2026 OtherSelf and Ruslan Komlev (ThFree)"

; ─── Custom strings (English 1033 and Russian 1049) ────────────────────────
; Language ids are written out numerically because MUI_LANGUAGE is inserted
; after the pages (MUI requires the pages first) and LangStrings used by page
; macros must already exist when the pages are declared.
LangString StrWelcomeTitle 1033 "Install ${APP_NAME} ${VERSION}"
LangString StrWelcomeTitle 1049 "Установка ${APP_NAME} ${VERSION}"
LangString StrWelcomeText 1033 "This installer installs ${APP_NAME} for the current Windows user only: no administrator rights and no UAC prompt.$\r$\n$\r$\nApplication folder (can be changed on the next page):$\r$\n    ${APP_TARGET}$\r$\n$\r$\nUser data is kept separately in:$\r$\n    ${DATA_TARGET}$\r$\n$\r$\nThe application starts from the tray: the Start Menu and desktop shortcuts open dcs-tray.exe. You can close the running application before updating, or let setup do it.$\r$\n$\r$\nClick Next to continue."
LangString StrWelcomeText 1049 "Установщик ставит ${APP_NAME} только для текущего пользователя Windows: права администратора и UAC не нужны.$\r$\n$\r$\nПапка приложения (её можно изменить на следующей странице):$\r$\n    ${APP_TARGET}$\r$\n$\r$\nДанные пользователя хранятся отдельно:$\r$\n    ${DATA_TARGET}$\r$\n$\r$\nПриложение запускается из трея: ярлыки в «Пуске» и на рабочем столе открывают dcs-tray.exe. Перед обновлением приложение можно не закрывать.$\r$\n$\r$\nНажмите «Далее», чтобы продолжить."
LangString StrDirTop 1033 "Choose the folder where ${APP_NAME} will be installed. The default folder is recommended: updates replace it safely and keep data/ inside it; user data stays outside in ${DATA_TARGET}."
LangString StrDirTop 1049 "Выберите папку, в которую будет установлен ${APP_NAME}. Рекомендуется папка по умолчанию: обновление безопасно заменяет её и сохраняет data/ внутри неё, а данные пользователя остаются отдельно, в ${DATA_TARGET}."
LangString StrDirDestination 1033 "Install ${APP_NAME} to:"
LangString StrDirDestination 1049 "Папка установки ${APP_NAME}:"
LangString StrFinishTitle 1033 "${APP_NAME} is installed"
LangString StrFinishTitle 1049 "${APP_NAME} установлен"
LangString StrFinishText 1033 "The Start Menu folder «${APP_NAME}» now contains the application shortcut that opens the tray; the desktop shortcut does the same. The tray starts the server in the background and opens the browser.$\r$\n$\r$\nIf you selected LAN access, Windows asked for administrator confirmation once; the tray added the firewall rule for the bundled runtime on private networks only. You can also enable LAN access later from the tray menu or with lan-access.cmd in the application folder.$\r$\n$\r$\nYour data stays in ${DATA_TARGET} and survives updates; an interactive uninstall can delete it only after an explicit choice (by default it is kept). You can remove the application later in Settings → Apps → Installed apps."
LangString StrFinishText 1049 "В меню «Пуск» в папке «${APP_NAME}» теперь лежит ярлык приложения, открывающий трей; ярлык на рабочем столе делает то же самое. Трей поднимает сервер в фоне и открывает браузер.$\r$\n$\r$\nЕсли вы выбрали доступ из локальной сети, Windows один раз запросил подтверждение администратора; трей добавил правило брандмауэра для встроенного runtime только в частных сетях. Включить доступ из локальной сети можно и позже: через меню трея или lan-access.cmd в папке приложения.$\r$\n$\r$\nДанные остаются в ${DATA_TARGET} и переживают обновление; интерактивное удаление может удалить их только после явного выбора (по умолчанию они сохраняются). Удалить приложение можно позже в «Параметры → Приложения → Установленные приложения»."
LangString StrRunApp 1033 "Run ${APP_NAME}"
LangString StrRunApp 1049 "Запустить ${APP_NAME}"
LangString StrUnconfirmTop 1033 "Remove ${APP_NAME} from this computer?$\r$\n$\r$\nThe running tray and server are stopped first. The application folder ($INSTDIR), the Start Menu and desktop shortcuts, the autostart entry and the application registry entries will be removed.$\r$\n$\r$\nYou will be asked whether to delete your data and backups; by default both are kept (${DATA_TARGET}). A final backup can be created before deletion. In silent mode (/S) data and backups are always kept."
LangString StrUnconfirmTop 1049 "Удалить ${APP_NAME} с этого компьютера?$\r$\n$\r$\nСначала будут остановлены трей и сервер. Затем будут удалены папка приложения ($INSTDIR), ярлыки в меню «Пуск» и на рабочем столе, автозапуск и записи приложения в реестре.$\r$\n$\r$\nВам будет предложено выбрать, удалять ли данные и бэкапы; по умолчанию и то и другое сохраняется (${DATA_TARGET}). Перед удалением можно создать финальный бэкап. В тихом режиме (/S) данные и бэкапы всегда сохраняются."
LangString StrUnconfirmLocation 1033 "Application folder:"
LangString StrUnconfirmLocation 1049 "Папка приложения:"
LangString StrUnfinishTitle 1033 "${APP_NAME} was removed"
LangString StrUnfinishTitle 1049 "${APP_NAME} удалён"
LangString StrUnfinishText 1033 "The application, shortcuts and autostart entry were removed.$\r$\n$\r$\nYour data and backups were kept or removed according to your choice; by default they stay in ${DATA_TARGET}. If you kept them and still want to remove them, run the uninstaller again or delete that folder manually."
LangString StrUnfinishText 1049 "Приложение, ярлыки и автозапуск удалены.$\r$\n$\r$\nДанные и бэкапы сохранены или удалены согласно вашему выбору; по умолчанию они остаются в ${DATA_TARGET}. Если вы их сохранили и всё же хотите удалить, запустите деинсталлятор ещё раз или удалите эту папку вручную."
LangString SecApp 1033 "${APP_NAME} (required)"
LangString SecApp 1049 "${APP_NAME} (обязательно)"
LangString SecDesktop 1033 "Desktop shortcut"
LangString SecDesktop 1049 "Ярлык на рабочем столе"
LangString SecAutoStart 1033 "Start at Windows sign-in"
LangString SecAutoStart 1049 "Автозапуск при входе"
LangString SecLan 1033 "Allow LAN access"
LangString SecLan 1049 "Доступ из локальной сети"
LangString DescApp 1033 "Install the application into the selected folder, add the Start Menu shortcut to the tray and register the uninstaller."
LangString DescApp 1049 "Установить приложение в выбранную папку, добавить в меню «Пуск» ярлык трея и зарегистрировать деинсталлятор."
LangString DescDesktop 1033 "Create the ${APP_NAME} shortcut on the desktop. It opens the tray, which starts the server and the browser."
LangString DescDesktop 1049 "Создать ярлык ${APP_NAME} на рабочем столе. Он открывает трей, который запускает сервер и браузер."
LangString DescAutoStart 1033 "Put a Startup shortcut to dcs-tray.exe --background: when you sign in, the tray starts the server in the background without a browser window. A later Start Menu launch opens the running server in the browser. Off by default."
LangString DescAutoStart 1049 "Положить ярлык в автозапуск на dcs-tray.exe --background: при входе в Windows трей поднимает сервер в фоне без окна браузера. Повторный запуск из меню «Пуск» откроет уже работающий сервер в браузере. По умолчанию выключено."
LangString DescLan 1033 "Add a private-profile Windows Firewall rule for the bundled runtime\node.exe by running dcs-tray.exe --allow-lan once; Windows asks for administrator confirmation. Cancelling the prompt does not fail the installation: you can enable LAN access later from the tray menu or with lan-access.cmd in the application folder."
LangString DescLan 1049 "Добавить правило брандмауэра Windows для частных сетей для встроенного runtime\node.exe, один раз запустив dcs-tray.exe --allow-lan; Windows запросит подтверждение администратора. Отмена запроса не отменяет установку: доступ из локальной сети можно включить позже через меню трея или lan-access.cmd в папке приложения."
LangString StrLanShortcut 1033 "Allow LAN access"
LangString StrLanShortcut 1049 "Разрешить доступ из локальной сети"
LangString StrDescMainShortcut 1033 "Start ${APP_NAME}"
LangString StrDescMainShortcut 1049 "Запустить ${APP_NAME}"
LangString StrDescAutoStartShortcut 1033 "Start ${APP_NAME} in the background when you sign in to Windows"
LangString StrDescAutoStartShortcut 1049 "Запускать ${APP_NAME} в фоне при входе в Windows"
LangString StrLanCancelled 1033 "LAN access was not enabled: the administrator confirmation was cancelled. You can allow LAN access later from the tray menu («Allow access from local network») or run lan-access.cmd from the application folder."
LangString StrLanCancelled 1049 "Доступ из локальной сети не включён: подтверждение администратора отменено. Включить его можно позже через меню трея («Разрешить доступ из локальной сети») или запустив lan-access.cmd из папки приложения."
LangString StrLanNodeMissing 1033 "LAN access was not enabled: runtime\node.exe was not found in the application folder. Reinstall the application or run lan-access.cmd from the application folder."
LangString StrLanNodeMissing 1049 "Доступ из локальной сети не включён: в папке приложения не найден runtime\node.exe. Переустановите приложение или запустите lan-access.cmd из папки приложения."
LangString StrLanFailed 1033 "The firewall rule was not added: the helper could not start or reported an error. You can allow LAN access later from the tray menu or run lan-access.cmd from the application folder."
LangString StrLanFailed 1049 "Правило брандмауэра не добавлено: помощник не запустился или сообщил об ошибке. Включить доступ из локальной сети можно позже через меню трея или запустив lan-access.cmd из папки приложения."
LangString StrShutdownOldConsole 1033 "The old console version of ${APP_NAME} is still running from this folder, so the update was cancelled before any files were changed. Close its console window (or stop the server started from start.cmd), then run setup again:"
LangString StrShutdownOldConsole 1049 "Старая консольная версия ${APP_NAME} всё ещё запущена из этой папки, поэтому обновление отменено до изменения файлов. Закройте её консольное окно (или остановите сервер, запущенный через start.cmd) и снова запустите установщик:"
LangString StrShutdownFailed 1033 "The running application did not stop in time, so the update was cancelled before any files were changed. Exit ${APP_NAME} from the tray icon and run setup again."
LangString StrShutdownFailed 1049 "Запущенное приложение не остановилось вовремя, поэтому обновление отменено до изменения файлов. Выйдите из ${APP_NAME} через значок в трее и снова запустите установщик."
LangString StrStagingBusy 1033 "A temporary copy of the application left by a previous installation or update could not be removed (a file may be locked). Close programs that use the application folder and run setup again. The application folder itself was not changed."
LangString StrStagingBusy 1049 "Не удалось удалить временную копию приложения, оставшуюся от прошлой установки или обновления (возможно, файл занят). Закройте программы, использующие папку приложения, и снова запустите установщик. Сама папка приложения не изменялась."
LangString StrStagingInvalid 1033 "The installer payload is incomplete: required files are missing from the new version. The application folder was not changed. Re-download setup.exe and try again.$\r$\n$\r$\nMissing:"
LangString StrStagingInvalid 1049 "Комплект установщика неполный: в новой версии нет обязательных файлов. Папка приложения не изменялась. Скачайте setup.exe заново и повторите попытку.$\r$\n$\r$\nНе найдено:"
LangString StrSwapFailed 1033 "The application folder is in use or cannot be renamed (a file may be locked by another program or antivirus). The installation was cancelled and the previous application was not changed. Close programs that use the folder and run setup again."
LangString StrSwapFailed 1049 "Папка приложения занята или не может быть переименована (файл может быть заблокирован другой программой или антивирусом). Установка отменена, предыдущее приложение не изменялось. Закройте программы, использующие папку, и снова запустите установщик."
LangString StrUpdateRolledBack 1033 "The installation failed and the previous version was restored. Close programs that may be using the application folder and run setup again; your data was not changed."
LangString StrUpdateRolledBack 1049 "Установка не удалась, предыдущая версия восстановлена. Закройте программы, которые могут использовать папку приложения, и снова запустите установщик; данные не изменялись."
LangString StrInstallFailed 1033 "The installation failed. Run setup again; if it fails again, restart Windows and make sure there is enough free disk space."
LangString StrInstallFailed 1049 "Установка не удалась. Запустите установщик ещё раз; если ошибка повторится, перезагрузите Windows и проверьте свободное место на диске."
LangString StrUpdateKeepOld 1033 "The installation failed and the previous version could not be put back automatically. It is preserved in the folder below; close programs that use the application folder, then run setup again or start the application from that folder:"
LangString StrUpdateKeepOld 1049 "Установка не удалась, и предыдущую версию не удалось вернуть автоматически. Она сохранена в папке ниже; закройте программы, использующие папку приложения, и снова запустите установщик или запустите приложение из этой папки:"
LangString StrCustomFailed 1033 "The installation into the custom folder failed. Your data/ and foreign files were not touched, but some previous application files may have been removed and cannot be restored automatically; run setup again to finish the installation or choose the default folder."
LangString StrCustomFailed 1049 "Установка в выбранную папку не удалась. Данные data/ и чужие файлы не затронуты, но часть старых файлов приложения могла быть удалена и не восстанавливается автоматически; запустите установщик ещё раз, чтобы завершить установку, или выберите папку по умолчанию."
LangString StrCustomManifestBusy 1033 "The installation manifest of the previous version in the custom folder could not be moved aside (a file may be locked), so the installation was cancelled before any files were changed. Close programs that use the folder and run setup again."
LangString StrCustomManifestBusy 1049 "Манифест прошлой установки в выбранной папке не удалось отложить в сторону (возможно, файл занят), поэтому установка отменена до изменения файлов. Закройте программы, использующие папку, и снова запустите установщик."
LangString StrInstallRootRejected 1033 "Choose a folder below a drive root: installing directly into a drive root is not supported."
LangString StrInstallRootRejected 1049 "Выберите папку внутри диска: установка прямо в корень диска не поддерживается."
LangString StrUninstOldConsole 1033 "The old console version of ${APP_NAME} is still running, so the uninstaller stopped before removing any files. Close its console window and run the uninstaller again:"
LangString StrUninstOldConsole 1049 "Старая консольная версия ${APP_NAME} всё ещё запущена, поэтому деинсталлятор остановился до удаления файлов. Закройте её консольное окно и снова запустите деинсталлятор:"
LangString StrUninstShutdownFailed 1033 "The running application did not stop in time, so the uninstaller stopped before removing any files. Exit ${APP_NAME} from the tray icon and run the uninstaller again."
LangString StrUninstShutdownFailed 1049 "Запущенное приложение не остановилось вовремя, поэтому деинсталлятор остановился до удаления файлов. Выйдите из ${APP_NAME} через значок в трее и снова запустите деинсталлятор."
LangString StrUninstFilesBusy 1033 "Some application files could not be removed because they are in use. Shortcuts, the autostart entry and registry entries were not removed; close ${APP_NAME} and the programs that use its folder, then run the uninstaller again. Any data/backups decision you made has already been applied.$\r$\n$\r$\nRemaining:"
LangString StrUninstFilesBusy 1049 "Часть файлов приложения не удалось удалить, потому что они используются. Ярлыки, автозапуск и записи реестра не удалялись; закройте ${APP_NAME} и программы, использующие его папку, и снова запустите деинсталлятор. Решение по данным и бэкапам, если вы его приняли, уже применено.$\r$\n$\r$\nОсталось:"
LangString StrUninstDataCancelled 1033 "Uninstall cancelled: no application files, data or backups were removed. Run the uninstaller again when you are ready."
LangString StrUninstDataCancelled 1049 "Удаление отменено: файлы приложения, данные и бэкапы не изменялись. Запустите деинсталлятор снова, когда будете готовы."
LangString StrUninstDataFailed 1033 "The data removal step failed, so the uninstall was cancelled before removing application files. Check the data and backups folders and run the uninstaller again; if the problem persists, remove the application manually."
LangString StrUninstDataFailed 1049 "Шаг удаления данных завершился ошибкой, поэтому удаление приложения отменено до удаления его файлов. Проверьте папки данных и бэкапов и запустите деинсталлятор снова; если ошибка повторится, удалите приложение вручную."
LangString StrUninstLanCancelled 1033 "The firewall rule was not removed: administrator confirmation was cancelled. Delete the rule «Digital Character Sheets (LAN)» in Windows Security → Firewall if it still exists."
LangString StrUninstLanCancelled 1049 "Правило брандмауэра не удалено: подтверждение администратора отменено. Удалите правило «Digital Character Sheets (LAN)» в «Безопасность Windows → Брандмауэр», если оно ещё есть."
LangString StrUninstLanFailed 1033 "The firewall rule could not be removed automatically. Delete the rule «Digital Character Sheets (LAN)» in Windows Security → Firewall if it still exists."
LangString StrUninstLanFailed 1049 "Правило брандмауэра не удалось удалить автоматически. Удалите правило «Digital Character Sheets (LAN)» в «Безопасность Windows → Брандмауэр», если оно ещё есть."

; ─── Pages ─────────────────────────────────────────────────────────────────
!define MUI_ABORTWARNING
!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"

; Standard MUI language dialog: shown on every interactive start, remembers the
; choice in HKCU\Software\DigitalCharsheets\InstallerLanguage and skips the
; dialog in /S. The title/info are bilingual because they are shown before a
; language is selected. The uninstaller uses MUI_UNGETLANGUAGE (saved language
; without a dialog; dialog/system when nothing was saved).
!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
!define MUI_LANGDLL_REGISTRY_KEY "${APP_KEY}"
!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"
!define MUI_LANGDLL_ALWAYSSHOW
!define MUI_LANGDLL_WINDOWTITLE "${APP_NAME} — Language / Язык"
!define MUI_LANGDLL_INFO "Please select the installer language. / Выберите язык установщика."

!define MUI_WELCOMEPAGE_TITLE "$(StrWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(StrWelcomeText)"
!insertmacro MUI_PAGE_WELCOME

!define MUI_DIRECTORYPAGE_TEXT_TOP "$(StrDirTop)"
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "$(StrDirDestination)"
!insertmacro MUI_PAGE_DIRECTORY

!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "$(StrFinishTitle)"
!define MUI_FINISHPAGE_TEXT "$(StrFinishText)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${TRAY_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "$(StrRunApp)"
!define MUI_FINISHPAGE_RUN_FUNCTION RunApp
!insertmacro MUI_PAGE_FINISH

!define MUI_UNCONFIRMPAGE_TEXT_TOP "$(StrUnconfirmTop)"
!define MUI_UNCONFIRMPAGE_TEXT_LOCATION "$(StrUnconfirmLocation)"
!insertmacro MUI_UNPAGE_CONFIRM

!insertmacro MUI_UNPAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "$(StrUnfinishTitle)"
!define MUI_FINISHPAGE_TEXT "$(StrUnfinishText)"
!insertmacro MUI_UNPAGE_FINISH

; The first MUI_LANGUAGE is the fallback when the Windows UI language is not
; English or Russian; NSIS picks the matching language from the system locale.
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Russian"

; LangDLL.dll is used by MUI_LANGDLL_DISPLAY (installer) and MUI_UNGETLANGUAGE
; (uninstaller); reserve it so both compressed headers include it.
!insertmacro MUI_RESERVEFILE_LANGDLL

; ─── Macros ────────────────────────────────────────────────────────────────

; Strip trailing backslashes from a folder path (a drive root is kept).
!macro DCS_NORMALIZE_DIR DIR
  ${Do}
    StrCpy $R8 ${DIR} 1 -1
    ${If} $R8 == "\"
      StrLen $R9 ${DIR}
      ${If} $R9 > 3
        StrCpy ${DIR} ${DIR} -1
      ${Else}
        ${ExitDo}
      ${EndIf}
    ${Else}
      ${ExitDo}
    ${EndIf}
  ${Loop}
!macroend

; Report the first relative path from REL that is missing in DIR into OUTVAR
; (empty when the file exists). The macro is expanded once per call site, so
; the relative jumps stay local to the call.
!macro DCS_REQUIRE_FILE DIR REL OUTVAR
  ${IfNot} ${FileExists} "${DIR}\${REL}"
    ${If} ${OUTVAR} == ""
      StrCpy ${OUTVAR} "${REL}"
    ${EndIf}
  ${EndIf}
!macroend

; Check the files that make an installation usable; OUTVAR is empty on success
; and holds the first missing relative path otherwise. Both the staging folder
; and the installed folder must pass this before the old version is removed.
!macro DCS_CHECK_REQUIRED DIR OUTVAR
  StrCpy ${OUTVAR} ""
  !insertmacro DCS_REQUIRE_FILE ${DIR} "${TRAY_EXE}" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "launcher.mjs" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "desktop-agent.mjs" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "desktop-ops.mjs" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "desktop-protocol.mjs" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "desktop-settings.mjs" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "desktop-uninstall.mjs" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "start.js" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "server.js" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "package.json" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "start.cmd" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "runtime\node.exe" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "lan-access.cmd" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "${MANIFEST_NAME}" ${OUTVAR}
  !insertmacro DCS_REQUIRE_FILE ${DIR} "uninstall.exe" ${OUTVAR}
!macroend

; Report one of our installed files that is still present in DIR into OUTVAR
; (empty when none of them remain). Used by the uninstaller: an occupied
; folder must abort before shortcuts and registry entries disappear.
!macro DCS_FIND_LEFT DIR OUTVAR
  StrCpy ${OUTVAR} ""
  ${If} ${FileExists} "${DIR}\${TRAY_EXE}"
    StrCpy ${OUTVAR} "${TRAY_EXE}"
  ${ElseIf} ${FileExists} "${DIR}\launcher.mjs"
    StrCpy ${OUTVAR} "launcher.mjs"
  ${ElseIf} ${FileExists} "${DIR}\desktop-agent.mjs"
    StrCpy ${OUTVAR} "desktop-agent.mjs"
  ${ElseIf} ${FileExists} "${DIR}\desktop-ops.mjs"
    StrCpy ${OUTVAR} "desktop-ops.mjs"
  ${ElseIf} ${FileExists} "${DIR}\desktop-protocol.mjs"
    StrCpy ${OUTVAR} "desktop-protocol.mjs"
  ${ElseIf} ${FileExists} "${DIR}\desktop-settings.mjs"
    StrCpy ${OUTVAR} "desktop-settings.mjs"
  ${ElseIf} ${FileExists} "${DIR}\desktop-uninstall.mjs"
    StrCpy ${OUTVAR} "desktop-uninstall.mjs"
  ${ElseIf} ${FileExists} "${DIR}\server.js"
    StrCpy ${OUTVAR} "server.js"
  ${ElseIf} ${FileExists} "${DIR}\start.js"
    StrCpy ${OUTVAR} "start.js"
  ${ElseIf} ${FileExists} "${DIR}\package.json"
    StrCpy ${OUTVAR} "package.json"
  ${ElseIf} ${FileExists} "${DIR}\start.cmd"
    StrCpy ${OUTVAR} "start.cmd"
  ${ElseIf} ${FileExists} "${DIR}\runtime\node.exe"
    StrCpy ${OUTVAR} "runtime\node.exe"
  ${ElseIf} ${FileExists} "${DIR}\lan-access.cmd"
    StrCpy ${OUTVAR} "lan-access.cmd"
  ${ElseIf} ${FileExists} "${DIR}\${MANIFEST_NAME}"
    StrCpy ${OUTVAR} "${MANIFEST_NAME}"
  ${ElseIf} ${FileExists} "${DIR}\uninstall.exe"
    StrCpy ${OUTVAR} "uninstall.exe"
  ${EndIf}
!macroend

; Remove the files and empty folders listed in the install manifest. Every
; line is "F|<relative path>" or "D|<relative path>" (folders deepest first).
; Only paths written by the installer are touched, so foreign files in a
; custom folder and data/ are kept.
!macro DCS_REMOVE_MANIFESTED MANIFEST
  ClearErrors
  FileOpen $R9 "${MANIFEST}" r
  ${IfNot} ${Errors}
    ${Do}
      FileRead $R9 $R8
      ${If} ${Errors}
        ${ExitDo}
      ${EndIf}
      StrCpy $R7 $R8 2
      ${If} $R7 == "F|"
        StrCpy $R6 $R8 "" 2
        Delete "$INSTDIR\$R6"
      ${EndIf}
    ${Loop}
    FileClose $R9
    ClearErrors
    FileOpen $R9 "${MANIFEST}" r
    ${IfNot} ${Errors}
      ${Do}
        FileRead $R9 $R8
        ${If} ${Errors}
          ${ExitDo}
        ${EndIf}
        StrCpy $R7 $R8 2
        ${If} $R7 == "D|"
          StrCpy $R6 $R8 "" 2
          RMDir "$INSTDIR\$R6"
        ${EndIf}
      ${Loop}
      FileClose $R9
    ${EndIf}
  ${EndIf}
!macroend

; Move a staged payload described by MANIFEST from SRC_DIR into DST_DIR. The
; manifest lists the files and folders written by this setup; foreign files in
; DST_DIR are kept, except for a file at the same relative path as a payload
; file (the old File /r overwrote those too). OUTVAR holds the relative path
; that failed to move (empty on success).
!macro DCS_MOVE_MANIFESTED MANIFEST SRC_DIR DST_DIR OUTVAR
  StrCpy ${OUTVAR} ""
  ClearErrors
  FileOpen $R9 "${MANIFEST}" r
  ${If} ${Errors}
    StrCpy ${OUTVAR} "${MANIFEST}"
  ${Else}
    ${Do}
      FileRead $R9 $R8
      ${If} ${Errors}
        ${ExitDo}
      ${EndIf}
      StrCpy $R7 $R8 2
      ${If} $R7 == "D|"
        StrCpy $R6 $R8 "" 2
        CreateDirectory "${DST_DIR}\$R6"
      ${EndIf}
    ${Loop}
    FileClose $R9
    ClearErrors
    FileOpen $R9 "${MANIFEST}" r
    ${If} ${Errors}
      StrCpy ${OUTVAR} "${MANIFEST}"
    ${Else}
      ${Do}
        FileRead $R9 $R8
        ${If} ${Errors}
          ${ExitDo}
        ${EndIf}
        StrCpy $R7 $R8 2
        ${If} $R7 == "F|"
          StrCpy $R6 $R8 "" 2
          IfFileExists "${DST_DIR}\$R6" 0 +2
            Delete "${DST_DIR}\$R6"
          ClearErrors
          Rename "${SRC_DIR}\$R6" "${DST_DIR}\$R6"
          ${If} ${Errors}
            StrCpy ${OUTVAR} "$R6"
            ${ExitDo}
          ${EndIf}
        ${EndIf}
      ${Loop}
      FileClose $R9
    ${EndIf}
  ${EndIf}
!macroend

; ─── Installer sections ────────────────────────────────────────────────────

; Main payload: the only mandatory section. It stops a running app, replaces
; the payload (staging + rollback in the default folder, manifest-based in a
; custom one), registers the uninstaller, the per-user registry entries and
; the Start Menu shortcut to dcs-tray.exe; it also removes the old LAN link.
; The desktop and autostart shortcuts are created in their own sections.
Section "$(SecApp)" SecApp
  SetShellVarContext current

  ; Normalize the folder chosen by /D=, the directory page or the registry.
  ; Do not call GetFullPathName here: NSIS blanks a path that does not exist
  ; yet, which on a fresh install empties $INSTDIR and makes File write to the
  ; drive root. The directory page and /D= already give an absolute path; trim
  ; trailing backslashes with pure string operations instead.
  !insertmacro DCS_NORMALIZE_DIR $INSTDIR

  ; Staging/rollback folders live next to the app; a drive root has no safe
  ; place for them and would turn the cleanup into a whole-volume operation.
  StrLen $R0 $INSTDIR
  ${If} $R0 <= 3
    MessageBox MB_ICONSTOP|MB_OK "$(StrInstallRootRejected)" /SD IDOK
    Abort
  ${EndIf}

  ; Detect an existing installation before touching anything: a manifest, the
  ; tray or the launcher in $INSTDIR means update. The registry is deliberately
  ; not used, so an empty folder with a stale InstallDir is still a clean
  ; install. Seeding the tray language happens only when this is 0.
  StrCpy $DCS_IS_UPDATE 0
  ${If} ${FileExists} "$INSTDIR\${MANIFEST_NAME}"
  ${OrIf} ${FileExists} "$INSTDIR\${TRAY_EXE}"
  ${OrIf} ${FileExists} "$INSTDIR\launcher.mjs"
    StrCpy $DCS_IS_UPDATE 1
  ${EndIf}

  ; Extract the new helper before touching the installed app: an older install
  ; may have no dcs-tray.exe at all, and the installed helper may be an older
  ; version without --report-running. The helper only stops the app addressed
  ; by --app-dir; it never kills unrelated node.exe/cmd.exe processes.
  InitPluginsDir
  File /oname=$PLUGINSDIR\${TRAY_EXE} "${TRAY_HELPER}"
  ; Keep the current folder outside the app/staging folders: Windows refuses to
  ; rename or remove a directory that is the installer's current directory.
  SetOutPath "$TEMP"

  StrCpy $DCS_OLD "$INSTDIR.old"
  StrCpy $DCS_STAGING "$INSTDIR.staging"
  StrCpy $DCS_WAS_RUNNING 0

  DetailPrint "Stopping the running application (if any)"
  StrCpy $R0 1
  ClearErrors
  ExecWait '"$PLUGINSDIR\${TRAY_EXE}" --shutdown --report-running --app-dir "$INSTDIR" --lang $DCS_LANG' $R0
  IfErrors dcs_shutdown_failed
  ${If} $R0 == 4
    StrCpy $DCS_WAS_RUNNING 1
    DetailPrint "The running application was stopped; it will be started again in the background after the update"
  ${ElseIf} $R0 == 2
    MessageBox MB_ICONSTOP|MB_OK "$(StrShutdownOldConsole)$\r$\n$\r$\n$INSTDIR" /SD IDOK
    Abort
  ${ElseIf} $R0 != 0
    Goto dcs_shutdown_failed
  ${EndIf}
  Goto dcs_after_shutdown
  dcs_shutdown_failed:
    MessageBox MB_ICONSTOP|MB_OK "$(StrShutdownFailed)" /SD IDOK
    Abort
  dcs_after_shutdown:

  StrCpy $R1 "${APP_TARGET}"
  !insertmacro DCS_NORMALIZE_DIR $R1
  StrCmp $INSTDIR $R1 dcs_default_dir dcs_custom_dir

  ; ── Default folder: staging + rename + rollback ──────────────────────────
  dcs_default_dir:
    ; Recover from an interrupted update: app.old with no usable app means the
    ; old app was moved aside but the swap did not finish. If both folders have
    ; an app and only app.old has data/, the data was not moved yet — prefer the
    ; old app instead of deleting the only copy of portable data. A stale
    ; app.old without data/ is removed.
    IfFileExists "$DCS_OLD\launcher.mjs" 0 dcs_default_no_recovery
      IfFileExists "$INSTDIR\launcher.mjs" dcs_default_both_apps dcs_default_restore
    dcs_default_both_apps:
      IfFileExists "$DCS_OLD\data\*.*" 0 dcs_default_stale_old
        IfFileExists "$INSTDIR\data\*.*" dcs_default_stale_old dcs_default_restore
    dcs_default_stale_old:
      RMDir /r "$DCS_OLD"
      Goto dcs_default_no_recovery
    dcs_default_restore:
      DetailPrint "Restoring the previous application left by an interrupted update"
      RMDir /r "$DCS_STAGING"
      IfFileExists "$INSTDIR\*.*" 0 dcs_default_restore_rename
        ClearErrors
        Rename "$INSTDIR" "$DCS_STAGING"
        IfErrors dcs_default_restore_delete_new
        Goto dcs_default_restore_rename
      dcs_default_restore_delete_new:
        RMDir /r "$INSTDIR"
      dcs_default_restore_rename:
      ClearErrors
      Rename "$DCS_OLD" "$INSTDIR"
      IfErrors dcs_default_recovery_failed
      RMDir /r "$DCS_STAGING"
      Goto dcs_default_no_recovery
    dcs_default_recovery_failed:
      RMDir /r "$DCS_STAGING"
      MessageBox MB_ICONSTOP|MB_OK "$(StrUpdateKeepOld)$\r$\n$\r$\n$DCS_OLD" /SD IDOK
      Abort
    dcs_default_no_recovery:
    ; Clean a stale staging folder or old app; if either cannot be removed, do
    ; not touch the current app — the next rename would fail halfway anyway.
    RMDir /r "$DCS_STAGING"
    IfFileExists "$DCS_OLD\*.*" 0 dcs_default_stale_ok
      RMDir /r "$DCS_OLD"
    dcs_default_stale_ok:
    IfFileExists "$DCS_STAGING\*.*" dcs_default_busy
    IfFileExists "$DCS_OLD\*.*" dcs_default_busy

    DetailPrint "Unpacking the new application into $DCS_STAGING"
    CreateDirectory "$DCS_STAGING"
    SetOutPath "$DCS_STAGING"
    File /r "${PAYLOAD_GLOB}"
    File "${LAN_HELPER}"
    File /oname=${MANIFEST_NAME} "${MANIFEST_FILE}"
    SetFileAttributes "$DCS_STAGING\${MANIFEST_NAME}" HIDDEN
    WriteUninstaller "$DCS_STAGING\uninstall.exe"
    ; Leave staging before checking/renaming it: a process cannot rename or
    ; remove its own current directory on Windows.
    SetOutPath "$TEMP"
    !insertmacro DCS_CHECK_REQUIRED $DCS_STAGING $R5
    ${If} $R5 != ""
      RMDir /r "$DCS_STAGING"
      MessageBox MB_ICONSTOP|MB_OK "$(StrStagingInvalid)$\r$\n$\r$\n$R5" /SD IDOK
      Abort
    ${EndIf}

    ; Move the current app aside, then put the verified staging copy in place.
    ; Both steps use Rename on the same volume, so the app folder is never
    ; left as a mix of old and new files.
    IfFileExists "$INSTDIR\*.*" 0 dcs_default_swap
      ClearErrors
      Rename "$INSTDIR" "$DCS_OLD"
      IfErrors dcs_default_rename_old_failed
    dcs_default_swap:
    ClearErrors
    Rename "$DCS_STAGING" "$INSTDIR"
    IfErrors dcs_default_rename_new_failed

    ; The installed folder must pass the same check as the staging copy.
    !insertmacro DCS_CHECK_REQUIRED $INSTDIR $R5
    ${If} $R5 != ""
      Goto dcs_default_rollback
    ${EndIf}

    ; Portable data/ inside the old app moves into the new app. The per-user
    ; data folder outside the app is never touched by the installer.
    IfFileExists "$DCS_OLD\data\*.*" 0 dcs_default_swapped
      DetailPrint "Moving data/ from the previous application into the new one"
      ClearErrors
      Rename "$DCS_OLD\data" "$INSTDIR\data"
      IfErrors dcs_default_rollback
    dcs_default_swapped:
    ; Best effort: a locked leftover in app.old must not fail a working install.
    RMDir /r "$DCS_OLD"
    Goto dcs_entries

    dcs_default_rename_old_failed:
      ; The app is still untouched at $INSTDIR.
      RMDir /r "$DCS_STAGING"
      Goto dcs_fail_untouched

    dcs_default_rename_new_failed:
      ; The app is in app.old (if any) and staging still holds the new copy.
      RMDir /r "$DCS_STAGING"
      Goto dcs_restore_old_only

    dcs_default_rollback:
      ; The new app is at $INSTDIR and data/ was not moved (or its move failed,
      ; so it is still inside app.old). Move the new app out of the way first.
      ClearErrors
      Rename "$INSTDIR" "$DCS_STAGING"
      IfErrors dcs_default_rollback_delete
      Goto dcs_restore_old_only
    dcs_default_rollback_delete:
      RMDir /r "$INSTDIR"
      IfFileExists "$INSTDIR\*.*" dcs_fail_keep_old
      Goto dcs_restore_old_only

    dcs_restore_old_only:
      IfFileExists "$DCS_OLD\*.*" 0 dcs_fail_no_old
        ClearErrors
        Rename "$DCS_OLD" "$INSTDIR"
        IfErrors dcs_fail_keep_old
        RMDir /r "$DCS_STAGING"
        Goto dcs_fail_rolled_back
      RMDir /r "$DCS_STAGING"
      Goto dcs_fail_no_old

    dcs_default_busy:
      MessageBox MB_ICONSTOP|MB_OK "$(StrStagingBusy)" /SD IDOK
      Abort
    dcs_fail_untouched:
      MessageBox MB_ICONSTOP|MB_OK "$(StrSwapFailed)" /SD IDOK
      Abort
    dcs_fail_rolled_back:
      MessageBox MB_ICONSTOP|MB_OK "$(StrUpdateRolledBack)" /SD IDOK
      Abort
    dcs_fail_no_old:
      MessageBox MB_ICONSTOP|MB_OK "$(StrInstallFailed)" /SD IDOK
      Abort
    dcs_fail_keep_old:
      MessageBox MB_ICONSTOP|MB_OK "$(StrUpdateKeepOld)$\r$\n$\r$\n$DCS_OLD" /SD IDOK
      Abort

  ; ── Custom folder: manifest-based replacement, foreign files and data/ kept ─
  dcs_custom_dir:
    StrCpy $DCS_STAGING "$INSTDIR\.dcs-staging"
    RMDir /r "$DCS_STAGING"
    IfFileExists "$DCS_STAGING\*.*" dcs_custom_busy

    DetailPrint "Unpacking the new application into $DCS_STAGING"
    CreateDirectory "$DCS_STAGING"
    SetOutPath "$DCS_STAGING"
    File /r "${PAYLOAD_GLOB}"
    File "${LAN_HELPER}"
    File /oname=${MANIFEST_NAME} "${MANIFEST_FILE}"
    SetFileAttributes "$DCS_STAGING\${MANIFEST_NAME}" HIDDEN
    WriteUninstaller "$DCS_STAGING\uninstall.exe"
    ; Leave staging before moving/removing it (see the default-folder branch).
    SetOutPath "$TEMP"
    !insertmacro DCS_CHECK_REQUIRED $DCS_STAGING $R5
    ${If} $R5 != ""
      RMDir /r "$DCS_STAGING"
      MessageBox MB_ICONSTOP|MB_OK "$(StrStagingInvalid)$\r$\n$\r$\n$R5" /SD IDOK
      Abort
    ${EndIf}

    ; Move the previous manifest aside so the files it lists can be removed and
    ; the manifest itself can be restored for a retry if the swap fails.
    IfFileExists "$INSTDIR\${MANIFEST_NAME}" 0 dcs_custom_copy
      ClearErrors
      Rename "$INSTDIR\${MANIFEST_NAME}" "$DCS_STAGING\old-manifest.txt"
      IfErrors dcs_custom_manifest_busy
      !insertmacro DCS_REMOVE_MANIFESTED "$DCS_STAGING\old-manifest.txt"

    dcs_custom_copy:
    !insertmacro DCS_MOVE_MANIFESTED "$DCS_STAGING\${MANIFEST_NAME}" $DCS_STAGING $INSTDIR $R5
    ${If} $R5 != ""
      Goto dcs_custom_move_failed
    ${EndIf}
    ClearErrors
    Rename "$DCS_STAGING\${MANIFEST_NAME}" "$INSTDIR\${MANIFEST_NAME}"
    IfErrors dcs_custom_move_failed
    SetFileAttributes "$INSTDIR\${MANIFEST_NAME}" HIDDEN
    Delete "$INSTDIR\uninstall.exe"
    ClearErrors
    Rename "$DCS_STAGING\uninstall.exe" "$INSTDIR\uninstall.exe"
    IfErrors dcs_custom_move_failed
    !insertmacro DCS_CHECK_REQUIRED $INSTDIR $R5
    ${If} $R5 != ""
      Goto dcs_custom_move_failed
    ${EndIf}
    RMDir /r "$DCS_STAGING"
    DetailPrint "Installed into the custom folder $INSTDIR (foreign files and data/ are kept)"
    Goto dcs_entries

    dcs_custom_move_failed:
      ; Restore the previous manifest (if any) so the next setup run can finish
      ; the replacement; foreign files and data/ were never touched.
      Delete "$INSTDIR\${MANIFEST_NAME}"
      IfFileExists "$DCS_STAGING\old-manifest.txt" 0 dcs_custom_no_restore
        ClearErrors
        Rename "$DCS_STAGING\old-manifest.txt" "$INSTDIR\${MANIFEST_NAME}"
      dcs_custom_no_restore:
      RMDir /r "$DCS_STAGING"
      MessageBox MB_ICONSTOP|MB_OK "$(StrCustomFailed)$\r$\n$\r$\n$R5" /SD IDOK
      Abort
    dcs_custom_manifest_busy:
      RMDir /r "$DCS_STAGING"
      MessageBox MB_ICONSTOP|MB_OK "$(StrCustomManifestBusy)" /SD IDOK
      Abort
    dcs_custom_busy:
      MessageBox MB_ICONSTOP|MB_OK "$(StrStagingBusy)" /SD IDOK
      Abort

  ; ── Shared registry entries and Start Menu shortcut ───────────────────────
  dcs_entries:
  ; Per-user application key (remembers a custom folder for updates) and the
  ; Apps & Features entry (HKCU, no administrator rights).
  WriteRegStr HKCU "${APP_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${APP_KEY}" "Version" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" ${ESTIMATED_SIZE_KB}

  ; Seed the tray UI language on a clean install only: the tray reads
  ; desktop.json.language at startup. Updates never touch an existing
  ; desktop.json (nor create one), and an existing file always wins. Write to
  ; a temp file in the same folder and rename it, so a crash cannot leave a
  ; half-written settings file. Any failure is informational only.
  StrCmp $DCS_IS_UPDATE 1 dcs_seed_done
  IfFileExists "$LOCALAPPDATA\DigitalCharsheets\desktop.json" dcs_seed_done
  CreateDirectory "$LOCALAPPDATA\DigitalCharsheets"
  Delete "$LOCALAPPDATA\DigitalCharsheets\desktop.json.dcs-setup.tmp"
  FileOpen $R9 "$LOCALAPPDATA\DigitalCharsheets\desktop.json.dcs-setup.tmp" w
  ${If} $R9 == ""
    DetailPrint "Could not seed the tray language (desktop.json was not created); the tray will follow the Windows language."
  ${Else}
    FileWrite $R9 '{"version":1,"language":"$DCS_LANG"}'
    FileClose $R9
    ClearErrors
    Rename "$LOCALAPPDATA\DigitalCharsheets\desktop.json.dcs-setup.tmp" "$LOCALAPPDATA\DigitalCharsheets\desktop.json"
    ${If} ${Errors}
      Delete "$LOCALAPPDATA\DigitalCharsheets\desktop.json.dcs-setup.tmp"
      DetailPrint "Could not seed the tray language (desktop.json was not created); the tray will follow the Windows language."
    ${Else}
      DetailPrint "Tray interface language seeded: $DCS_LANG (desktop.json created on this clean install)"
    ${EndIf}
  ${EndIf}
  dcs_seed_done:

  ; Start Menu: a per-user folder with the application shortcut to the tray.
  ; The old LAN shortcut is removed from both language variants; LAN access now
  ; lives in the tray menu (and lan-access.cmd stays in the folder as fallback).
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  Delete "$SMPROGRAMS\${APP_NAME}\$(StrLanShortcut).lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Allow LAN access.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Разрешить доступ из локальной сети.lnk"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${TRAY_EXE}" "" "$INSTDIR\${TRAY_EXE}" 0 "" "" "$(StrDescMainShortcut)"

  ; If the user unchecked an optional shortcut that a previous install created,
  ; remove the old link so the checkbox reflects the real state.
  SectionGetFlags ${SEC_DESKTOP} $R0
  IntOp $R0 $R0 & ${SF_SELECTED}
  ${If} $R0 == 0
    Delete "$DESKTOP\${APP_NAME}.lnk"
  ${EndIf}
  SectionGetFlags ${SEC_AUTOSTART} $R0
  IntOp $R0 $R0 & ${SF_SELECTED}
  ${If} $R0 == 0
    Delete "$SMSTARTUP\${APP_NAME}.lnk"
  ${EndIf}
  SetOutPath "$INSTDIR"

  ; An update over a running app stopped it before replacing files; bring the
  ; server back in the background once the new files are in place (both silent
  ; and interactive). The finish-page Run checkbox can then open the browser as
  ; a second instance, which the running tray forwards. A fresh install never
  ; starts the app by itself, so /S still opens nothing.
  ${If} $DCS_WAS_RUNNING == 1
    DetailPrint "Starting the updated application in the background"
    Exec '"$INSTDIR\${TRAY_EXE}" --background'
  ${EndIf}
SectionEnd

; Desktop shortcut: selected by default. Opens the tray, which starts the
; server in the background and opens the browser.
Section "$(SecDesktop)" SecDesktop
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${TRAY_EXE}" "" "$INSTDIR\${TRAY_EXE}" 0 "" "" "$(StrDescMainShortcut)"
SectionEnd

; Autostart: unselected by default. The Startup shortcut runs the tray in the
; background (no browser window); a later Start Menu launch opens the running
; server in the browser.
Section /o "$(SecAutoStart)" SecAutoStart
  CreateShortcut "$SMSTARTUP\${APP_NAME}.lnk" "$INSTDIR\${TRAY_EXE}" "--background" "$INSTDIR\${TRAY_EXE}" 0 "" "" "$(StrDescAutoStartShortcut)"
SectionEnd

; LAN: unselected by default. The installed helper self-elevates through UAC
; and adds the private-profile rule for runtime\node.exe. Cancelling UAC (2) or
; a missing runtime (3) is reported but never aborts the installation.
Section /o "$(SecLan)" SecLan
  DetailPrint "Enabling LAN access (one administrator confirmation)"
  StrCpy $R0 1
  ClearErrors
  ExecWait '"$INSTDIR\${TRAY_EXE}" --allow-lan --app-dir "$INSTDIR" --lang $DCS_LANG' $R0
  IfErrors dcs_lan_error
  ${If} $R0 == 0
    DetailPrint "Firewall rule added for $INSTDIR\runtime\node.exe"
  ${ElseIf} $R0 == 2
    MessageBox MB_ICONINFORMATION|MB_OK "$(StrLanCancelled)" /SD IDOK
  ${ElseIf} $R0 == 3
    MessageBox MB_ICONSTOP|MB_OK "$(StrLanNodeMissing)" /SD IDOK
  ${Else}
    MessageBox MB_ICONSTOP|MB_OK "$(StrLanFailed)" /SD IDOK
  ${EndIf}
  Goto dcs_lan_done
  dcs_lan_error:
    MessageBox MB_ICONSTOP|MB_OK "$(StrLanFailed)" /SD IDOK
  dcs_lan_done:
SectionEnd

; ─── Installer callbacks ───────────────────────────────────────────────────

; Main section is mandatory and read-only on the components page. On an update
; the desktop/autostart sections start from the actual .lnk files so the update
; keeps the user's choices; a clean install (including /S) keeps the defaults:
; desktop on, autostart off.
Function .onInit
  ; Interactive installs always show the language dialog (the saved value is
  ; the default); /S skips it and uses the saved language or the Windows UI
  ; language. Cancel aborts here, before any file or registry value changes.
  ; MUI_LANGDLL_SAVELANGUAGE remembers the choice in
  ; HKCU\Software\DigitalCharsheets\InstallerLanguage; the MUI instfiles
  ; page writes the same value again when the page completes.
  !insertmacro MUI_LANGDLL_DISPLAY
  !insertmacro MUI_LANGDLL_SAVELANGUAGE
  StrCpy $DCS_LANG "en"
  ${If} $LANGUAGE == ${LANG_RU}
    StrCpy $DCS_LANG "ru"
  ${EndIf}
  SetShellVarContext current
  ; $LOCALAPPDATA is only the current user's folder after the context switch;
  ; the default must be resolved here, not in the compile-time InstallDir
  ; attribute (otherwise a silent/admin run can resolve it before the switch).
  ; /D= and InstallDirRegKey (a previous custom folder) are already in $INSTDIR.
  ${If} $INSTDIR == ""
    StrCpy $INSTDIR "${APP_TARGET}"
  ${EndIf}
  IntOp $0 ${SF_SELECTED} | ${SF_RO}
  SectionSetFlags ${SEC_APP} $0

  StrCpy $R0 0
  ReadRegStr $R1 HKCU "${APP_KEY}" "InstallDir"
  ${If} $R1 != ""
    StrCpy $R0 1
  ${EndIf}
  IfFileExists "$INSTDIR\${MANIFEST_NAME}" 0 +2
    StrCpy $R0 1
  ${If} $R0 == 1
    IfFileExists "$DESKTOP\${APP_NAME}.lnk" 0 dcs_init_desktop_off
      !insertmacro SelectSection ${SEC_DESKTOP}
      Goto dcs_init_autostart
    dcs_init_desktop_off:
      !insertmacro UnselectSection ${SEC_DESKTOP}
    dcs_init_autostart:
    IfFileExists "$SMSTARTUP\${APP_NAME}.lnk" 0 dcs_init_autostart_off
      !insertmacro SelectSection ${SEC_AUTOSTART}
      Goto dcs_init_shortcuts_done
    dcs_init_autostart_off:
      !insertmacro UnselectSection ${SEC_AUTOSTART}
    dcs_init_shortcuts_done:
  ${EndIf}
FunctionEnd

; Finish page "Run": start the tray in the normal mode (server + browser).
; On an update over a running app the tray was already restarted in the
; background by the main section, so this launch only asks it to open the
; browser (second instance).
Function RunApp
  SetOutPath "$INSTDIR"
  Exec '"$INSTDIR\${TRAY_EXE}"'
FunctionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecApp} "$(DescApp)"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "$(DescDesktop)"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecAutoStart} "$(DescAutoStart)"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecLan} "$(DescLan)"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ─── Uninstaller ───────────────────────────────────────────────────────────

; Remember the installer language: a saved value (HKCU\...\InstallerLanguage)
; selects the uninstaller UI without asking; without one the standard language
; dialog is shown interactively or the Windows UI language is used in /S.
; Cancel exits before the confirm page: nothing is stopped, removed or changed.
Function un.onInit
  SetShellVarContext current
  !insertmacro MUI_UNGETLANGUAGE
  StrCpy $DCS_LANG "en"
  ${If} $LANGUAGE == ${LANG_RU}
    StrCpy $DCS_LANG "ru"
  ${EndIf}
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  ; The uninstaller runs with its working directory inside $INSTDIR; leave it
  ; first, otherwise RMDir cannot remove the now-empty app folder.
  SetOutPath "$TEMP"
  ; Extract the new helper before the app folder is touched: after the files
  ; are removed it is used for the best-effort firewall-rule removal below.
  InitPluginsDir
  File /oname=$PLUGINSDIR\${TRAY_EXE} "${TRAY_HELPER}"

  ; Stop the tray and its server before removing files. The installed helper
  ; addresses only processes from $INSTDIR; --report-running reports 4 when the
  ; tray was stopped. An old console version (2) or a tray that does not stop
  ; (1/timeout) aborts before anything is removed. Installations without
  ; dcs-tray.exe (pre-tray versions) keep the previous best-effort removal.
  IfFileExists "$INSTDIR\${TRAY_EXE}" 0 dcs_un_stopped
    StrCpy $R0 1
    ClearErrors
    ExecWait '"$INSTDIR\${TRAY_EXE}" --shutdown --report-running --app-dir "$INSTDIR" --lang $DCS_LANG' $R0
    IfErrors dcs_un_shutdown_failed
    ${If} $R0 == 2
      MessageBox MB_ICONSTOP|MB_OK "$(StrUninstOldConsole)$\r$\n$\r$\n$INSTDIR" /SD IDOK
      Abort
    ${ElseIf} $R0 == 0
      DetailPrint "The application was not running"
    ${ElseIf} $R0 == 4
      DetailPrint "The running application was stopped"
    ${Else}
      Goto dcs_un_shutdown_failed
    ${EndIf}
    Goto dcs_un_stopped
  dcs_un_shutdown_failed:
    MessageBox MB_ICONSTOP|MB_OK "$(StrUninstShutdownFailed)" /SD IDOK
    Abort
  dcs_un_stopped:

  ; Interactive uninstall asks about user data and backups before any app file
  ; is removed; the helper receives --lang en|ru so its dialogs match the
  ; uninstaller UI (MUI_UNGETLANGUAGE remembers the installer choice)
  ; (--uninstall-data: 0 — continue, 2 — user cancelled, 1 — error;
  ; 2/1 abort with nothing removed). /S never calls the interactive helper, so
  ; data/ and backups/ are always kept in a silent uninstall. Older installs
  ; without desktop-uninstall.mjs keep the previous behaviour (data stays).
  IfSilent dcs_un_skip_data
  IfFileExists "$INSTDIR\${TRAY_EXE}" 0 dcs_un_skip_data
  IfFileExists "$INSTDIR\desktop-uninstall.mjs" 0 dcs_un_skip_data
  IfFileExists "$INSTDIR\runtime\node.exe" 0 dcs_un_skip_data
    DetailPrint "Asking about user data and backups (--uninstall-data)"
    StrCpy $R0 1
    ClearErrors
    ExecWait '"$INSTDIR\${TRAY_EXE}" --uninstall-data --app-dir "$INSTDIR" --lang $DCS_LANG' $R0
    IfErrors dcs_un_data_failed
    ${If} $R0 == 0
      DetailPrint "The data/backups decision was applied"
    ${ElseIf} $R0 == 2
      MessageBox MB_ICONINFORMATION|MB_OK "$(StrUninstDataCancelled)" /SD IDOK
      Abort
    ${Else}
      Goto dcs_un_data_failed
    ${EndIf}
    Goto dcs_un_skip_data
  dcs_un_data_failed:
    MessageBox MB_ICONSTOP|MB_OK "$(StrUninstDataFailed)" /SD IDOK
    Abort
  dcs_un_skip_data:

  ; Remove the application first, so a failure caused by the running app
  ; leaves the Apps & Features entry and the shortcuts in place for a retry.
  StrCpy $R1 "${APP_TARGET}"
  !insertmacro DCS_NORMALIZE_DIR $R1
  StrCpy $R0 "$INSTDIR"
  !insertmacro DCS_NORMALIZE_DIR $R0
  StrCmp $R0 $R1 dcs_un_default dcs_un_custom

  dcs_un_default:
    ; Default app folder: remove everything except data/ (a --portable run
    ; may keep data inside the folder; user data must survive uninstall).
    DetailPrint "Removing the application from $INSTDIR (data/ is kept)"
    ; Hidden manifest is not matched by the wildcard loop below; delete it
    ; explicitly so RMDir can remove the empty app folder.
    Delete "$INSTDIR\${MANIFEST_NAME}"
    FindFirst $0 $1 "$INSTDIR\*"
    dcs_un_loop:
      StrCmp $1 "" dcs_un_done
      StrCmp $1 "." dcs_un_next
      StrCmp $1 ".." dcs_un_next
      StrCmp $1 "data" dcs_un_next
      Delete "$INSTDIR\$1"
      RMDir /r "$INSTDIR\$1"
      dcs_un_next:
      FindNext $0 $1
      Goto dcs_un_loop
    dcs_un_done:
    FindClose $0
    RMDir "$INSTDIR"
    ; A staging/old sibling from an interrupted update is not user data; only
    ; the staging copy is safe to remove here (app.old may still hold data).
    RMDir /r "$INSTDIR.staging"
    Goto dcs_un_check

  dcs_un_custom:
    ; Custom folder: remove only our files (manifest), keep foreign files and
    ; data/. If the manifest is gone, delete the known payload entries only.
    DetailPrint "Removing ${APP_NAME} from the custom folder $INSTDIR (data/ and foreign files are kept)"
    RMDir /r "$INSTDIR\.dcs-staging"
    IfFileExists "$INSTDIR\${MANIFEST_NAME}" 0 dcs_custom_fallback
      !insertmacro DCS_REMOVE_MANIFESTED "$INSTDIR\${MANIFEST_NAME}"
      Delete "$INSTDIR\uninstall.exe"
      Delete "$INSTDIR\${MANIFEST_NAME}"
      RMDir "$INSTDIR"
      Goto dcs_un_check
    dcs_custom_fallback:
{{CUSTOM_UNINSTALL_FALLBACK}}
      Delete "$INSTDIR\uninstall.exe"
      Delete "$INSTDIR\${MANIFEST_NAME}"
      RMDir "$INSTDIR"

  dcs_un_check:
  ; If any of our files is still present (locked by a running program or
  ; antivirus), stop before removing shortcuts and registry entries: the
  ; uninstaller and the Apps & Features entry stay available for a retry.
  !insertmacro DCS_FIND_LEFT $INSTDIR $R5
  ${If} $R5 != ""
    MessageBox MB_ICONSTOP|MB_OK "$(StrUninstFilesBusy)$\r$\n$\r$\n$R5" /SD IDOK
    Abort
  ${EndIf}

  ; Shortcuts, autostart entry and Start Menu folder (the folder stays if it
  ; contains anything else). Both language variants of the old LAN shortcut are
  ; removed because the Windows UI language may have changed since install.
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMSTARTUP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\$(StrLanShortcut).lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Allow LAN access.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Разрешить доступ из локальной сети.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"

  ; Registry entries (HKCU only).
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "${APP_KEY}"

  ; desktop.json (tray settings) and data-move.json (transaction journal) live
  ; next to data/; they are removed now that app files, shortcuts and registry
  ; entries are gone. data/, backups/ and logs stay as decided/created.
  Delete "$LOCALAPPDATA\DigitalCharsheets\desktop.json"
  Delete "$LOCALAPPDATA\DigitalCharsheets\data-move.json"
  RMDir "$LOCALAPPDATA\DigitalCharsheets"

  ; Firewall rule: best effort. The interactive uninstaller uses the helper
  ; from $PLUGINSDIR (the installed copy is gone): no rule -> exit 0 without
  ; UAC, a present rule asks once, cancel (2) or an error only shows a message
  ; and the uninstall continues. /S never triggers UAC: only the old unelevated
  ; netsh fallback runs; without administrator rights the rule stays in place.
  IfSilent dcs_un_fw_legacy
  IfFileExists "$PLUGINSDIR\${TRAY_EXE}" 0 dcs_un_fw_legacy
    StrCpy $R0 1
    ClearErrors
    ExecWait '"$PLUGINSDIR\${TRAY_EXE}" --remove-lan --app-dir "$INSTDIR" --lang $DCS_LANG' $R0
    IfErrors dcs_un_fw_helper_failed
    ${If} $R0 == 0
      DetailPrint "Firewall rule removed or was not present"
      Goto dcs_un_fw_done
    ${ElseIf} $R0 == 2
      MessageBox MB_ICONINFORMATION|MB_OK "$(StrUninstLanCancelled)" /SD IDOK
      Goto dcs_un_fw_done
    ${Else}
      Goto dcs_un_fw_helper_failed
    ${EndIf}
  dcs_un_fw_helper_failed:
    MessageBox MB_ICONINFORMATION|MB_OK "$(StrUninstLanFailed)" /SD IDOK
    Goto dcs_un_fw_done
  dcs_un_fw_legacy:
  ; Remove the firewall rule if the LAN helper added one. Best effort and
  ; without UAC: an unelevated netsh fails and the rule stays; the user can
  ; delete it in Windows Security → Firewall if needed.
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${RULE_NAME}"'
  Pop $0
  StrCmp $0 "0" dcs_un_fw_done
    DetailPrint "Firewall rule not removed (netsh exit code $0): administrator rights are required; remove it manually in Windows Security if it exists."
  dcs_un_fw_done:
SectionEnd
