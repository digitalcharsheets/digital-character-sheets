import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeFileAtomic } from '@/lib/storage/fs-atomic';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * Ретрай `rename` в `writeFileAtomic` при EBUSY/EPERM.
 *
 * На Windows и сетевых/FUSE-ФС `rename` поверх целевого файла может
 * кратковременно упасть, пока файл держит читатель (антивирус, индексатор,
 * другой запрос); через десятки миллисекунд блокировка уходит. Ждать такую
 * блокировку от настоящей ФС нельзя — на ext4/9p/в CI её не будет, поэтому
 * ошибка инжектится в `fs/promises.rename`.
 *
 * `fs-atomic` импортирует `fs from 'fs/promises'`, а тест — `node:fs/promises`:
 * это один и тот же встроенный модуль, spy видит вызовы (так же устроен
 * EXDEV-тест в exdev-storage.test.ts).
 */

interface RenameFailure {
  code: string;
  message?: string;
}

let dir: string;

beforeEach(() => {
  dir = useTempDataDir();
});

afterEach(() => {
  vi.restoreAllMocks();
  removeDir(dir);
});

function tmpFiles(): string[] {
  return fs.readdirSync(dir).filter((name) => name.endsWith('.tmp'));
}

/**
 * Подменяет `rename`: первые `failures.length` вызовов падают с заданными
 * кодами, следующие уходят в настоящий `rename`. Возвращает шпион и моменты
 * вызовов, чтобы проверить число попыток и паузы между ними.
 */
function fakeRename(failures: RenameFailure[]) {
  const originalRename = fsp.rename.bind(fsp);
  const calls: number[] = [];
  const spy = vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
    calls.push(Date.now());
    const failure = failures[calls.length - 1];
    if (failure) {
      throw Object.assign(
        new Error(
          failure.message ?? `${failure.code}: injected rename failure`,
        ),
        { code: failure.code },
      );
    }
    return originalRename(from, to);
  });
  return { spy, calls };
}

describe('writeFileAtomic: ретрай rename при EBUSY/EPERM', () => {
  it('две ошибки EBUSY/EPERM → третья попытка успешна: файл записан, tmp и лишних копий нет', async () => {
    const file = path.join(dir, 'sheet.json');
    fs.writeFileSync(file, 'before', 'utf8');

    const { spy, calls } = fakeRename([{ code: 'EBUSY' }, { code: 'EPERM' }]);
    await writeFileAtomic(file, 'after', { backup: true });

    expect(spy).toHaveBeenCalledTimes(3);
    expect(calls).toHaveLength(3);
    expect(fs.readFileSync(file, 'utf8')).toBe('after');
    // Бэкап — версия до подмены; ретраи не должны переписывать его новой.
    expect(fs.readFileSync(`${file}.bak`, 'utf8')).toBe('before');
    expect(fs.readdirSync(dir).sort()).toEqual([
      'sheet.json',
      'sheet.json.bak',
    ]);
    expect(tmpFiles()).toEqual([]);
  });

  it('паузы между попытками — в пределах 20–50 мс', async () => {
    const file = path.join(dir, 'delays.json');
    const delays: number[] = [];
    const realSetTimeout = globalThis.setTimeout;
    const timerSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      handler: (...args: unknown[]) => void,
      timeout?: number,
      ...args: unknown[]
    ) => {
      if (typeof timeout === 'number') delays.push(timeout);
      return realSetTimeout(handler, timeout, ...args);
    }) as typeof globalThis.setTimeout);

    try {
      fakeRename([{ code: 'EBUSY' }, { code: 'EPERM' }]);
      await writeFileAtomic(file, 'after');
    } finally {
      timerSpy.mockRestore();
    }

    expect(fs.readFileSync(file, 'utf8')).toBe('after');
    expect(delays).toHaveLength(2);
    for (const delay of delays) {
      expect(delay).toBeGreaterThanOrEqual(20);
      expect(delay).toBeLessThanOrEqual(50);
    }
  });

  it('три ошибки → наружу последняя, tmp и старый файл не тронуты', async () => {
    const file = path.join(dir, 'fail.json');
    fs.writeFileSync(file, 'keep', 'utf8');

    const { spy, calls } = fakeRename([
      { code: 'EBUSY', message: 'first EBUSY' },
      { code: 'EPERM', message: 'second EPERM' },
      { code: 'EBUSY', message: 'last EBUSY' },
    ]);

    await expect(writeFileAtomic(file, 'new')).rejects.toMatchObject({
      code: 'EBUSY',
      message: 'last EBUSY',
    });

    expect(spy).toHaveBeenCalledTimes(3);
    expect(calls).toHaveLength(3);
    // Файл не подменён, временный огрызок убран, лишних файлов нет.
    expect(fs.readFileSync(file, 'utf8')).toBe('keep');
    expect(fs.readdirSync(dir)).toEqual(['fail.json']);
    expect(tmpFiles()).toEqual([]);
  });

  it('EACCES не ретраится: одна попытка, ошибка наружу, tmp удалён', async () => {
    const file = path.join(dir, 'eacces.json');
    const { spy, calls } = fakeRename([{ code: 'EACCES' }]);

    await expect(writeFileAtomic(file, 'new')).rejects.toMatchObject({
      code: 'EACCES',
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(fs.existsSync(file)).toBe(false);
    expect(tmpFiles()).toEqual([]);
  });

  it('EXDEV не ретраится и по-прежнему уходит в фолбэк прямой записи', async () => {
    const file = path.join(dir, 'exdev.json');
    const { spy, calls } = fakeRename([{ code: 'EXDEV' }]);

    await writeFileAtomic(file, 'fallback');

    expect(spy).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(fs.readFileSync(file, 'utf8')).toBe('fallback');
    expect(tmpFiles()).toEqual([]);
  });

  it('обычная запись: rename вызывается один раз, tmp не остаётся', async () => {
    const file = path.join(dir, 'plain.json');
    const { spy } = fakeRename([]);

    await writeFileAtomic(file, '{"ok":true}');

    expect(spy).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(file, 'utf8')).toBe('{"ok":true}');
    expect(fs.readdirSync(dir)).toEqual(['plain.json']);
    expect(tmpFiles()).toEqual([]);
  });
});
