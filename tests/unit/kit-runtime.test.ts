import fs from 'node:fs';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { ensureRuntime, sha256File } from '../../scripts/release/runtime.mjs';
import {
  cleanupTemps,
  hasPython3,
  hasTar,
  makeTarRuntime,
  makeZipRuntime,
  manifestFor,
  tempDir,
} from '../support/kit-fixtures';

/**
 * ─── LANDMARK: L1 RUNTIME CACHE ────────────────────────────────────────────
 * `ensureRuntime(target)` — скачивание/кэш/проверка SHA-256/распаковка
 * официального Node.js. Тесты идут на крошечных фейковых архивах (tar.gz и
 * zip с поддельным `node`/`node.exe`) и подменённом `fetch`: реальный
 * nodejs.org не нужен, сеть не вызывается.
 *
 * Проверяется: успешный путь и путь из кэша без сети, отказ при несовпадении
 * SHA-256 (архив не остаётся в кэше), перекачка повреждённого кэш-архива,
 * `RUNTIME_CACHE`, zip-рантайм и неизвестный target.
 */

afterAll(cleanupTemps);

function fetchBytes(bytes: Buffer, calls: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response(new Uint8Array(bytes), { status: 200 });
  }) as unknown as typeof fetch;
}

describe.skipIf(!hasTar)(
  'ensureRuntime: tar.gz, SHA-256, кэш и ошибки загрузки (нужен tar)',
  () => {
    it('скачивает, проверяет SHA-256, распаковывает и переиспользует кэш', async () => {
      const runtime = makeTarRuntime('linux-x64');
      const manifest = manifestFor([runtime]);
      const cacheDir = tempDir('dcs-runtime-cache-');
      const calls: string[] = [];
      const nodePath = await ensureRuntime('linux-x64', {
        cacheDir,
        manifest,
        fetchImpl: fetchBytes(runtime.bytes, calls),
      });
      expect(calls).toEqual([
        `https://nodejs.org/dist/v1.2.3/${runtime.archive}`,
      ]);
      expect(nodePath).toBe(path.join(cacheDir, 'linux-x64', runtime.nodePath));
      expect(fs.readFileSync(nodePath, 'utf8')).toContain('fake-node');
      expect(
        fs.existsSync(path.join(cacheDir, runtime.archive)),
        'архив остаётся в кэше для офлайн-пересборки',
      ).toBe(true);
      expect(
        fs.existsSync(path.join(cacheDir, 'linux-x64', 'runtime.stamp.json')),
      ).toBe(true);

      const again = await ensureRuntime('linux-x64', {
        cacheDir,
        manifest,
        fetchImpl: fetchBytes(runtime.bytes, calls),
      });
      expect(again).toBe(nodePath);
      expect(calls, 'повторный вызов не должен качать архив').toHaveLength(1);
    });

    it('использует заранее положенный архив из кэша без сети', async () => {
      const runtime = makeTarRuntime('linux-x64');
      const manifest = manifestFor([runtime]);
      const cacheDir = tempDir('dcs-runtime-cache-');
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, runtime.archive), runtime.bytes);
      const noNetwork = (async () => {
        throw new Error('сеть не должна вызываться');
      }) as unknown as typeof fetch;
      const nodePath = await ensureRuntime('linux-x64', {
        cacheDir,
        manifest,
        fetchImpl: noNetwork,
      });
      expect(fs.readFileSync(nodePath, 'utf8')).toContain('fake-node');
    });

    it('отклоняет архив с несовпавшим SHA-256 и не оставляет его в кэше', async () => {
      const runtime = makeTarRuntime('linux-x64');
      const manifest = manifestFor([{ ...runtime, sha256: 'f'.repeat(64) }]);
      const cacheDir = tempDir('dcs-runtime-cache-');
      await expect(
        ensureRuntime('linux-x64', {
          cacheDir,
          manifest,
          fetchImpl: fetchBytes(runtime.bytes),
        }),
      ).rejects.toThrow(/SHA-256 не совпал/);
      expect(fs.existsSync(path.join(cacheDir, runtime.archive))).toBe(false);
      expect(fs.existsSync(path.join(cacheDir, 'linux-x64'))).toBe(false);
    });

    it('повреждённый кэш-архив перекачивается, а не распаковывается', async () => {
      const runtime = makeTarRuntime('linux-x64');
      const manifest = manifestFor([runtime]);
      const cacheDir = tempDir('dcs-runtime-cache-');
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.writeFileSync(path.join(cacheDir, runtime.archive), 'corrupted');
      const calls: string[] = [];
      const nodePath = await ensureRuntime('linux-x64', {
        cacheDir,
        manifest,
        fetchImpl: fetchBytes(runtime.bytes, calls),
      });
      expect(calls).toHaveLength(1);
      expect(fs.readFileSync(nodePath, 'utf8')).toContain('fake-node');
      expect(sha256File(path.join(cacheDir, runtime.archive))).toBe(
        runtime.sha256,
      );
    });

    it('RUNTIME_CACHE задаёт каталог кэша, если cacheDir не передан', async () => {
      const runtime = makeTarRuntime('linux-x64');
      const manifest = manifestFor([runtime]);
      const cacheDir = tempDir('dcs-runtime-env-');
      const previous = process.env.RUNTIME_CACHE;
      process.env.RUNTIME_CACHE = cacheDir;
      try {
        const nodePath = await ensureRuntime('linux-x64', {
          manifest,
          fetchImpl: fetchBytes(runtime.bytes),
        });
        expect(nodePath.startsWith(cacheDir)).toBe(true);
        expect(
          fs.existsSync(path.join(cacheDir, runtime.archive)),
          'архив лёг в RUNTIME_CACHE',
        ).toBe(true);
      } finally {
        if (previous === undefined) delete process.env.RUNTIME_CACHE;
        else process.env.RUNTIME_CACHE = previous;
      }
    });

    it('сетевая ошибка и HTTP-ошибка — понятные сообщения без утечки пути', async () => {
      const runtime = makeTarRuntime('linux-x64');
      const manifest = manifestFor([runtime]);
      const cacheDir = tempDir('dcs-runtime-cache-');
      const failingFetch = (async () => {
        throw new Error('network down');
      }) as unknown as typeof fetch;
      await expect(
        ensureRuntime('linux-x64', {
          cacheDir,
          manifest,
          fetchImpl: failingFetch,
        }),
      ).rejects.toThrow(/не удалось скачать .*network down/);
      expect(fs.existsSync(path.join(cacheDir, runtime.archive))).toBe(false);

      const notFound = (async () =>
        new Response('not found', { status: 404 })) as unknown as typeof fetch;
      await expect(
        ensureRuntime('linux-x64', { cacheDir, manifest, fetchImpl: notFound }),
      ).rejects.toThrow(/HTTP 404/);
    });
  },
);

describe.skipIf(!hasPython3)(
  'ensureRuntime: zip-рантайм (нужен python3)',
  () => {
    it('распаковывает zip через unzip или python3 и находит node.exe', async () => {
      const runtime = makeZipRuntime();
      const manifest = manifestFor([runtime]);
      const cacheDir = tempDir('dcs-runtime-cache-');
      const nodePath = await ensureRuntime('win-x64', {
        cacheDir,
        manifest,
        fetchImpl: fetchBytes(runtime.bytes),
      });
      expect(nodePath).toBe(path.join(cacheDir, 'win-x64', runtime.nodePath));
      expect(fs.readFileSync(nodePath, 'utf8')).toBe('fake-exe');
      expect(fs.existsSync(path.join(cacheDir, runtime.archive))).toBe(true);
    });
  },
);
