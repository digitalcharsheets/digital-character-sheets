import { describe, expect, it } from 'vitest';

import { jobBlock, readRepoFile as read } from '@tests/support/ci-workflow';

/**
 * ─── LANDMARK: L2 RELEASE INTEGRATION TESTS ────────────────────────────────
 * L2 Windows SFX в контурах сборки: `portable.yml` собирает `.exe` из
 * win-x64-комплекта, кладёт его в артефакт и запускает `smoke-sfx` на
 * windows-latest (headless-установка + kit-smoke против установленного app);
 * `release.yml` включает `--sfx` только для stable 0.57.0+ и прикладывает
 * `.exe` к Release; `release.mjs` добавляет SFX в SHA256SUMS до подписи.
 */

const portable = read('.github/workflows/portable.yml');
const release = read('.github/workflows/release.yml');
const releaseScript = read('scripts/release.mjs');
const testing = read('docs/testing.md');
const lan = read('docs/lan.md');
const l2Readme = read('scripts/l2/README.md');

describe('portable.yml: L2 Windows SFX собирается в build', () => {
  const build = jobBlock(portable, 'build');

  it('запускает сборщик SFX после проверки SHA256SUMS и до выгрузки', () => {
    expect(build).toContain('node scripts/l2/build-windows-sfx.mjs');
    expect(
      build.indexOf('node scripts/l2/build-windows-sfx.mjs'),
    ).toBeGreaterThan(build.indexOf('sha256sum -c SHA256SUMS'));
    expect(build.indexOf('node scripts/l2/build-windows-sfx.mjs')).toBeLessThan(
      build.indexOf('actions/upload-artifact@'),
    );
  });

  it('кладёт .exe в артефакт portable-kits', () => {
    expect(build).toContain('dist/dcs-*-win-x64-sfx.exe');
    expect(build).toContain('if-no-files-found: error');
  });
});

describe('release.yml: L2 SFX только в stable 0.57.0+', () => {
  const releaseJob = jobBlock(release, 'release');

  it('передаёт --sfx для 0.57+ и не передаёт его для 0.56.x', () => {
    expect(releaseJob).toContain('sfx_flag="--sfx"');
    expect(releaseJob).toContain('node scripts/release.mjs --kits $sfx_flag');
    expect(releaseJob).toMatch(/0\.57\.\*\|0\.58\.\*\|0\.59\.\*/);
    expect(releaseJob).toContain('0.56');
    expect(releaseJob).not.toContain('node scripts/release.mjs --kits --sfx');
  });

  it('прикладывает .exe к Release, если он собран', () => {
    expect(releaseJob).toContain('dcs-*-win-x64-sfx.exe');
    expect(releaseJob).toContain('compgen -G');
    expect(releaseJob).toContain('assets+=(dist/dcs-*-win-x64-sfx.exe)');
  });
});

describe('release.mjs: --sfx входит в SHA256SUMS до подписи', () => {
  it('требует --kits, собирает SFX и добавляет путь в artifactPaths', () => {
    expect(releaseScript).toContain("process.argv.includes('--sfx')");
    expect(releaseScript).toContain('--sfx требует --kits');
    expect(releaseScript).toContain('buildWindowsSfx(');
    expect(releaseScript).toContain('artifactPaths.push(sfxReport.path)');
    expect(releaseScript.indexOf('buildWindowsSfx(')).toBeLessThan(
      releaseScript.indexOf('const sums = formatSha256Sums(artifactPaths)'),
    );
  });
});

describe('portable.yml: job smoke-sfx проверяет установленный L2 на Windows', () => {
  const sfx = jobBlock(portable, 'smoke-sfx');

  it('windows-latest, зависит от build и укладывается в 25–30 минут', () => {
    expect(sfx).toContain('runs-on: windows-latest');
    expect(sfx).toContain('needs: build');
    expect(sfx).toMatch(/timeout-minutes: (?:2[5-9]|30)\b/);
  });

  it('скачивает portable-kits и запускает SFX через -y с ожиданием и дедлайном', () => {
    expect(sfx).toContain('actions/checkout@');
    expect(sfx).toContain('actions/download-artifact@');
    expect(sfx).toContain('name: portable-kits');
    expect(sfx).toContain('dcs-*-win-x64-sfx.exe');
    expect(sfx).toMatch(/DCS_SFX_NO_START:\s*'1'/);
    // 7zSD — GUI-приложение: Start-Process + WaitForExit с дедлайном, иначе
    // ошибка/диалог инсталлятора может повиснуть до timeout job.
    expect(sfx).toContain('Start-Process');
    expect(sfx).toContain("'-y'");
    expect(sfx).toContain('WaitForExit');
    expect(sfx).toMatch(/taskkill.*\/T.*\/F|Stop-Process/);
  });

  it('проверяет файлы установленного app, версию и отсутствие data/', () => {
    for (const file of [
      'launcher.mjs',
      'runtime\\node.exe',
      'start.cmd',
      'package.json',
    ]) {
      expect(sfx, file).toContain(file);
    }
    expect(sfx).toContain('$env:LOCALAPPDATA');
    expect(sfx).toContain('DigitalCharsheets');
    expect(sfx).toContain('ConvertFrom-Json');
    expect(sfx).toContain('version');
    expect(sfx).toContain("'data'");
  });

  it('гоняет kit-smoke из checkout через runtime установленного app', () => {
    expect(sfx).toContain('scripts\\kit-smoke.mjs');
    expect(sfx).toContain('--app-dir');
    expect(sfx).toContain('--node');
    expect(sfx).toContain('runtime\\node.exe');
    expect(sfx).toContain('$LASTEXITCODE');
    expect(sfx).not.toMatch(/\bnpm\b/);
  });

  it('грузит логи при failure и чистит %LOCALAPPDATA% в любом случае', () => {
    expect(sfx).toMatch(/if: failure\(\)/);
    expect(sfx).toContain('l2-sfx-smoke');
    expect(sfx).toContain('smoke-logs/');
    expect(sfx).toMatch(/if: always\(\)/);
    expect(sfx).toContain('Remove-Item');
    expect(sfx).toContain('DigitalCharsheets');
  });
});

describe('docs: L2 SFX smoke и headless-установка описаны', () => {
  it('docs/testing.md описывает job smoke-sfx, -y и headless-хук', () => {
    for (const token of [
      'smoke-sfx',
      'windows-latest',
      'DCS_SFX_NO_START',
      'Start-Process',
      'l2-sfx-smoke',
    ]) {
      expect(testing, token).toContain(token);
    }
  });

  it('docs/lan.md описывает headless-установку и CI-проверку SFX', () => {
    for (const token of ['DCS_SFX_NO_START', 'smoke-sfx']) {
      expect(lan, token).toContain(token);
    }
  });

  it('scripts/l2/README.md описывает smoke-sfx, -y и DCS_SFX_NO_START', () => {
    for (const token of ['smoke-sfx', 'DCS_SFX_NO_START', '-y']) {
      expect(l2Readme, token).toContain(token);
    }
  });
});
