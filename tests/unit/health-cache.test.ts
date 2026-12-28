import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as healthRoute } from '@/app/api/health/route';
import {
  clearReadCache,
  readJsonThroughCache,
  writeJsonAtomic,
} from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * `/api/health` показывает размеры и байты кэшей, но не пути/ключи: это
 * диагностика процесса, а не карта данных.
 */
let dataDir: string;

beforeEach(() => {
  dataDir = useTempDataDir();
  clearReadCache();
});

afterEach(() => {
  clearReadCache();
  removeDir(dataDir);
});

describe('GET /api/health: размеры кэшей', () => {
  it('отдаёт entries/max/bytes/maxBytes для read, lists и derived', async () => {
    const file = path.join(dataDir, 'health-cache.json');
    await writeJsonAtomic(file, { value: 'cache-bytes' });
    await readJsonThroughCache(file);

    const response = await healthRoute();
    const body = (await response.json()) as {
      cache: {
        read: Record<string, number>;
        lists: Record<string, number>;
        derived: Record<string, Record<string, number>>;
      };
    };
    expect(body.cache.read).toMatchObject({
      entries: 1,
      max: 512,
      maxBytes: 16 * 1024 * 1024,
    });
    expect(body.cache.read.bytes).toBeGreaterThan(0);
    expect(body.cache.lists).toMatchObject({
      max: 64,
      maxBytes: 4 * 1024 * 1024,
    });
    expect(Object.keys(body.cache.derived).sort()).toEqual(
      [
        'characterHistory',
        'characterSummaries',
        'conditionalTags',
        'partySummaries',
        'rosterCards',
        'sceneSummaries',
      ].sort(),
    );
    for (const stats of [
      body.cache.read,
      body.cache.lists,
      ...Object.values(body.cache.derived),
    ]) {
      for (const key of ['entries', 'max', 'bytes', 'maxBytes']) {
        expect(Number.isInteger(stats[key]), key).toBe(true);
      }
    }
    expect(JSON.stringify(body.cache)).not.toContain(dataDir);
    expect(JSON.stringify(body.cache)).not.toContain('health-cache.json');
  });
});
