import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: WINTRAY UNINSTALL CONTRACT ──────────────────────────────────
 * Контракт этапа 10: `--uninstall-data` (inspect → MessageBox-решения →
 * helper → итог; коды 0/2/1/64), `--remove-lan` без UAC при отсутствии
 * правила, test-hook env и Windows-сценарий на реальном установленном app.
 */

const ROOT = process.cwd();
const WINTRAY = path.join(ROOT, 'scripts/wintray');
const read = (name: string) => readFileSync(path.join(WINTRAY, name), 'utf8');

describe('wintray: этап 10 (--uninstall-data, --remove-lan без UAC)', () => {
  it('main/cli: режим --uninstall-data, --app-dir, коды и help', () => {
    const main = read('main.cpp');
    const cliHeader = read('cli.h');
    const cli = read('cli.cpp');
    const uninstallHeader = read('uninstall.h');
    expect(main).toContain('--uninstall-data');
    expect(main).toContain('Mode::UninstallData');
    expect(main).toContain('RunUninstallData(targetDir, lang)');
    expect(main).toContain('#include "uninstall.h"');
    expect(cliHeader).toContain('WriteRawStd');
    expect(cli).toContain('WriteRawStd');
    expect(cliHeader).toContain('--uninstall-data');
    expect(cliHeader).toContain('если правила нет, возвращает 0 без UAC');
    expect(uninstallHeader).toContain('kUninstallOk = 0');
    expect(uninstallHeader).toContain('kUninstallError = 1');
    expect(uninstallHeader).toContain('kUninstallCancelled = 2');
    expect(uninstallHeader).toContain('RunUninstallData');
  });

  it('uninstall.cpp: inspect/execute helper, решения и test-hook', () => {
    const cpp = read('uninstall.cpp');
    for (const needle of [
      'desktop-uninstall.mjs',
      'runtime\\\\node.exe',
      '--inspect --app-dir',
      '--delete-data',
      '--delete-backups',
      '--final-backup-dir',
      'DCS_TRAY_TEST_HOOK',
      'DCS_TRAY_TEST_UNINSTALL_CHOICES',
      'DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR',
      'DCS_TRAY_TEST_UNINSTALL_AUTO',
      'MB_YESNOCANCEL',
      'MB_DEFBUTTON2',
      'IDYES',
      'IDNO',
      'PickFolder',
      'Digital Character Sheets Backups',
      'CSIDL_PERSONAL',
      'IsAbsolutePath',
      'delete_failed',
      'uninstall_helper_missing',
      'uninstall_helper_failed',
      'BuildResultText',
      'BuildErrorText',
      'FinalBackup',
      'remaining',
      'InspectInfo',
      'RunHelperCapture',
      'CreateProcessW',
      'CREATE_NO_WINDOW',
    ]) {
      expect(cpp, `uninstall.cpp: нет ${needle}`).toContain(needle);
    }
  });

  it('strings: EN/RU-тексты удаления, ошибки, help и --help', () => {
    const cpp = read('strings.cpp');
    const header = read('strings.h');
    for (const needle of [
      'UninstallTitle',
      'UninstallDataQuestionPrefix',
      'UninstallDataQuestionSuffix',
      'UninstallBackupsQuestionPrefix',
      'UninstallBackupsQuestionSuffix',
      'UninstallFinalBackupQuestion',
      'UninstallNoBackupQuestion',
      'UninstallDoneTitle',
      'UninstallErrorTitle',
      'UninstallErrorNoChanges',
      'UninstallDeletePartial',
      'UninstallRemainingLabel',
      'UninstallErrorsLabel',
      'UninstallNodeMissing',
      'UninstallHelperMissing',
      'UninstallHelperBadOutput',
      'UninstallBackupDirInvalid',
      'uninstall_helper_missing',
      'uninstall_helper_failed',
      '--uninstall-data [--app-dir PATH]',
    ]) {
      expect(cpp, `strings.cpp: нет ${needle}`).toContain(needle);
    }
    for (const id of [
      'ErrorUninstallHelperMissing',
      'ErrorUninstallHelperFailed',
      'UninstallTitle',
      'UninstallFinalBackupQuestion',
      'UninstallNoBackupQuestion',
      'UninstallBytesMb',
      'UninstallBackupDirInvalid',
    ]) {
      expect(header, `strings.h: нет ${id}`).toContain(id);
    }
    const selftest = readFileSync(
      path.join(WINTRAY, 'tests/selftest.cpp'),
      'utf8',
    );
    expect(selftest).toContain('UninstallFinalBackupQuestion');
    expect(selftest).toContain('--uninstall-data');
    expect(selftest).toContain('UAC не показывает');
  });

  it('--remove-lan: проверка правила до elevation, absent → 0 без UAC', () => {
    const cli = read('cli.cpp');
    const marker = cli.indexOf('LAN: правило отсутствует, UAC не нужен');
    expect(marker).toBeGreaterThan(0);
    const query = cli.lastIndexOf('QueryRule(&showCode)', marker);
    expect(query).toBeGreaterThan(0);
    expect(cli.indexOf('SHELLEXECUTEINFOW info{}', marker)).toBeGreaterThan(0);
    expect(cli).toContain('RuleState::Absent');
    const lanScript = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-lan.ps1'),
      'utf8',
    );
    expect(lanScript).toContain('remove');
    const smoke = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-smoke.ps1'),
      'utf8',
    );
    expect(smoke).toContain('--remove-lan');
    expect(smoke).toContain('remove-lan-absent');
    expect(smoke).toContain('Test-LanRule');
    const common = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-common.ps1'),
      'utf8',
    );
    expect(common).toContain('function Test-LanRule');
    expect(common).toContain('Digital Character Sheets (LAN)');
  });

  it('Windows-сценарий удаления на реальном установленном app', () => {
    const script = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-uninstall.ps1'),
      'utf8',
    );
    for (const needle of [
      'DCS_TRAY_TEST_HOOK',
      'DCS_TRAY_TEST_UNINSTALL_CHOICES',
      'DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR',
      'dcs-tray.exe',
      'desktop-uninstall.mjs',
      'desktop-ops.mjs',
      'desktop-settings.mjs',
      'runtime\\node.exe',
      '--inspect --app-dir',
      '--uninstall-data --app-dir',
      "Invoke-TrayUninstall 'inspect'",
      "Invoke-TrayUninstall 'keep'",
      "Invoke-TrayUninstall 'cancel'",
      "'delete-data,no-backup'",
      "'delete-backups'",
      "'delete-data,backup,delete-backups'",
      'UNINSTALL RESULT: PASSED',
      'LOCALAPPDATA',
      'before-restore',
      '--remove-lan',
      'Test-LanRule',
      'Установленный app не тронут',
    ]) {
      expect(script, `win11-uninstall.ps1: нет ${needle}`).toContain(needle);
    }
    const docs = readFileSync(
      path.join(WINTRAY, 'tests/windows/README.md'),
      'utf8',
    );
    expect(docs).toContain('win11-uninstall.ps1');
    expect(docs).toContain('UNINSTALL RESULT: PASSED');
    expect(docs).toContain('Ручной GUI-прогон');
    expect(docs).toContain('DCS_TRAY_TEST_UNINSTALL_CHOICES');
    const readme = read('README.md');
    for (const needle of [
      '--uninstall-data',
      'Удаление данных',
      'DCS_TRAY_TEST_UNINSTALL_CHOICES',
      'DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR',
      'DCS_TRAY_TEST_UNINSTALL_AUTO',
      'win11-uninstall.ps1',
      '--remove-lan',
      'этапы 3–10',
    ]) {
      expect(readme, `README.md: нет ${needle}`).toContain(needle);
    }
    const builder = read('build-wintray.mjs');
    expect(builder).toContain('uninstall.cpp');
  });
});
