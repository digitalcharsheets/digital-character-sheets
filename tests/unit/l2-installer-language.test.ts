import { describe, expect, it } from 'vitest';

import {
  between,
  installerFunction,
  installerLines,
  installerSection,
  INSTALLER_TEMPLATE as template,
} from '@tests/support/l2-installer';

/**
 * ─── LANDMARK: L2 INSTALLER LANGUAGE TESTS ─────────────────────────────────
 * 0.60.0-rc.2: выбор языка установщика/деинсталлятора, seeding языка трея и
 * передача `--lang en|ru` helper'ам (`dcs-tray.exe`).
 *
 * - Стандартный диалог MUI (`MUI_LANGDLL_*`): показывается на каждом
 *   интерактивном запуске (`MUI_LANGDLL_ALWAYSSHOW`), сохранённый язык —
 *   значение по умолчанию; выбор пишется в
 *   `HKCU\Software\DigitalCharsheets\InstallerLanguage` (`SAVELANGUAGE` в
 *   `.onInit`); Cancel обрабатывает сам MUI (Abort до изменений).
 * - `/S` диалог не показывает: MUI берёт сохранённый/системный `$LANGUAGE`.
 * - Деинсталлятор: `MUI_UNGETLANGUAGE` в `un.onInit` — сохранённый язык без
 *   диалога, без сохранённого — диалог/система; `/S` без диалога.
 * - `$DCS_LANG`: `$LANGUAGE == 1049` → `ru`, иначе `en`; передаётся во все
 *   вызовы helper'а (`--shutdown`, `--allow-lan`, `--uninstall-data`,
 *   `--remove-lan`).
 * - Seeding: только чистая установка (нет manifest/`dcs-tray.exe`/`launcher.mjs`
 *   в `$INSTDIR`) и нет `desktop.json` → атомарно (tmp+rename) минимальный
 *   `{"version":1,"language":"en"|"ru"}`; ошибка не фатальна; обновление и
 *   существующий `desktop.json` не трогаются.
 */

const main = installerSection(template, 'Section "$(SecApp)" SecApp');
const init = installerFunction(template, '.onInit');
const unInit = installerFunction(template, 'un.onInit');
const lan = installerSection(template, 'Section /o "$(SecLan)" SecLan');
const uninstall = installerSection(template, 'Section "Uninstall"');
const seedBlock = between(
  main,
  '; Seed the tray UI language',
  'dcs_seed_done:',
);
const detectBlock = between(
  main,
  '; Detect an existing installation',
  '; Extract the new helper',
);

/** Все вызовы helper'а в тексте (ExecWait с dcs-tray.exe). */
function trayExecWaits(text: string): string[] {
  return installerLines(text, 'ExecWait').filter((line) =>
    line.includes('${TRAY_EXE}'),
  );
}

/** ExecWait-строка с указанным флагом. */
function waitWith(text: string, flag: string): string {
  return trayExecWaits(text).find((line) => line.includes(flag)) ?? '';
}

