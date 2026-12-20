import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { renderLanAccessCmd } from '../../scripts/l2/build-windows-installer.mjs';

/**
 * ─── LANDMARK: L2 WINDOWS INSTALLER TESTS ──────────────────────────────────
 * Контракт per-user NSIS-установщика из L1-комплекта win-x64: без UAC
 * (`RequestExecutionLevel user`), установка в
 * `%LOCALAPPDATA%\DigitalCharsheets\app` с выбором каталога, данные только в
 * `%LOCALAPPDATA%\DigitalCharsheets\data` и переживают обновление/удаление.
 * Ярлык «Пуск» всегда, рабочий стол — по умолчанию вкл, автозапуск
 * (`start.cmd --headless` свёрнуто) — выкл, LAN-помощник — выкл и только
 * через `runas`. Деинсталлятор HKCU удаляет app/ярлыки/реестр, data/ не
 * трогает; `lan-access.cmd` добавляет правило брандмауэра.
 */

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '..', '..');
const template = readFileSync(
  join(ROOT, 'scripts', 'l2', 'installer.nsi'),
  'utf8',
);
const lanSource = readFileSync(
  join(ROOT, 'scripts', 'l2', 'lan-access.cmd'),
  'utf8',
);

/** Текст между объявлением секции и её SectionEnd. */
function section(text: string, header: string): string {
  const start = text.indexOf(header);
  expect(start, `нет секции ${header}`).toBeGreaterThanOrEqual(0);
  const end = text.indexOf('SectionEnd', start);
  return text.slice(start, end);
}

describe('L2 installer: per-user установка и сохранность data/', () => {
  it('RequestExecutionLevel user, без HKLM и без UAC при установке', () => {
    expect(template).toContain('RequestExecutionLevel user');
    expect(template).not.toMatch(/RequestExecutionLevel (?:admin|highest)/);
    expect(template).not.toContain('HKLM');
    expect(template).not.toContain('ExecShell "runas" "$INSTDIR\\start.cmd"');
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
    // Hidden manifest must be deleted explicitly: FindFirst skips hidden files,
    // so the default-dir clean/uninstall loops would leave it behind.
    expect(
      template.match(/Delete "\$INSTDIR\\\$\{MANIFEST_NAME\}"/g)?.length,
    ).toBeGreaterThanOrEqual(2);
    expect(template).toMatch(
      /SetShellVarContext current[\s\S]*?StrCpy \$INSTDIR "\$\{APP_TARGET\}"/,
    );
    expect(template).toContain('!insertmacro MUI_PAGE_DIRECTORY');
  });

  it('данные остаются в %LOCALAPPDATA%\\DigitalCharsheets\\data и не удаляются', () => {
    expect(template).toContain(
      '!define DATA_TARGET "$LOCALAPPDATA\\DigitalCharsheets\\data"',
    );
    // Обе очистки (установка и удаление) пропускают data/ и в манифест его
    // не кладут: данные не входят в payload и не перечислены в манифесте.
    expect(template).toContain('StrCmp $1 "data" dcs_clean_next');
    expect(template).toContain('StrCmp $1 "data" dcs_un_next');
    expect(template).not.toMatch(/RMDir \/r "\$INSTDIR\\data"/);
  });

  it('дефолтный app заменяется целиком, кастомный — только по манифесту', () => {
    // Дефолтная папка: FindFirst/Delete/RMDir по старому app (SFX/прошлая
    // версия), кроме data/.
    expect(template).toContain('FindFirst $0 $1 "$INSTDIR\\*"');
    expect(template).toContain('dcs_default_dir:');
    // Кастомная папка: чужие файлы и data/ не трогаем, чистим только
    // перечисленное в манифесте прошлой установки.
    expect(template).toContain('dcs_custom_dir:');
    expect(template).toContain('!insertmacro DCS_REMOVE_MANIFESTED');
    expect(template).toContain(
      'IfFileExists "$INSTDIR\\${MANIFEST_NAME}" 0 dcs_copy',
    );
    // Манифест ставится скрытым и попадает в payload.
    expect(template).toContain('File /oname=${MANIFEST_NAME}');
    expect(template).toContain(
      'SetFileAttributes "$INSTDIR\\${MANIFEST_NAME}" HIDDEN',
    );
    expect(template).toContain('SetOutPath "$INSTDIR"');
    expect(template).toContain('File /r "${PAYLOAD_GLOB}"');
  });
});

