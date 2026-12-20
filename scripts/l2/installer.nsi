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
; Update rules:
;   * default app folder  — replace the old app completely (this is how an SFX
;     install or an older setup is upgraded in place); data/ inside the folder
;     (a --portable run) is kept;
;   * custom app folder   — remove only the files listed in the install
;     manifest of the previous setup and copy the new payload over them;
;     foreign files and data/ are kept.
; Uninstall rules: default folder — remove everything except data/; custom
; folder — remove only the files listed in the install manifest (or the known
; payload entries when the manifest is missing); foreign files and data/ are
; kept either way.
;
; Build: scripts/l2/build-windows-installer.mjs substitutes the double-brace
; placeholders below (version, publisher, build paths, manifest and the
; fallback cleanup list) and runs makensis; do not compile the template by
; hand. The placeholders are listed in build-windows-installer.mjs.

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
!define LAN_HELPER "{{LAN_HELPER}}"
!define MANIFEST_FILE "{{MANIFEST_FILE}}"
!define MANIFEST_NAME ".dcs-installed-files.txt"
!define ESTIMATED_SIZE_KB "{{ESTIMATED_SIZE_KB}}"
!define RULE_NAME "Digital Character Sheets (LAN)"
!define APP_KEY "Software\${APP_ID}"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"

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
LangString StrWelcomeText 1033 "This installer installs ${APP_NAME} for the current Windows user only: no administrator rights and no UAC prompt.$\r$\n$\r$\nApplication folder (can be changed on the next page):$\r$\n    ${APP_TARGET}$\r$\n$\r$\nUser data is kept separately in:$\r$\n    ${DATA_TARGET}$\r$\n$\r$\nThe installer, an update and the uninstaller never create, change or remove that data folder. Close the running application before updating.$\r$\n$\r$\nClick Next to continue."
LangString StrWelcomeText 1049 "Установщик ставит ${APP_NAME} только для текущего пользователя Windows: права администратора и UAC не нужны.$\r$\n$\r$\nПапка приложения (её можно изменить на следующей странице):$\r$\n    ${APP_TARGET}$\r$\n$\r$\nДанные пользователя хранятся отдельно:$\r$\n    ${DATA_TARGET}$\r$\n$\r$\nУстановщик, обновление и деинсталлятор никогда не создают, не меняют и не удаляют эту папку данных. Перед обновлением закройте запущенное приложение.$\r$\n$\r$\nНажмите «Далее», чтобы продолжить."
LangString StrDirTop 1033 "Choose the folder where ${APP_NAME} will be installed. The default folder is recommended: updates replace it cleanly, and user data stays outside in ${DATA_TARGET}."
LangString StrDirTop 1049 "Выберите папку, в которую будет установлен ${APP_NAME}. Рекомендуется папка по умолчанию: обновление чисто заменяет её, а данные пользователя остаются отдельно, в ${DATA_TARGET}."
LangString StrDirDestination 1033 "Install ${APP_NAME} to:"
LangString StrDirDestination 1049 "Папка установки ${APP_NAME}:"
LangString StrFinishTitle 1033 "${APP_NAME} is installed"
LangString StrFinishTitle 1049 "${APP_NAME} установлен"
LangString StrFinishText 1033 "The Start Menu folder «${APP_NAME}» contains the application shortcut and the «Allow LAN access» helper.$\r$\n$\r$\nIf you selected the LAN option, Windows asked for administrator confirmation once; the firewall rule allows the bundled runtime on private networks only.$\r$\n$\r$\nYour data stays in ${DATA_TARGET} and survives updates and uninstallation. You can remove the application later in Settings → Apps → Installed apps; the uninstaller keeps your data."
LangString StrFinishText 1049 "В меню «Пуск» в папке «${APP_NAME}» лежат ярлык приложения и помощник «Разрешить доступ из локальной сети».$\r$\n$\r$\nЕсли вы выбрали доступ из локальной сети, Windows один раз запросил подтверждение администратора; правило брандмауэра разрешает встроенный runtime только в частных сетях.$\r$\n$\r$\nДанные остаются в ${DATA_TARGET} и переживают обновление и удаление приложения. Удалить приложение можно позже в «Параметры → Приложения → Установленные приложения»; деинсталлятор данные не трогает."
LangString StrRunApp 1033 "Run ${APP_NAME}"
LangString StrRunApp 1049 "Запустить ${APP_NAME}"
LangString StrUnconfirmTop 1033 "Remove ${APP_NAME} from this computer?$\r$\n$\r$\nThe application folder ($INSTDIR), the Start Menu and desktop shortcuts, the autostart entry and the application registry entries will be removed.$\r$\n$\r$\nYour data in ${DATA_TARGET} is kept. Delete that folder manually only if you also want to remove your data (make a backup first)."
LangString StrUnconfirmTop 1049 "Удалить ${APP_NAME} с этого компьютера?$\r$\n$\r$\nБудут удалены папка приложения ($INSTDIR), ярлыки в меню «Пуск» и на рабочем столе, автозапуск и записи приложения в реестре.$\r$\n$\r$\nДанные в ${DATA_TARGET} сохраняются. Удаляйте эту папку вручную, только если хотите удалить и данные (сначала сделайте бэкап)."
LangString StrUnconfirmLocation 1033 "Application folder:"
LangString StrUnconfirmLocation 1049 "Папка приложения:"
LangString StrUnfinishTitle 1033 "${APP_NAME} was removed"
LangString StrUnfinishTitle 1049 "${APP_NAME} удалён"
LangString StrUnfinishText 1033 "The application and shortcuts were removed.$\r$\n$\r$\nYour data was kept in ${DATA_TARGET}. Delete that folder manually only if you also want to remove your data."
LangString StrUnfinishText 1049 "Приложение и ярлыки удалены.$\r$\n$\r$\nДанные сохранены в ${DATA_TARGET}. Удаляйте эту папку вручную, только если хотите удалить и данные."
LangString SecApp 1033 "${APP_NAME} (required)"
LangString SecApp 1049 "${APP_NAME} (обязательно)"
LangString SecDesktop 1033 "Desktop shortcut"
LangString SecDesktop 1049 "Ярлык на рабочем столе"
LangString SecAutoStart 1033 "Start automatically when I sign in to Windows (minimized, headless)"
LangString SecAutoStart 1049 "Запускать при входе в Windows (свёрнуто, без окна браузера)"
LangString SecLan 1033 "Allow access from the local network (administrator confirmation required)"
LangString SecLan 1049 "Разрешить доступ из локальной сети (потребуется подтверждение администратора)"
LangString DescApp 1033 "Install the application into the selected folder and add the Start Menu shortcuts."
LangString DescApp 1049 "Установить приложение в выбранную папку и добавить ярлыки в меню «Пуск»."
LangString DescDesktop 1033 "Create the ${APP_NAME} shortcut on the desktop."
LangString DescDesktop 1049 "Создать ярлык ${APP_NAME} на рабочем столе."
LangString DescAutoStart 1033 "Start the launcher minimized with --headless when you sign in; it keeps running in the background. A later Start Menu launch opens the already running server in the browser."
LangString DescAutoStart 1049 "Запускать лаунчер свёрнутым с --headless при входе в Windows; сервер работает в фоне. Повторный запуск из меню «Пуск» откроет уже работающий сервер в браузере."
LangString DescLan 1033 "Add a private-profile Windows Firewall rule for the bundled runtime\node.exe, so phones and other devices on the same network can connect. Windows asks for administrator confirmation once; without this option you can use the Start Menu shortcut «Allow LAN access» later."
LangString DescLan 1049 "Добавить правило брандмауэра Windows для частных сетей для встроенного runtime\node.exe, чтобы телефоны и другие устройства в той же сети могли подключаться. Windows один раз запросит подтверждение администратора; без этого пункта можно позже запустить ярлык «Разрешить доступ из локальной сети» в меню «Пуск»."
LangString StrLanShortcut 1033 "Allow LAN access"
LangString StrLanShortcut 1049 "Разрешить доступ из локальной сети"
LangString StrDescMainShortcut 1033 "Start ${APP_NAME}"
LangString StrDescMainShortcut 1049 "Запустить ${APP_NAME}"
LangString StrDescLanShortcut 1033 "Allow phones and other devices on the local network to open ${APP_NAME} (Windows asks for administrator confirmation)"
LangString StrDescLanShortcut 1049 "Разрешить телефонам и другим устройствам в локальной сети открывать ${APP_NAME} (Windows запросит подтверждение администратора)"
LangString StrDescAutoStartShortcut 1033 "Start ${APP_NAME} in the background when you sign in to Windows"
LangString StrDescAutoStartShortcut 1049 "Запускать ${APP_NAME} в фоне при входе в Windows"
LangString StrLanFailed 1033 "The firewall rule was not added: administrator confirmation was cancelled or the helper could not start. You can run the «Allow LAN access» shortcut from the Start Menu later, or let Windows ask when the app first listens on the network."
LangString StrLanFailed 1049 "Правило брандмауэра не добавлено: подтверждение администратора отменено или помощник не запустился. Позже можно запустить ярлык «Разрешить доступ из локальной сети» в меню «Пуск» или разрешить доступ, когда Windows спросит при первом запуске сервера."