describe('L2 installer: диалог языка NSIS и запоминание', () => {
  it('MUI_LANGDLL: HKCU, InstallerLanguage, ALWAYSSHOW, RESERVEFILE', () => {
    for (const token of [
      '!define MUI_LANGDLL_REGISTRY_ROOT "HKCU"',
      '!define MUI_LANGDLL_REGISTRY_KEY "${APP_KEY}"',
      '!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"',
      '!define MUI_LANGDLL_ALWAYSSHOW',
      '!insertmacro MUI_RESERVEFILE_LANGDLL',
      '!insertmacro MUI_LANGUAGE "English"',
      '!insertmacro MUI_LANGUAGE "Russian"',
      '!define LANG_EN 1033',
      '!define LANG_RU 1049',
    ]) {
      expect(template, token).toContain(token);
    }
    // Регистрация языка — в HKCU-ключе приложения, а не в общем ключе NSIS.
    expect(template).toContain('!define APP_KEY "Software\\${APP_ID}"');
    expect(template).toContain('!define APP_ID "DigitalCharsheets"');
    // Заголовок/подсказка диалога двуязычны: язык ещё не выбран.
    expect(template).toMatch(
      /!define MUI_LANGDLL_WINDOWTITLE "[^"]*Language \/ Язык"/,
    );
    expect(template).toMatch(
      /!define MUI_LANGDLL_INFO "[^"]*Please select the installer language\. \/ Выберите язык установщика\./,
    );
    // LangDLL резервируется после MUI_LANGUAGE (нужны оба языка) и до секций.
    const reserveAt = template.indexOf('!insertmacro MUI_RESERVEFILE_LANGDLL');
    expect(reserveAt).toBeGreaterThan(
      template.indexOf('MUI_LANGUAGE "Russian"'),
    );
    expect(reserveAt).toBeLessThan(
      template.indexOf('Section "$(SecApp)" SecApp'),
    );
  });

  it('.onInit: DISPLAY + SAVELANGUAGE до любых изменений; /S без диалога', () => {
    // Диалог — первая команда .onInit (до SetShellVarContext, реестра, файлов).
    const firstCmds = installerLines(init, '!insertmacro MUI_LANGDLL_').map(
      (l) => l.trim(),
    );
    expect(firstCmds).toEqual([
      '!insertmacro MUI_LANGDLL_DISPLAY',
      '!insertmacro MUI_LANGDLL_SAVELANGUAGE',
    ]);
    const displayAt = init.indexOf('!insertmacro MUI_LANGDLL_DISPLAY');
    const saveAt = init.indexOf('!insertmacro MUI_LANGDLL_SAVELANGUAGE');
    expect(displayAt).toBeGreaterThanOrEqual(0);
    expect(saveAt).toBeGreaterThan(displayAt);
    for (const later of [
      'SetShellVarContext current',
      'SectionSetFlags',
      'ReadRegStr',
      'IfFileExists',
    ]) {
      expect(init.indexOf(later), later).toBeGreaterThan(saveAt);
    }
    // Cancel обрабатывает MUI_LANGDLL_DISPLAY (Abort до SAVELANGUAGE):
    // своего MessageBox/Abort/Quit для языка в .onInit нет.
    expect(init).not.toContain('MessageBox');
    expect(init).not.toContain('Abort');
    expect(init).not.toContain('Quit');
    // /S: диалог пропускается самим MUI (NSIS_CONFIG_SILENT_SUPPORT), поэтому
    // в .onInit нет IfSilent вокруг DISPLAY.
    expect(init).not.toMatch(/IfSilent[^\n]*MUI_LANGDLL/);
    // SAVELANGUAGE вызывается один раз в .onInit (MUI instfiles page пишет то
    // же значение при завершении страницы — это в MUI, не в шаблоне).
    expect(
      template.split('!insertmacro MUI_LANGDLL_SAVELANGUAGE').length - 1,
    ).toBe(1);
  });

  it('un.onInit: MUI_UNGETLANGUAGE, без диалога/побочных действий', () => {
    expect(unInit).toContain('!insertmacro MUI_UNGETLANGUAGE');
    expect(unInit).toContain('SetShellVarContext current');
    // MUI_UNGETLANGUAGE сам решает: сохранённый язык — без диалога; без
    // сохранённого — MUI_LANGDLL_DISPLAY (интерактивно) или система (/S).
    expect(unInit).not.toContain('!insertmacro MUI_LANGDLL_DISPLAY');
    expect(unInit).not.toContain('!insertmacro MUI_LANGDLL_SAVELANGUAGE');
    expect(unInit).not.toContain('MessageBox');
    expect(unInit).not.toContain('Abort');
    expect(unInit).not.toContain('Quit');
    expect(unInit).not.toContain('ExecWait');
    expect(unInit).not.toContain('Delete');
    expect(unInit).not.toContain('Rename');
    expect(unInit).not.toContain('WriteReg');
    // Инициализация языка — до секции удаления.
    expect(template.indexOf('Function un.onInit')).toBeLessThan(
      template.indexOf('Section "Uninstall"'),
    );
    // Комментарий фиксирует поведение /S и отмены диалога.
    const before = template.slice(0, template.indexOf('Function un.onInit'));
    expect(before.slice(-700)).toContain(
      'Cancel exits before the confirm page',
    );
    expect(before.slice(-700)).toContain('Windows UI language is used in /S');
  });
});

