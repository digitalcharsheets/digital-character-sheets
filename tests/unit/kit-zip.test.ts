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
  hasPython3,
  hasTar,
  inspectZip,
  makeStage,
  makeTarRuntime,
  makeZipRuntime,
  manifestFor,
  modeOf,
  seedCache,
  snapshotTree,
  tempDir,
  VERSION,
} from '../support/kit-fixtures';

/**
 * ─── LANDMARK: L1 ZIP KITS ─────────────────────────────────────────────────
 * win-x64 и mac-arm64 комплекты упаковываются в zip на Linux. Главный риск —
 * потеря Unix-режимов: без external_attr 0755 `start.command`, `start.sh` и
 * `runtime/node` после распаковки дают «permission denied» вместо запуска.
 * Поэтому здесь проверяются режимы внутри zip (через python3), CRLF в
 * `start.cmd`, корень архива `dcs-<ver>-<target>/`, NOTICE и README рантайма,
 * а также что все три комплекта собираются из одного stage и он не мутирует.
 *
 * Нужны `tar` (рантайм mac/linux и linux-архив) и `python3` (создание и
 * инспекция zip); без них тест условно пропускается с причиной в названии.
 */

afterAll(cleanupTemps);

describe.skipIf(!hasTar || !hasPython3)(
  'buildKits: win-x64 и mac-arm64, zip-режимы (нужны tar и python3)',
  () => {
    it('собирает три комплекта; zip хранит 0755, CRLF и корень архива', async () => {
      const stage = makeStage();
      const before = snapshotTree(stage);
      const distDir = path.join(tempDir('dcs-kit-dist-'), 'dist');
      const cacheDir = tempDir('dcs-kit-cache-');
      const linux = makeTarRuntime('linux-x64');
      const mac = makeTarRuntime('mac-arm64');
      const win = makeZipRuntime();
      seedCache(cacheDir, [linux, mac, win]);
      const manifest = manifestFor([win, mac, linux]);
      const trayExe = path.join(tempDir('dcs-tray-'), 'dcs-tray.exe');
      fs.writeFileSync(trayExe, 'MZfake-tray');
      const oracle = (async () => {
        throw new Error('сеть не должна вызываться');
      }) as unknown as typeof fetch;

      const report = await buildKits({
        root: tempDir('dcs-kit-root-'),
        stageDir: stage,
        distDir,
        folder: FOLDER,
        version: VERSION,
        cacheDir,
        manifest,
        fetchImpl: oracle,
        trayExe,
      });

      expect(report.targets).toEqual(['win-x64', 'mac-arm64', 'linux-x64']);
      expect(
        report.archives.map((item: { file: string }) => item.file),
      ).toEqual([
        `${FOLDER}-win-x64.zip`,
        `${FOLDER}-mac-arm64.zip`,
        `${FOLDER}-linux-x64.tar.gz`,
      ]);

      // ── win-x64: node.exe в runtime/, start.cmd с CRLF, режимы в zip ──
      const winDir = path.join(distDir, `${FOLDER}-win-x64`);
      expect(
        fs.readFileSync(path.join(winDir, 'runtime/node.exe'), 'utf8'),
      ).toBe('fake-exe');
      expect(modeOf(path.join(winDir, 'runtime/node.exe'))).toBe(0o755);
      expect(
        fs.readFileSync(path.join(winDir, 'runtime/LICENSE'), 'utf8'),
      ).toBe('fake Node.js license for win-x64');
      expect(modeOf(path.join(winDir, 'start.cmd'))).toBe(0o644);
      expect(fs.existsSync(path.join(winDir, 'runtime/node'))).toBe(false);

      const winZip = inspectZip(path.join(distDir, `${FOLDER}-win-x64.zip`));
      const winRoot = `${FOLDER}-win-x64/`;
      for (const entry of winZip) {
        expect(entry.name.startsWith(winRoot), entry.name).toBe(true);
        expect(entry.name).not.toContain('/.git/');
        expect(entry.name).not.toContain('/data/');
      }
      const winByName = new Map(winZip.map((entry) => [entry.name, entry]));
      expect(winByName.get(`${winRoot}runtime/node.exe`)?.mode).toBe(0o755);
      expect(winByName.get(`${winRoot}start.sh`)?.mode).toBe(0o755);
      expect(winByName.get(`${winRoot}start.command`)?.mode).toBe(0o755);
      expect(winByName.get(`${winRoot}start.cmd`)?.mode).toBe(0o644);
      expect(winByName.get(`${winRoot}server.js`)?.mode).toBe(0o644);
      expect(winByName.get(`${winRoot}start.cmd`)?.text).toBe(
        '@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\n',
      );
      expect(winByName.get(`${winRoot}NOTICE`)?.text).toContain(
        NODE_NOTICE_HEADING,
      );
      expect(winByName.get(`${winRoot}NOTICE`)?.text).toContain(
        `version ${VERSION}`,
      );
      expect(winByName.get(`${winRoot}runtime/README.txt`)?.text).toContain(
        `Node.js:  ${VERSION}`,
      );
      expect(winByName.get(`${winRoot}runtime/LICENSE`)?.text).toBe(
        'fake Node.js license for win-x64',
      );
      // dcs-tray.exe — только в win-x64 и с режимом 0755 в zip.
      expect(winByName.get(`${winRoot}dcs-tray.exe`)?.mode).toBe(0o755);
      expect(winByName.get(`${winRoot}dcs-tray.exe`)?.text).toBe('MZfake-tray');
      expect(
        report.kits.find((kit: { target: string }) => kit.target === 'win-x64')
          ?.tray,
      ).toMatchObject({ file: 'dcs-tray.exe', bytes: 11 });

      // ── mac-arm64: runtime/node (0755), start.command (0755), свой Node.js ──
      const macZip = inspectZip(path.join(distDir, `${FOLDER}-mac-arm64.zip`));
      const macRoot = `${FOLDER}-mac-arm64/`;
      for (const entry of macZip) {
        expect(entry.name.startsWith(macRoot), entry.name).toBe(true);
      }
      const macByName = new Map(macZip.map((entry) => [entry.name, entry]));
      expect(macZip.some((entry) => entry.name.endsWith('/dcs-tray.exe'))).toBe(
        false,
      );
      expect(macZip.some((entry) => entry.name.endsWith('/dcs-tray.exe'))).toBe(
        false,
      );
      expect(macByName.get(`${macRoot}runtime/node`)?.mode).toBe(0o755);
      expect(macByName.get(`${macRoot}start.command`)?.mode).toBe(0o755);
      expect(macByName.get(`${macRoot}start.sh`)?.mode).toBe(0o755);
      expect(macByName.get(`${macRoot}start.cmd`)?.mode).toBe(0o644);
      expect(macByName.get(`${macRoot}runtime/node`)?.text).toContain(
        'fake-node',
      );
      expect(macByName.get(`${macRoot}runtime/README.txt`)?.text).toContain(
        `https://nodejs.org/dist/v${VERSION}/${mac.archive}`,
      );
      expect(macByName.get(`${macRoot}runtime/README.txt`)?.text).toContain(
        'runtime/node',
      );

      // ── linux-x64: tar.gz, runtime/node 0755, один корень архива ──
      const linuxTar = path.join(distDir, `${FOLDER}-linux-x64.tar.gz`);
      const listed = spawnSync('tar', ['-tzf', linuxTar], { encoding: 'utf8' });
      expect(listed.status, listed.stderr).toBe(0);
      for (const name of listed.stdout.trim().split('\n')) {
        expect(name.startsWith(`${FOLDER}-linux-x64/`), name).toBe(true);
      }
      const linuxDir = path.join(distDir, `${FOLDER}-linux-x64`);
      expect(fs.existsSync(path.join(linuxDir, 'dcs-tray.exe'))).toBe(false);
      expect(fs.existsSync(path.join(linuxDir, 'dcs-tray.exe'))).toBe(false);
      expect(modeOf(path.join(linuxDir, 'runtime/node'))).toBe(0o755);
      expect(modeOf(path.join(linuxDir, 'start.sh'))).toBe(0o755);
      expect(modeOf(path.join(linuxDir, 'start.command'))).toBe(0o755);

      // Каждый комплект — свой рантайм, а не один и тот же файл.
      expect(
        fs.readFileSync(path.join(linuxDir, 'runtime/LICENSE'), 'utf8'),
      ).toBe('fake Node.js license for linux-x64\n');
      expect(
        fs.readFileSync(
          path.join(distDir, `${FOLDER}-mac-arm64`, 'runtime/LICENSE'),
          'utf8',
        ),
      ).toBe('fake Node.js license for mac-arm64\n');

      // Stage не изменился после сборки трёх комплектов.
      expect(snapshotTree(stage)).toEqual(before);
    });

    it('win-x64 без trayExe — понятная ошибка до создания комплекта', async () => {
      const stage = makeStage();
      const distDir = path.join(tempDir('dcs-kit-dist-'), 'dist');
      const cacheDir = tempDir('dcs-kit-cache-');
      const win = makeZipRuntime();
      seedCache(cacheDir, [win]);
      await expect(
        buildKits({
          root: tempDir('dcs-kit-root-'),
          stageDir: stage,
          distDir,
          folder: FOLDER,
          version: VERSION,
          targets: ['win-x64'],
          cacheDir,
          manifest: manifestFor([win]),
          fetchImpl: (async () => {
            throw new Error('сеть не должна вызываться');
          }) as unknown as typeof fetch,
        }),
      ).rejects.toThrow(/dcs-tray\.exe/);
      expect(fs.existsSync(path.join(distDir, `${FOLDER}-win-x64`))).toBe(
        false,
      );
    });
  },
);
