import { describe, expect, it } from 'vitest';

import { jobBlock, readRepoFile as read } from '@tests/support/ci-workflow';

/**
 * ─── LANDMARK: L2 INSTALLER SMOKE TESTS ────────────────────────────────────
 * Windows-сценарий `scripts/l2/installer-smoke.ps1` и job `smoke-installer`
 * `portable.yml`: тихая установка `/S`, ярлыки на `dcs-tray.exe` (без старого
 * LAN-ярлыка и без `start.cmd`), Startup выкл по умолчанию, старая консольная
 * версия → код 2 без удаления файлов, обновление поверх запущенного трея
 * (`--report-running` → 4, health/версия/`desktop.json`/portable `data/`),
 * откат при занятом файле/каталоге, восстановление после обрыва, удаление с
 * сохранением `data/`. Тест держит контракт между workflow, сценарием и
 * документацией; сам сценарий выполняется на Windows (CI/win11-stand).
 */

const portable = read('.github/workflows/portable.yml');
const script = read('scripts/l2/installer-smoke.ps1');
const testing = read('docs/testing.md');

describe('portable.yml: smoke-installer запускает сценарий и собирает логи', () => {
  const job = jobBlock(portable, 'smoke-installer');

  it('windows-latest, needs build, checkout + portable-kits, вызов скрипта', () => {
    expect(job).toContain('runs-on: windows-latest');
    expect(job).toContain('needs: build');
    expect(job).toMatch(/timeout-minutes: 30\b/);
    expect(job).toContain('actions/checkout@');
    expect(job).toContain('actions/download-artifact@');
    expect(job).toContain('name: portable-kits');
    expect(job).toContain('path: portable-kits');
    expect(job).toContain(
      './scripts/l2/installer-smoke.ps1 -LogDir smoke-logs',
    );
    expect(job).not.toMatch(/\bnpm\b/);
    expect(job).not.toContain('Start-Process -FilePath $setup');
  });

  it('логи l2-installer-smoke при failure и страховочная уборка if: always()', () => {
    expect(job).toMatch(/if: failure\(\)/);
    expect(job).toContain('name: l2-installer-smoke');
    expect(job).toContain('path: smoke-logs/');
    expect(job).toMatch(/if: always\(\)/);
    expect(job).toContain('Cleanup installed app, shortcuts and registry');
    expect(job).toContain('Remove-Item');
    expect(job).toContain('DigitalCharsheets');
  });
});

describe('installer-smoke.ps1: запуск, установка /S и проверка файлов', () => {
  it('параметры, поиск setup.exe, дедлайн и taskkill', () => {
    for (const token of [
      '[string]$SetupPath',
      '[string]$LogDir',
      '[switch]$SkipKitSmoke',
      '[switch]$KeepInstall',
      '[switch]$KeepOnFailure',
      'dcs-*-win-x64-setup.exe',
      "ArgumentList '/S'",
      'WaitForExit',
      'taskkill /PID',
      '$expectedVersion',
      'installer-install.log',
    ]) {
      expect(script, token).toContain(token);
    }
    expect(script).not.toMatch(/\bnpm\s+(?:run|ci|install|test)\b/);
    expect(script).not.toContain('npm run verify');
  });

  it('проверяет обязательные файлы, версию, отсутствие data/ и запись HKCU', () => {
    for (const token of [
      "'server.js'",
      "'start.js'",
      "'launcher.mjs'",
      "'desktop-agent.mjs'",
      "'desktop-ops.mjs'",
      "'desktop-protocol.mjs'",
      "'desktop-settings.mjs'",
      "'desktop-uninstall.mjs'",
      "'runtime\\node.exe'",
      "'start.cmd'",
      "'package.json'",
      "'lan-access.cmd'",
      "'uninstall.exe'",
      "'dcs-tray.exe'",
      "'.dcs-installed-files.txt'",
      'ConvertFrom-Json',
      'Assert-InstalledApp',
      'Assert-UninstallEntry',
      'DisplayVersion',
      'InstallLocation',
      'UninstallString',
      'QuietUninstallString',
      'NoModify',
      'NoRepair',
      'data\\smoke-keep.txt',
      'portable-keep.txt',
      'smoke-backup-keep.txt',
      'Assert-BackupsKept',
      'data-move.json',
      'Assert-DataMoveRemoved',
      'Write-DataMoveJournal',
    ]) {
      expect(script, token).toContain(token);
    }
    // Чистая /S установка не создаёт data/ и не запускает приложение.
    expect(script).toContain('после /S нет data/');
    expect(script).toContain('после /S нет portable app\\data');
    expect(script).toContain('Assert-NoRunningApp');
    expect(script).toContain('Run-KitSmoke');
    expect(script).toContain('scripts\\kit-smoke.mjs');
  });
});