describe('L2 installer: --lang en|ru для helper-вызовов', () => {
  it('$DCS_LANG: 1049 → ru, иначе en; объявлен и задан в обоих onInit', () => {
    expect(template).toContain('Var DCS_LANG');
    for (const fn of [init, unInit]) {
      expect(fn).toContain('StrCpy $DCS_LANG "en"');
      expect(fn).toContain('${If} $LANGUAGE == ${LANG_RU}');
      expect(fn).toContain('StrCpy $DCS_LANG "ru"');
      expect(fn).toContain('${EndIf}');
      // Установщик выбирает только en/ru; auto в CLI не передаётся.
      expect(fn).not.toContain('--lang auto');
      expect(fn).not.toContain('StrCpy $DCS_LANG "auto"');
    }
    // В .onInit язык вычисляется после выбора языка и до SetShellVarContext.
    expect(init.indexOf('StrCpy $DCS_LANG "en"')).toBeGreaterThan(
      init.indexOf('!insertmacro MUI_LANGDLL_SAVELANGUAGE'),
    );
    expect(init.indexOf('StrCpy $DCS_LANG "en"')).toBeLessThan(
      init.indexOf('SetShellVarContext current'),
    );
  });

  it("все вызовы helper'а получают --lang $DCS_LANG (5 вызовов)", () => {
    const waits = trayExecWaits(template);
    expect(waits.length).toBe(5);
    for (const line of waits) {
      expect(line, line).toContain('--lang $DCS_LANG');
      expect(line, line).not.toMatch(/--lang\s+(?:auto|en|ru)\b/);
      expect(line, line).toContain('--app-dir "$INSTDIR"');
    }
    for (const expected of [
      `--shutdown --report-running --app-dir "$INSTDIR" --lang $DCS_LANG`,
      `--allow-lan --app-dir "$INSTDIR" --lang $DCS_LANG`,
      `--uninstall-data --app-dir "$INSTDIR" --lang $DCS_LANG`,
      `--remove-lan --app-dir "$INSTDIR" --lang $DCS_LANG`,
    ]) {
      expect(template, expected).toContain(expected);
    }
    // Installer shutdown идёт из $PLUGINSDIR, allow-lan/uninstall-data — из
    // установленного helper'а; remove-lan после удаления app — из $PLUGINSDIR.
    expect(waitWith(main, '--shutdown')).toContain('$PLUGINSDIR');
    expect(waitWith(lan, '--allow-lan')).toContain('$INSTDIR');
    expect(waitWith(uninstall, '--uninstall-data')).toContain('$INSTDIR');
    expect(waitWith(uninstall, '--remove-lan')).toContain('$PLUGINSDIR');
    // GUI/фоновый запуск трея (--background/RunApp) не получает --lang:
    // для GUI/--background C++ считает --lang конфликтом (usage error 64).
    for (const line of installerLines(template, '--background')) {
      if (line.includes('Exec ')) expect(line, line).not.toContain('--lang');
    }
    expect(installerFunction(template, 'RunApp')).not.toContain('--lang');
  });

  it('shutdown в инсталляторе и деинсталляторе — с --lang; /S-ветки не меняются', () => {
    expect(waitWith(uninstall, '--shutdown --report-running')).toContain(
      '--lang $DCS_LANG',
    );
    expect(waitWith(main, '--shutdown --report-running')).toContain(
      '--lang $DCS_LANG',
    );
    // /S-удаление helper не зовёт (кроме shutdown, который получает --lang).
    const dataWait = waitWith(uninstall, '--uninstall-data').trim();
    const lanWait = waitWith(uninstall, '--remove-lan').trim();
    expect(dataWait).not.toBe('');
    expect(lanWait).not.toBe('');
    expect(uninstall).toContain('IfSilent dcs_un_skip_data');
    expect(uninstall.indexOf('IfSilent dcs_un_skip_data')).toBeLessThan(
      uninstall.indexOf(dataWait),
    );
    expect(uninstall).toContain('IfSilent dcs_un_fw_legacy');
    expect(uninstall.indexOf('IfSilent dcs_un_fw_legacy')).toBeLessThan(
      uninstall.indexOf(lanWait),
    );
  });
});

