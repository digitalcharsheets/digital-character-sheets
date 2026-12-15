import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import {
  appendNodeNotice,
  ensureRuntime,
  formatSha256Sums,
  loadRuntimeManifest,
  NODE_NOTICE_HEADING,
  nodeNoticeSection,
  RUNTIME_MANIFEST_FILE,
  runtimeArchiveUrl,
  RuntimeError,
  sha256File,
  validateRuntimeManifest,
} from '../../scripts/release/runtime.mjs';

/**
 * ─── LANDMARK: L1 RUNTIME ──────────────────────────────────────────────────
 * Манифест рантайма — граница доверия (версия, https-URL, SHA-256) и источник
 * путей для `ensureRuntime`. Здесь проверяются закреплённые значения
 * `scripts/runtime.json`, отказ на испорченном манифесте, раздел Node.js в
 * NOTICE, формат `SHA256SUMS` и то, что `release.mjs` действительно зовёт
 * `buildKits` до `SHA256SUMS`.
 *
 * Скачивание/распаковка рантайма (tar.gz/zip, кэш, SHA-256) — в
 * `kit-runtime.test.ts`; сборка комплектов — в `kit-build.test.ts` и
 * `kit-zip.test.ts`. Реальный Node.js в unit-тестах не скачивается.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const VERSION = '1.2.3';

const NOTICE_FIXTURE = [
  'Digital Character Sheets',
  'Copyright (c) 2026 OtherSelf and Ruslan Komlev (ThFree)',
  '',
  'Scope',
  '-----',
  'The MIT license in LICENSE covers the source code of this repository.',
  '',
].join('\n');

const temps: string[] = [];

afterAll(() => {
  for (const dir of temps.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir(prefix = 'dcs-runtime-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

function sha256Of(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

const MINI_MANIFEST = {
  version: VERSION,
  base: 'https://nodejs.org/dist',
  targets: {
    'linux-x64': {
      archive: `node-v${VERSION}-linux-x64.tar.gz`,
      sha256: 'a'.repeat(64),
      nodePath: `node-v${VERSION}-linux-x64/bin/node`,
    },
  },
};

describe('runtime.json: закреплённый Node.js', () => {
  it('фиксирует Node 24.24.0, https-базу и три target без mac-x64', () => {
    const manifest = loadRuntimeManifest(ROOT);
    expect(manifest.version).toBe('24.24.0');
    expect(manifest.base).toBe('https://nodejs.org/dist');
    expect(Object.keys(manifest.targets)).toEqual([
      'win-x64',
      'mac-arm64',
      'linux-x64',
    ]);
    expect(manifest.targets['win-x64']).toEqual({
      archive: 'node-v24.24.0-win-x64.zip',
      sha256:
        '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc',
      nodePath: 'node-v24.24.0-win-x64/node.exe',
    });
    expect(manifest.targets['mac-arm64']).toEqual({
      archive: 'node-v24.24.0-darwin-arm64.tar.gz',
      sha256:
        'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14',
      nodePath: 'node-v24.24.0-darwin-arm64/bin/node',
    });
    expect(manifest.targets['linux-x64']).toEqual({
      archive: 'node-v24.24.0-linux-x64.tar.xz',
      sha256:
        'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17',
      nodePath: 'node-v24.24.0-linux-x64/bin/node',
    });
    expect(manifest.targets['mac-x64']).toBeUndefined();

    expect(runtimeArchiveUrl(manifest, 'win-x64')).toBe(
      'https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip',
    );
    expect(runtimeArchiveUrl(manifest, 'mac-arm64')).toBe(
      'https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.gz',
    );
    expect(runtimeArchiveUrl(manifest, 'linux-x64')).toBe(
      'https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz',
    );
  });

  it('манифест в репозитории проходит валидацию и не мутирует вход', () => {
    const raw = JSON.parse(
      fs.readFileSync(path.join(ROOT, RUNTIME_MANIFEST_FILE), 'utf8'),
    );
    const snapshot = JSON.stringify(raw);
    const manifest = validateRuntimeManifest(raw);
    expect(manifest.version).toBe(raw.version);
    expect(JSON.stringify(raw)).toBe(snapshot);
    expect(manifest).not.toBe(raw);
  });
});

describe('runtime.json: валидация', () => {
  const repoRaw = JSON.parse(
    fs.readFileSync(path.join(ROOT, RUNTIME_MANIFEST_FILE), 'utf8'),
  );
  const clone = (): Record<string, any> => JSON.parse(JSON.stringify(repoRaw));

  const cases: Array<
    [string, (manifest: Record<string, any>) => void, RegExp]
  > = [
    ['пустая версия', (m) => (m.version = ''), /version/],
    ['http-база', (m) => (m.base = 'http://nodejs.org/dist'), /https/],
    ['base не URL', (m) => (m.base = 'nodejs.org'), /base/],
    ['пустые targets', (m) => (m.targets = {}), /targets пуст/],
    [
      'неизвестный target',
      (m) => (m.targets['solaris-x64'] = { ...m.targets['linux-x64'] }),
      /solaris-x64/,
    ],
    [
      'sha не hex',
      (m) => (m.targets['win-x64'].sha256 = 'zz'.repeat(32)),
      /sha256/,
    ],
    [
      'архив не той версии',
      (m) => (m.targets['win-x64'].archive = 'node-v24.23.0-win-x64.zip'),
      /archive/,
    ],
    [
      'win с tar-архивом',
      (m) => (m.targets['win-x64'].archive = 'node-v24.24.0-win-x64.tar.gz'),
      /archive/,
    ],
    [
      'nodePath не node.exe',
      (m) => (m.targets['win-x64'].nodePath = 'node-v24.24.0-win-x64/bin/node'),
      /nodePath/,
    ],
    [
      'nodePath с ../',
      (m) => (m.targets['linux-x64'].nodePath = '../node'),
      /nodePath/,
    ],
    [
      'архив с путём',
      (m) =>
        (m.targets['linux-x64'].archive = '../node-v24.24.0-linux-x64.tar.xz'),
      /archive/,
    ],
    [
      'target не объект',
      (m) => (m.targets['linux-x64'] = 'node'),
      /targets\["linux-x64"\]/,
    ],
  ];

  for (const [label, mutate, pattern] of cases) {
    it(`отклоняет: ${label}`, () => {
      const manifest = clone();
      mutate(manifest);
      expect(() => validateRuntimeManifest(manifest)).toThrow(pattern);
    });
  }

  it('отклоняет не-объект и пустые targets', () => {
    for (const input of [null, 'not-an-object', [], {}]) {
      expect(() => validateRuntimeManifest(input)).toThrow(RuntimeError);
    }
    expect(() => validateRuntimeManifest({ ...clone(), targets: {} })).toThrow(
      /targets пуст/,
    );
  });

  it('loadRuntimeManifest: нет файла и битый JSON — понятные ошибки', () => {
    const emptyRoot = tempDir('dcs-runtime-root-');
    expect(() => loadRuntimeManifest(emptyRoot)).toThrow(/runtime\.json/);
    fs.mkdirSync(path.join(emptyRoot, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(emptyRoot, 'scripts/runtime.json'), '{ broken');
    expect(() => loadRuntimeManifest(emptyRoot)).toThrow(/JSON/);
  });

  it('ensureRuntime: неизвестный target — ошибка со списком доступных', async () => {
    const manifest = validateRuntimeManifest(MINI_MANIFEST);
    await expect(
      ensureRuntime('mac-x64', { cacheDir: tempDir(), manifest }),
    ).rejects.toThrow(/неизвестный target "mac-x64".*linux-x64/);
  });
});

describe('NOTICE: раздел Node.js', () => {
  const manifest = validateRuntimeManifest(MINI_MANIFEST);

  it('nodeNoticeSection: версия, URL, runtime/LICENSE и MIT', () => {
    const section = nodeNoticeSection(manifest);
    expect(section.startsWith(`${NODE_NOTICE_HEADING}\n`)).toBe(true);
    expect(section).toContain(`version ${VERSION}`);
    expect(section).toContain(`https://nodejs.org/dist/v${VERSION}/`);
    expect(section).toContain('runtime/LICENSE');
    expect(section).toContain('MIT');
    expect(section.endsWith('\n')).toBe(true);
  });

  it('appendNodeNotice: дописывает раздел и не дублирует его', () => {
    const once = appendNodeNotice(NOTICE_FIXTURE, manifest);
    expect(once).toContain('Copyright (c) 2026');
    expect(once).toContain('The MIT license in LICENSE');
    expect(
      once.match(new RegExp(`^${NODE_NOTICE_HEADING}$`, 'gm')),
    ).toHaveLength(1);
    expect(once.endsWith('\n')).toBe(true);

    const twice = appendNodeNotice(once, manifest);
    expect(twice).toBe(once);
    expect(appendNodeNotice('', manifest).startsWith(NODE_NOTICE_HEADING)).toBe(
      true,
    );
  });
});

describe('formatSha256Sums и release.mjs: --kits', () => {
  it('formatSha256Sums: sha256sum-формат, порядок и завершающий перевод строки', () => {
    const dir = tempDir('dcs-sums-');
    const first = path.join(dir, 'dcs-1.0.0-node.tar.gz');
    const second = path.join(dir, 'dcs-1.0.0-linux-x64.tar.gz');
    fs.writeFileSync(first, 'one');
    fs.writeFileSync(second, 'two');
    expect(sha256File(first)).toBe(sha256Of('one'));
    const sums = formatSha256Sums([first, second]);
    expect(sums.endsWith('\n')).toBe(true);
    expect(sums.trimEnd().split('\n')).toEqual([
      `${sha256Of('one')}  dcs-1.0.0-node.tar.gz`,
      `${sha256Of('two')}  dcs-1.0.0-linux-x64.tar.gz`,
    ]);
    expect(() => formatSha256Sums([])).toThrow(/пустой список/);
  });

  it('release.mjs: --kits, --runtime-cache и сборка до SHA256SUMS', () => {
    const source = fs.readFileSync(
      path.join(ROOT, 'scripts/release.mjs'),
      'utf8',
    );
    expect(source).toContain(
      "const withKits = process.argv.includes('--kits')",
    );
    expect(source).toContain("optionValue('--runtime-cache')");
    expect(source).toContain('process.env.RUNTIME_CACHE?.trim()');
    expect(source).toContain('buildKits');
    expect(source).toContain('formatSha256Sums(artifactPaths)');

    // Манифест проверяется до `next build`/очистки dist: опечатка в SHA-256
    // не должна стоить прошлых архивов.
    const manifestCheck = source.indexOf('loadRuntimeManifest(root)');
    const distReset = source.indexOf(
      'rmSync(distDir, { recursive: true, force: true })',
    );
    expect(manifestCheck).toBeGreaterThan(-1);
    expect(manifestCheck).toBeLessThan(distReset);

    // L0-архивы → комплекты → SHA256SUMS; в сумму идут все артефакты.
    const artifacts = source.indexOf(
      'const artifactPaths = [tarPath, zipPath]',
    );
    const build = source.indexOf('kitReport = await buildKits(');
    const sums = source.indexOf('const sums = formatSha256Sums(artifactPaths)');
    const sumsFile = source.indexOf(
      "const sumsPath = join(distDir, 'SHA256SUMS')",
    );
    expect(artifacts).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(artifacts);
    expect(sums).toBeGreaterThan(build);
    expect(sumsFile).toBeGreaterThan(sums);
    expect(source).toContain(
      'for (const archive of kitReport.archives) artifactPaths.push(archive.path);',
    );
    expect(
      source,
      'размеры печатаются по всем артефактам, включая kit',
    ).toContain('for (const file of artifactPaths)');
  });
});