describe('installer-smoke.ps1: ярлыки, автозапуск и старые ссылки', () => {
  it('читает .lnk через WScript.Shell: цели dcs-tray.exe, Startup --background', () => {
    for (const token of [
      'WScript.Shell',
      'CreateShortcut',
      "GetFolderPath('Programs')",
      "GetFolderPath('Desktop')",
      "GetFolderPath('Startup')",
      'Digital Character Sheets.lnk',
      'Assert-TrayShortcuts',
      'Assert-NoOldLanLinks',
      '--background',
      'Startup-ярлык',
      'dcs-tray.exe',
    ]) {
      expect(script, token).toContain(token);
    }
  });

  it('старого LAN-ярлыка и ярлыков на start.cmd быть не должно; старые ссылки удаляются', () => {
    // Перед чистой установкой создаются старые ярлыки (start.cmd/LAN/Startup),
    // после неё их обязано не остаться.
    expect(script).toContain('New-OldStyleShortcuts');
    expect(script).toContain("'Allow LAN access.lnk'");
    expect(script).toContain("'Разрешить доступ из локальной сети.lnk'");
    // На EN-раннере WScript.Shell не сохраняет кириллическое имя .lnk:
    // RU-ярлык создаётся в try/catch, английский — всегда.
    expect(script).toContain('старый RU LAN-ярлык не создан в этой локали');
    expect(script).toContain("'--headless'");
    expect(script).toContain('lan-access\\.cmd$');
    expect(script).toContain('start\\.cmd$');
    expect(script).toContain('LAN|локальной сети');
    // Startup по умолчанию выключен: в проверках свежей установки $false.
    expect(script).toContain("Assert-TrayShortcuts 'после /S' $true $false");
    expect(script).toContain(
      "Assert-TrayShortcuts 'после обновления' $true $false",
    );
  });
});

describe('installer-smoke.ps1: старое консольное приложение, обновление, откат', () => {
  it('старая консольная версия: процесс runtime\\node.exe → установщик возвращает 2, файлы целы', () => {
    expect(script).toContain('dcs-smoke-idle.js');
    expect(script).toContain('-FilePath $nodeExe');
    expect(script).toContain("'update with old console process'");
    expect(script).toContain('старая консольная версия: установщик вернул 2');
    expect(script).toContain('старый консольный процесс не убит');
    expect(script).toContain('installer-old-console.log');
  });

  it('обновление поверх запущенного трея: --report-running → 4, health/версия, desktop.json, data', () => {
    for (const token of [
      "'--shutdown --report-running --app-dir \"' + $app + '\" --lang en'",
      "Assert-Equal $code 4 '--shutdown --report-running --lang en",
      'Get-Health',
      'Get-ServerVersion',
      '/api/health',
      '/api/version',
      'Wait-Health',
      'Get-TrayTree',
      'desktop.json',
      'firstRunSeen',
      'Assert-Equal $afterDesktop.port $port',
      'installer-update-running.log',
      'health_port=',
      'tray_tree=',
      'после обновления дерево процессов перезапущено',
    ]) {
      expect(script, token).toContain(token);
    }
    // Запуск трея идёт в фоне (--background), без браузера и без test-hook.
    expect(script).toContain("ArgumentList '--background'");
    expect(script).toContain("'--background' $app");
    expect(script).not.toContain('Start-Process $trayExe');
  });

  it('откат при занятом файле/каталоге: код 2, app и data целы, временных папок нет', () => {
    for (const token of [
      'FileShare]::None',
      "Join-Path $app 'server.js'",
      "'update with locked app file'",
      "'update with locked staging dir'",
      "'занятый файл приложения: установка прервана (код 2)'",
      "'занятый app.staging: установка прервана (код 2)'",
      'Assert-InstalledApp',
      'installer-rollback.log',
      'после сбоя rename нет app.old',
      'после сбоя staging (app не тронут)',
    ]) {
      expect(script, token).toContain(token);
    }
  });

  it('восстановление после обрыва: app.old с portable data возвращается и обновляется', () => {
    expect(script).toContain(
      "Rename-Item -LiteralPath $app -NewName 'app.old'",
    );
    expect(script).toContain("Join-Path $appOld 'launcher.mjs'");
    expect(script).toContain("'update after interrupted swap'");
    expect(script).toContain('installer-recovery.log');
    expect(script).toContain('после восстановления (portable data перенесены)');
  });
});

