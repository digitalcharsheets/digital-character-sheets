import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  buildKits,
  NODE_NOTICE_HEADING,
} from '../../scripts/release/runtime.mjs';
import {
  cleanupTemps,
  FOLDER,
  hasTar,
  makeStage,
  makeTarRuntime,
  manifestFor,
  modeOf,
  noNetwork,
  NOTICE_FIXTURE,
  seedCache,
  snapshotTree,
  tempDir,
  VERSION,
} from '../support/kit-fixtures';

/**
 * ─── LANDMARK: L1 KIT BUILD ────────────────────────────────────────────────
 * `buildKits` собирает linux-x64-комплект из L0-stage и закреплённого
 * рантайма. Проверяется то, что легко сломать незаметно: stage не мутируется,
 * `.git`, `data` и старый `runtime/` не попадают в комплект, `start.cmd` в
 * комплекте — CRLF (исходник — LF), `runtime/node`/`start.sh`/`start.command`
 * — 0755, `NOTICE` получает раздел Node.js, `runtime/README.txt` — версию/URL/
 * SHA-256, а tar.gz раскладывается от корня `dcs-<ver>-<target>/`.
 *
 * Реальный Node.js не нужен: рантайм — крошечный tar.gz с фейковым `node`;
 * архивы заранее лежат в кэше, сеть не вызывается. zip-комплекты — в
 * `kit-zip.test.ts`.
 */

afterAll(cleanupTemps);

