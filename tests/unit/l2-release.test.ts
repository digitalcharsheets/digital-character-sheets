import { describe, expect, it } from 'vitest';

import { jobBlock, readRepoFile as read } from '@tests/support/ci-workflow';

/**
 * ─── LANDMARK: L2 RELEASE INTEGRATION TESTS ────────────────────────────────
 * L2 Windows в контурах сборки: `portable.yml` ставит `nsis`, собирает
 * `setup.exe` тем же `release --kits --installer` до `SHA256SUMS`, кладёт его
 * в `portable-kits` и запускает `smoke-installer` на windows-latest (тихая
 * установка `/S`, файлы/ярлыки/реестр, kit-smoke, обновление, тихое удаление
 * `/S`, сохранность data/). `release.yml` включает `--installer` только для
 * stable 0.57.0+, прикладывает setup.exe к Release и передаёт необязательный
 * `DCS_SIGN_CMD`; `release.mjs` добавляет setup.exe в SHA256SUMS до подписи.
 */

const portable = read('.github/workflows/portable.yml');
const release = read('.github/workflows/release.yml');
const releaseScript = read('scripts/release.mjs');
const testing = read('docs/testing.md');
const lan = read('docs/lan.md');
const deployment = read('docs/deployment.md');
const readme = read('README.md');
const l2Readme = read('scripts/l2/README.md');

describe('portable.yml: L2 Windows installer собирается в build', () => {
  const build = jobBlock(portable, 'build');

  it('ставит nsis и MinGW-w64 и запускает release --kits --installer до SHA256SUMS', () => {
    expect(build).toContain('apt-get install -y nsis');
    expect(build).toContain('g++-mingw-w64-x86-64');
    expect(build).toContain('npm run release -- --kits --installer');
    expect(build.indexOf('apt-get install -y nsis')).toBeLessThan(
      build.indexOf('npm run release -- --kits --installer'),
    );
    expect(build.indexOf('npm run release -- --kits --installer')).toBeLessThan(
      build.indexOf('sha256sum -c SHA256SUMS'),
    );
    expect(build).not.toContain('build-windows-sfx');
    expect(build).not.toContain('p7zip-full');
  });

  it('кладёт setup.exe в артефакт portable-kits', () => {
    expect(build).toContain('dist/dcs-*-win-x64-setup.exe');
    expect(build).not.toContain('win-x64-sfx.exe');
    expect(build).toContain('if-no-files-found: error');
  });
});

describe('release.yml: L2 installer только в stable 0.57.0+', () => {
  const releaseJob = jobBlock(release, 'release');

  it('передаёт --installer для 0.57+ и не передаёт его для 0.56.x', () => {
    expect(releaseJob).toContain('installer_flag="--installer"');
    expect(releaseJob).toContain(
      'node scripts/release.mjs --kits $installer_flag',
    );
    expect(releaseJob).toMatch(/0\.57\.\*\|0\.58\.\*\|0\.59\.\*/);
    expect(releaseJob).toContain('0.56');
    expect(releaseJob).not.toContain('--sfx');
    expect(releaseJob).not.toContain('p7zip-full');
  });

  it('ставит nsis и MinGW-w64 при --installer и передаёт необязательный DCS_SIGN_CMD', () => {
    expect(releaseJob).toContain('sudo apt-get install -y nsis');
    expect(releaseJob).toContain('g++-mingw-w64-x86-64');
    expect(releaseJob).toContain('DCS_SIGN_CMD: ${{ secrets.DCS_SIGN_CMD }}');
    expect(releaseJob.indexOf('DCS_SIGN_CMD')).toBeLessThan(
      releaseJob.indexOf('node scripts/release.mjs --kits $installer_flag'),
    );
  });

  it('прикладывает setup.exe к Release, если он собран', () => {
    expect(releaseJob).toContain('dcs-*-win-x64-setup.exe');
    expect(releaseJob).toContain('compgen -G');
    expect(releaseJob).toContain('assets+=(dist/dcs-*-win-x64-setup.exe)');
  });
});

describe('release.mjs: setup.exe входит в SHA256SUMS до подписи', () => {
  it('требует --kits, собирает установщик и добавляет путь в artifactPaths', () => {
    expect(releaseScript).toContain("process.argv.includes('--installer')");
    expect(releaseScript).toContain('--installer требует --kits');
    expect(releaseScript).toContain('--sfx удалён');
    expect(releaseScript).not.toContain('buildWindowsSfx');
    expect(releaseScript).toContain('buildWindowsInstaller(');
    expect(releaseScript).toContain('artifactPaths.push(installerReport.path)');
    expect(releaseScript).toContain('win-x64-setup.exe');
    expect(releaseScript.indexOf('buildWindowsInstaller(')).toBeLessThan(
      releaseScript.indexOf('const sums = formatSha256Sums(artifactPaths)'),
    );
  });
});

