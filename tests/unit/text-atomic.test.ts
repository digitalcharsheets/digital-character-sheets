import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readThroughCache, writeTextAtomic } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * Текст пишется тем же путём, что JSON: без сериализации, с одним `.bak`,
 * сбросом кэша и правами секрета, если они заданы.
 */

let dataDir = '';

beforeEach(async () => {
  dataDir = useTempDataDir();
  await fs.mkdir(dataDir, { recursive: true });
});

afterEach(async () => {
  delete process.env.DCS_DATA_DIR;
  removeDir(dataDir);
});

function file(name: string): string {
  return path.join(dataDir, name);
}

describe('writeTextAtomic', () => {
  it('пишет строку как есть и не оставляет временных файлов', async () => {
    const target = file('log.jsonl');
    await writeTextAtomic(target, '{"a":1}\n{"a":2}\n');
    expect(await fs.readFile(target, 'utf8')).toBe('{"a":1}\n{"a":2}\n');
    const names = await fs.readdir(dataDir);
    expect(names).toEqual(['log.jsonl']);
  });

  it('сохраняет предыдущую версию в один .bak', async () => {
    const target = file('log.jsonl');
    await writeTextAtomic(target, 'первая\n');
    await writeTextAtomic(target, 'вторая\n', { backup: true });
    expect(await fs.readFile(`${target}.bak`, 'utf8')).toBe('первая\n');
    await writeTextAtomic(target, 'третья\n', { backup: true });
    expect(await fs.readFile(`${target}.bak`, 'utf8')).toBe('вторая\n');
    const baks = (await fs.readdir(dataDir)).filter((name) =>
      name.endsWith('.bak'),
    );
    expect(baks).toHaveLength(1);
  });

  it('записывает секрет с правами 0600', async () => {
    const target = file('secret.txt');
    await writeTextAtomic(target, 'token\n', { mode: 0o600 });
    const stat = await fs.stat(target);
    expect(stat.mode & 0o777).toBe(0o600);
  });

  it('сбрасывает запись read-cache', async () => {
    const target = file('cached.txt');
    await writeTextAtomic(target, 'старое');
    expect(await readThroughCache(target, (raw) => raw)).toBe('старое');
    await writeTextAtomic(target, 'новое');
    expect(await readThroughCache(target, (raw) => raw)).toBe('новое');
  });
});