describe('L2 installer: seeding языка трея на чистой установке', () => {
  it('DCS_IS_UPDATE определяется до касания файлов и только по маркерам в $INSTDIR', () => {
    expect(template).toContain('Var DCS_IS_UPDATE');
    expect(detectBlock).toContain('StrCpy $DCS_IS_UPDATE 0');
    for (const marker of [
      '${If} ${FileExists} "$INSTDIR\\${MANIFEST_NAME}"',
      '${OrIf} ${FileExists} "$INSTDIR\\${TRAY_EXE}"',
      '${OrIf} ${FileExists} "$INSTDIR\\launcher.mjs"',
      'StrCpy $DCS_IS_UPDATE 1',
    ]) {
      expect(detectBlock, marker).toContain(marker);
    }
    // Реестр (InstallDir) намеренно не участвует: пустая папка = чистая установка.
    expect(detectBlock).not.toContain('ReadRegStr');
    expect(detectBlock).not.toContain('InstallerLanguage');
    // Определение — до первого File/ExecWait/Rename/Delete в главной секции.
    const detectAt = main.indexOf('; Detect an existing installation');
    expect(detectAt).toBeGreaterThan(0);
    for (const marker of [
      'InitPluginsDir',
      'File /oname=$PLUGINSDIR',
      'ExecWait',
      'Rename',
      'Delete ',
      'WriteRegStr',
    ]) {
      const at = main.indexOf(marker);
      expect(at, marker).toBeGreaterThan(detectAt);
    }
  });

  it('seeding: только clean install и только без desktop.json; атомарный tmp+rename', () => {
    expect(seedBlock).toContain('StrCmp $DCS_IS_UPDATE 1 dcs_seed_done');
    expect(seedBlock).toContain(
      'IfFileExists "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json" dcs_seed_done',
    );
    expect(seedBlock).toContain(
      'CreateDirectory "$LOCALAPPDATA\\DigitalCharsheets"',
    );
    expect(seedBlock).toContain(
      'Delete "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json.dcs-setup.tmp"',
    );
    expect(seedBlock).toContain(
      'FileOpen $R9 "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json.dcs-setup.tmp" w',
    );
    expect(seedBlock).toContain(
      `FileWrite $R9 '{"version":1,"language":"$DCS_LANG"}'`,
    );
    expect(seedBlock).toContain('FileClose $R9');
    expect(seedBlock).toContain(
      'Rename "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json.dcs-setup.tmp" "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json"',
    );
    // tmp удаляется только при ошибке rename; успешный rename — после Close.
    expect(seedBlock.indexOf('FileClose $R9')).toBeLessThan(
      seedBlock.indexOf('Rename "$LOCALAPPDATA'),
    );
    const errorBranch = seedBlock.slice(seedBlock.indexOf('${If} ${Errors}'));
    expect(errorBranch).toContain(
      'Delete "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json.dcs-setup.tmp"',
    );
    expect(errorBranch).toContain(
      'DetailPrint "Could not seed the tray language',
    );
    // Минимальный JSON: только version и language (без port/firstRunSeen).
    expect(seedBlock).not.toMatch(/FileWrite[^\n]*port/);
    expect(seedBlock).not.toMatch(/FileWrite[^\n]*firstRunSeen/);
    expect(seedBlock).not.toMatch(/FileWrite[^\n]*dataDir/);
    // Никаких прямых записей/удалений desktop.json и других файлов настроек:
    // Delete — только tmp; Rename — только tmp → desktop.json.
    expect(seedBlock).not.toContain(
      'Delete "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json"',
    );
    expect(seedBlock).not.toContain('WriteRegStr');
    for (const line of installerLines(seedBlock, 'Rename')) {
      expect(line, line).toContain(
        'desktop.json.dcs-setup.tmp" "$LOCALAPPDATA\\DigitalCharsheets\\desktop.json"',
      );
    }
    expect(seedBlock).not.toContain('data-move.json');
  });

  it('ошибка seeding не фатальна; seeding только после успешной установки', () => {
    // В блоке seeding нет Abort/Quit/MessageBox — только DetailPrint.
    expect(seedBlock).not.toContain('Abort');
    expect(seedBlock).not.toContain('Quit');
    expect(seedBlock).not.toContain('MessageBox');
    expect(seedBlock).not.toContain('Goto');
    expect(seedBlock).toContain(
      'DetailPrint "Could not seed the tray language',
    );
    // Ошибка FileOpen и ошибка rename обрабатываются одинаково не фатально.
    expect(
      seedBlock.split('DetailPrint "Could not seed the tray language').length -
        1,
    ).toBe(2);
    // Seeding — после установки и проверки обязательных файлов и записей
    // реестра, до SectionEnd; в путях ошибок (Abort) его нет.
    expect(main.indexOf('; Seed the tray UI language')).toBeGreaterThan(
      main.indexOf('!insertmacro DCS_CHECK_REQUIRED $INSTDIR $R5'),
    );
    expect(main.indexOf('; Seed the tray UI language')).toBeGreaterThan(
      main.indexOf('WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize"'),
    );
    expect(main.indexOf('; Seed the tray UI language')).toBeLessThan(
      main.indexOf('CreateShortcut "$SMPROGRAMS'),
    );
    for (const fn of [init, unInit, installerFunction(template, 'RunApp')]) {
      expect(fn).not.toContain('desktop.json');
      expect(fn).not.toContain('DCS_IS_UPDATE');
    }
    // Seeding есть только в главной секции установщика, не в деинсталляторе.
    expect(seedBlock).toContain('$DCS_LANG');
    expect(uninstall).not.toContain('dcs-setup.tmp');
    expect(uninstall).not.toContain('DCS_IS_UPDATE');
    expect(uninstall).not.toContain('dcs_seed_done');
    expect(template.split('; Seed the tray UI language').length - 1).toBe(1);
    // Язык для seeding берётся из $DCS_LANG (en/ru), а не из $LANGUAGE напрямую.
    expect(seedBlock).not.toContain('$LANGUAGE');
  });
});