describe('portable.yml: job smoke-installer проверяет установщик на Windows', () => {
  const job = jobBlock(portable, 'smoke-installer');

  it('windows-latest, зависит от build и укладывается в 30 минут', () => {
    expect(job).toContain('runs-on: windows-latest');
    expect(job).toContain('needs: build');
    expect(job).toMatch(/timeout-minutes: 30\b/);
  });

  it('скачивает setup.exe и ставит его тихо через /S с ожиданием и дедлайном', () => {
    expect(job).toContain('actions/checkout@');
    expect(job).toContain('actions/download-artifact@');
    expect(job).toContain('name: portable-kits');
    expect(job).toContain('dcs-*-win-x64-setup.exe');
    expect(job).toContain("-Filter 'dcs-*-win-x64-setup.exe'");
    expect(job).toContain("ArgumentList '/S'");
    expect(job).toContain('Start-Process');
    expect(job).toContain('WaitForExit');
    expect(job).toMatch(/taskkill.*\/T.*\/F/);
  });

  it('проверяет установленный app, версию, отсутствие data/ и uninstall.exe', () => {
    for (const file of [
      'server.js',
      'launcher.mjs',
      'runtime\\node.exe',
      'start.cmd',
      'package.json',
      'lan-access.cmd',
      'uninstall.exe',
      'dcs-tray.exe',
    ]) {
      expect(job, file).toContain(file);
    }
    expect(job).toContain('$env:LOCALAPPDATA');
    expect(job).toContain('DigitalCharsheets');
    expect(job).toContain('ConvertFrom-Json');
    expect(job).toContain('throw "установщик создал ${data}');
    expect(job).not.toContain('создал $data:');
    expect(job).toContain('win-x64-setup$');
  });

  it('проверяет ярлыки «Пуск»/рабочий стол, автозапуск выкл и запись HKCU Uninstall', () => {
    expect(job).toContain('WScript.Shell');
    expect(job).toContain('CreateShortcut');
    expect(job).toContain('Digital Character Sheets.lnk');
    expect(job).toContain("GetFolderPath('Programs')");
    expect(job).toContain("GetFolderPath('Desktop')");
    expect(job).toContain("GetFolderPath('Startup')");
    expect(job).toContain('lan-access.cmd');
    expect(job).toContain('автозапуск создан по умолчанию');
    for (const field of [
      'DisplayName',
      'DisplayVersion',
      'Publisher',
      'DisplayIcon',
      'InstallLocation',
      'UninstallString',
      'NoModify',
      'NoRepair',
    ]) {
      expect(job, field).toContain(field);
    }
    expect(job).toContain(
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DigitalCharsheets',
    );
  });

  it('гоняет kit-smoke из checkout через runtime установленного app', () => {
    expect(job).toContain('scripts\\kit-smoke.mjs');
    expect(job).toContain('--app-dir');
    expect(job).toContain('--node');
    expect(job).toContain('runtime\\node.exe');
    expect(job).toContain('$LASTEXITCODE');
    expect(job).not.toMatch(/\bnpm\b/);
  });

  it('проверяет обновление поверх установки, тихое удаление /S и сохранность data/', () => {
    expect(job).toContain('Verify update over the existing install keeps data');
    expect(job).toContain('smoke-keep.txt');
    expect(job).toContain(
      'Uninstall silently and verify app and shortcuts removed, data kept',
    );
    expect(job).toContain('NSIS-деинсталлятор копирует себя');
    expect(job).toContain('$sentinel');
    expect(job).toContain('деинсталлятор удалил data/');
    expect(job).toContain('после деинсталляции осталось');
  });

  it('грузит логи при failure и чистит app/ярлыки/реестр в любом случае', () => {
    expect(job).toMatch(/if: failure\(\)/);
    expect(job).toContain('l2-installer-smoke');
    expect(job).toContain('smoke-logs/');
    expect(job).toMatch(/if: always\(\)/);
    expect(job).toContain('Remove-Item');
    expect(job).toContain('DigitalCharsheets');
    expect(job).toContain('Cleanup installed app, shortcuts and registry');
  });

  it('не содержит устаревших SFX-хуков', () => {
    expect(portable).not.toContain('smoke-sfx');
    expect(portable).not.toContain('DCS_SFX_NO_START');
    expect(portable).not.toContain('7zSD');
    expect(releaseScript).not.toContain('DCS_7ZA');
  });
});

describe('docs: L2 installer и его проверки описаны', () => {
  it('docs/testing.md описывает smoke-installer, /S, uninstall.exe и data', () => {
    for (const token of [
      'smoke-installer',
      'windows-latest',
      'setup.exe',
      '/S',
      'uninstall.exe',
      'data/',
      'l2-installer-smoke',
      'lan-access.cmd',
      '--installer',
      'DCS_SIGN_CMD',
    ]) {
      expect(testing, token).toContain(token);
    }
  });

  it('docs/lan.md описывает установщик, ярлыки, удаление и LAN-помощник', () => {
    for (const token of [
      'dcs-<version>-win-x64-setup.exe',
      'Windows installer',
      'Start Menu',
      'uninstall.exe',
      'lan-access.cmd',
      '%LOCALAPPDATA%\\DigitalCharsheets\\data',
      'smoke-installer',
    ]) {
      expect(lan, token).toContain(token);
    }
  });

  it('docs/deployment.md описывает --installer, setup.exe и DCS_SIGN_CMD', () => {
    for (const token of [
      '--installer',
      'dcs-<version>-win-x64-setup.exe',
      'DCS_SIGN_CMD',
      'nsis',
      'mac-x64',
      'SHA256SUMS',
    ]) {
      expect(deployment, token).toContain(token);
    }
  });

  it('README и scripts/l2/README.md описывают Windows installer', () => {
    for (const token of ['setup.exe', 'Windows']) {
      expect(readme, token).toContain(token);
    }
    for (const token of [
      'build-windows-installer.mjs',
      '--installer',
      'lan-access.cmd',
      'DCS_SIGN_CMD',
      'uninstall.exe',
      'smoke-installer',
      'nsis',
    ]) {
      expect(l2Readme, token).toContain(token);
    }
  });
});