describe('installer-smoke.ps1: удаление, сохранность data/ и уборка', () => {
  it('удаляет при работающем трее и без него: файлы/ярлыки/реестр удалены, data/ остаётся', () => {
    for (const token of [
      'Start-SilentUninstall',
      'installer-uninstall.log',
      "'uninstall while running'",
      "'uninstall while stopped'",
      'Assert-NoAppFiles',
      'Assert-DataKept',
      'Assert-PortableKept',
      'после удаления процессы трея/сервера завершены',
      'после удаления нет записи HKCU Uninstall',
      'после удаления desktop.json удалён',
      'после тихой деинсталляции desktop.json удалён',
    ]) {
      expect(script, token).toContain(token);
    }
    // Ожидание уборки не требует отсутствия app/: portable app\data остаётся.
    expect(script).toContain('$payloadGone');
    expect(script).toContain(
      'app\\data (portable) may keep the app folder itself',
    );
    expect(script).toContain('после тихой деинсталляции нет Startup-ярлыка');
  });

  it('finally останавливает процессы и убирает следы; есть -KeepInstall/-KeepOnFailure', () => {
    expect(script).toContain('} finally {');
    expect(script).toContain('Remove-InstallArtifacts');
    expect(script).toContain('Stop-AppProcesses');
    expect(script).toContain('if ($script:Failed -and $KeepOnFailure)');
    expect(script).toContain('elseif (-not $KeepInstall)');
    expect(script).toContain('RESULT: OK');
    expect(script).toContain('Remove-Item -Path $uninstallKey');
    expect(script).toContain('HKCU:\\Software\\DigitalCharsheets');
  });
});

describe('installer-smoke.ps1: этап 10 — удаление данных, финальный бэкап, LAN и /S', () => {
  it('--uninstall-data: inspect, keep, cancel, delete-data, delete-backups, финальный бэкап', () => {
    for (const token of [
      'desktop-uninstall.mjs',
      '--inspect --app-dir $app',
      'hasData',
      'hasBackups',
      'Invoke-UninstallData',
      'ProcessStartInfo',
      'ReadToEndAsync',
      'DCS_TRAY_TEST_HOOK',
      'DCS_TRAY_TEST_UNINSTALL_CHOICES',
      'DCS_TRAY_TEST_UNINSTALL_BACKUP_DIR',
      `'--uninstall-data --app-dir "' + \$app + '" --lang ' + \$Lang`,
      "'cancel'",
      "'keep'",
      "'delete-backups'",
      "'delete-data'",
      "'delete-data,no-backup,delete-backups'",
      "'delete-data,backup,delete-backups'",
      'final-backup',
      'finalBackup',
      'dcs-backup-*.tar.gz',
      '.sha256',
      'Get-FileHash',
      'tar -tzf',
      'no-data',
    ]) {
      expect(script, token).toContain(token);
    }
    // Проверка, что helper реально удаляет/сохраняет цели и бэкапы.
    expect(script).toContain('Assert-BackupsGone');
    expect(script).toContain('Assert-BackupsKept');
    expect(script).toContain(
      "Assert-InstalledApp 'после cancel (файлы app целы)'",
    );
    expect(script).toContain(
      "Assert-InstalledApp 'после delete-data (файлы app целы)'",
    );
  });

  it('--remove-lan без правила: helper из копии (как $PLUGINSDIR), без UAC; UAC-ветка — вручную', () => {
    for (const token of [
      'Test-LanRulePresent',
      `'--remove-lan --app-dir "' + \$app + '" --lang en'`,
      'helper-copy',
      '--remove-lan без правила завершился без UAC',
      "Assert-Equal $p.ExitCode 0 '--remove-lan без правила -> exit 0'",
      'installer-remove-lan.log',
      '--remove-lan: правило LAN уже существует',
    ]) {
      expect(script, token).toContain(token);
    }
  });

  it('/S: helper не вызывается даже при test-hook env; data/portable/backups целы, desktop.json и data-move.json удалены', () => {
    expect(script).toContain(
      "$env:DCS_TRAY_TEST_UNINSTALL_CHOICES = 'delete-data,delete-backups'",
    );
    expect(script).toContain(
      'после тихой деинсталляции (/S не вызывает --uninstall-data)',
    );
    expect(script).toContain('Assert-DataMoveRemoved');
    expect(script).toContain(
      '$metaGone = (-not (Test-Path -LiteralPath $desktopJson)) -and (-not (Test-Path -LiteralPath $dataMoveJson))',
    );
    // Интерактивный uninstaller в CI не кликается: helper-ветки проверяются
    // напрямую с test-hook env, ручной сценарий — в docs/testing.md.
    expect(script).toContain('Удаление при работающем трее');
  });
});

