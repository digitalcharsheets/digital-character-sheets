import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * ─── LANDMARK: L2 RELEASE INTEGRATION TESTS ────────────────────────────────
 * L2 Windows SFX в контурах сборки: `portable.yml` собирает `.exe` из
 * win-x64-комплекта и кладёт его в артефакт; `release.yml` включает `--sfx`
 * только для stable 0.57.0+ и прикладывает `.exe` к Release; `release.mjs`
 * добавляет SFX в SHA256SUMS до подписи.
 */

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

function read(relative: string): string {
  return fs.readFileSync(path.join(ROOT, ...relative.split('/')), 'utf8');
}

function jobBlock(workflow: string, job: string): string {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === `  ${job}:`);
  expect(start, `в workflow нет job «${job}»`).toBeGreaterThanOrEqual(0);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^ {0,2}[A-Za-z_][\w-]*:/.test(line));
  return [lines[start], ...(end === -1 ? rest : rest.slice(0, end))].join('\n');
}

const portable = read('.github/workflows/portable.yml');
const release = read('.github/workflows/release.yml');
const releaseScript = read('scripts/release.mjs');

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
