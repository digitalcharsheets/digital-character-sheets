import fsSync from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeSecretFile, writeSecretFileSync } from '@/lib/storage';

import { removeDir, useTempDataDir } from '@tests/support';

/**
 * `writeSecretFile`/`writeSecretFileSync`: по умолчанию — эксклюзивное
 * создание `wx` с mode 0600 и fsync; `overwrite: true` — temp+fsync+rename.
 * `.bak` рядом с секретом не появляется никогда; недописанный файл при сбое
 * удаляется, а существующий при EEXIST остаётся нетронутым.
 */

let dataDir: string;

const errno = (code: string, message: string) =>
  Object.assign(new Error(message), { code });

beforeEach(() => {
  dataDir = useTempDataDir();
});

afterEach(() => {
  vi.restoreAllMocks();
  removeDir(dataDir);
});

function modeOf(file: string): number {
  return fsSync.statSync(file).mode & 0o777;
}

function tmpFiles(dir: string): string[] {
  return fsSync.readdirSync(dir).filter((name) => name.endsWith('.tmp'));
}

type OpenResult = Awaited<ReturnType<typeof fsp.open>>;

interface OpenOverrides {
  writeFile?: (handle: OpenResult) => OpenResult['writeFile'];
  sync?: (handle: OpenResult) => OpenResult['sync'];
}

/**
 * Подменить `writeFile`/`sync` у handle, который вернёт `fsp.open`: так
 * инжектится отказ записи или fsync, не трогая реальную ФС. Остальные методы
 * делегируются настоящему handle.
 */
async function withOpenOverride<T>(
  overrides: OpenOverrides,
  run: () => Promise<T>,
): Promise<T> {
  const originalOpen = fsp.open.bind(fsp) as typeof fsp.open;
  const openSpy = vi.spyOn(fsp, 'open').mockImplementation((async (
    target: unknown,
    ...rest: unknown[]
  ) => {
    const handle = await (
      originalOpen as (...args: unknown[]) => Promise<OpenResult>
    )(target, ...rest);
    return {
      writeFile: overrides.writeFile?.(handle) ?? handle.writeFile.bind(handle),
      sync: overrides.sync?.(handle) ?? handle.sync.bind(handle),
      close: handle.close.bind(handle),
    } as unknown as OpenResult;
  }) as typeof fsp.open);
  try {
    return await run();
  } finally {
    openSpy.mockRestore();
  }
}

