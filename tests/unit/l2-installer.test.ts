import { describe, expect, it } from 'vitest';

import { readRepoFile } from '@tests/support/ci-workflow';
import {
  installerFunction,
  installerSection,
  INSTALLER_TEMPLATE as template,
} from '@tests/support/l2-installer';

import { renderLanAccessCmd } from '../../scripts/l2/build-windows-installer.mjs';

/**
 * ─── LANDMARK: L2 WINDOWS INSTALLER TESTS ──────────────────────────────────
 * Контракт per-user NSIS-установщика WINTRAY (этапы 5–6): без UAC при
 * установке (`RequestExecutionLevel user`), установка в
 * `%LOCALAPPDATA%\DigitalCharsheets\app`, данные только в
 * `%LOCALAPPDATA%\DigitalCharsheets\data` и переживают обновление/удаление.
 * «Пуск», рабочий стол и финиш ведут в `dcs-tray.exe` (не в `start.cmd`),
 * автозапуск — `dcs-tray.exe --background` и выключен по умолчанию, старый
 * LAN-ярлык удаляется. LAN-секция вызывает `dcs-tray.exe --allow-lan` (UAC);
 * отмена UAC/ошибка не валят установку, `lan-access.cmd` остаётся fallback.
 * Деинсталлятор останавливает трей и удаляет app/ярлыки/реестр, `data/` не
 * трогает и не удаляет данные при занятых файлах. Staging/откат и сохранение
 * выборов при обновлении — в `l2-installer-update.test.ts`.
 */

const lanSource = readRepoFile('scripts/l2/lan-access.cmd');
const main = installerSection(template, 'Section "$(SecApp)" SecApp');
const uninstall = installerSection(template, 'Section "Uninstall"');