; ─── Pages ─────────────────────────────────────────────────────────────────
!define MUI_ABORTWARNING
!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"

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
!define MUI_FINISHPAGE_RUN "$INSTDIR\start.cmd"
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

; ─── Installer sections ────────────────────────────────────────────────────

; Main payload: the only mandatory section. It installs the L1 kit payload
; plus lan-access.cmd, the hidden install manifest and uninstall.exe, writes
; the per-user registry entries and creates the Start Menu folder.
Section "$(SecApp)" SecApp
  SetShellVarContext current

  ; Normalize the folder chosen by /D=, the directory page or the registry.
  ; Do not call GetFullPathName here: NSIS blanks a path that does not exist
  ; yet, which on a fresh install empties $INSTDIR and makes File write to the
  ; drive root. The directory page and /D= already give an absolute path; trim
  ; trailing backslashes with pure string operations instead.
  !insertmacro DCS_NORMALIZE_DIR $INSTDIR

  StrCpy $R1 "${APP_TARGET}"
  !insertmacro DCS_NORMALIZE_DIR $R1
  StrCmp $INSTDIR $R1 dcs_default_dir dcs_custom_dir

  dcs_default_dir:
    ; Default app folder: replace the old application (including an SFX
    ; install or a different version). data/ inside the folder is kept.
    DetailPrint "Replacing the previous application in $INSTDIR (data/ is kept)"
    ; The manifest is hidden (HIDDEN attribute), so FindFirst can miss it and
    ; RMDir would then fail on a leftover file.
    Delete "$INSTDIR\${MANIFEST_NAME}"
    FindFirst $0 $1 "$INSTDIR\*"
    dcs_clean_loop:
      StrCmp $1 "" dcs_clean_done
      StrCmp $1 "." dcs_clean_next
      StrCmp $1 ".." dcs_clean_next
      StrCmp $1 "data" dcs_clean_next
      Delete "$INSTDIR\$1"
      RMDir /r "$INSTDIR\$1"
      dcs_clean_next:
      FindNext $0 $1
      Goto dcs_clean_loop
    dcs_clean_done:
    FindClose $0
    Goto dcs_copy

  dcs_custom_dir:
    ; Custom folder: never wipe it. A previous installation is recognised by
    ; its manifest, and only those files are replaced; foreign files and data/
    ; are untouched. Without a manifest nothing is removed.
    DetailPrint "Installing into the custom folder $INSTDIR (foreign files and data/ are kept)"
    IfFileExists "$INSTDIR\${MANIFEST_NAME}" 0 dcs_copy
      !insertmacro DCS_REMOVE_MANIFESTED "$INSTDIR\${MANIFEST_NAME}"
      Delete "$INSTDIR\${MANIFEST_NAME}"

  dcs_copy:
  CreateDirectory "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD_GLOB}"
  File "${LAN_HELPER}"
  File /oname=${MANIFEST_NAME} "${MANIFEST_FILE}"
  SetFileAttributes "$INSTDIR\${MANIFEST_NAME}" HIDDEN
  WriteUninstaller "$INSTDIR\uninstall.exe"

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

  ; Start Menu: always a per-user folder with the app shortcut and the LAN
  ; helper shortcut. The uninstaller icon is the application icon.
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\start.cmd" "" "$INSTDIR\uninstall.exe" 0 "" "" "$(StrDescMainShortcut)"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\$(StrLanShortcut).lnk" "$INSTDIR\lan-access.cmd" "" "$INSTDIR\uninstall.exe" 0 "" "" "$(StrDescLanShortcut)"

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
SectionEnd

