import { describe, expect, it } from 'vitest';

import { readRepoFile as read } from '@tests/support/ci-workflow';

/**
 * ─── LANDMARK: WINTRAY RELEASE INTEGRATION ─────────────────────────────────
 * Нативный трей входит в поставку: `release --kits` собирает dcs-tray.exe
 * до комплектов и кладёт его только в win-x64 kit; установщик требует файл в
 * комплекте; Windows-smoke запускает tray-smoke; MinGW-w64 ставится в обоих
 * Linux-контурах; статический runtime отражён в THIRD-PARTY-NOTICES.
 */

const releaseScript = read('scripts/release.mjs');
const runtime = read('scripts/release/runtime.mjs');
const installer = read('scripts/l2/build-windows-installer.mjs');
const builder = read('scripts/wintray/build-wintray.mjs');
const notices = read('THIRD-PARTY-NOTICES.md');
const deployment = read('docs/deployment.md');
const testing = read('docs/testing.md');
const portable = read('.github/workflows/portable.yml');
const release = read('.github/workflows/release.yml');
const ci = read('.github/workflows/ci.yml');

describe('release --kits: сборка dcs-tray.exe и win-x64 kit', () => {
  it('release.mjs собирает трей до buildKits и передаёт trayExe', () => {
    expect(releaseScript).toContain('scripts/wintray/build-wintray.mjs');
    expect(releaseScript).toContain("'dcs-tray.exe'");
    expect(releaseScript).toContain('trayExe: trayExePath');
    expect(releaseScript.indexOf('build-wintray.mjs')).toBeLessThan(
      releaseScript.indexOf('trayExe: trayExePath'),
    );
    expect(releaseScript).toContain('if (withKits)');
    expect(releaseScript).toContain('if (trayBuild.status !== 0)');
  });

  it('runtime.mjs требует trayExe для win-x64 и копирует только туда', () => {
    expect(runtime).toContain('trayExe');
    expect(runtime).toContain("target === 'win-x64'");
    expect(runtime).toContain("join(kitDir, 'dcs-tray.exe')");
    expect(runtime).toContain('win-x64 kit: не передан trayExe');
    expect(runtime).toContain('win-x64 kit: нет собранного dcs-tray.exe');
    expect(runtime).toContain('tray:');
  });

  it('build-wintray.mjs собирает PE без внешнего runtime и проверяет его', () => {
    expect(builder).toContain('x86_64-w64-mingw32-g++');
    expect(builder).toContain("'-mwindows'");
    expect(builder).toContain("'-static'");
    expect(builder).toContain('verify-pe.mjs');
    expect(builder).not.toContain('npm install');
  });

  it('установщик требует dcs-tray.exe в комплекте', () => {
    expect(installer).toContain("'dcs-tray.exe'");
    expect(installer).toMatch(/REQUIRED_KIT_FILES = \[[\s\S]*'dcs-tray\.exe'/);
  });

  it('Windows-smoke запускает tray-smoke из распакованного kit', () => {
    expect(portable).toContain('scripts\\tray-smoke.mjs');
    expect(portable).toContain('tray-smoke-win-x64.log');
    expect(portable).toContain('g++-mingw-w64-x86-64');
  });

  it('release.yml ставит MinGW-w64 для --installer', () => {
    expect(release).toContain('g++-mingw-w64-x86-64');
    expect(release).toContain('sudo apt-get install -y nsis');
  });

  it('ci.yml verify ставит MinGW-w64, чтобы нативные тесты трея не пропускались', () => {
    expect(ci).toContain('g++-mingw-w64-x86-64');
    expect(ci).toContain('npm run verify');
  });
});

describe('docs и лицензии: трей отражён в поставке', () => {
  it('deployment.md: dcs-tray.exe в win-x64 kit, MinGW-w64 и отсутствие в L0/mac/linux', () => {
    expect(deployment).toContain('dcs-tray.exe');
    expect(deployment).toContain('g++-mingw-w64-x86-64');
    expect(deployment).toMatch(/never carry\s+`dcs-tray\.exe`/);
  });

  it('testing.md: tray-smoke и его проверки', () => {
    expect(testing).toContain('scripts/tray-smoke.mjs');
    expect(testing).toContain('What tray-smoke checks');
    expect(testing).toContain('MainWindowHandle = 0');
    expect(testing).toContain('shutdown.fallback');
  });

  it('THIRD-PARTY-NOTICES: статический MinGW-w64 runtime (libgcc/libstdc++)', () => {
    expect(notices).toContain('MinGW-w64 runtime');
    expect(notices).toContain('libgcc');
    expect(notices).toContain('libstdc++');
    expect(notices).toContain('GCC Runtime Library Exception');
    expect(notices).toContain('dcs-tray.exe');
  });
});