describe('writeSecretFile', () => {
  it('создаёт родителя, пишет 0600 и не оставляет .tmp/.bak', async () => {
    const file = path.join(dataDir, 'nested', '.secret');

    await writeSecretFile(file, 'secret-value\n');

    expect(fsSync.readFileSync(file, 'utf8')).toBe('secret-value\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fsSync.readdirSync(path.dirname(file))).toEqual(['.secret']);
  });

  it('второй вызов получает EEXIST и не меняет существующий секрет', async () => {
    const file = path.join(dataDir, '.secret');
    await writeSecretFile(file, 'first\n');

    await expect(writeSecretFile(file, 'second\n')).rejects.toMatchObject({
      code: 'EEXIST',
    });

    expect(fsSync.readFileSync(file, 'utf8')).toBe('first\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fsSync.existsSync(`${file}.bak`)).toBe(false);
  });

  it('overwrite: true заменяет секрет атомарно, с 0600 и без .bak/.tmp', async () => {
    const file = path.join(dataDir, '.initial-admin.txt');
    await writeSecretFile(file, 'old password\n');
    // Права существующего файла не должны пережить подмену.
    fsSync.chmodSync(file, 0o644);

    await writeSecretFile(file, 'new password\n', {
      mode: 0o600,
      overwrite: true,
    });

    expect(fsSync.readFileSync(file, 'utf8')).toBe('new password\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fsSync.existsSync(`${file}.bak`)).toBe(false);
    expect(tmpFiles(dataDir)).toEqual([]);
    expect(fsSync.readdirSync(dataDir)).toEqual(['.initial-admin.txt']);
  });

  it('overwrite: true создаёт файл и родителя, если секрета ещё не было', async () => {
    const file = path.join(dataDir, 'nested', 'admin.txt');
    await writeSecretFile(file, 'first\n', { overwrite: true });
    expect(fsSync.readFileSync(file, 'utf8')).toBe('first\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fsSync.existsSync(`${file}.bak`)).toBe(false);
  });

  it('fsync вызывается, а его отказ не отменяет уже записанный секрет', async () => {
    const file = path.join(dataDir, '.secret');
    let syncCalls = 0;
    const overrides: OpenOverrides = {
      sync: () => async () => {
        syncCalls += 1;
        throw errno('EINVAL', 'EINVAL: invalid argument');
      },
    };

    await withOpenOverride(overrides, () => writeSecretFile(file, 'durable\n'));

    expect(syncCalls).toBe(1);
    expect(fsSync.readFileSync(file, 'utf8')).toBe('durable\n');
    expect(modeOf(file)).toBe(0o600);
  });

  it('ошибка записи удаляет недописанный секрет и пробрасывается', async () => {
    const file = path.join(dataDir, '.secret');
    // Файл успевает создаться (open 'wx'), но содержимое не пишется.
    const overrides: OpenOverrides = {
      writeFile: () => async () => {
        throw errno('ENOSPC', 'ENOSPC: no space left on device');
      },
    };

    await expect(
      withOpenOverride(overrides, () => writeSecretFile(file, 'partial\n')),
    ).rejects.toThrow(/ENOSPC/);

    expect(fsSync.existsSync(file)).toBe(false);
    expect(fsSync.readdirSync(dataDir)).toEqual([]);
  });
});

describe('writeSecretFileSync', () => {
  it('создаёт секрет синхронно: 0600, содержимое, без .tmp/.bak', () => {
    const file = path.join(dataDir, 'nested', '.totp-key');
    writeSecretFileSync(file, 'sync-secret\n');

    expect(fsSync.readFileSync(file, 'utf8')).toBe('sync-secret\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fsSync.readdirSync(path.dirname(file))).toEqual(['.totp-key']);
  });

  it('не перезаписывает существующий секрет (EEXIST)', () => {
    const file = path.join(dataDir, '.totp-key');
    writeSecretFileSync(file, 'first\n');

    expect(() => writeSecretFileSync(file, 'second\n')).toThrow(/EEXIST/);
    expect(fsSync.readFileSync(file, 'utf8')).toBe('first\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fsSync.existsSync(`${file}.bak`)).toBe(false);
  });

  it('overwrite: true заменяет атомарно и не оставляет .tmp/.bak', () => {
    const file = path.join(dataDir, '.secret');
    writeSecretFileSync(file, 'old\n');
    fsSync.chmodSync(file, 0o644);

    writeSecretFileSync(file, 'new\n', { mode: 0o600, overwrite: true });

    expect(fsSync.readFileSync(file, 'utf8')).toBe('new\n');
    expect(modeOf(file)).toBe(0o600);
    expect(fsSync.existsSync(`${file}.bak`)).toBe(false);
    expect(tmpFiles(dataDir)).toEqual([]);
  });

  it('ошибка записи удаляет недописанный файл', () => {
    const file = path.join(dataDir, '.secret');
    const writeSpy = vi
      .spyOn(fsSync, 'writeFileSync')
      .mockImplementationOnce(() => {
        throw errno('ENOSPC', 'ENOSPC: no space left on device');
      });

    try {
      expect(() => writeSecretFileSync(file, 'partial\n')).toThrow(/ENOSPC/);
    } finally {
      writeSpy.mockRestore();
    }

    expect(fsSync.existsSync(file)).toBe(false);
    expect(tmpFiles(dataDir)).toEqual([]);
  });

  it('ошибка rename при overwrite оставляет старый секрет и убирает .tmp', () => {
    const file = path.join(dataDir, '.secret');
    writeSecretFileSync(file, 'old\n');
    const renameSpy = vi
      .spyOn(fsSync, 'renameSync')
      .mockImplementationOnce(() => {
        throw errno('EIO', 'EIO: i/o error');
      });

    try {
      expect(() =>
        writeSecretFileSync(file, 'new\n', { overwrite: true }),
      ).toThrow(/EIO/);
    } finally {
      renameSpy.mockRestore();
    }

    expect(fsSync.readFileSync(file, 'utf8')).toBe('old\n');
    expect(tmpFiles(dataDir)).toEqual([]);
    expect(fsSync.existsSync(`${file}.bak`)).toBe(false);
  });
});
