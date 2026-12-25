import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: WINTRAY UI CONTRACT ─────────────────────────────────────────
 * Контракт этапов 4 и 7–9: first-run/автозапуск/`--report-running`,
 * окно параметров, backup/restore, moveData/recovery, picker'ы и Windows-
 * сценарии. Протокол/строки/CLI/README-контракт — в wintray-contract.test.ts.
 */

const ROOT = process.cwd();
const WINTRAY = path.join(ROOT, 'scripts/wintray');
const readme = readFileSync(path.join(WINTRAY, 'README.md'), 'utf8');
const strings = readFileSync(path.join(WINTRAY, 'strings.cpp'), 'utf8');
const read = (name: string) => readFileSync(path.join(WINTRAY, name), 'utf8');

describe('wintray: этапы 7–9 (параметры, backup/restore, moveData)', () => {
  it('ресурсы: окно параметров и progress-диалог', () => {
    const rc = read('tray.rc');
    for (const needle of [
      'IDD_SETTINGS',
      'IDC_SET_AUTOSTART',
      'IDC_SET_PORT_AUTO',
      'IDC_SET_PORT_FIXED',
      'IDC_SET_PORT_EDIT',
      'IDC_SET_DATA_DIR',
      'IDC_SET_BACKUP_DIR',
      'IDC_SET_MOVE',
      'IDC_SET_APPLY',
      'IDC_SET_CLOSE',
      'IDD_PROGRESS',
      'IDC_PROGRESS_TEXT',
      'IDC_PROGRESS_CLOSE',
    ]) {
      expect(rc, `tray.rc: нет ${needle}`).toContain(needle);
    }
    const res = readFileSync(path.join(WINTRAY, 'resource.h'), 'utf8');
    expect(res).toContain('#define IDD_SETTINGS 202');
    expect(res).toContain('#define IDD_PROGRESS 203');
    const constants = read('tray-constants.h');
    expect(constants).toContain('kMenuOpenBackup = 1015');
  });

  it('strings: все новые подписи/фазы/ошибки присутствуют в EN/RU', () => {
    const cpp = read('strings.cpp');
    for (const needle of [
      'SettingsTitle',
      'SettingsPortGroup',
      'SettingsPortAuto',
      'SettingsPortFixed',
      'SettingsPortInvalid',
      'SettingsApplyingPort',
      'SettingsDataLabel',
      'SettingsBackupLabel',
      'SettingsMoveData',
      'MoveDataConfirmTitle',
      'MoveDataConfirmPrefix',
      'MoveDataConfirmSuffix',
      'MoveDataInvalidFolder',
      'MoveDataSameFolder',
      'MoveDataDonePrefix',
      'MoveDataCleanupPrefix',
      'MoveDataCleanupHint',
      'MoveDataFailed',
      'BackupConfirmTitle',
      'BackupConfirm',
      'BackupProgressTitle',
      'BackupDonePrefix',
      'BackupFailedPrefix',
      'RestoreConfirmTitle',
      'RestorePickerTitle',
      'RestoreFilter',
      'RestoreConfirmPrefix',
      'RestoreConfirmSuffix',
      'RestoreDonePrefix',
      'RestoreBeforePrefix',
      'RestoreFailedPrefix',
      'PhasePreflight',
      'PhaseBackingUp',
      'PhaseCopying',
      'PhaseVerifying',
      'PhaseSwitching',
      'PhaseDeleting',
      'PhaseRollback',
      'RecoveryTitle',
      'RecoveryDonePrefix',
      'RecoveryRollback',
      'RecoveryCleanupPrefix',
      'RecoveryFailedPrefix',
      'OpenBackupFailed',
    ]) {
      expect(cpp, `strings.cpp: нет ${needle}`).toContain(needle);
    }
  });

  it('picker: IFileOpenDialog и проверка локального фиксированного каталога', () => {
    const header = read('picker.h');
    const cpp = read('picker.cpp');
    const builder = read('build-wintray.mjs');
    expect(header).toContain('PickFolder');
    expect(header).toContain('PickBackupFile');
    expect(header).toContain('IsLocalFixedFolder');
    expect(cpp).toContain('CLSID_FileOpenDialog');
    expect(cpp).toContain('FOS_PICKFOLDERS');
    expect(cpp).toContain('IID_IFileOpenDialog');
    expect(cpp).toContain('*.tar.gz');
    expect(cpp).toContain('DRIVE_FIXED');
    expect(cpp).toContain('CSIDL_DESKTOPDIRECTORY');
    expect(cpp).toContain('OneDrive');
    expect(cpp).toContain('SHCreateItemFromParsingName');
    expect(builder).toContain('picker.cpp');
  });

  it('tray-app: поток settings → setPort/autostart → moveData → backup/restore/recovery', () => {
    const app = read('tray-app.cpp');
    const header = read('tray-app.h');
    for (const needle of [
      'RequestSettings',
      'ShowSettingsDialog',
      'SettingsDialogProc',
      'FillSettingsControls',
      'OnSettingsApplyPort',
      'OnSettingsMoveData',
      'OnSettingsAutostartClicked',
      'IsLocalFixedFolder',
      'PickFolder',
      'PickBackupFile',
      'StartBackup',
      'StartRestore',
      'ShowProgressDialog',
      'ProgressDialogProc',
      'HandleOperationEvent',
      'HandleRecoveryEvent',
      'OperationPhaseText',
      'CloseModalDialogs',
      'OpenBackupFolder',
      'cleanupPending',
      'remainingOldPaths',
      'beforeRestore',
      'preBackupPath',
      'CanBackup',
      'CanRestore',
      'CanOpenSettings',
      'CanOpenBackup',
      'PendingKind::GetSettings',
      'PendingKind::SetPort',
      'PendingKind::Backup',
      'PendingKind::Restore',
      'PendingKind::MoveData',
      'DCS_TRAY_TEST_MOVE_TARGET',
      'DCS_TRAY_TEST_RESTORE_PATH',
    ]) {
      expect(app, `tray-app.cpp: нет ${needle}`).toContain(needle);
    }
    expect(header).toContain('SettingsInfo');
    expect(header).toContain('settingsBusy_');
    expect(header).toContain('progressHwnd_');
  });

  it('fake-agent и win11-settings.ps1 покрывают этапы 7–9', () => {
    const fake = readFileSync(
      path.join(WINTRAY, 'tests/windows/fake-agent.mjs'),
      'utf8',
    );
    const script = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-settings.ps1'),
      'utf8',
    );
    const runner = readFileSync(
      path.join(WINTRAY, 'tests/windows/run-win11-smoke.sh'),
      'utf8',
    );
    for (const needle of [
      'backupCommand',
      'restoreCommand',
      'moveDataCommand',
      'DCS_FAKE_BUSY_PORT',
      'DCS_FAKE_CLEANUP_PENDING',
      'DCS_FAKE_RECOVERY',
      'beforeRestore',
      'cleanupPending',
    ]) {
      expect(fake, `fake-agent.mjs: нет ${needle}`).toContain(needle);
    }
    for (const needle of [
      'DCS_TRAY_TEST_MOVE_TARGET',
      'DCS_TRAY_TEST_RESTORE_PATH',
      'DCS_FAKE_BUSY_PORT',
      'DCS_FAKE_RECOVERY',
      'SETTINGS RESULT: PASSED',
      'port_busy',
      'cleanupPending',
      'beforeRestore',
    ]) {
      expect(script, `win11-settings.ps1: нет ${needle}`).toContain(needle);
    }
    expect(runner).toContain('win11-settings.ps1');
    expect(runner).toContain('SETTINGS RESULT: PASSED');
    expect(runner).toContain('--skip-settings');
  });
});