; Desktop shortcut: selected by default.
Section "$(SecDesktop)" SecDesktop
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\start.cmd" "" "$INSTDIR\uninstall.exe" 0 "" "" "$(StrDescMainShortcut)"
SectionEnd

; Autostart: unselected by default. The launcher is headless and the console
; window starts minimized; a later Start Menu launch opens the existing server.
Section /o "$(SecAutoStart)" SecAutoStart
  CreateShortcut "$SMSTARTUP\${APP_NAME}.lnk" "$INSTDIR\start.cmd" "--headless" "$INSTDIR\uninstall.exe" 0 SW_SHOWMINIMIZED "" "$(StrDescAutoStartShortcut)"
SectionEnd

; LAN helper: unselected by default. runas shows UAC once; the helper itself
; adds the private-profile rule for runtime\node.exe. Cancelling is not fatal.
Section /o "$(SecLan)" SecLan
  DetailPrint "Running lan-access.cmd elevated (one administrator confirmation)"
  ExecShell "runas" "$INSTDIR\lan-access.cmd" "" SW_SHOWNORMAL
  IfErrors 0 dcs_lan_done
    MessageBox MB_ICONINFORMATION|MB_OK "$(StrLanFailed)" /SD IDOK
  dcs_lan_done:
SectionEnd