describe('installer-smoke.ps1: язык установщика — seeding desktop.json и --lang', () => {
  it('L: seeding ru/en/auto/update/без desktop.json, /S сохраняет данные и чистит HKCU', () => {
    for (const token of [
      "Section 'L. Язык установщика: seeding desktop.json (ru/en/auto/update) и /S'",
      'Set-InstallerLanguage',
      'InstallerLanguage',
      "'InstallerLanguage'",
      'Assert-DesktopSeeded',
      'Assert-DesktopSeededShape',
      '\'{"version":1,"language":"auto"}\'',
      'installer-lang-ru.log',
      'installer-lang-update.log',
      'installer-lang-existing.log',
      'installer-lang-en.log',
      'installer-lang-no-desktop.log',
      'installer-lang-uninstall.log',
      "Assert-DesktopSeeded 'ru'",
      "Assert-DesktopSeeded 'en'",
      'L2 (обновление с 1033 не меняет seeded ru)',
      'L3: существующий desktop.json не перезаписан',
      'L5: /S-обновление без desktop.json не создало его',
      'L6: нет HKCU Software\\DigitalCharsheets (включая InstallerLanguage)',
      'L6: desktop.json удалён',
      'L6: /S-удаление после seeding',
    ]) {
      expect(script, token).toContain(token);
    }
    // На чистой /S без сохранённого языка seed зависит от языка системы
    // (ru-RU стенд → ru, EN CI → en), поэтому проверяется форма en|ru.
    expect(script).toContain(
      "Assert-DesktopSeededShape 'после /S (чистая установка, язык системы)'",
    );
    expect(script).toContain('Set-InstallerLanguage 1049');
    expect(script).toContain('Set-InstallerLanguage 1033');
    // --lang передаётся helper'ам: shutdown, uninstall-data, remove-lan.
    expect(script).toContain(
      '--shutdown --report-running --app-dir "\' + $app + \'" --lang en',
    );
    expect(script).toContain("--lang ' + $Lang");
    expect(script).toContain(
      '--remove-lan --app-dir "\' + $app + \'" --lang en',
    );
    expect(script).toContain("-What 'keep' -Lang 'ru'");
    expect(script).toContain("-What 'final-backup' -Lang 'ru'");
  });
});

describe('docs/testing.md: Windows installer smoke и ручной сценарий Win11', () => {
  it('описывает сценарий, обновление поверх трея, откат и ручную проверку UAC/LAN', () => {
    for (const token of [
      'scripts/l2/installer-smoke.ps1',
      '--report-running',
      'app.staging',
      'app.old',
      'desktop.json',
      'smoke-keep.txt',
      'portable-keep.txt',
      'Win11',
      '--allow-lan',
      'UAC',
      'rollback',
      'run-win11-smoke',
    ]) {
      expect(testing, token).toContain(token);
    }
  });
});