describe('wintray: этап 4 (первый вход, автозапуск, --report-running)', () => {
  it('autostart: COM-ярлык Startup → dcs-tray.exe --background', () => {
    const autostart = read('autostart.cpp');
    expect(autostart).toContain('IShellLinkW');
    expect(autostart).toContain('IPersistFile');
    expect(autostart).toContain('CLSID_ShellLink');
    expect(autostart).toContain('Digital Character Sheets.lnk');
    expect(autostart).toContain(
      'Microsoft\\\\Windows\\\\Start Menu\\\\Programs\\\\Startup',
    );
    expect(autostart).toContain('--background');
    expect(autostart).toContain('SetAutostartEnabled');
    expect(autostart).toContain('IsAutostartEnabled');
    expect(autostart).toContain('StartupShortcutPath');
  });

  it('диалог первого входа: ресурс, контролы и поток credentials → setFirstRunSeen', () => {
    const rc = read('tray.rc');
    expect(rc).toContain('IDD_FIRST_RUN');
    for (const id of [
      'IDC_FR_INTRO',
      'IDC_FR_LOGIN',
      'IDC_FR_PASSWORD',
      'IDC_FR_COPY',
      'IDC_FR_OPEN',
      'IDC_FR_AUTOSTART',
      'IDC_FR_CLOSE',
    ]) {
      expect(rc, `tray.rc: нет ${id}`).toContain(id);
    }
    const app = read('tray-app.cpp');
    for (const needle of [
      'RequestCredentials',
      'ShowCredentialsDialog',
      'CredentialsDialogProc',
      'CopyPasswordToClipboard',
      'WipeCredentials',
      'MaybeScheduleFirstRun',
      'setFirstRunSeen',
      'IDC_FR_COPY',
      'IDC_FR_OPEN',
      'IDC_FR_AUTOSTART',
      'IsAutostartEnabled',
      'ToggleAutostart',
      'kMsgFirstRun',
      'firstRunSeen',
    ]) {
      expect(app, `tray-app.cpp: нет ${needle}`).toContain(needle);
    }
    const constants = read('tray-constants.h');
    expect(constants).toContain('kMsgFirstRun = WM_APP + 4');
    expect(constants).toContain('kMenuAutostart = 1014');
    expect(constants).toContain('kMenuFirstRun = 1012');
    const stringsCpp = read('strings.cpp');
    for (const needle of [
      'FirstRunTitle',
      'FirstRunIntro',
      'FirstRunCopy',
      'FirstRunOpen',
      'FirstRunClose',
      'MenuAutostart',
      'FirstRunAutostartFailed',
      'FirstRunDialogFailed',
      'CliShutdownExitCode',
    ]) {
      expect(stringsCpp, `strings.cpp: нет ${needle}`).toContain(needle);
    }
  });

  it('--shutdown: скан appDir исключает helper и его цепочку предков', () => {
    const header = read('win-util.h');
    const util = read('win-util.cpp');
    const smoke = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-smoke.ps1'),
      'utf8',
    );
    expect(header).toContain('цепочки предков');
    expect(util).toContain('th32ParentProcessID');
    expect(util).toContain('ancestorPids');
    expect(util).toContain('isAncestor');
    expect(util).toContain('FindAppDirProcesses');
    expect(readme).toContain('цепочка предков');
    // Сценарий: runtime\node.exe из kit спавнит --shutdown (предок helper'а).
    expect(smoke).toContain('spawnSync(process.argv[1]');
    expect(smoke).toContain('ancestor');
    expect(smoke).toContain('предок helper');
  });

  it('LAN elevated: outer передаёт --tray-log, LogTray не создаёт реальный профиль', () => {
    const utilHeader = read('win-util.h');
    const util = read('win-util.cpp');
    const cli = read('cli.cpp');
    const main = read('main.cpp');
    expect(utilHeader).toContain('SetTrayLogPath');
    expect(util).toContain('TrayLogOverride');
    expect(util).toContain('TrayLogPath()');
    expect(util).toContain('EnsureDir(DirName(path))');
    expect(cli).toContain('--tray-log');
    expect(cli).toContain('QuoteArg(TrayLogPath())');
    expect(main).toContain('--tray-log');
    expect(main).toContain('SetTrayLogPath');
    expect(main).toContain('CliTrayLogMissing');
    expect(strings).toContain('CliTrayLogMissing');
    expect(readme).toContain('--tray-log');
  });

  it('--report-running: только с --shutdown, код 4 в CLI, флаг в main', () => {
    const cliHeader = read('cli.h');
    const cliCpp = read('cli.cpp');
    const main = read('main.cpp');
    expect(cliHeader).toContain('kShutdownWasRunning = 4');
    expect(cliHeader).toContain('reportRunning');
    expect(cliCpp).toContain('RunShutdownCommand(const std::wstring& appDir');
    expect(cliCpp).toContain('reportRunning ? kShutdownWasRunning');
    expect(cliCpp).toContain('CliShutdownExitCode');
    expect(main).toContain('--report-running');
    expect(main).toContain('reportRunning && mode != Mode::Shutdown');
    expect(main).toContain(
      'RunShutdownCommand(targetDir, reportRunning, lang)',
    );
  });

  it('пакет тестов Windows: first-run сценарий и его запуск оркестратором', () => {
    const firstrun = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-firstrun.ps1'),
      'utf8',
    );
    const runner = readFileSync(
      path.join(WINTRAY, 'tests/windows/run-win11-smoke.sh'),
      'utf8',
    );
    const smoke = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-smoke.ps1'),
      'utf8',
    );
    expect(firstrun).toContain('DCS_FAKE_FIRST_RUN_UNSEEN');
    expect(firstrun).toContain('--report-running');
    expect(firstrun).toContain('IDC_FR');
    expect(firstrun).toContain('Startup');
    expect(firstrun).toContain('FIRST-RUN RESULT: PASSED');
    expect(runner).toContain('win11-firstrun.ps1');
    expect(runner).toContain('FIRST-RUN RESULT: PASSED');
    expect(runner).toContain('--skip-firstrun');
    expect(runner).toContain('win11-common.ps1');
    expect(smoke).toContain('--report-running');
    expect(smoke).toContain("'--background'");
    expect(smoke).toContain('MenuAutostart = 1014');
    expect(smoke).toContain('$commonPath');
    expect(firstrun).toContain('$commonPath');
    const common = readFileSync(
      path.join(WINTRAY, 'tests/windows/win11-common.ps1'),
      'utf8',
    );
    for (const needle of [
      'function Pass',
      'function Check',
      'function Wait-Until',
      'function Reset-RunState',
      'function Post-TrayMenu',
      'function Get-ShortcutInfo',
      'class DcsTrayTest',
      'FindDialogForProcess',
      'RegisterWindowMessage',
    ]) {
      expect(common, `win11-common.ps1: нет ${needle}`).toContain(needle);
    }
  });
});
