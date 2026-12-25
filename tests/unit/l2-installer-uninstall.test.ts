import { describe, expect, it } from 'vitest';

import {
  between,
  installerLines,
  installerSection,
  INSTALLER_TEMPLATE as template,
} from '@tests/support/l2-installer';

/**
 * ─── LANDMARK: L2 INSTALLER UNINSTALL TESTS ────────────────────────────────
 * Этап 10 WINTRAY: удаление. Деинсталлятор сначала останавливает трей через
 * `--shutdown --report-running` (2/1 → сообщение и Abort до удаления файлов).
 * В интерактивном режиме установленный helper запускает
 * `--uninstall-data --app-dir "$INSTDIR"` до удаления app: 0 — продолжать,
 * 2 — пользователь отменил (Abort, ничего не удалено), 1 — ошибка (Abort).
 * `/S` helper не вызывает: data/ и backups/ сохраняются, UI нет. Правило LAN
 * в интерактивном режиме снимает helper из `$PLUGINSDIR` (`--remove-lan`)
 * best-effort (отмена UAC/ошибка — сообщение, удаление продолжается); `/S`
 * UAC не показывает. После успешного удаления app/ярлыков/реестра удаляются
 * `desktop.json`, `data-move.json`; `data/`, `backups/`, журналы остаются.
 */

const uninstall = installerSection(template, 'Section "Uninstall"');
const main = installerSection(template, 'Section "$(SecApp)" SecApp');

const laneAt = uninstall.indexOf('--remove-lan');
const shutdownAt = uninstall.indexOf(
  `ExecWait '"$INSTDIR\\\${TRAY_EXE}" --shutdown --report-running --app-dir "$INSTDIR" --lang $DCS_LANG' $R0`,
);
const uninstallDataAt = uninstall.indexOf(
  `ExecWait '"$INSTDIR\\\${TRAY_EXE}" --uninstall-data --app-dir "$INSTDIR" --lang $DCS_LANG' $R0`,
);
const removeLanAt = uninstall.indexOf(
  `ExecWait '"$PLUGINSDIR\\\${TRAY_EXE}" --remove-lan --app-dir "$INSTDIR" --lang $DCS_LANG' $R0`,
);

