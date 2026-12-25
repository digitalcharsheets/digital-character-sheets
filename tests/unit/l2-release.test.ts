import { describe, expect, it } from 'vitest';

import { jobBlock, readRepoFile as read } from '@tests/support/ci-workflow';

/**
 * ─── LANDMARK: L2 RELEASE INTEGRATION TESTS ────────────────────────────────
 * L2 Windows в контурах сборки: `portable.yml` ставит `nsis` и MinGW-w64,
 * собирает `setup.exe` тем же `release --kits --installer` до `SHA256SUMS`,
 * кладёт его в `portable-kits` и запускает `smoke-installer` на windows-latest
 * (сценарий `scripts/l2/installer-smoke.ps1`). `release.yml` включает
 * `--installer` только для stable 0.57.0+, прикладывает setup.exe к Release и
 * передаёт необязательный `DCS_SIGN_CMD`; `release.mjs` добавляет setup.exe в
 * SHA256SUMS до подписи. Job и сценарий smoke проверяются в
 * `l2-installer-smoke.test.ts`.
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

describe('portable.yml: smoke-installer запускает Windows-сценарий', () => {
  const job = jobBlock(portable, 'smoke-installer');

  it('windows-latest, зависит от build и укладывается в 30 минут', () => {
    expect(job).toContain('runs-on: windows-latest');
    expect(job).toContain('needs: build');
    expect(job).toMatch(/timeout-minutes: 30\b/);
  });

  it('скачивает portable-kits и вызывает scripts/l2/installer-smoke.ps1 с логами', () => {
    expect(job).toContain('actions/checkout@');
    expect(job).toContain('actions/download-artifact@');
    expect(job).toContain('name: portable-kits');
    expect(job).toContain('path: portable-kits');
    expect(job).toContain(
      './scripts/l2/installer-smoke.ps1 -LogDir smoke-logs',
    );
    expect(job).toMatch(/timeout-minutes: 25\b/);
    // Сценарий сам находит setup.exe в portable-kits и сам делает уборку.
    expect(job).not.toMatch(/\bnpm\b/);
  });

  it('грузит логи при failure и чистит следы установки в любом случае', () => {
    expect(job).toMatch(/if: failure\(\)/);
    expect(job).toContain('name: l2-installer-smoke');
    expect(job).toContain('smoke-logs/');
    expect(job).toMatch(/if: always\(\)/);
    expect(job).toContain('Cleanup installed app, shortcuts and registry');
    expect(job).toContain('Remove-Item');
    expect(job).toContain('DigitalCharsheets');
  });

  it('не содержит устаревших SFX-хуков', () => {
    expect(portable).not.toContain('smoke-sfx');
    expect(portable).not.toContain('DCS_SFX_NO_START');
    expect(portable).not.toContain('7zSD');
    expect(releaseScript).not.toContain('DCS_7ZA');
  });
});

describe('docs: L2 installer и его проверки описаны', () => {
  it('docs/testing.md описывает smoke-installer, /S, uninstall.exe, обновление и data', () => {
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
      'scripts/l2/installer-smoke.ps1',
      '--report-running',
      'app.staging',
      'app.old',
      'desktop.json',
      'smoke-keep.txt',
      'portable-keep.txt',
      '--uninstall-data',
      'desktop-uninstall.mjs',
      'data-move.json',
      'smoke-backup-keep.txt',
      'final backup',
      'InstallerLanguage',
      '--lang',
      'seeding',
    ]) {
      expect(testing, token).toContain(token);
    }
  });

  it('docs/lan.md описывает установщик, трей-ярлыки, обновление, удаление и LAN', () => {
    for (const token of [
      'dcs-<version>-win-x64-setup.exe',
      'Windows installer',
      'Start Menu',
      'uninstall.exe',
      'lan-access.cmd',
      '%LOCALAPPDATA%\\DigitalCharsheets\\data',
      'smoke-installer',
      'scripts/l2/installer-smoke.ps1',
      'dcs-tray.exe',
      '--background',
      '--allow-lan',
      '--report-running',
      'app.staging',
      'app.old',
      'desktop.json',
      'Startup',
      '--uninstall-data',
      'desktop-uninstall.mjs',
      'data-move.json',
      '--remove-lan',
      'final backup',
      'InstallerLanguage',
      '--lang',
      'MUI_LANGDLL',
      'language: "auto"',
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

  it('README и scripts/l2/README.md описывают Windows installer и этапы 5–6', () => {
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
      'dcs-tray.exe',
      '--background',
      '--allow-lan',
      '--report-running',
      'app.staging',
      'app.old',
      'installer-smoke.ps1',
      'desktop-uninstall.mjs',
      '--uninstall-data',
      'data-move.json',
      'финальный бэкап',
      'InstallerLanguage',
      'MUI_LANGDLL',
      '--lang',
    ]) {
      expect(l2Readme, token).toContain(token);
    }
  });
});