describe('L2 installer: ярлыки, автозапуск и LAN-помощник', () => {
  it('«Пуск» всегда, рабочий стол вкл по умолчанию, автозапуск и LAN — выкл', () => {
    // Основная секция (payload) обязательна и создаёт ярлыки «Пуск».
    // Порядок аргументов NSIS CreateShortcut: link target parameters
    // icon.file icon.index start_options keyboard_shortcut description;
    // пустые строки перед описанием — это start_options и keyboard_shortcut,
    // а не описание (иначе текст описания попал бы в hotkey).
    const main = section(template, 'Section "$(SecApp)" SecApp');
    expect(main).toContain('CreateDirectory "$SMPROGRAMS\\${APP_NAME}"');
    expect(main).toContain(
      'CreateShortcut "$SMPROGRAMS\\${APP_NAME}\\${APP_NAME}.lnk" "$INSTDIR\\start.cmd" "" "$INSTDIR\\uninstall.exe" 0 "" "" "$(StrDescMainShortcut)"',
    );
    expect(main).toContain(
      'CreateShortcut "$SMPROGRAMS\\${APP_NAME}\\$(StrLanShortcut).lnk" "$INSTDIR\\lan-access.cmd" "" "$INSTDIR\\uninstall.exe" 0 "" "" "$(StrDescLanShortcut)"',
    );
    // Ярлык рабочего стола — обычная секция (выбран по умолчанию).
    expect(template).not.toMatch(/Section \/o "\$\(SecDesktop\)"/);
    expect(template).toContain('Section "$(SecDesktop)" SecDesktop');
    // Автозапуск и LAN — /o (сняты по умолчанию).
    expect(template).toContain('Section /o "$(SecAutoStart)" SecAutoStart');
    expect(template).toContain('Section /o "$(SecLan)" SecLan');
    // Снятая галочка убирает старый ярлык, поставленный прошлой установкой.
    expect(main).toContain('SectionGetFlags ${SEC_DESKTOP} $R0');
    expect(main).toContain('SectionGetFlags ${SEC_AUTOSTART} $R0');
    expect(main).toContain('Delete "$DESKTOP\\${APP_NAME}.lnk"');
    expect(main).toContain('Delete "$SMSTARTUP\\${APP_NAME}.lnk"');
  });

  it('автозапуск — start.cmd --headless, свёрнуто; обычный ярлык — start.cmd', () => {
    const desktop = section(template, 'Section "$(SecDesktop)" SecDesktop');
    expect(desktop).toContain(
      'CreateShortcut "$DESKTOP\\${APP_NAME}.lnk" "$INSTDIR\\start.cmd"',
    );
    const auto = section(template, 'Section /o "$(SecAutoStart)" SecAutoStart');
    expect(auto).toContain(
      'CreateShortcut "$SMSTARTUP\\${APP_NAME}.lnk" "$INSTDIR\\start.cmd" "--headless"',
    );
    expect(auto).toContain('SW_SHOWMINIMIZED');
  });

  it('LAN-помощник ставится в app и запускается из установщика через runas', () => {
    const main = section(template, 'Section "$(SecApp)" SecApp');
    expect(main).toContain('File "${LAN_HELPER}"');
    const lanSection = section(template, 'Section /o "$(SecLan)" SecLan');
    expect(lanSection).toContain(
      'ExecShell "runas" "$INSTDIR\\lan-access.cmd"',
    );
    // Отмена UAC не валит установку: ошибка показывается, но не Abort.
    expect(lanSection).toContain('MessageBox');
    expect(lanSection).not.toContain('Abort');
    expect(lanSection).not.toContain('Quit');
  });

  it('lan-access.cmd добавляет правило private для runtime\\node.exe и сам поднимает UAC', () => {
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
    // Без прав helper перезапускает себя; команда netsh — только в :apply.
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
    expect(template).toContain('WriteUninstaller "$INSTDIR\\uninstall.exe"');
  });

  it('удаляет app, ярлыки и реестр, data/ не трогает и не спрашивает про данные', () => {
    const uninstall = section(template, 'Section "Uninstall"');
    expect(uninstall).toContain('SetShellVarContext current');
    expect(uninstall).toContain('SetOutPath "$TEMP"');
    expect(uninstall).toContain('DeleteRegKey HKCU "${UNINST_KEY}"');
    expect(uninstall).toContain('DeleteRegKey HKCU "${APP_KEY}"');
    expect(uninstall).toContain('Delete "$DESKTOP\\${APP_NAME}.lnk"');
    expect(uninstall).toContain('Delete "$SMSTARTUP\\${APP_NAME}.lnk"');
    expect(uninstall).toContain(
      'Delete "$SMPROGRAMS\\${APP_NAME}\\${APP_NAME}.lnk"',
    );
    expect(uninstall).toContain('RMDir "$SMPROGRAMS\\${APP_NAME}"');
    // Дефолтная папка: удаляем всё, кроме data/; кастомная — по манифесту.
    expect(uninstall).toContain('dcs_un_default:');
    expect(uninstall).toContain('StrCmp $1 "data" dcs_un_next');
    expect(uninstall).toContain('dcs_un_custom:');
    expect(uninstall).toContain('!insertmacro DCS_REMOVE_MANIFESTED');
    expect(uninstall).toContain('{{CUSTOM_UNINSTALL_FALLBACK}}');
    // Интерактивное удаление не спрашивает, удалять ли данные: только
    // подтверждение и текст, что data/ остаётся.
    expect(template).not.toContain('MB_YESNO');
    expect(template).not.toContain('MB_YESNOCANCEL');
    expect(template).toContain('StrUnconfirmTop');
    expect(template).toContain('${DATA_TARGET}');
    // Деинсталлятор не запускает helper через runas (без UAC): правило
    // удаляется best-effort через netsh и ошибка игнорируется.
    expect(uninstall).not.toContain('ExecShell "runas"');
    expect(uninstall).toContain(
      'nsExec::ExecToLog \'netsh advfirewall firewall delete rule name="${RULE_NAME}"\'',
    );
    expect(uninstall).toContain('StrCmp $0 "0" dcs_fw_done');
  });

  it('интерфейс двуязычный (EN/RU), ярлык LAN локализован, финиш запускает start.cmd', () => {
    expect(template).toContain('!insertmacro MUI_LANGUAGE "English"');
    expect(template).toContain('!insertmacro MUI_LANGUAGE "Russian"');
    expect(template).toContain('LangString StrLanShortcut 1033');
    expect(template).toContain('LangString StrLanShortcut 1049');
    expect(template).toContain('Unicode true');
    expect(template).toContain(
      '!define MUI_FINISHPAGE_RUN "$INSTDIR\\start.cmd"',
    );
    expect(template).toContain('!define MUI_FINISHPAGE_RUN_FUNCTION RunApp');
    expect(template).toContain('ExecShell "open" "$INSTDIR\\start.cmd"');
  });
});