describe.skipIf(!hasTar)(
  'buildKits: linux-x64 на фейковом stage (нужен tar)',
  () => {
    it('собирает комплект, не мутирует stage и сохраняет раскладку архива', async () => {
      const stage = makeStage();
      const before = snapshotTree(stage);
      const distDir = path.join(tempDir('dcs-kit-dist-'), 'dist');
      const cacheDir = tempDir('dcs-kit-cache-');
      const linux = makeTarRuntime('linux-x64');
      seedCache(cacheDir, [linux]);
      const manifest = manifestFor([linux]);

      const report = await buildKits({
        root: tempDir('dcs-kit-root-'),
        stageDir: stage,
        distDir,
        folder: FOLDER,
        version: VERSION,
        targets: ['linux-x64'],
        cacheDir,
        manifest,
        fetchImpl: noNetwork,
      });

      expect(report.targets).toEqual(['linux-x64']);
      expect(report.archives).toHaveLength(1);
      expect(report.archives[0]).toMatchObject({
        target: 'linux-x64',
        format: 'tar.gz',
        root: `${FOLDER}-linux-x64`,
        file: `${FOLDER}-linux-x64.tar.gz`,
        path: path.join(distDir, `${FOLDER}-linux-x64.tar.gz`),
      });
      expect(fs.existsSync(report.archives[0].path)).toBe(true);
      expect(fs.statSync(report.archives[0].path).size).toBe(
        report.archives[0].size,
      );
      expect(
        fs.readdirSync(distDir).sort(),
        'в dist только этот комплект и его архив',
      ).toEqual([`${FOLDER}-linux-x64`, `${FOLDER}-linux-x64.tar.gz`]);

      const kitDir = path.join(distDir, `${FOLDER}-linux-x64`);
      expect(report.kits[0].dir).toBe(kitDir);
      // runtime/ в комплекте — только наш: STALE из stage не переживает копию.
      expect(fs.existsSync(path.join(kitDir, 'runtime/STALE.txt'))).toBe(false);
      expect(fs.existsSync(path.join(kitDir, 'runtime/node'))).toBe(true);
      expect(fs.existsSync(path.join(kitDir, 'runtime/LICENSE'))).toBe(true);
      expect(fs.existsSync(path.join(kitDir, 'runtime/README.txt'))).toBe(true);
      expect(fs.existsSync(path.join(kitDir, '.git'))).toBe(false);
      expect(fs.existsSync(path.join(kitDir, 'data'))).toBe(false);
      expect(fs.readFileSync(path.join(kitDir, 'docs/lan.md'), 'utf8')).toBe(
        '# fake\n',
      );
      expect(fs.existsSync(path.join(kitDir, 'payload/asset.txt'))).toBe(true);

      // Режимы: исполняемые файлы 0755, остальное — как в stage.
      expect(modeOf(path.join(kitDir, 'runtime/node'))).toBe(0o755);
      expect(modeOf(path.join(kitDir, 'start.sh'))).toBe(0o755);
      expect(modeOf(path.join(kitDir, 'start.command'))).toBe(0o755);
      expect(modeOf(path.join(kitDir, 'runtime/LICENSE'))).toBe(0o644);
      expect(modeOf(path.join(kitDir, 'start.cmd'))).toBe(0o644);

      // start.cmd в комплекте — CRLF; исходник stage остался LF.
      const kitCmd = fs.readFileSync(path.join(kitDir, 'start.cmd'), 'utf8');
      expect(kitCmd).toBe('@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\n');
      expect(
        fs.readFileSync(path.join(stage, 'start.cmd'), 'utf8'),
      ).not.toContain('\r');

      // NOTICE: исходный текст + раздел Node.js; в stage NOTICE не тронут.
      const kitNotice = fs.readFileSync(path.join(kitDir, 'NOTICE'), 'utf8');
      expect(kitNotice).toContain('Copyright (c) 2026');
      expect(kitNotice).toContain(NODE_NOTICE_HEADING);
      expect(kitNotice).toContain(`version ${VERSION}`);
      expect(kitNotice).toContain('runtime/LICENSE');
      expect(
        kitNotice.match(new RegExp(`^${NODE_NOTICE_HEADING}$`, 'gm')),
      ).toHaveLength(1);
      expect(fs.readFileSync(path.join(stage, 'NOTICE'), 'utf8')).toBe(
        NOTICE_FIXTURE,
      );

      // runtime/README.txt: версия, URL, SHA-256, путь к бинарю и лицензии.
      const readme = fs.readFileSync(
        path.join(kitDir, 'runtime/README.txt'),
        'utf8',
      );
      expect(readme).toContain(`Node.js:  ${VERSION}`);
      expect(readme).toContain(
        `https://nodejs.org/dist/v${VERSION}/${linux.archive}`,
      );
      expect(readme).toContain(linux.sha256);
      expect(readme).toContain('runtime/node');
      expect(readme).toContain('runtime/LICENSE');
      expect(
        fs.readFileSync(path.join(kitDir, 'runtime/LICENSE'), 'utf8'),
      ).toBe('fake Node.js license for linux-x64\n');

      // Архив: все пути от корня dcs-<ver>-<target>/, .git/data не попали.
      const listed = spawnSync('tar', ['-tzf', report.archives[0].path], {
        encoding: 'utf8',
      });
      expect(listed.status, listed.stderr).toBe(0);
      const names = listed.stdout.trim().split('\n');
      const rootPrefix = `${FOLDER}-linux-x64/`;
      expect(names.length).toBeGreaterThan(8);
      for (const name of names) {
        expect(name.startsWith(rootPrefix), name).toBe(true);
        expect(name).not.toContain('/.git/');
        expect(name).not.toContain('/data/');
      }
      for (const required of [
        'runtime/node',
        'runtime/LICENSE',
        'runtime/README.txt',
        'start.sh',
        'start.cmd',
        'NOTICE',
        'server.js',
      ]) {
        expect(names).toContain(`${rootPrefix}${required}`);
      }

      // Список файлов/размеров возвращается и сходится с диском.
      expect(report.files.length).toBeGreaterThan(8);
      const runtimeFile = report.files.find(
        (file: { target: string; path: string }) =>
          file.target === 'linux-x64' && file.path === 'runtime/node',
      );
      expect(runtimeFile).toMatchObject({
        size: expect.any(Number),
        mode: 0o755,
      });
      expect(
        report.files.every(
          (file: { target: string }) => file.target === 'linux-x64',
        ),
      ).toBe(true);
      const listedFiles = report.kits[0].files.map(
        (file: { path: string }) => file.path,
      );
      expect(listedFiles).toContain('runtime/node');
      expect(listedFiles).toContain('runtime/README.txt');
      expect(listedFiles).not.toContain('.git/config');
      expect(listedFiles).not.toContain('data/secret.json');

      // Stage не изменился: ни файлов, ни содержимого, ни режимов.
      expect(snapshotTree(stage)).toEqual(before);
    });

    it('падает с понятной ошибкой, если stage неполон, и не оставляет комплект', async () => {
      const stage = makeStage();
      fs.rmSync(path.join(stage, 'launcher.mjs'));
      const distDir = path.join(tempDir('dcs-kit-dist-'), 'dist');
      const cacheDir = tempDir('dcs-kit-cache-');
      const linux = makeTarRuntime('linux-x64');
      seedCache(cacheDir, [linux]);
      const manifest = manifestFor([linux]);
      await expect(
        buildKits({
          root: tempDir('dcs-kit-root-'),
          stageDir: stage,
          distDir,
          folder: FOLDER,
          version: VERSION,
          targets: ['linux-x64'],
          cacheDir,
          manifest,
          fetchImpl: noNetwork,
        }),
      ).rejects.toThrow(/launcher\.mjs/);
      expect(fs.existsSync(distDir)).toBe(false);
    });

    it('неизвестный target в targets отвергается до создания каталогов', async () => {
      const stage = makeStage();
      const distDir = path.join(tempDir('dcs-kit-dist-'), 'dist');
      const linux = makeTarRuntime('linux-x64');
      await expect(
        buildKits({
          root: tempDir('dcs-kit-root-'),
          stageDir: stage,
          distDir,
          folder: FOLDER,
          version: VERSION,
          targets: ['linux-x64', 'mac-x64'],
          cacheDir: tempDir('dcs-kit-cache-'),
          manifest: manifestFor([linux]),
          fetchImpl: noNetwork,
        }),
      ).rejects.toThrow(/неизвестный target "mac-x64"/);
      expect(fs.existsSync(distDir)).toBe(false);
    });
  },
);
