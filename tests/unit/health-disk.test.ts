import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET as healthRoute } from '@/app/api/health/route';
import { MIN_FREE_BYTES_DEFAULT } from '@/lib/env';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * ─── LANDMARK: HEALTH DISK ──────────────────────────────────────────────────
 * Свободное место в `/api/health`: `checks.disk` (`ok`/`low`/`error`) и
 * `disk.freeBytes`/`totalBytes`/`minFreeBytes`. `statfs` инжектится через spy:
 * тест не зависит от того, сколько места на диске у машины и поддерживает ли
 * ФС `statfs`. Порог — `DCS_MIN_FREE_BYTES`, дефолт 64 MiB; `low` — 503,
 * `error` (statfs недоступен) — 200/ok, чтобы платформа без statfs не была
 * вечно «больной».
 */

const MIB = 1024 * 1024;
const BSIZE = 4096;
const DEFAULT_MIN = 64 * MIB;

type StatFs = Awaited<ReturnType<typeof fsp.statfs>>;

let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  delete process.env.DCS_DATA_DIR;
  delete process.env.DCS_MIN_FREE_BYTES;
  removeDir(dataDir);
});

/** statfs с заданным свободным/полным размером и bfree больше bavail. */
function stubStatfs(freeMiB: number, totalMiB = 1024): void {
  const bsize = BSIZE;
  const blocks = (totalMiB * MIB) / bsize;
  const bavail = (freeMiB * MIB) / bsize;
  vi.spyOn(fsp, 'statfs').mockResolvedValue({
    type: 0,
    bsize,
    blocks,
    // bfree включает резерв root: health обязан считать bavail, иначе на
    // маленькой ФС запас завышается.
    bfree: bavail + 64,
    bavail,
    files: 0,
    ffree: 0,
  } as StatFs);
}

describe('GET /api/health: свободное место data-dir', () => {
  it('200/ok: freeBytes = bavail × bsize, totalBytes = blocks × bsize, контракт cache цел', async () => {
    stubStatfs(256, 1024);

    const response = await healthRoute();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'ok',
      checks: { dataDir: 'ok', disk: 'ok' },
      disk: {
        freeBytes: 256 * MIB,
        totalBytes: 1024 * MIB,
        minFreeBytes: DEFAULT_MIN,
      },
      cache: {
        read: { entries: expect.any(Number), max: 512 },
        lists: { entries: expect.any(Number), max: 64 },
      },
    });
    expect(Number.isInteger(body.uptime)).toBe(true);
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
    expect(JSON.stringify(body)).not.toContain(dataDir);
  });

  it('503/degraded: свободного места меньше порога', async () => {
    stubStatfs(32, 1024);

    const response = await healthRoute();
    expect(response.status).toBe(503);

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'degraded',
      checks: { dataDir: 'ok', disk: 'low' },
      disk: {
        freeBytes: 32 * MIB,
        totalBytes: 1024 * MIB,
        minFreeBytes: 64 * MIB,
      },
    });
    expect(JSON.stringify(body)).not.toContain(dataDir);
  });

  it('ровно порог — ещё ok; DCS_MIN_FREE_BYTES поднимает порог', async () => {
    stubStatfs(64, 1024);
    const ok = await healthRoute();
    expect(ok.status).toBe(200);
    expect((await ok.json()).checks.disk).toBe('ok');

    vi.restoreAllMocks();
    stubStatfs(128, 1024);
    vi.stubEnv('DCS_MIN_FREE_BYTES', String(256 * MIB));
    const low = await healthRoute();
    expect(low.status).toBe(503);
    expect(await low.json()).toMatchObject({
      status: 'degraded',
      checks: { dataDir: 'ok', disk: 'low' },
      disk: { freeBytes: 128 * MIB, minFreeBytes: 256 * MIB },
    });
  });

  it('statfs недоступен — 200/ok с checks.disk=error, размеры null, путь не раскрыт', async () => {
    vi.spyOn(fsp, 'statfs').mockRejectedValue(
      Object.assign(new Error('statfs: ENOSYS'), { code: 'ENOSYS' }),
    );

    const response = await healthRoute();
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'ok',
      checks: { dataDir: 'ok', disk: 'error' },
      disk: { freeBytes: null, totalBytes: null, minFreeBytes: DEFAULT_MIN },
    });
    const text = JSON.stringify(body);
    expect(text).not.toContain(dataDir);
    expect(text).not.toContain('ENOSYS');
    expect(text).not.toContain('statfs');
  });

  it('нечисловой результат statfs — checks.disk=error, health не падает', async () => {
    vi.spyOn(fsp, 'statfs').mockResolvedValue({
      type: 0,
      bsize: BSIZE,
      blocks: Number.NaN,
      bfree: 0,
      bavail: 0,
      files: 0,
      ffree: 0,
    } as StatFs);

    const response = await healthRoute();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: 'ok',
      checks: { dataDir: 'ok', disk: 'error' },
      disk: { freeBytes: null, totalBytes: null },
    });
  });

  it('data-dir недоступен — 503/degraded, dataDir=error и место не проверено', async () => {
    process.env.DCS_DATA_DIR = path.join(dataDir, 'missing-data-dir');
    vi.spyOn(fsp, 'statfs').mockRejectedValue(
      Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
    );

    const response = await healthRoute();
    expect(response.status).toBe(503);

    const body = await response.json();
    expect(body).toMatchObject({
      status: 'degraded',
      checks: { dataDir: 'error', disk: 'error' },
      disk: { freeBytes: null, totalBytes: null },
    });
    expect(JSON.stringify(body)).not.toContain('missing-data-dir');
  });

  it('битый DCS_MIN_FREE_BYTES не роняет health: действует дефолт 64 MiB', async () => {
    vi.stubEnv('DCS_MIN_FREE_BYTES', '64MB');
    stubStatfs(32, 1024);

    const response = await healthRoute();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      status: 'degraded',
      checks: { dataDir: 'ok', disk: 'low' },
      disk: { freeBytes: 32 * MIB, minFreeBytes: MIN_FREE_BYTES_DEFAULT },
    });
  });
});
