import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: WINTRAY LANGUAGE CONTRACT ───────────────────────────────────
 * Контракт rc.2: desktop.json.language ("auto"|"en"|"ru"), селектор языка в
 * окне параметров и немедленный setLanguage без перезапуска сервера,
 * CLI --lang (help/version/shutdown/LAN/uninstall/elevated), откат при ошибке,
 * fake-agent и Windows-сценарий win11-language.ps1.
 */

const ROOT = process.cwd();
const WINTRAY = path.join(ROOT, 'scripts/wintray');
const read = (name: string) => readFileSync(path.join(WINTRAY, name), 'utf8');

describe('wintray: rc.2 — выбор языка (desktop.json, setLanguage, --lang)', () => {
  it('language.{h,cpp}: desktop.json.language и разрешение --lang > desktop > Windows', () => {
    const header = read('language.h');
    const cpp = read('language.cpp');
    const builder = read('build-wintray.mjs');
    expect(builder).toContain('language.cpp');
    for (const needle of [
      'ParseChoice',
      'ChoiceValue',
      'ChoiceArg',
      'DesktopSettingsPath',
      'ReadDesktopChoice',
      'EffectiveChoice',
      'ResolveLanguage',
    ]) {
      expect(header, `language.h: нет ${needle}`).toContain(needle);
    }
    for (const needle of [
      'desktop.json',
      'language',
      'ParseJson',
      'ReadFileUtf8',
      'UTF-8 BOM',
      'Choice::Auto',
      'Choice::En',
      'Choice::Ru',
      'GetUserDefaultUILanguage',
      'LocalAppDataDir',
    ]) {
      expect(cpp, `language.cpp: нет ${needle}`).toContain(needle);
    }
    expect(header).toContain('"auto"');
    expect(header).toContain('"en"');
    expect(header).toContain('"ru"');
  });

  it('main/cli: --lang auto|en|ru для CLI-режимов, GUI/--background → 64', () => {
    // Сравниваем с нормализованными пробелами: clang-format имеет право
    // переносить длинные вызовы, это не изменение контракта.
    const main = read('main.cpp').replace(/\s+/g, ' ');
    const cliHeader = read('cli.h');
    const cli = read('cli.cpp');
    for (const needle of [
      '"--lang"',
      'CliLangMissing',
      'CliLangInvalid',
      'CliLangGuiConflict',
      'language::ParseChoice',
      'language::ResolveLanguage',
      'RunShutdownCommand(targetDir, reportRunning, lang)',
      'RunLanCommand(dcs::cli::LanMode::Allow, targetDir, false, lang)',
      'RunUninstallData(targetDir, lang)',
      'RunHelp(lang)',
      'RunVersion(lang)',
    ]) {
      expect(main, `main.cpp: нет ${needle}`).toContain(needle);
    }
    expect(main).toContain('RunUsageError');
    expect(cliHeader).toContain('strings::Lang lang');
    expect(cliHeader).toContain('RunHelp(strings::Lang lang)');
    expect(cliHeader).toContain('RunVersion(strings::Lang lang)');
    expect(cliHeader).toContain(
      'RunUsageError(const std::wstring& detail, strings::Lang lang)',
    );
    expect(cli).toContain('--lang ru');
    expect(cli).toContain('--lang en');
    expect(cli).toContain(
      'RunLan(LanMode mode, const std::wstring& appDir, bool elevatedInternal,',
    );
    expect(cli).toContain(
      'RunShutdownCommand(const std::wstring& appDir, bool reportRunning,',
    );
    expect(cli).not.toContain('UiLang()');
  });

  it('strings: селектор языка, ошибки, --lang и --help в EN/RU', () => {
    const header = read('strings.h');
    const cpp = read('strings.cpp');
    for (const id of [
      'SettingsLanguageLabel',
      'SettingsLanguageAuto',
      'SettingsLanguageEnglish',
      'SettingsLanguageRussian',
      'SettingsLanguageApplying',
      'SettingsLanguageChanged',
      'SettingsLanguageFailed',
      'ErrorInvalidLanguage',
      'CliLangMissing',
      'CliLangInvalid',
      'CliLangGuiConflict',
    ]) {
      expect(header, `strings.h: нет ${id}`).toContain(id);
      expect(cpp, `strings.cpp: нет ${id}`).toContain(id);
    }
    expect(cpp).toContain('{"invalid_language", Str::ErrorInvalidLanguage}');
    expect(cpp).toContain('--lang auto|en|ru');
    expect(cpp).toContain('Interface language:');
    expect(cpp).toContain('Язык интерфейса:');
    expect(cpp).toContain('Системный (по языку Windows)');
    expect(cpp).toContain('System (Windows language)');
    expect(cpp).toContain('Unsupported interface language.');
    expect(cpp).toContain('Недопустимый язык интерфейса.');
    const selftest = read('tests/selftest.cpp');
    expect(selftest).toContain('language::ParseChoice');
    expect(selftest).toContain('--lang auto|en|ru');
    expect(selftest).toContain('invalid_language');
    const help = cpp.slice(cpp.indexOf('{Str::CliHelp'));
    expect(help).toContain('--lang auto|en|ru');
  });

  it('settings: COMBOBOX языка и немедленный setLanguage без перезапуска', () => {
    const rc = read('tray.rc');
    const ids = read('resource.h');
    const app = read('tray-app.cpp');
    const header = read('tray-app.h');
    expect(ids).toContain('#define IDC_SET_LANGUAGE_LABEL 3018');
    expect(ids).toContain('#define IDC_SET_LANGUAGE 3019');
    expect(rc).toContain('COMBOBOX IDC_SET_LANGUAGE');
    expect(rc).toContain('CBS_DROPDOWNLIST');
    for (const needle of [
      'PendingKind::SetLanguage',
      'OnSettingsLanguageChanged',
      'ApplySettingsDialogLanguage',
      'CurrentLanguageChoice',
      'SetLanguage',
      'setLanguage',
      'SettingsLanguageApplying',
      'SettingsLanguageChanged',
      'SettingsLanguageFailed',
      'SettingsLanguageLabel',
      'SettingsLanguageAuto',
      'SettingsLanguageEnglish',
      'SettingsLanguageRussian',
      'CB_SETCURSEL',
      'CB_RESETCONTENT',
      'CB_GETCURSEL',
      'CBN_SELCHANGE',
      'IDC_SET_LANGUAGE',
      'languageSetting_',
      'languageRequested_',
      'language::ReadDesktopChoice',
      'language::ToLang',
      'language::ParseChoice',
      'language::ChoiceValue',
    ]) {
      expect(app, `tray-app.cpp: нет ${needle}`).toContain(needle);
    }
    expect(header).toContain('SetLanguage');
    expect(header).toContain('ApplySettingsDialogLanguage');
    expect(header).toContain('languageSetting_');
    // getSettings обновляет язык до показа окна; setLanguage обновляет lang_ и
    // перерисовывает окно/меню/тултип; сервер не перезапускается (нет start/stop
    // в обработчике SetLanguage).
    const setLangCase = app.slice(
      app.indexOf(
        'case PendingKind::SetLanguage: {\n      settingsBusy_ = false;',
      ),
      app.indexOf(
        'case PendingKind::Backup:',
        app.indexOf(
          'case PendingKind::SetLanguage: {\n      settingsBusy_ = false;',
        ),
      ),
    );
    expect(setLangCase).toContain('ApplySettingsDialogLanguage()');
    expect(setLangCase).toContain('UpdateUi()');
    expect(setLangCase).toContain('FillSettingsControls()');
    expect(setLangCase).not.toContain('SendStart');
    expect(setLangCase).not.toContain('SendRestart');
    expect(setLangCase).not.toContain('"restart"');
    const getSettingsAt = app.lastIndexOf('case PendingKind::GetSettings: {');
    const getSettingsCase = app.slice(
      getSettingsAt,
      app.indexOf('case PendingKind::SetPort: {', getSettingsAt),
    );
    expect(getSettingsCase).toContain('languageSetting_');
    expect(getSettingsCase).toContain('ShowSettingsDialog()');
    expect(app).toContain(
      'cli::RunLan(cli::LanMode::Allow, paths_.appDir, false, lang_)',
    );
  });

  it('uninstall/fake-agent/Windows-сценарий покрывают язык', () => {
    const uninstall = read('uninstall.cpp');
    const uninstallHeader = read('uninstall.h');
    expect(uninstallHeader).toContain(
      'RunUninstallData(const std::wstring& appDir, strings::Lang lang)',
    );
    expect(uninstall).toContain(
      'int RunUninstallData(const std::wstring& appDir, strings::Lang lang)',
    );
    expect(uninstall).not.toContain('DetectLang(GetUserDefaultUILanguage())');
    const fake = readFileSync(
      path.join(WINTRAY, 'tests/windows/fake-agent.mjs'),
      'utf8',
    );
    for (const needle of [
      'readDesktopLanguage',
      'persistDesktopLanguage',
      'DCS_FAKE_SET_LANGUAGE_ERROR',
      'setLanguageCommand',
      'setLanguage',
      'invalid_language',
      'desktop.json',
    ]) {
      expect(fake, `fake-agent.mjs: нет ${needle}`).toContain(needle);
    }
    const script = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-language.ps1'),
      'utf8',
    );
    for (const needle of [
      'LANGUAGE RESULT: PASSED',
      'Select-LanguageIndex',
      'CB_SETCURSEL',
      'CBN_SELCHANGE',
      'DCS_FAKE_SET_LANGUAGE_ERROR',
      'Unsupported interface language',
      'Could not change the interface language',
      'desktop.json',
      '--lang en',
      '--lang auto',
      'only available for CLI modes',
      '--shutdown',
      '--report-running',
    ]) {
      expect(script, `win11-language.ps1: нет ${needle}`).toContain(needle);
    }
    const runner = readFileSync(
      path.join(WINTRAY, 'tests/windows/run-win11-smoke.sh'),
      'utf8',
    );
    expect(runner).toContain('win11-language.ps1');
    expect(
      readFileSync(
        path.join(WINTRAY, 'tests/windows/win11-language-real.ps1'),
        'utf8',
      ),
    ).toContain('REAL LANGUAGE RESULT: PASSED');
    expect(runner).toContain('LANGUAGE RESULT: PASSED');
    expect(runner).toContain('--skip-language');
    const settings = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-settings.ps1'),
      'utf8',
    );
    expect(settings).toContain('IdSetLanguage = 3019');
    const docs = readFileSync(
      path.join(WINTRAY, 'tests/windows/README.md'),
      'utf8',
    );
    expect(docs).toContain('win11-language.ps1');
    expect(docs).toContain('DCS_FAKE_SET_LANGUAGE_ERROR');
    expect(docs).toContain('--skip-language');
    const readme = read('README.md');
    for (const needle of [
      'desktop.json.language',
      'setLanguage',
      '--lang',
      'win11-language.ps1',
      'Язык интерфейса',
    ]) {
      expect(readme, `README.md: нет ${needle}`).toContain(needle);
    }
  });
});