; ─── Installer callbacks ───────────────────────────────────────────────────

; Main section is mandatory and read-only on the components page.
Function .onInit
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
FunctionEnd

; Finish page "Run": start.cmd is a batch file, so use the shell association.
Function RunApp
  ExecShell "open" "$INSTDIR\start.cmd" "" SW_SHOWNORMAL
FunctionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecApp} "$(DescApp)"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "$(DescDesktop)"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecAutoStart} "$(DescAutoStart)"
  !insertmacro MUI_DESCRIPTION_TEXT ${SecLan} "$(DescLan)"
!insertmacro MUI_FUNCTION_DESCRIPTION_END

; ─── Uninstaller ───────────────────────────────────────────────────────────

Section "Uninstall"
  SetShellVarContext current
  ; The uninstaller runs with its working directory inside $INSTDIR; leave it
  ; first, otherwise RMDir cannot remove the now-empty app folder.
  SetOutPath "$TEMP"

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
    Goto dcs_un_entries

  dcs_un_custom:
    ; Custom folder: remove only our files (manifest), keep foreign files and
    ; data/. If the manifest is gone, delete the known payload entries only.
    DetailPrint "Removing ${APP_NAME} from the custom folder $INSTDIR (data/ and foreign files are kept)"
    IfFileExists "$INSTDIR\${MANIFEST_NAME}" 0 dcs_custom_fallback
      !insertmacro DCS_REMOVE_MANIFESTED "$INSTDIR\${MANIFEST_NAME}"
      Delete "$INSTDIR\uninstall.exe"
      Delete "$INSTDIR\${MANIFEST_NAME}"
      RMDir "$INSTDIR"
      Goto dcs_un_entries
    dcs_custom_fallback:
{{CUSTOM_UNINSTALL_FALLBACK}}
      Delete "$INSTDIR\uninstall.exe"
      Delete "$INSTDIR\${MANIFEST_NAME}"
      RMDir "$INSTDIR"

  dcs_un_entries:
  ; Shortcuts, autostart entry and Start Menu folder (the folder stays if it
  ; contains anything else). Both language variants of the LAN shortcut are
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

  ; Remove the firewall rule if the LAN helper added one. Best effort and
  ; without UAC: an unelevated netsh fails and the rule stays; the user can
  ; delete it in Windows Security → Firewall if needed.
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="${RULE_NAME}"'
  Pop $0
  StrCmp $0 "0" dcs_fw_done
    DetailPrint "Firewall rule not removed (netsh exit code $0): administrator rights are required; remove it manually in Windows Security if it exists."
  dcs_fw_done:
SectionEnd