describe('L2 installer: деинсталлятор останавливает приложение до удаления', () => {
  it('helper из $PLUGINSDIR извлекается заранее; shutdown идёт с --report-running', () => {
    // Деинсталлятор помнит язык установщика (MUI_UNGETLANGUAGE) и передаёт
    // --lang en|ru helper'ам; без сохранённого языка — диалог/система.
    const unInit = between(
      template,
      'Function un.onInit',
      'FunctionEnd',
      template.indexOf('; ─── Uninstaller'),
    );
    expect(unInit).toContain('!insertmacro MUI_UNGETLANGUAGE');
    expect(unInit).toContain('SetShellVarContext current');
    expect(template.indexOf('Function un.onInit')).toBeLessThan(
      template.indexOf('Section "Uninstall"'),
    );
    expect(uninstall).toContain('--lang $DCS_LANG');
    const extractAt = uninstall.indexOf(
      'File /oname=$PLUGINSDIR\\${TRAY_EXE} "${TRAY_HELPER}"',
    );
    expect(extractAt).toBeGreaterThan(0);
    expect(extractAt).toBeLessThan(shutdownAt);
    expect(shutdownAt).toBeGreaterThan(0);
    // Сначала стоп, затем решение по данным, затем удаление файлов.
    expect(shutdownAt).toBeLessThan(uninstallDataAt);
    expect(shutdownAt).toBeLessThan(
      uninstall.indexOf('FindFirst $0 $1 "$INSTDIR\\*"'),
    );
    expect(shutdownAt).toBeLessThan(
      uninstall.indexOf('Delete "$INSTDIR\\${MANIFEST_NAME}"'),
    );
    // Код 0 — не запущено, 4 — трей остановлен: оба продолжают удаление.
    expect(uninstall).toContain('${ElseIf} $R0 == 0');
    expect(uninstall).toContain('${ElseIf} $R0 == 4');
    // 2 — старая консольная версия, иначе (1/таймаут) — ошибка: оба Abort.
    expect(uninstall).toContain('${If} $R0 == 2');
    expect(uninstall).toContain('$(StrUninstOldConsole)');
    expect(uninstall).toContain('$(StrUninstShutdownFailed)');
    const shutdownBlock = between(
      uninstall,
      `ExecWait '"$INSTDIR`,
      'dcs_un_stopped:',
    );
    expect(shutdownBlock).toContain('Abort');
    expect(shutdownBlock).not.toContain('FindFirst');
    expect(shutdownBlock).not.toContain('Delete "$INSTDIR');
    expect(uninstall).not.toMatch(/taskkill|TerminateProcess|Stop-Process/i);
    expect(uninstall).not.toContain('runas');
  });

  it('интерактивный --uninstall-data вызывается до удаления app; 0/2/1 обрабатываются', () => {
    expect(uninstallDataAt).toBeGreaterThan(0);
    expect(uninstallDataAt).toBeLessThan(
      uninstall.indexOf('FindFirst $0 $1 "$INSTDIR\\*"'),
    );
    expect(uninstallDataAt).toBeLessThan(
      uninstall.indexOf('!insertmacro DCS_REMOVE_MANIFESTED'),
    );
    expect(uninstallDataAt).toBeLessThan(
      uninstall.indexOf('Delete "$INSTDIR\\${MANIFEST_NAME}"'),
    );
    // Helper вызывается только у установленной версии с модулем удаления.
    const dataBlock = between(
      uninstall,
      'IfSilent dcs_un_skip_data',
      'dcs_un_skip_data:',
    );
    for (const guard of [
      'IfFileExists "$INSTDIR\\${TRAY_EXE}" 0 dcs_un_skip_data',
      'IfFileExists "$INSTDIR\\desktop-uninstall.mjs" 0 dcs_un_skip_data',
      'IfFileExists "$INSTDIR\\runtime\\node.exe" 0 dcs_un_skip_data',
    ]) {
      expect(dataBlock, guard).toContain(guard);
    }
    // 0 — решения применены, продолжаем; 2 — отмена пользователем:
    // сообщение и Abort (ничего не удалено); иначе (1) — ошибка и Abort.
    expect(dataBlock).toContain('${If} $R0 == 0');
    expect(dataBlock).toContain('${ElseIf} $R0 == 2');
    expect(dataBlock).toContain('$(StrUninstDataCancelled)');
    expect(dataBlock).toContain('$(StrUninstDataFailed)');
    expect(dataBlock).toContain('Abort');
    expect(dataBlock.indexOf('$(StrUninstDataCancelled)')).toBeLessThan(
      dataBlock.indexOf('$(StrUninstDataFailed)'),
    );
    // /S никогда не доходит до helper: IfSilent стоит первым в блоке.
    expect(dataBlock.indexOf('IfSilent dcs_un_skip_data')).toBe(0);
    // До решения по данным файлы app ещё не удаляются.
    expect(
      uninstall.indexOf('Delete "$INSTDIR\\${MANIFEST_NAME}"'),
    ).toBeGreaterThan(uninstallDataAt);
  });

  it('/S: helper не вызывается, данные/бэкапы остаются, UAC не показывается', () => {
    // Оба helper-вызова (данные и LAN) пропускаются в тихом режиме.
    expect(uninstall).toContain('IfSilent dcs_un_skip_data');
    expect(uninstall).toContain('IfSilent dcs_un_fw_legacy');
    expect(uninstall.indexOf('IfSilent dcs_un_skip_data')).toBeLessThan(
      uninstallDataAt,
    );
    expect(uninstall.indexOf('IfSilent dcs_un_fw_legacy')).toBeLessThan(
      removeLanAt,
    );
    // В /S остаётся только старый unelevated netsh best-effort.
    const fwBlock = uninstall.slice(
      uninstall.indexOf('IfSilent dcs_un_fw_legacy'),
    );
    expect(fwBlock).toContain(
      'nsExec::ExecToLog \'netsh advfirewall firewall delete rule name="${RULE_NAME}"\'',
    );
    expect(fwBlock).toContain('StrCmp $0 "0" dcs_un_fw_done');
    expect(fwBlock).not.toContain('runas');
    // NSIS не удаляет data/ и backups/ (это решает helper по выбору).
    expect(uninstall).not.toMatch(/RMDir \/r "\$INSTDIR\\data"/);
    expect(uninstall).not.toMatch(/Delete "\$INSTDIR\\data/);
    expect(uninstall).not.toMatch(
      /RMDir \/r "\$LOCALAPPDATA\\DigitalCharsheets\\backups"/,
    );
    expect(uninstall).not.toMatch(
      /Delete "\$LOCALAPPDATA\\DigitalCharsheets\\backups/,
    );
    expect(uninstall).toContain('StrCmp $1 "data" dcs_un_next');
  });
});

describe('L2 installer: LAN-правило и файлы настроек при удалении', () => {
  it('интерактивно --remove-lan из $PLUGINSDIR; UAC cancel/ошибка — сообщение, не Abort', () => {
    expect(removeLanAt).toBeGreaterThan(0);
    expect(laneAt).toBeGreaterThan(0);
    // Правило снимается после удаления файлов app и записей реестра.
    expect(removeLanAt).toBeGreaterThan(
      uninstall.indexOf('!insertmacro DCS_FIND_LEFT $INSTDIR $R5'),
    );
    expect(removeLanAt).toBeGreaterThan(
      uninstall.indexOf('DeleteRegKey HKCU "${APP_KEY}"'),
    );
    // Ветка helper'а: 0 — ок; 2 — UAC отменён; иначе — ошибка; без Abort.
    const helperBlock = between(
      uninstall,
      'IfSilent dcs_un_fw_legacy',
      'dcs_un_fw_legacy:',
    );
    expect(helperBlock).toContain('${If} $R0 == 0');
    expect(helperBlock).toContain('${ElseIf} $R0 == 2');
    expect(helperBlock).toContain('$(StrUninstLanCancelled)');
    expect(helperBlock).toContain('$(StrUninstLanFailed)');
    expect(helperBlock).not.toContain('Abort');
    expect(helperBlock).not.toContain('Quit');
  });

  it('удаляет desktop.json и data-move.json после app; data/, backups/ и логи не трогает', () => {
    const desktopAt = uninstall.indexOf(
      'Delete "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json"',
    );
    const moveAt = uninstall.indexOf(
      'Delete "$LOCALAPPDATA\\DigitalCharsheets\\data-move.json"',
    );
    const rmdirAt = uninstall.indexOf(
      'RMDir "$LOCALAPPDATA\\DigitalCharsheets"',
    );
    expect(desktopAt).toBeGreaterThan(
      uninstall.indexOf('!insertmacro DCS_FIND_LEFT $INSTDIR $R5'),
    );
    expect(moveAt).toBeGreaterThan(desktopAt);
    expect(rmdirAt).toBeGreaterThan(moveAt);
    // data-move.json удаляется после helper'а (он читает desktop.json/журнал).
    expect(moveAt).toBeGreaterThan(uninstallDataAt);
    // Журналы (tray.log/desktop-agent.log) не входят в перечень удаления.
    expect(uninstall).not.toContain('tray.log');
    expect(uninstall).not.toContain('desktop-agent.log');
    // RMDir без /r: каталог исчезает только если пуст (data/backups/логи целы).
    expect(uninstall).not.toContain(
      'RMDir /r "$LOCALAPPDATA\\DigitalCharsheets"',
    );
  });

  it('desktop-uninstall.mjs обязателен и проверяется при установке/удалении', () => {
    expect(uninstall).toContain('desktop-uninstall.mjs');
    // Макрос проверки и поиска остатков включают модуль удаления.
    const required = between(
      template,
      '!macro DCS_CHECK_REQUIRED',
      '!macroend',
      template.indexOf('!macro DCS_REQUIRE_FILE'),
    );
    expect(required).toContain('"desktop-uninstall.mjs"');
    const findLeft = between(template, '!macro DCS_FIND_LEFT', '!macroend');
    expect(findLeft).toContain('"desktop-uninstall.mjs"');
    expect(findLeft).toContain('"${TRAY_EXE}"');
    // Установленная папка проверяется тем же макросом, что и staging.
    expect(main).toContain('!insertmacro DCS_CHECK_REQUIRED $INSTDIR $R5');
    expect(template).toContain('!define TRAY_HELPER "{{TRAY_HELPER}}"');
  });
});

describe('L2 installer: строки удаления EN/RU', () => {
  it('новые сообщения и тексты подтверждения/финиша двуязычны', () => {
    for (const name of [
      'StrUninstDataCancelled',
      'StrUninstDataFailed',
      'StrUninstLanCancelled',
      'StrUninstLanFailed',
    ]) {
      expect(template, name).toContain(`LangString ${name} 1033`);
      expect(template, name).toContain(`LangString ${name} 1049`);
    }
    // Подтверждение и финиш объясняют выбор по данным/бэкапам и дефолт «keep».
    for (const name of ['StrUnconfirmTop', 'StrUnfinishText']) {
      expect(template).toContain(`LangString ${name} 1033`);
      expect(template).toContain(`LangString ${name} 1049`);
    }
    expect(template).toMatch(
      /StrUnconfirmTop 1033 "[^"]*asked whether to delete your data and backups[^"]*by default both are kept/,
    );
    expect(template).toMatch(
      /StrUnconfirmTop 1049 "[^"]*удалять ли данные и бэкапы[^"]*по умолчанию[^"]*сохраняется/,
    );
    expect(template).toMatch(
      /StrUnfinishText 1033 "[^"]*kept or removed according to your choice/,
    );
    expect(template).toMatch(
      /StrUnfinishText 1049 "[^"]*сохранены или удалены согласно вашему выбору/,
    );
    // Все MessageBox в /S не блокируют: /SD IDOK; MB_YESNO в NSIS нет.
    for (const line of installerLines(template, 'MessageBox')) {
      expect(line.trimEnd(), line).toMatch(/\/SD IDOK$/);
    }
    expect(template).not.toContain('MB_YESNO');
    expect(template).not.toContain('MB_YESNOCANCEL');
  });
});
