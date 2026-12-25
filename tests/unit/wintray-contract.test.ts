import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: WINTRAY CONTRACT DOCS ───────────────────────────────────────
 * PROTOCOL.md — источник истины по NDJSON; C++-таблицы строк и разбор
 * состояний обязаны покрывать каждый код/состояние/причину оттуда, иначе
 * трей покажет сырой message агента вместо понятной причины. README фиксирует
 * CLI-режимы, окно/мутекс, коды возврата, первый вход/автозапуск и
 * ограничения этапов 3–4.
 */

const ROOT = process.cwd();
const WINTRAY = path.join(ROOT, 'scripts/wintray');

const protocol = readFileSync(path.join(WINTRAY, 'PROTOCOL.md'), 'utf8');
const strings = readFileSync(path.join(WINTRAY, 'strings.cpp'), 'utf8');
const protocolCode = readFileSync(path.join(WINTRAY, 'protocol.cpp'), 'utf8');
const readme = readFileSync(path.join(WINTRAY, 'README.md'), 'utf8');

function section(title: string): string {
  const start = protocol.indexOf(title);
  expect(start, `PROTOCOL.md: нет раздела ${title}`).toBeGreaterThanOrEqual(0);
  const rest = protocol.slice(start + title.length);
  const next = rest.search(/\n## /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('wintray: контракт PROTOCOL.md ↔ C++', () => {
  it('каждый код ошибки из PROTOCOL.md имеет локализованный текст', () => {
    const codes = [
      ...section('## Коды ошибок').matchAll(/^\|\s*`([a-z_]+)`\s*\|/gm),
    ]
      .map((match) => match[1])
      .filter((code) => code !== 'code');
    expect(codes.length, 'кодов ошибок в PROTOCOL.md').toBeGreaterThanOrEqual(
      35,
    );
    expect(codes).toContain('port_unavailable');
    expect(codes).toContain('start_failed');
    const missing = codes.filter((code) => !strings.includes(`{"${code}",`));
    expect(missing, 'коды без строки в strings.cpp').toEqual([]);
  });

  it('все состояния из таблицы PROTOCOL.md разбираются в protocol.cpp', () => {
    const states = [
      ...section('### Событие состояния').matchAll(
        /^\|\s*`(stopped|starting|running|degraded|stopping|error)`\s*\|/gm,
      ),
    ].map((match) => match[1]);
    expect(states).toEqual([
      'stopped',
      'starting',
      'running',
      'degraded',
      'stopping',
      'error',
    ]);
    for (const state of states) {
      expect(protocolCode, `state ${state}`).toContain(`name == "${state}"`);
    }
  });

  it('причины degraded из PROTOCOL.md имеют локализованный текст', () => {
    for (const reason of [
      'data_dir',
      'disk',
      'data_dir_and_disk',
      'health_unreachable',
    ]) {
      expect(strings, `reason ${reason}`).toContain(`{"${reason}",`);
    }
  });
});

describe('wintray: README фиксирует внешний контракт', () => {
  it('окно, мутекс, CLI, коды возврата, логи и ограничения этапа 3', () => {
    for (const needle of [
      'DigitalCharsheets.Tray.Window',
      'Local\\DigitalCharsheets.Tray',
      '--background',
      '--shutdown',
      '--allow-lan',
      '--remove-lan',
      '--allow-lan-elevated',
      '--app-dir',
      'runtime\\node.exe',
      'launcher.mjs',
      'KILL_ON_JOB_CLOSE',
      'desktop-agent.log',
      'tray.log',
      'build-wintray.mjs',
      'verify-pe.mjs',
      'найдены процессы из папки приложения',
      '--report-running',
      'Startup-ярлык',
      'Первый вход',
      'setFirstRunSeen',
      'credentials',
      'этапы 3–4',
    ]) {
      expect(readme, `README: нет «${needle}»`).toContain(needle);
    }
  });
});

describe('wintray: этап 4 (первый вход, автозапуск, --report-running)', () => {
  const read = (name: string) => readFileSync(path.join(WINTRAY, name), 'utf8');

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
    expect(main).toContain('RunShutdownCommand(targetDir, reportRunning)');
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