describe('L2 installer: per-user установка и сохранность data/', () => {
  it('RequestExecutionLevel user, без HKLM и без UAC при установке', () => {
    expect(template).toContain('RequestExecutionLevel user');
    expect(template).not.toMatch(/RequestExecutionLevel (?:admin|highest)/);
    expect(template).not.toContain('HKLM');
    // UAC остаётся только у LAN-режима самого трея (--allow-lan), не у runas.
    expect(template).not.toContain('ExecShell "runas"');
    expect(template).not.toContain('ShellExecute');
    expect(template).not.toContain('taskkill');
  });

  it('ставит в %LOCALAPPDATA%\\DigitalCharsheets\\app с выбором каталога', () => {
    expect(template).toContain(
      '!define APP_TARGET "$LOCALAPPDATA\\DigitalCharsheets\\app"',
    );
    expect(template).toContain('InstallDir ""');
    expect(template).toContain('InstallDirRegKey HKCU');
    // GetFullPathName blanked a not-yet-existing folder on fresh installs.
    expect(template).not.toContain('GetFullPathName $R0 "$INSTDIR"');
    expect(template).toContain('!insertmacro DCS_NORMALIZE_DIR $INSTDIR');
    expect(template).toContain('!insertmacro MUI_PAGE_DIRECTORY');
    expect(template).toMatch(
      /SetShellVarContext current[\s\S]*?StrCpy \$INSTDIR "\$\{APP_TARGET\}"/,
    );
    // Корень диска отвергается: staging/откат рядом с ним небезопасны.
    expect(template).toContain('StrLen $R0 $INSTDIR');
    expect(template).toContain('StrInstallRootRejected');
  });

  it('данные остаются в %LOCALAPPDATA%\\DigitalCharsheets\\data и не удаляются', () => {
    expect(template).toContain(
      '!define DATA_TARGET "$LOCALAPPDATA\\DigitalCharsheets\\data"',
    );
    // Деинсталлятор пропускает data/ и не кладёт его в манифест.
    expect(uninstall).toContain('StrCmp $1 "data" dcs_un_next');
    expect(template).not.toMatch(/RMDir \/r "\$INSTDIR\\data"/);
    expect(template).not.toMatch(/Delete "\$INSTDIR\\data/);
    // Portable data/ внутри старого app переносится в новый app, а не теряется.
    expect(main).toContain('IfFileExists "$DCS_OLD\\data\\*.*"');
    expect(main).toContain('Rename "$DCS_OLD\\data" "$INSTDIR\\data"');
    // Тексты говорят, где лежат данные и что они переживают удаление.
    expect(template).toContain('${DATA_TARGET}');
    expect(template).toContain('StrUnconfirmTop');
    expect(template).toContain('StrUnfinishText');
  });

  it('ставит payload, lan-access.cmd, скрытый манифест и uninstall.exe', () => {
    expect(main).toContain('File /r "${PAYLOAD_GLOB}"');
    expect(main).toContain('File "${LAN_HELPER}"');
    expect(main).toContain('File /oname=${MANIFEST_NAME} "${MANIFEST_FILE}"');
    expect(main).toContain(
      'SetFileAttributes "$DCS_STAGING\\${MANIFEST_NAME}" HIDDEN',
    );
    expect(main).toContain('WriteUninstaller "$DCS_STAGING\\uninstall.exe"');
    expect(template).toContain('!insertmacro MUI_PAGE_COMPONENTS');
    expect(template).toContain('!insertmacro MUI_PAGE_INSTFILES');
  });
});

describe('L2 installer: ярлыки, автозапуск и финиш ведут в трей', () => {
  it('«Пуск» и рабочий стол → dcs-tray.exe; ярлыка LAN нет, старый удаляется', () => {
    expect(template).toContain('!define TRAY_EXE "dcs-tray.exe"');
    // CreateShortcut: link target parameters icon.file icon.index
    // start_options keyboard_shortcut description.
    expect(main).toContain('CreateDirectory "$SMPROGRAMS\\${APP_NAME}"');
    expect(main).toContain(
      'CreateShortcut "$SMPROGRAMS\\${APP_NAME}\\${APP_NAME}.lnk" "$INSTDIR\\${TRAY_EXE}" "" "$INSTDIR\\${TRAY_EXE}" 0 "" "" "$(StrDescMainShortcut)"',
    );
    expect(template).not.toMatch(/CreateShortcut[^\n]*start\.cmd/);
    expect(template).not.toMatch(/CreateShortcut[^\n]*lan-access\.cmd/);
    // Старый LAN-ярлык (обе локали) удаляется в main и в деинсталляторе.
    for (const link of [
      '$(StrLanShortcut).lnk',
      'Allow LAN access.lnk',
      'Разрешить доступ из локальной сети.lnk',
    ]) {
      expect(main, link).toContain(
        'Delete "$SMPROGRAMS\\${APP_NAME}\\' + link + '"',
      );
      expect(uninstall, link).toContain(
        'Delete "$SMPROGRAMS\\${APP_NAME}\\' + link + '"',
      );
    }
    // «Снятая галочка» убирает старый ярлык, а не оставляет его.
    expect(main).toContain('SectionGetFlags ${SEC_DESKTOP} $R0');
    expect(main).toContain('SectionGetFlags ${SEC_AUTOSTART} $R0');
    expect(main).toContain('Delete "$DESKTOP\\${APP_NAME}.lnk"');
    expect(main).toContain('Delete "$SMSTARTUP\\${APP_NAME}.lnk"');
  });

  it('рабочий стол вкл по умолчанию; автозапуск /o → Startup → dcs-tray.exe --background', () => {
    expect(template).not.toMatch(/Section \/o "\$\(SecDesktop\)"/);
    expect(template).toContain('Section "$(SecDesktop)" SecDesktop');
    expect(template).toContain('Section /o "$(SecAutoStart)" SecAutoStart');
    expect(template).toContain('Section /o "$(SecLan)" SecLan');
    const desktop = installerSection(
      template,
      'Section "$(SecDesktop)" SecDesktop',
    );
    expect(desktop).toContain(
      'CreateShortcut "$DESKTOP\\${APP_NAME}.lnk" "$INSTDIR\\${TRAY_EXE}" "" "$INSTDIR\\${TRAY_EXE}" 0 "" "" "$(StrDescMainShortcut)"',
    );
    const auto = installerSection(
      template,
      'Section /o "$(SecAutoStart)" SecAutoStart',
    );
    expect(auto).toContain(
      'CreateShortcut "$SMSTARTUP\\${APP_NAME}.lnk" "$INSTDIR\\${TRAY_EXE}" "--background" "$INSTDIR\\${TRAY_EXE}" 0 "" "" "$(StrDescAutoStartShortcut)"',
    );
    expect(auto).not.toContain('--headless');
    expect(auto).not.toContain('SW_SHOWMINIMIZED');
    expect(template).not.toContain('--headless');
    expect(template).toContain('Startup shortcut to dcs-tray.exe --background');
  });

  it('финиш запускает трей в обычном режиме (с браузером), а не start.cmd', () => {
    expect(template).toContain(
      '!define MUI_FINISHPAGE_RUN "$INSTDIR\\${TRAY_EXE}"',
    );
    expect(template).toContain('!define MUI_FINISHPAGE_RUN_FUNCTION RunApp');
    const runApp = installerFunction(template, 'RunApp');
    expect(runApp).toContain('SetOutPath "$INSTDIR"');
    expect(runApp).toContain(`Exec '"$INSTDIR\\\${TRAY_EXE}"'`);
    expect(runApp).not.toContain('--background');
    expect(runApp).not.toContain('start.cmd');
    expect(template).not.toContain('ExecShell "open"');
    // start.cmd остаётся в payload как аварийный консольный вход.
    expect(template).toContain('start.cmd');
  });
});

describe('L2 installer: LAN через dcs-tray.exe --allow-lan', () => {
  it('секция вызывает helper с UAC; отмена/ошибка показывают сообщение, но не Abort', () => {
    const lan = installerSection(template, 'Section /o "$(SecLan)" SecLan');
    expect(lan).toContain(
      `ExecWait '"$INSTDIR\\\${TRAY_EXE}" --allow-lan --app-dir "$INSTDIR" --lang $DCS_LANG' $R0`,
    );
    expect(lan).toContain('${If} $R0 == 0');
    // 2 — UAC отменён, 3 — нет runtime\node.exe: сообщения, установка идёт дальше.
    expect(lan).toContain('${ElseIf} $R0 == 2');
    expect(lan).toContain('$(StrLanCancelled)');
    expect(lan).toContain('${ElseIf} $R0 == 3');
    expect(lan).toContain('$(StrLanNodeMissing)');
    expect(lan).toContain('$(StrLanFailed)');
    expect(lan).toContain('MessageBox');
    expect(lan).not.toContain('Abort');
    expect(lan).not.toContain('Quit');
    expect(template).not.toContain('lan-access.cmd" ""');
    expect(lan).not.toContain('runas');
    expect(lan).not.toContain('lan-access.cmd');
    // Fallback-файл остаётся в установленной папке.
    expect(main).toContain('File "${LAN_HELPER}"');
    expect(template).toContain('!define LAN_HELPER "{{LAN_HELPER}}"');
  });

  it('lan-access.cmd остаётся fallback: netsh private, self-elevation, ASCII/CRLF', () => {
    const add =
      'netsh advfirewall firewall add rule name="Digital Character Sheets (LAN)" dir=in action=allow program="%~dp0runtime\\node.exe" profile=private enable=yes';
    expect(lanSource.replaceAll('\r\n', '\n')).toContain(add);
    expect(lanSource).toContain('fltmc >nul 2>&1');
    expect(lanSource).toContain(
      'powershell -NoProfile -ExecutionPolicy Bypass',
    );
    expect(lanSource).toContain(
      'Start-Process -FilePath $env:DCS_LAN_HELPER -Verb RunAs',
    );
    const elevate = lanSource.indexOf('Start-Process');
    const apply = lanSource.indexOf(':apply');
    expect(elevate).toBeGreaterThan(0);
    expect(apply).toBeGreaterThan(elevate);
    // ASCII-исходник: cmd.exe в разных кодовых страницах не ломает сообщения.
    expect(lanSource).toMatch(/^[\x00-\x7f]*$/);
    const rendered = renderLanAccessCmd();
    expect(rendered.split('\r\n').length).toBeGreaterThan(10);
    expect(rendered.replaceAll('\r\n', '')).not.toContain('\n');
    expect(() => renderLanAccessCmd({ source: '@echo off\n' })).toThrow(
      /netsh advfirewall firewall add rule/,
    );
  });
});

describe('L2 installer: деинсталлятор, реестр и тихий режим', () => {
  it('пишет HKCU Uninstall с обязательными полями и тихим удалением', () => {
    for (const value of [
      '"DisplayName" "${APP_NAME}"',
      '"DisplayVersion" "${VERSION}"',
      '"Publisher" "${PUBLISHER}"',
      '"DisplayIcon" "$INSTDIR\\uninstall.exe"',
      '"InstallLocation" "$INSTDIR"',
      '"UninstallString" \'"$INSTDIR\\uninstall.exe"\'',
      '"QuietUninstallString" \'"$INSTDIR\\uninstall.exe" /S\'',
      '"NoModify" 1',
      '"NoRepair" 1',
    ]) {
      expect(template, value).toContain(value);
    }
    expect(template).toContain(
      'WriteRegStr HKCU "${UNINST_KEY}" "DisplayName"',
    );
    expect(template).toContain(
      'WriteUninstaller "$DCS_STAGING\\uninstall.exe"',
    );
  });

  it('сначала останавливает трей через --report-running; 2 и ошибка — сообщение и Abort до удаления', () => {
    // Остановка идёт до удаления файлов: --report-running различает 0 (не
    // запущено) и 4 (трей остановлен); 2 — старая консольная версия, 1 — сбой.
    const stopAt = uninstall.indexOf(
      `ExecWait '"$INSTDIR\\\${TRAY_EXE}" --shutdown --report-running --app-dir "$INSTDIR" --lang $DCS_LANG' $R0`,
    );
    expect(stopAt).toBeGreaterThan(0);
    expect(stopAt).toBeLessThan(
      uninstall.indexOf('FindFirst $0 $1 "$INSTDIR\\*"'),
    );
    expect(uninstall).toContain('${ElseIf} $R0 == 0');
    expect(uninstall).toContain('${ElseIf} $R0 == 4');
    expect(uninstall).toContain('${If} $R0 == 2');
    expect(uninstall).toContain('$(StrUninstOldConsole)');
    expect(uninstall).toContain('$(StrUninstShutdownFailed)');
    // Оба Abort стоят до первого удаления файлов приложения.
    const firstAbort = uninstall.indexOf('Abort');
    expect(firstAbort).toBeGreaterThan(0);
    expect(firstAbort).toBeLessThan(
      uninstall.indexOf('Delete "$INSTDIR\\${MANIFEST_NAME}"'),
    );
  });

  it('удаляет app, ярлыки, реестр, desktop.json и data-move.json; data/ не трогает', () => {
    expect(uninstall).toContain('SetShellVarContext current');
    expect(uninstall).toContain('SetOutPath "$TEMP"');
    expect(uninstall).toContain('DeleteRegKey HKCU "${UNINST_KEY}"');
    expect(uninstall).toContain('DeleteRegKey HKCU "${APP_KEY}"');
    // desktop.json (настройки трея) удаляется после успешного удаления app;
    // data/ и backups/ остаются.
    expect(uninstall).toContain(
      'Delete "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json"',
    );
    expect(
      uninstall.indexOf(
        'Delete "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json"',
      ),
    ).toBeGreaterThan(
      uninstall.indexOf('!insertmacro DCS_FIND_LEFT $INSTDIR $R5'),
    );
    expect(uninstall).toContain('Delete "$DESKTOP\\${APP_NAME}.lnk"');
    expect(uninstall).toContain('Delete "$SMSTARTUP\\${APP_NAME}.lnk"');
    expect(uninstall).toContain(
      'Delete "$SMPROGRAMS\\${APP_NAME}\\${APP_NAME}.lnk"',
    );
    expect(uninstall).toContain('RMDir "$SMPROGRAMS\\${APP_NAME}"');
    // Дефолтная папка: всё, кроме data/; кастомная — по манифесту.
    expect(uninstall).toContain('dcs_un_default:');
    expect(uninstall).toContain('StrCmp $1 "data" dcs_un_next');
    expect(uninstall).toContain('dcs_un_custom:');
    expect(uninstall).toContain('!insertmacro DCS_REMOVE_MANIFESTED');
    expect(uninstall).toContain('{{CUSTOM_UNINSTALL_FALLBACK}}');
    // Вопросы про данные/бэкапы задаёт нативный helper (--uninstall-data),
    // а не MB_YESNO в NSIS; в /S helper не вызывается.
    expect(template).not.toContain('MB_YESNO');
    expect(template).not.toContain('MB_YESNOCANCEL');
    expect(uninstall).toContain(
      'Delete "$LOCALAPPDATA\\DigitalCharsheets\\data-move.json"',
    );
    expect(uninstall).toContain('RMDir "$LOCALAPPDATA\\DigitalCharsheets"');
    // Best-effort LAN: интерактивно — helper из $PLUGINSDIR, в /S — старый
    // unelevated netsh (UAC в тихом режиме не показывается).
    expect(uninstall).not.toContain('runas');
    expect(uninstall).toContain(
      'nsExec::ExecToLog \'netsh advfirewall firewall delete rule name="${RULE_NAME}"\'',
    );
    expect(uninstall).toContain('StrCmp $0 "0" dcs_un_fw_done');
    expect(uninstall).toContain('IfSilent dcs_un_fw_legacy');
    expect(uninstall).toContain(
      `ExecWait '"$PLUGINSDIR\\\${TRAY_EXE}" --remove-lan --app-dir "$INSTDIR" --lang $DCS_LANG' $R0`,
    );
  });

  it('занятые файлы: проверка остатков до удаления ярлыков и реестра', () => {
    const leftCheck = uninstall.indexOf(
      '!insertmacro DCS_FIND_LEFT $INSTDIR $R5',
    );
    expect(leftCheck).toBeGreaterThan(0);
    expect(leftCheck).toBeLessThan(uninstall.indexOf('DeleteRegKey HKCU'));
    expect(leftCheck).toBeLessThan(
      uninstall.indexOf('Delete "$DESKTOP\\${APP_NAME}.lnk"'),
    );
    expect(uninstall).toContain('$(StrUninstFilesBusy)');
    // После проверки остатков — только общие ярлыки/реестр; Abort до них.
    expect(uninstall.indexOf('Abort', leftCheck)).toBeGreaterThan(leftCheck);
    expect(uninstall.indexOf('Abort', leftCheck)).toBeLessThan(
      uninstall.indexOf('Delete "$DESKTOP\\${APP_NAME}.lnk"'),
    );
    // Staging-копия рядом с дефолтной папкой не остаётся после удаления.
    expect(uninstall).toContain('RMDir /r "$INSTDIR.staging"');
    expect(uninstall).toContain('RMDir /r "$INSTDIR\\.dcs-staging"');
  });

  it('интерфейс двуязычный (EN/RU); старые LAN-строки нужны для удаления ссылок', () => {
    expect(template).toContain('!insertmacro MUI_LANGUAGE "English"');
    expect(template).toContain('!insertmacro MUI_LANGUAGE "Russian"');
    expect(template).toContain('LangString StrLanShortcut 1033');
    expect(template).toContain('LangString StrLanShortcut 1049');
    expect(template).toContain('Unicode true');
    for (const name of [
      'StrShutdownOldConsole',
      'StrShutdownFailed',
      'StrStagingBusy',
      'StrStagingInvalid',
      'StrSwapFailed',
      'StrUpdateRolledBack',
      'StrUpdateKeepOld',
      'StrCustomFailed',
      'StrCustomManifestBusy',
      'StrLanCancelled',
      'StrLanNodeMissing',
      'StrUninstOldConsole',
      'StrUninstShutdownFailed',
      'StrUninstFilesBusy',
    ]) {
      expect(template, name).toContain(`LangString ${name} 1033`);
      expect(template, name).toContain(`LangString ${name} 1049`);
    }
  });
});
